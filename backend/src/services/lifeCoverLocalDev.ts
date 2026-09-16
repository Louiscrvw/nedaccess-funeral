import { env } from '../config/env';
import { logger } from '../utils/logger';
import type { LifeCoverSelections } from './lifeCoverRules';
import { mockLifePremiumBreakdown } from './lifeCoverRules';

export function isLifeApiLive(baseUrl = ''): boolean {
  return env.NEDBANK_API_ENABLED && /^https?:\/\//i.test(baseUrl);
}

export function getLifeLocalMock(
  operation: string,
  sel?: LifeCoverSelections,
): unknown {
  logger.info('[LifeCoverService] Returning local dev mock', { operation });

  if (operation === 'generateQuote' || operation === 'generateQuoteProgrammatic') {
    const breakdown = sel
      ? mockLifePremiumBreakdown(sel)
      : {
          lines: [],
          grossPremium: 0,
          discountAmount: 0,
          discountPercentage: 0,
          adminFee: 0,
          netPremium: 0,
          commissionPercent: 0,
          commissionPayable: false,
        };
    const trackingId = `LIFE-LOCAL-${Date.now()}`;
    return {
      resultSet: { resultCode: 'R00', resultDescription: 'Local MyCover Life mock quote' },
      trackingId,
      netPremium: breakdown.netPremium,
      grossPremium: breakdown.grossPremium,
      discountAmount: breakdown.discountAmount,
      discountPercentage: breakdown.discountPercentage,
      adminFee: breakdown.adminFee,
      commissionPercent: breakdown.commissionPercent,
      commissionPayable: breakdown.commissionPayable,
      coverages: breakdown.lines.map((l) => ({
        id: l.id,
        label: l.label,
        currentAmt: l.cover,
        modalPremAmt: l.premium,
      })),
    };
  }

  if (operation === 'issuePolicy' || operation === 'issuePolicyProgrammatic') {
    return {
      resultSet: { resultCode: 'R00', resultDescription: 'Local MyCover Life mock issue' },
      policyNumber: `MCL-LOCAL-${Date.now()}`,
      status: 'ISSUED',
      issuedAt: new Date().toISOString(),
    };
  }

  return {
    resultSet: { resultCode: 'R00', resultDescription: 'Local MyCover Life mock' },
    data: null,
  };
}
