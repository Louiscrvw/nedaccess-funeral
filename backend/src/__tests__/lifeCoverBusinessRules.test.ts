import { describe, it, expect } from 'vitest';
import { validateBusinessRules } from '../services/businessRules';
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
    'death_cover.death_cover_amount': 100000,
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

  it('caps Funeral Family at one spouse and four children', () => {
    const members = [
      { relationship: 'spouse', date_of_birth: '1992-01-01' },
      { relationship: 'spouse', date_of_birth: '1993-01-01' },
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
            { relationship: 'spouse', date_of_birth: '1991-03-01' },
            { relationship: 'child', date_of_birth: '2018-04-01' },
          ],
        },
      ),
    );
    expect(failures).toEqual([]);
  });
});
