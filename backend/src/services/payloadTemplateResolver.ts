import { applications as QApplications } from '../queries';
import { apiPayloadTemplates as QTemplates } from '../queries';
import { logger } from '../utils/logger';
import { getIdentityDetailsByUserId } from '../queries/identities';
import { getUserForIntegration } from '../queries/users';
import { getContactDetailsForIntegration } from '../queries/contactDetails';
import { getAddressesByUserId } from '../queries/addresses';

// ── Helper functions for funeral template context ──

function computeAgeFromDob(dob: string | undefined | null): number {
  if (!dob) return 0;
  const birthDate = new Date(dob);
  if (Number.isNaN(birthDate.getTime())) return 0;
  const today = new Date();
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDiff = today.getMonth() - birthDate.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
    age--;
  }
  return Math.max(0, age);
}

function getGenderCodeAndValue(gender: string | undefined | null): { code: number; value: string } {
  const g = String(gender).trim().toUpperCase();
  if (g === 'F' || g === 'FEMALE') {
    return { code: 2, value: 'OLI_GENDER_FEMALE' };
  }
  return { code: 1, value: 'OLI_GENDER_MALE' };
}


function getInitials(firstName: string | undefined | null): string {
  if (!firstName) return '';
  return firstName
    .split(/\s+/)
    .map((n) => n.charAt(0).toUpperCase())
    .join('');
}

function getArrTypeFromBank(bankName: string | undefined | null): { code: number; value: string } {
  const bank = String(bankName).toLowerCase();
  // If bank contains "nedbank", it's a Nedbank account
  if (bank.includes('nedbank')) {
    return { code: 1, value: 'NEDBANK' };
  }
  return { code: 2, value: 'NON-NEDBANK' };
}

function formatDate(date: Date): string {
  return date.toISOString().split('T')[0]!;
}

function computeFamilySupporterAmount(answers: Record<string, any>): number {
  // Family Supporter: monthly payout amount × payout term months
  // e.g., N$1,000 × 12 = N$12,000
  const monthlyPayout = Number(answers['setup_plan.family_supporter_monthly'] || 0);
  const months = Number(answers['setup_plan.family_supporter_months'] || 12);
  if (monthlyPayout <= 0) return 0;
  return monthlyPayout * months;
}

// Map internal relationship values to Nedbank OLI_REL values
const RELATIONSHIP_TO_OLI_CODE: Record<string, string> = {
  spouse: 'SPOUSE',
  common_law_partner: 'SPOUSE',
  child: 'CHILD',
  parent: 'PARENT',
  parent_in_law: 'PARENT',
  grandparent: 'GRANDPARENT',
  sibling: 'SIBLING',
  relative: 'RELATIVE',
  relatives: 'RELATIVE',
  cousin: 'COUSIN',
  domestic_worker: 'DOMESTICWORKER',
  employee: 'DOMESTICWORKER',   // form stores domestic workers as "employee"
};

// Map internal relationship values to tc codes from DependentList API
// These would come from the DependentList API response, using defaults here
const RELATIONSHIP_TO_TC: Record<string, number> = {
  spouse: 1000000006,
  common_law_partner: 1000000006,
  child: 1000000007,
  parent: 1000000008,
  parent_in_law: 1000000008,
  grandparent: 1000000009,
  sibling: 1000000010,
  relative: 1000000011,
  relatives: 1000000011,
  cousin: 1000000012,
  domestic_worker: 116,   // Nedbank DependentList API returns code=116, description=Housekeeper
  employee: 116,          // form stores domestic workers as "employee" (legacy key)
};

interface DependentParty {
  id: string;
  GovtID: string;
  GovtIDTC: { tc: number; value: string };
  IDReferenceNo: string[];
  IDReferenceType: string[];
  EMailAddress?: Array<{ EMailType: { tc: number; value: string }; AddrLine: string }>;
  Person: {
    FirstName: string;
    LastName: string;
    Initials: string;
    Title: string;
    Gender: { tc: number; value: string };
    BirthDate: string;
    Age: number;
    SmokerStat: { tc: number; value: string };
    HighestEducationLevel: { tc: number; value: string };
    NetIncomeAmt: number;
  };
}

interface DependentCoverage {
  LifeCovTypeCode: { tc: number; value: string };
  BenefitIndex: number;
  BenefitPeriod: { value: string };
  CurrentAmt: number;
  LifeParticipant: Array<{ FaceAmt: number; id: string }>;
  id: string;
}

