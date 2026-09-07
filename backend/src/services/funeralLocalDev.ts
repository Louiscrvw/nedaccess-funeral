import { env } from '../config/env';
import { logger } from '../utils/logger';

export const LOCAL_FUNERAL_AGENT_CODE = 'LOCAL-AGENT-001';

export function isFuneralApiLive(baseUrl = ''): boolean {
  return env.NEDBANK_API_ENABLED && /^https?:\/\//i.test(baseUrl);
}

export function getFuneralLocalMock(operation: string): unknown {
  logger.info('[FuneralService] Returning local dev mock', { operation });

  switch (operation) {
    case 'getConsumerCoverAmountDetails':
      return {
        resultSet: { resultCode: 'R00', resultDescription: 'Local dev mock' },
        data: [{
          allowedcoveramountdetails: {
            existingcoveramount: 0,
            allowedcoveramount: 100000,
            maxallowedcoveramount: 100000,
            minallowedcoveramount: 5000,
          },
        }],
      };
    case 'getPolicySectionCount':
      return {
        resultSet: { resultCode: 'R00', resultDescription: 'Local dev mock' },
        data: [{
          policyType: [
            { sectionId: 'FNDFUN', existingCount: 0, maximumCount: 1 },
            { sectionId: 'FUNFAMPL', existingCount: 0, maximumCount: 1 },
          ],
        }],
      };
    case 'getClientDetails':
      return {
        resultSet: { resultCode: 'R00', resultDescription: 'Local dev mock' },
        data: { cisNumber: 'LOCAL-CIS-001' },
      };
    case 'getEducationContent':
      return {
        resultSet: { resultCode: 'R00', resultDescription: 'Local dev mock' },
        data: {
          educationType: 'quote',
          content: '<p>Local development placeholder for funeral education content.</p>',
        },
      };
    case 'getMaximumDependents':
      return { maximumDependents: 6, data: 6 };
    case 'getCoverAmountRanges':
      return {
        coverAmountRanges: [
          { dependentType: 'FamilyPackage', minCoverAmount: 1000, maxCoverAmount: 50000 },
        ],
        data: [
          { dependentType: 'FamilyPackage', minCoverAmount: 1000, maxCoverAmount: 50000 },
        ],
      };
    case 'getCoverAmountDetails':
      return {
        resultSet: { resultCode: 'R00', resultDescription: 'Local dev mock' },
        data: [],
      };
    case 'getDependentList':
      return { resultSet: { resultCode: 'R00', resultDescription: 'Local dev mock' }, data: [] };
    case 'getBanks':
      return {
        resultSet: { resultCode: 'R00', resultDescription: 'Local dev mock' },
        data: [{ bankCode: 'NED', bankName: 'Nedbank Namibia' }],
      };
    case 'trackConsent':
      return { resultSet: { resultCode: 'R00', resultDescription: 'Local dev mock' } };
    case 'generateQuote':
    case 'generateQuoteProgrammatic':
      return {
        resultSet: { resultCode: 'R00', resultDescription: 'Local dev mock quote' },
        oLife: [{
          holding: [{
            policy: [{
              paymentAmt: 250,
              minPremiumInitialAmt: 250,
              applicationInfo: { trackingID: `LOCAL-${Date.now()}` },
              life: { coverage: [] },
            }],
            integrator: [{ integratorAmt: 0, integratorPct: 0 }],
          }],
          policyProduct: [{ feeAmt: 0, feeType: { value: 'NONE' } }],
        }],
      };
    case 'checkBrokerAccreditation':
      return { resultSet: { resultCode: 'R00', resultDescription: 'Local dev mock' } };
    default:
      return {
        resultSet: { resultCode: 'R00', resultDescription: 'Local dev mock' },
        data: null,
      };
  }
}
