import { describe, it, expect } from 'vitest';
import { validateBusinessRules } from '../services/businessRules';
import { validateCoverOverMax, LIFE_COVER } from '../services/lifeCoverRules';
import type { CollectedData } from '../services/validation';

function data(
  scalars: Record<string, unknown>,
  sections: Record<string, unknown> = {},
): CollectedData {
  return { scalars, sections, documents: [] };
}

const adultDob = '1990-06-15';

function baseDeath(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    'life_assured.date_of_birth': adultDob,
    'life_assured.gender': 'M',
    'life_assured.occupation': 'professional',
    'death_cover.death_cover_amount': 100000,
    'rating_inputs.smoker_status': 'no',
    'rating_inputs.education': 'secondary',
    'rating_inputs.income': '10001_20000',
    'consultant.commission_percent': 100,
    ...overrides,
  };
}

describe('validateBusinessRules — life_cover', () => {
  it('passes a Death-only policy at the N$100,000 threshold (no UW)', () => {
    const failures = validateBusinessRules('life_cover', data(baseDeath()));
    expect(failures).toEqual([]);
  });

  it('fails when life assured is older than 64', () => {
    const failures = validateBusinessRules(
      'life_cover',
      data(baseDeath({ 'life_assured.date_of_birth': '1950-01-01' })),
    );
    expect(failures).toEqual(
      expect.arrayContaining([
        { path: 'life_assured.date_of_birth', message: 'life_assured_must_be_18_to_64' },
      ]),
    );
  });

  it('blocks the lowest income band (under_6000 / legacy 0_5999)', () => {
    for (const income of ['under_6000', '0_5999']) {
      const failures = validateBusinessRules(
        'life_cover',
        data(baseDeath({ 'rating_inputs.income': income })),
      );
      expect(failures).toEqual(
        expect.arrayContaining([
          { path: 'rating_inputs.income', message: 'income_band_below_minimum' },
        ]),
      );
    }
  });

  it('requires smoker status', () => {
    const scalars = baseDeath();
    delete scalars['rating_inputs.smoker_status'];
    const failures = validateBusinessRules('life_cover', data(scalars));
    expect(failures).toEqual(
      expect.arrayContaining([
        { path: 'rating_inputs.smoker_status', message: 'smoker_status_required' },
      ]),
    );
  });

  it('accepts BaNCS smoker status values without last_smoked', () => {
    for (const status of ['never', 'currently', 'not_in_6_months', 'not_in_18_months', 'more_than_18_months']) {
      const failures = validateBusinessRules(
        'life_cover',
        data(baseDeath({ 'rating_inputs.smoker_status': status })),
      );
      expect(failures.find((f) => f.path === 'rating_inputs.smoker_status')).toBeUndefined();
      expect(failures.find((f) => f.path === 'rating_inputs.last_smoked')).toBeUndefined();
    }
  });

  it('rejects staff discount', () => {
    const failures = validateBusinessRules(
      'life_cover',
      data(baseDeath({ 'discounts.staff_application': true })),
    );
    expect(failures).toEqual(
      expect.arrayContaining([
        { path: 'discounts.staff_application', message: 'staff_discount_not_allowed' },
      ]),
    );
  });

  it('allows funeral cover at N$10,000', () => {
    const failures = validateBusinessRules(
      'life_cover',
      data(
        baseDeath({
          'death_cover.add_funeral_rider': true,
          'death_cover.funeral_rider_cover_amount': LIFE_COVER.FUNERAL_MIN,
        }),
      ),
    );
    expect(failures.filter((f) => f.message === 'funeral_cover_amount_out_of_range')).toEqual([]);
  });

  it('rejects funeral cover below N$10,000', () => {
    const failures = validateBusinessRules(
      'life_cover',
      data(
        baseDeath({
          'death_cover.add_funeral_rider': true,
          'death_cover.funeral_rider_cover_amount': 5000,
        }),
      ),
    );
    expect(failures).toEqual(
      expect.arrayContaining([
        { path: 'death_cover.funeral_rider_cover_amount', message: 'funeral_cover_amount_out_of_range' },
      ]),
    );
  });

  it('fails Accidental Death cover below N$100,000', () => {
    const failures = validateBusinessRules(
      'life_cover',
      data(
        baseDeath({
          'death_cover.death_cover_amount': 200000,
          'death_cover.add_accidental_death': true,
          'death_cover.accidental_death_cover_amount': 50000,
        }),
      ),
    );
    expect(failures).toEqual(
      expect.arrayContaining([
        {
          path: 'death_cover.accidental_death_cover_amount',
          message: 'accidental_death_below_minimum',
        },
      ]),
    );
  });

  it('fails Accidental Death cover above the Death parent', () => {
    const failures = validateBusinessRules(
      'life_cover',
      data(
        baseDeath({
          'death_cover.add_accidental_death': true,
          'death_cover.accidental_death_cover_amount': 150000,
        }),
      ),
    );
    expect(failures).toEqual(
      expect.arrayContaining([
        {
          path: 'death_cover.accidental_death_cover_amount',
          message: 'accidental_death_exceeds_parent_cover',
        },
      ]),
    );
  });

  it('fails Grocery above the lower of N$5,000 and 10% of Death cover', () => {
    const failures = validateBusinessRules(
      'life_cover',
      data(
        baseDeath({
          'death_cover.death_cover_amount': 100000,
          'death_cover.add_grocery': true,
          'death_cover.grocery_cover_amount': 15000,
        }),
      ),
    );
    expect(failures).toEqual(
      expect.arrayContaining([
        { path: 'death_cover.grocery_cover_amount', message: 'grocery_cover_exceeds_cap' },
      ]),
    );
  });

  it('requires underwriting answers when Death cover is above N$100,000', () => {
    const failures = validateBusinessRules(
      'life_cover',
      data(baseDeath({ 'death_cover.death_cover_amount': 250000 })),
    );
    expect(failures.some((f) => f.message === 'underwriting_required_above_threshold')).toBe(true);
  });

  it('caps Funeral Family at one spouse, five children and four parents', () => {
    const members = [
      { relationship: 'spouse', date_of_birth: '1992-01-01', gender: 'F' },
      { relationship: 'spouse', date_of_birth: '1993-01-01', gender: 'F' },
      { relationship: 'child', date_of_birth: '2015-01-01' },
    ];
    const failures = validateBusinessRules(
      'life_cover',
      data(
        baseDeath({
          'death_cover.add_funeral_family': true,
          'funeral_family_cover.cover_amount': 10000,
        }),
        { funeral_family_members: members },
      ),
    );
    expect(failures).toEqual(
      expect.arrayContaining([
        { path: 'funeral_family_members', message: 'funeral_family_max_one_spouse' },
      ]),
    );
  });

  it('accepts five children and parents within age bands', () => {
    const members = [
      { relationship: 'spouse', date_of_birth: '1991-03-01', gender: 'F' },
      { relationship: 'child', date_of_birth: '2018-04-01' },
      { relationship: 'child', date_of_birth: '2017-04-01' },
      { relationship: 'child', date_of_birth: '2016-04-01' },
      { relationship: 'child', date_of_birth: '2015-04-01' },
      { relationship: 'child', date_of_birth: '2014-04-01' },
      { relationship: 'parent', date_of_birth: '1960-04-01', gender: 'F' },
      { relationship: 'parent', date_of_birth: '1958-04-01', gender: 'M' },
    ];
    const failures = validateBusinessRules(
      'life_cover',
      data(
        baseDeath({
          'death_cover.add_funeral_rider': true,
          'death_cover.funeral_rider_cover_amount': 20000,
          'death_cover.add_funeral_family': true,
          'funeral_family_cover.cover_amount': 20000,
        }),
        { funeral_family_members: members },
      ),
    );
    expect(failures).toEqual([]);
  });

  it('accepts parents up to age 84 and rejects age 85', () => {
    const ok = validateBusinessRules(
      'life_cover',
      data(
        baseDeath({
          'death_cover.add_funeral_rider': true,
          'death_cover.funeral_rider_cover_amount': 20000,
          'death_cover.add_funeral_family': true,
          'funeral_family_cover.cover_amount': 20000,
        }),
        {
          funeral_family_members: [
            { relationship: 'parent', date_of_birth: '1942-01-01', gender: 'F' },
          ],
        },
      ),
    );
    // 1942 → age depends on today (2026) ≈ 84
    expect(ok.filter((f) => f.message === 'funeral_family_parent_must_be_18_to_84')).toEqual([]);

    const tooOld = validateBusinessRules(
      'life_cover',
      data(
        baseDeath({
          'death_cover.add_funeral_rider': true,
          'death_cover.funeral_rider_cover_amount': 20000,
          'death_cover.add_funeral_family': true,
          'funeral_family_cover.cover_amount': 20000,
        }),
        {
          funeral_family_members: [
            { relationship: 'parent', date_of_birth: '1940-01-01', gender: 'F' },
          ],
        },
      ),
    );
    expect(tooOld).toEqual(
      expect.arrayContaining([
        {
          path: 'funeral_family_members.0.date_of_birth',
          message: 'funeral_family_parent_must_be_18_to_84',
        },
      ]),
    );
  });

  it('requires Death beneficiary percentages to sum to 100', () => {
    const failures = validateBusinessRules(
      'life_cover',
      data(baseDeath(), {
        death_beneficiaries: [
          { percentage_of_proceeds: 40 },
          { percentage_of_proceeds: 40 },
        ],
      }),
    );
    expect(failures).toEqual(
      expect.arrayContaining([
        { path: 'death_beneficiaries', message: 'beneficiary_percentages_must_sum_to_100' },
      ]),
    );
  });

  it('accepts Funeral rider plus Family with valid ages and cover', () => {
    const failures = validateBusinessRules(
      'life_cover',
      data(
        baseDeath({
          'death_cover.add_funeral_rider': true,
          'death_cover.funeral_rider_cover_amount': 20000,
          'death_cover.add_funeral_family': true,
          'funeral_family_cover.cover_amount': 20000,
        }),
        {
          funeral_family_members: [
            { relationship: 'spouse', date_of_birth: '1991-03-01', gender: 'F' },
            { relationship: 'child', date_of_birth: '2018-04-01' },
          ],
        },
      ),
    );
    expect(failures).toEqual([]);
  });

  it('allows cession without an institution (institution is optional)', () => {
    const failures = validateBusinessRules(
      'life_cover',
      data(
        baseDeath({
          'cession.cession_applicable': true,
          'cession.cession_institution': '',
          'cession.cession_reference': 'REF-123',
        }),
      ),
    );
    expect(failures.filter((f) => f.message === 'cession_institution_required')).toEqual([]);
    expect(failures.filter((f) => f.path.startsWith('cession.'))).toEqual([]);
  });

  it('allows beneficiaries when cession details are captured', () => {
    const failures = validateBusinessRules(
      'life_cover',
      data(
        baseDeath({
          'cession.cession_applicable': true,
          'cession.cession_institution': 'nedbank_namibia_limited',
          'cession.cession_reference': 'LOAN-991',
        }),
        {
          death_beneficiaries: [
            { full_name: 'Alice', percentage_of_proceeds: 60 },
            { full_name: 'Bob', percentage_of_proceeds: 40 },
          ],
        },
      ),
    );
    expect(failures).toEqual([]);
  });

  it('blocks life cover over max across policies', () => {
    const failures = validateCoverOverMax({
      proposedLifeCover: 2_000_000,
      proposedFuneralCover: 0,
      existingLifeCover: 1_500_000,
    });
    expect(failures).toEqual(
      expect.arrayContaining([
        { path: 'death_cover.death_cover_amount', message: 'life_cover_exceeds_max_across_policies' },
      ]),
    );
  });

  it('blocks funeral cover over max across products', () => {
    const failures = validateCoverOverMax({
      proposedLifeCover: 100000,
      proposedFuneralCover: 50000,
      existingFuneralCover: 60000,
    });
    expect(failures).toEqual(
      expect.arrayContaining([
        { path: 'funeral_main.cover_amount', message: 'funeral_cover_exceeds_max_across_products' },
      ]),
    );
  });

  it('allows funeral totals when Fixed cover is excluded from existingFuneralCover', () => {
    // Fixed R30k must not be passed in existingFuneralCover (caller / query excludes it).
    const failures = validateCoverOverMax({
      proposedLifeCover: 100000,
      proposedFuneralCover: 40000,
      existingFuneralCover: 50000, // BYO + Life rider only
    });
    expect(failures).toEqual([]);
  });
});