interface DependentRelation {
  id: string;
  RelationDescription: { tc: number; value: string };
  RelationRoleCode: { tc: number; value: string };
  RelationKey?: { value: string };
}

export function isDomesticWorker(dependent: Record<string, unknown>): boolean {
  const cat = String(dependent.relationship_to_you || dependent.relationship || dependent.category || '').toLowerCase();
  return cat === 'domestic_worker' || cat === 'employee';
}

function buildDependentParty(dependent: any, id: string, mainEmail?: string): DependentParty {
  const gender = getGenderCodeAndValue(dependent.gender || dependent.sex);
  const age = computeAgeFromDob(dependent.date_of_birth);

  return {
    id,
    GovtID: dependent.id_number || dependent.idNumber || '',
    GovtIDTC: { tc: 25, value: 'OLI_GOVTID_IDNUM' },
    IDReferenceNo: [],
    IDReferenceType: [],
    // Nedbank requires EMailAddress on every Party — use main member's email for dependents
    ...(mainEmail ? {
      EMailAddress: [{ EMailType: { tc: 5, value: 'OLI_EMAIL_PRIMARY' }, AddrLine: mainEmail }],
    } : {}),
    Person: {
      FirstName: dependent.first_name || dependent.firstName || dependent.name || '',
      LastName: dependent.surname || dependent.lastName || '',
      Initials: getInitials(dependent.first_name || dependent.firstName || dependent.name),
      Title: dependent.title || '',
      Gender: { tc: gender.code, value: gender.value },
      BirthDate: dependent.date_of_birth || dependent.dateOfBirth || '',
      Age: age,
      SmokerStat: { tc: 1, value: 'OLI_TOBACCO_NEVER' },
      HighestEducationLevel: { tc: 2, value: 'OLI_EDULEVEL_MATRIC' },
      NetIncomeAmt: 0,
    },
  };
}

function buildDependentCoverage(dependent: any, id: string): DependentCoverage {
  return {
    LifeCovTypeCode: { tc: 28, value: 'OLI_COVTYPE_FUNEXP' },
    BenefitIndex: 0,
    BenefitPeriod: { value: '' },
    CurrentAmt: Number(dependent.cover_amount || dependent.coverAmount || 0),
    LifeParticipant: [],
    id,
  };
}

function buildDependentRelation(dependent: any, id: string): DependentRelation {
  const category = String(dependent.relationship_to_you || dependent.relationship || 'child').toLowerCase();

  // Domestic workers use RelationRoleCode tc=12/DOMESTICWORKER (differs from regular dependants tc=40).
  // RelationDescription tc comes from the stored relationship_code (set by the DependentList API response).
  // tc=4 was a legacy wrong hardcoded value — remap it to the correct Nedbank code 116 (HOUSEKEEPER).
  if (isDomesticWorker(dependent)) {
    const rawCode = dependent.relationship_code ? Number(dependent.relationship_code) : 116;
    const tc = rawCode === 4 ? 116 : rawCode;
    const value = tc === 116
      ? 'HOUSEKEEPER'
      : String(dependent.relationship_description ?? 'HOUSEKEEPER').toUpperCase();
    return {
      id,
      RelationDescription: { tc, value },
      RelationRoleCode: { tc: 12, value: 'DOMESTICWORKER' },
    };
  }

  // Use API-sourced codes when present (new flow where user selected a specific
  // relationship type from the Nedbank DependentList response).
  // Fall back to static maps for backward compatibility with existing saved rows.
  if (!dependent.relationship_code) {
    logger.warn('Dependant missing relationship_code — using generic category fallback for RelationDescription', {
      dependantId: dependent.dependant_id,
      category,
    });
  }
  const tc = dependent.relationship_code
    ? Number(dependent.relationship_code)
    : (RELATIONSHIP_TO_TC[category] || 1000000007);

  const relDescValue = dependent.relationship_description
    ? String(dependent.relationship_description).toUpperCase()
    : category.toUpperCase().replace(/_/g, ' ');

  // RelationRoleCode for funeral: pass the dependent category value
  const oliCode = RELATIONSHIP_TO_OLI_CODE[category] || 'CHILD';

  return {
    id,
    RelationDescription: { tc, value: relDescValue },
    RelationRoleCode: { tc: 40, value: oliCode },
  };
}

