import { applications as QApplications } from '../queries';
import { apiPayloadTemplates as QTemplates } from '../queries';
import { getIdentityDetailsByUserId } from '../queries/identities';
import { getUserForIntegration } from '../queries/users';
import { getContactDetailsForIntegration } from '../queries/contactDetails';
import { getAddressesByUserId } from '../queries/addresses';

function getByPath(obj: any, path: string): unknown {
  const parts = path.split('.').filter(Boolean);
  let cur: any = obj;
  for (const p of parts) {
    if (cur == null) return undefined;
    cur = cur[p];
  }
  return cur;
}

/**
 * Replace {{path.to.value}} placeholders in a JSON template string.
 * - If the whole string is exactly "{{path}}", substitute the raw value (keeps number/boolean/object types)
 * - Otherwise substitute as string.
 */
export function resolveTemplateJson(template: unknown, ctx: Record<string, any>): unknown {
  if (template === null || template === undefined) return template;

  if (typeof template === 'string') {
    const exact = template.match(/^\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}$/);
    if (exact) {
      return getByPath(ctx, exact[1]!);
    }
    return template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_m, p1) => {
      const v = getByPath(ctx, String(p1));
      if (v === null || v === undefined) return '';
      return String(v);
    });
  }

  if (Array.isArray(template)) return template.map((v) => resolveTemplateJson(v, ctx));

  if (typeof template === 'object') {
    const out: any = {};
    for (const [k, v] of Object.entries(template as Record<string, unknown>)) {
      out[k] = resolveTemplateJson(v, ctx);
    }
    return out;
  }

  return template;
}

export async function buildFuneralTemplateContext(applicationId: number): Promise<Record<string, any>> {
  const [answerRows, metaRows, depRows] = await Promise.all([
    QApplications.getApplicationAnswers(applicationId),
    QApplications.getApplicationMetadata(applicationId),
    QApplications.getApplicationSection(applicationId, 'dependants')
      .then((r: any[]) => (r && r.length > 0 ? r : QApplications.getApplicationSection(applicationId, 'children'))),
  ]);

  const answers: Record<string, any> = {};
  for (const row of answerRows) {
    answers[row.field_key] = row.field_value;
  }

  const apiMetadata = metaRows?.[0]?.api_metadata ? JSON.parse(metaRows[0].api_metadata) : {};
  const userId = metaRows?.[0]?.user_id;

  const [identityRows, userRows, contactRows, addressRows] = userId
    ? await Promise.all([
        getIdentityDetailsByUserId(userId),
        getUserForIntegration(userId),
        getContactDetailsForIntegration(userId),
        getAddressesByUserId(userId),
      ])
    : [[], [], [], []];

  const identity = (identityRows as any[])[0] ?? {};
  const user = (userRows as any[])[0] ?? {};
  const contact = (contactRows as any[])[0] ?? {};
  const residential = (addressRows as any[]).find((a: any) => a.address_type === 'RESIDENTIAL') ?? {};
  const postal = (addressRows as any[]).find((a: any) => a.address_type === 'POSTAL') ?? {};

  // Convenience params derived from identity — runtime params will override in buildTemplateContext
  const identityParams: Record<string, any> = {
    idNumber: identity.id_number ?? '',
  };

  return {
    applicationId,
    answers,
    sections: {
      dependants: depRows || [],
      children: depRows || [],
    },
    apiMetadata,
    identity,
    user,
    contact,
    address: {
      residential,
      postal,
    },
    params: identityParams,
  };
}

export async function buildTemplateContext(params: {
  applicationId?: number;
  base?: Record<string, any>;
}): Promise<Record<string, any>> {
  const base = params.base ?? {};
  const applicationId = params.applicationId;
  if (!applicationId) return base;
  const appCtx = await buildFuneralTemplateContext(applicationId);
  // Runtime params (from base) take precedence over identity-derived params
  const mergedParams = { ...appCtx.params, ...(base.params ?? {}) };
  return { ...base, ...appCtx, params: mergedParams };
}

export async function resolveFuneralPayloadTemplate(params: {
  environment: string;
  operation: string;
  applicationId: number;
}): Promise<{ payload: unknown; template: string }> {
  const { environment, operation, applicationId } = params;
  const row = await QTemplates.getPayloadTemplate('NEDBANK_FUNERAL', environment, operation);
  const template = row?.template_json ?? '{}';

  let parsed: unknown;
  try {
    parsed = JSON.parse(template);
  } catch {
    parsed = {};
  }

  const ctx = await buildFuneralTemplateContext(applicationId);
  const payload = resolveTemplateJson(parsed, ctx);
  return { payload, template };
}

