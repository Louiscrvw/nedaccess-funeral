/**
 * Overdraft product business rules.
 *
 * Gross income < N$5,000 fails; DTI is summed from other_debt_obligations
 * monthly scalars (not the unused debt_obligations repeater); requested
 * limit may not exceed 2× monthly gross; INCREASE must exceed current_limit.
 */

import { describe, it, expect } from 'vitest';
import { validateBusinessRules } from '../services/businessRules';
import type { CollectedData } from '../services/validation';

function data(scalars: Record<string, unknown>): CollectedData {
  return { scalars, sections: {}, documents: [] };
}

describe('validateBusinessRules — overdraft', () => {
  it('fails when gross monthly income is below N$5,000', () => {
    const failures = validateBusinessRules('overdraft', data({
      'income.gross_monthly_salary': 4999,
    }));
    expect(failures).toEqual(
      expect.arrayContaining([
        { path: 'income.gross_monthly_salary', message: 'minimum_monthly_income_5000_required' },
      ])
    );
  });

  it('does not apply the min-income rule when gross income is 0 (draft)', () => {
    const failures = validateBusinessRules('overdraft', data({
      'income.gross_monthly_salary': 0,
    }));
    expect(failures.find((f) => f.message === 'minimum_monthly_income_5000_required')).toBeUndefined();
  });

  it('fails DTI when other-debt monthly payments exceed 40% of gross income', () => {
    const failures = validateBusinessRules('overdraft', data({
      'income.gross_monthly_salary': 10000,
      'other_debt_obligations.overdraft_monthly_payment': 2000,
      'other_debt_obligations.personal_loan_monthly_instalment': 1500,
      'other_debt_obligations.retail_credit_monthly_payment': 600,
    }));
    expect(failures).toEqual(
      expect.arrayContaining([
        { path: 'other_debt_obligations', message: 'debt_to_income_ratio_exceeds_40_percent' },
      ])
    );
  });

  it('passes DTI when other-debt monthly payments are at most 40% of gross income', () => {
    const failures = validateBusinessRules('overdraft', data({
      'income.gross_monthly_salary': 10000,
      'other_debt_obligations.overdraft_monthly_payment': 2000,
      'other_debt_obligations.personal_loan_monthly_instalment': 1000,
      'other_debt_obligations.retail_credit_monthly_payment': 1000,
      'facility_details.requested_limit': 10000,
      'facility_details.application_type': 'NEW',
    }));
    expect(failures.find((f) => f.message === 'debt_to_income_ratio_exceeds_40_percent')).toBeUndefined();
  });

  it('fails when requested_limit exceeds 2× monthly gross income', () => {
    const failures = validateBusinessRules('overdraft', data({
      'income.gross_monthly_salary': 10000,
      'facility_details.requested_limit': 20001,
      'facility_details.application_type': 'NEW',
    }));
    expect(failures).toEqual(
      expect.arrayContaining([
        { path: 'facility_details.requested_limit', message: 'requested_limit_exceeds_two_times_monthly_income' },
      ])
    );
  });

  it('allows requested_limit at exactly 2× monthly gross income', () => {
    const failures = validateBusinessRules('overdraft', data({
      'income.gross_monthly_salary': 10000,
      'facility_details.requested_limit': 20000,
      'facility_details.application_type': 'NEW',
    }));
    expect(failures.find((f) => f.message === 'requested_limit_exceeds_two_times_monthly_income')).toBeUndefined();
  });

  it('fails INCREASE when requested_limit is not greater than current_limit', () => {
    const failures = validateBusinessRules('overdraft', data({
      'income.gross_monthly_salary': 10000,
      'facility_details.application_type': 'INCREASE',
      'facility_details.current_limit': 15000,
      'facility_details.requested_limit': 15000,
    }));
    expect(failures).toEqual(
      expect.arrayContaining([
        { path: 'facility_details.requested_limit', message: 'requested_limit_must_exceed_current_limit' },
      ])
    );
  });

  it('passes INCREASE when requested_limit exceeds current_limit', () => {
    const failures = validateBusinessRules('overdraft', data({
      'income.gross_monthly_salary': 10000,
      'facility_details.application_type': 'INCREASE',
      'facility_details.current_limit': 10000,
      'facility_details.requested_limit': 15000,
    }));
    expect(failures.find((f) => f.message === 'requested_limit_must_exceed_current_limit')).toBeUndefined();
  });

  it('does not require current_limit for NEW applications', () => {
    const failures = validateBusinessRules('overdraft', data({
      'income.gross_monthly_salary': 10000,
      'facility_details.application_type': 'NEW',
      'facility_details.requested_limit': 15000,
    }));
    expect(failures.find((f) => f.message === 'requested_limit_must_exceed_current_limit')).toBeUndefined();
  });
});