export function buildDependentArrays(dependents: any[], mainEmail?: string): {
  parties: DependentParty[];
  coverages: DependentCoverage[];
  relations: DependentRelation[];
} {
  const parties: DependentParty[] = [];
  const coverages: DependentCoverage[] = [];
  const relations: DependentRelation[] = [];

  let depIndex = 1;
  let dwIndex = 1;

  for (const dep of dependents) {
    if (!dep) continue;
    const dw = isDomesticWorker(dep);
    const id = dw ? `DEPDOMESTICWORKER${dwIndex}` : `DEPENDENT${depIndex}`;
    if (dw) dwIndex++; else depIndex++;

    parties.push(buildDependentParty(dep, id, mainEmail));
    coverages.push(buildDependentCoverage(dep, id));
    relations.push(buildDependentRelation(dep, id));
  }

  return { parties, coverages, relations };
}

/**
 * Merge dependent arrays into a resolved funeral template payload.
 * This adds dependent Coverage, Party, and Relation blocks to the OLifE structure.
 */
export function mergeDependentArraysIntoPayload(
  payload: any,
  dependents: {
    parties: DependentParty[];
    coverages: DependentCoverage[];
    relations: DependentRelation[];
  }
): any {
  if (!payload || typeof payload !== 'object') return payload;

  const oLifE = payload.oLifE?.[0];
  if (!oLifE) return payload;

  // Add dependent coverages to the Coverage array
  const holding = oLifE.Holding?.[0];
  const policy = holding?.Policy?.[0];
  const life = policy?.Life;
  if (life?.Coverage && Array.isArray(life.Coverage) && dependents.coverages.length > 0) {
    life.Coverage.push(...dependents.coverages);
  }

  // Add dependent parties to the Party array
  if (oLifE.Party && Array.isArray(oLifE.Party) && dependents.parties.length > 0) {
    oLifE.Party.push(...dependents.parties);
  }

  // Add dependent relations to the Relation array
  if (oLifE.Relation && Array.isArray(oLifE.Relation) && dependents.relations.length > 0) {
    oLifE.Relation.push(...dependents.relations);
  }

  return payload;
}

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
 *
 * - If the whole string is exactly "{{path}}", substitute the raw value (keeps number/boolean/object types)
 * - Otherwise substitute as string.
 *
 * Special "_if" key:
 * - If an object has "_if": "{{some.path}}", the entire object is omitted from its
 *   parent array when the resolved value is falsy (null, undefined, "", "0", 0, false).
 * - The "_if" key itself is stripped from the output object.
 * - Example:
 *     { "_if": "{{answers.setup_plan.family_supporter_months}}", "LifeCovTypeCode": {...} }
 *   → included only when that answer has a value.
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

  if (Array.isArray(template)) {
    return (template as unknown[])
      .map((v) => resolveTemplateJson(v, ctx))
      .filter((v) => v !== null && v !== undefined && v !== '_OMIT_');
  }

  if (typeof template === 'object') {
    const raw = template as Record<string, unknown>;

    // Check "_if" condition — omit the whole object if condition is falsy
    if ('_if' in raw) {
      const condition = resolveTemplateJson(raw['_if'], ctx);
      const isFalsy =
        condition === null ||
        condition === undefined ||
        condition === '' ||
        condition === '0' ||
        condition === 0 ||
        condition === false;
      if (isFalsy) return '_OMIT_';
    }

    const out: any = {};
    for (const [k, v] of Object.entries(raw)) {
      if (k === '_if') continue; // strip the directive key
      out[k] = resolveTemplateJson(v, ctx);
    }
    return out;
  }

  return template;
}

