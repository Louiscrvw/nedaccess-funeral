/**
 * Admin / documentation registry for Nedbank Funeral operations.
 * Endpoint paths and credentials live in api_configurations — never hardcode URLs here.
 *
 * Plan 1 reference/eligibility triggers (useFuneralApi → FuneralApi → /funeral/*):
 * see FUNERAL_API_TRIGGER_NOTES below. Quote/Issue (Plan 2/3) listed for later agents.
 */

export type FuneralOperation =
  | 'getMaximumDependents'
  | 'getCoverAmountRanges'
  | 'getCoverAmountDetails'
  | 'getPolicySectionCount'
  | 'getDependentList'
  | 'generateQuote'
  | 'issuePolicy'
  | 'getBanks'
  | 'getEducationContent'
  | 'trackConsent'
  | 'getClientDetails';

export type FuneralHttpMethod = 'GET' | 'POST' | 'PUT';

export type FuneralEndpointDef = {
  operation: FuneralOperation;
  label: string;
  method: FuneralHttpMethod;
  fields?: string[];
  jsonField?: string;
  /** True when payload is expected to come from admin-defined template (placeholders). */
  templateBacked?: boolean;
};

/**
 * Operation → when useFuneralApi (or Fixed wrappers) should fire.
 * Products: funeral_cover_tcs + funeral_fixed only (legacy funeral_cover excluded).
 * Source timing: FUNERAL_API_TIMING_ANSWERS.md; deviations noted inline.
 */
export const FUNERAL_API_TRIGGER_NOTES: Record<FuneralOperation, string> = {
  getEducationContent:
    'Form open (TCS). Fixed: after package_selection.package_type so EPC is known. Type=quote.',
  getPolicySectionCount:
    'Stakeholder: on create/draft open. Intentional deviation: Fixed uses fixedSectionCheck (same Nedbank call, sectionId→eligibility). TCS/BYO skips — no fixed sections; uses CoverAmountDetails via consumerCoverCheck.',
  getCoverAmountDetails:
    'Stakeholder: when onboarded client ID available. Form path: consumerCoverCheck after cover_plan (skip dependants_only). Dependant IDs: consumerCoverCheckById on Add / member cover validate.',
  getCoverAmountRanges:
    'Stakeholder: dependant section + category selected. Prefetch in fetchDependantRelationTypes (category+DOB→age). FamilyPackage ranges with MaximumDependents after cover_plan + main cover. Authoritative re-check in validateDependantRow on Add.',
  getMaximumDependents:
    'With cover_plan / package_type (isMMCovered). Replaces schema maxItems:29. On API failure: Nedbank defaults 29 (MM covered) / 14 (deps-only).',
  getDependentList:
    'When category+DOB+gender filled (relation types). Again on Add in validateDependantRow (age/count rules).',
  getBanks: 'Out of scope Plan 1 — skip; payment uses DB dropdown_values.',
  generateQuote: 'Plan 2 — consent/quote gate.',
  trackConsent: 'Plan 2 — with quote / signature flow.',
  issuePolicy: 'Plan 3 — submit / issue.',
  getClientDetails: 'Admin / CIS-adjacent; Fixed CIS check is separate /funeral/cis-check.',
};

export const FUNERAL_ENDPOINTS: FuneralEndpointDef[] = [
  { operation: 'getMaximumDependents', label: 'Maximum Dependents', method: 'GET', fields: ['productId', 'isMMCovered'] },
  { operation: 'getCoverAmountRanges', label: 'Cover Amount Ranges', method: 'POST', fields: ['productId'], jsonField: 'payload', templateBacked: true },
  { operation: 'getCoverAmountDetails', label: 'Cover Amount Details', method: 'POST', fields: ['productId'], jsonField: 'idNumbers', templateBacked: true },
  { operation: 'getPolicySectionCount', label: 'Policy Section Count', method: 'POST', fields: ['clientId'], templateBacked: true },
  { operation: 'getDependentList', label: 'Dependent List', method: 'POST', jsonField: 'payload', templateBacked: true },
  { operation: 'generateQuote', label: 'Generate Quote', method: 'POST', fields: ['productCode'], jsonField: 'payload', templateBacked: true },
  { operation: 'issuePolicy', label: 'Issue Policy', method: 'POST', fields: ['productCode'], jsonField: 'payload', templateBacked: true },
  { operation: 'getBanks', label: 'Get Banks', method: 'GET' },
  { operation: 'getEducationContent', label: 'Education Content', method: 'GET', fields: ['productId', 'type'] },
  { operation: 'trackConsent', label: 'Track Consent', method: 'PUT', fields: ['productId', 'type'], jsonField: 'payload', templateBacked: true },
  { operation: 'getClientDetails', label: 'Client Details', method: 'POST', fields: ['idNumber'], templateBacked: true },
];

export function getFuneralEndpoint(operation: FuneralOperation): FuneralEndpointDef {
  const ep = FUNERAL_ENDPOINTS.find((e) => e.operation === operation);
  if (!ep) throw new Error(`Unknown funeral operation: ${operation}`);
  return ep;
}
