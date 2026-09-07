import { describe, it, expect } from 'vitest';
import { mockLifePremiumBreakdown, extractLifeCoverSelections, LIFE_COVER } from '../services/lifeCoverRules';
import { getLifeLocalMock } from '../services/lifeCoverLocalDev';
import type { CollectedData } from '../services/validation';

function collected(scalars: Record<string, unknown>): CollectedData {
  return { scalars, sections: {}, documents: [] };
}

describe('MyCover Life mock quote', () => {
  it('applies Nedbank 5% and staff 7.5% discounts on Death cover', () => {
    const data = collected({
      'death_cover.death_cover_amount': 200000,
      'rating_inputs.smoker_status': false,
      'discounts.staff_application': true,
      'discounts.staff_number': 'S123',
      'payment.bank': 'Nedbank',
    });
    const sel = extractLifeCoverSelections(data);
    const quote = mockLifePremiumBreakdown(sel);
    expect(quote.grossPremium).toBeGreaterThan(0);
    expect(quote.discountPercentage).toBeCloseTo(
      (LIFE_COVER.STAFF_DISCOUNT + LIFE_COVER.NEDBANK_DISCOUNT) * 100,
      5,
    );
    expect(quote.netPremium).toBeCloseTo(quote.grossPremium - quote.discountAmount, 2);
  });

  it('returns an R00 generateQuote mock with tracking id', () => {
    const data = collected({ 'death_cover.death_cover_amount': 100000 });
    const mock = getLifeLocalMock('generateQuoteProgrammatic', extractLifeCoverSelections(data)) as any;
    expect(mock.resultSet.resultCode).toBe('R00');
    expect(mock.trackingId).toMatch(/^LIFE-LOCAL-/);
    expect(mock.netPremium).toBeGreaterThan(0);
  });

  it('returns an issued mock policy number', () => {
    const mock = getLifeLocalMock('issuePolicyProgrammatic') as any;
    expect(mock.resultSet.resultCode).toBe('R00');
    expect(mock.policyNumber).toMatch(/^MCL-LOCAL-/);
    expect(mock.status).toBe('ISSUED');
  });
});
