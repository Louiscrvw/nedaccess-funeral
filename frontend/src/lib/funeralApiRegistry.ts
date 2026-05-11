export type FuneralOperation =
  | 'getMaximumDependents'
  | 'getCoverAmountRanges'
  | 'getCoverAmountDetails'
  | 'getPolicySectionCount'
  | 'getDependentList'
  | 'generateQuote'
  | 'issuePolicy'
  | 'getRejectionReasons'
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

export const FUNERAL_ENDPOINTS: FuneralEndpointDef[] = [
  { operation: 'getMaximumDependents', label: 'Maximum Dependents', method: 'GET', fields: ['productId', 'isMMCovered'] },
  { operation: 'getCoverAmountRanges', label: 'Cover Amount Ranges', method: 'POST', fields: ['productId'], jsonField: 'payload', templateBacked: true },
  { operation: 'getCoverAmountDetails', label: 'Cover Amount Details', method: 'POST', fields: ['productId'], jsonField: 'idNumbers', templateBacked: true },
  { operation: 'getPolicySectionCount', label: 'Policy Section Count', method: 'POST', fields: ['productCategoryId', 'clientId'], templateBacked: true },
  { operation: 'getDependentList', label: 'Dependent List', method: 'POST', jsonField: 'payload', templateBacked: true },
  { operation: 'generateQuote', label: 'Generate Quote', method: 'POST', fields: ['productCode'], jsonField: 'payload', templateBacked: true },
  { operation: 'issuePolicy', label: 'Issue Policy', method: 'POST', fields: ['productCode'], jsonField: 'payload', templateBacked: true },
  { operation: 'getRejectionReasons', label: 'Rejection Reasons', method: 'GET', fields: ['featureType'] },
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

