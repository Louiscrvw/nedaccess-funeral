import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middleware/auth';
import { apiPayloadTemplates as QTemplates } from '../queries';
import { resolveTemplateJson, buildFuneralTemplateContext, mergeDependentArraysIntoPayload } from '../services/payloadTemplateResolver';
import { invalidatePayloadTemplates } from '../services/funeralPayloadTemplateCache';

const router = Router();
router.use(requireAuth, requireRole('admin'));

const upsertBody = z.object({
  templateJson: z.string().min(2),
  description: z.string().optional().nullable(),
});

// GET /admin/funeral-payload-templates/:environment
router.get('/funeral-payload-templates/:environment', async (req, res) => {
  const environment = String(req.params.environment || '').trim().toUpperCase();
  if (environment !== 'QA' && environment !== 'PRODUCTION') {
    res.status(400).json({ error: 'invalid_environment' });
    return;
  }
  const rows = await QTemplates.listPayloadTemplates('NEDBANK_FUNERAL', environment);
  res.json({ templates: rows });
});

// PUT /admin/funeral-payload-templates/:environment/:operation
router.put('/funeral-payload-templates/:environment/:operation', async (req, res) => {
  const environment = String(req.params.environment || '').trim().toUpperCase();
  const operation = String(req.params.operation || '').trim();
  if (!operation) return res.status(400).json({ error: 'operation_required' });
  if (environment !== 'QA' && environment !== 'PRODUCTION') return res.status(400).json({ error: 'invalid_environment' });

  const parsed = upsertBody.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });

  // Validate JSON at write-time so runtime doesn't blow up.
  try {
    JSON.parse(parsed.data.templateJson);
  } catch {
    return res.status(400).json({ error: 'invalid_json' });
  }

  await QTemplates.upsertPayloadTemplate({
    serviceKey: 'NEDBANK_FUNERAL',
    environment,
    operation,
    templateJson: parsed.data.templateJson,
    description: parsed.data.description ?? null,
    changedBy: String(req.user?.id ?? 'admin'),
  });

  // Ensure runtime picks up new template immediately.
  invalidatePayloadTemplates('NEDBANK_FUNERAL', environment);

  res.json({ ok: true });
});

// POST /admin/funeral-payload-templates/:environment/:operation/preview
router.post('/funeral-payload-templates/:environment/:operation/preview', async (req, res) => {
  const environment = String(req.params.environment || '').trim().toUpperCase();
  const operation = String(req.params.operation || '').trim();
  const { applicationId: rawAppId, productCode, body: previewBody } = req.body as any;
  const applicationId = Number(rawAppId);
  if (!operation) return res.status(400).json({ error: 'operation_required' });
  if (environment !== 'QA' && environment !== 'PRODUCTION') return res.status(400).json({ error: 'invalid_environment' });
  if (!applicationId || Number.isNaN(applicationId)) return res.status(400).json({ error: 'applicationId_required' });

  const row = await QTemplates.getPayloadTemplate('NEDBANK_FUNERAL', environment, operation);
  const template = row?.template_json ?? '{}';
  let parsed: unknown;
  try {
    parsed = JSON.parse(template);
  } catch {
    return res.status(400).json({ error: 'invalid_json' });
  }

  const appCtx = await buildFuneralTemplateContext(applicationId, { productCode: productCode || undefined });
  // Merge the test body (from JSON editor) into the context so {{body.*}} placeholders resolve
  const ctx = { ...appCtx, body: previewBody ?? {} };
  let resolved = resolveTemplateJson(parsed, ctx);

  // Inject dependent Coverage, Party, and Relation blocks if any dependents exist
  if (appCtx.dependentCoverages?.length > 0) {
    resolved = mergeDependentArraysIntoPayload(resolved, {
      parties: appCtx.dependentParties,
      coverages: appCtx.dependentCoverages,
      relations: appCtx.dependentRelations,
    });
  }

  res.json({ template, resolved });
});

export default router;