export async function buildFuneralTemplateContext(applicationId: number, overrides?: { productCode?: string }): Promise<Record<string, any>> {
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

  const identityRaw = (identityRows as any[])[0] ?? {};
  const user = (userRows as any[])[0] ?? {};
  const contact = (contactRows as any[])[0] ?? {};
  const residential = (addressRows as any[]).find((a: any) => a.address_type === 'RESIDENTIAL') ?? {};
  const postal = (addressRows as any[]).find((a: any) => a.address_type === 'POSTAL') ?? {};

  // Normalise dates from SQL Date objects to YYYY-MM-DD strings
  const identity = {
    ...identityRaw,
    date_of_birth: identityRaw.date_of_birth
      ? formatDate(new Date(identityRaw.date_of_birth))
      : '',
  };

  // Compute derived values for funeral template
  const gender = getGenderCodeAndValue(identity.gender);
  const arrType = getArrTypeFromBank(
    answers['payment.bank'] || answers['debit_order.bank'] || answers['debit_order.other_bank_name']
  );
  const mainMemberAge = computeAgeFromDob(identity.date_of_birth);
  const mainMemberInitials = getInitials(identity.first_name);

  // Convenience params derived from identity and answers
  // Contact info with fallback from answers
  const emailAddress = contact.email ||
    answers['contact_details.email_address'] ||
    answers['email_confirmation.email_address'] ||
    answers['personal_details.email'] || '';

  const cellPhone = (contact.mobile_country_code && contact.mobile_number)
    ? `${contact.mobile_country_code}${contact.mobile_number}`
    : (contact.mobile_number ||
      answers['contact_details.cell_phone'] ||
      answers['personal_details.cell_phone'] ||
      answers['contact_details.phone'] || '');

  const identityParams: Record<string, any> = {
    idNumber: identity.id_number ?? '',
    // Gender mapping for OLifE
    genderCode: gender.code,
    genderValue: gender.value,
    // Age computed from date of birth
    mainMemberAge,
    // Initials derived from first name
    mainMemberInitials,
    // Bank arrangement type
    arrTypeCode: arrType.code,
    arrTypeValue: arrType.value,
    // Current date for RequirementInfo.FulfilledDate
    todayDate: formatDate(new Date()),
    // Product code: explicit override > form answer > default BYO product
    productCode: overrides?.productCode || answers['product_code'] || '',
    // Main member cover amount with multiple key fallbacks
    mainCoverAmount: Number(
      answers['setup_plan.self_cover_amount'] ||
      answers['plan_selection.individual_cover'] ||
      answers['plan_selection.family_cover'] ||
      answers['individual_cover'] || 0
    ),
    // Adviser code from user or default
    adviserCode: user.eclipse_code || user.agent_code || 'NEDACCESS001',
    // Family supporter amount (monthly payout × months)
    familySupporterAmount: computeFamilySupporterAmount(answers),
    // Contact info for Party block
    emailAddress,
    cellPhone,
  };

  // Build dependent arrays for template injection
  const { parties: dependentParties, coverages: dependentCoverages, relations: dependentRelations } =
    buildDependentArrays(depRows || [], emailAddress || undefined);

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
    // Pre-built dependent arrays for template use
    dependentParties,
    dependentCoverages,
    dependentRelations,
  };
}

export async function buildTemplateContext(params: {
  applicationId?: number | undefined;
  productCode?: string;
  base?: Record<string, any>;
}): Promise<Record<string, any>> {
  const base = params.base ?? {};
  const applicationId = params.applicationId;
  if (!applicationId) return base;
  const appCtx = await buildFuneralTemplateContext(applicationId, params.productCode ? { productCode: params.productCode } : undefined);
  // Runtime params (from base) take precedence over identity-derived params
  const mergedParams = { ...appCtx.params, ...(base.params ?? {}) };
  return { ...base, ...appCtx, params: mergedParams };
}

export async function resolveFuneralPayloadTemplate(params: {
  environment: string;
  operation: string;
  applicationId: number;
  productCode?: string;
}): Promise<{ payload: unknown; template: string }> {
  const { environment, operation, applicationId, productCode } = params;
  const row = await QTemplates.getPayloadTemplate('NEDBANK_FUNERAL', environment, operation);
  const template = row?.template_json ?? '{}';

  let parsed: unknown;
  try {
    parsed = JSON.parse(template);
  } catch {
    parsed = {};
  }

  const ctx = await buildFuneralTemplateContext(applicationId, productCode ? { productCode } : undefined);
  let payload = resolveTemplateJson(parsed, ctx);

  // Merge dependent arrays into the OLifE structure (for quote/issue operations)
  if (ctx.dependentCoverages.length > 0) {
    payload = mergeDependentArraysIntoPayload(payload, {
      parties: ctx.dependentParties,
      coverages: ctx.dependentCoverages,
      relations: ctx.dependentRelations,
    });
  }

  return { payload, template };
}

