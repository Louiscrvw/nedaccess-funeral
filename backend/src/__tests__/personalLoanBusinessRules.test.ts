/**
 * Personal Loan DTI uses other_debt_obligations monthly scalars,
 * matching the PersonalLoan.json form (not a debt_obligations repeater).
 */

import { describe, it, expect } from 'vitest';
import { validateBusinessRules } from '../services/businessRules';
import type { CollectedData } from '../services/validation';

function data(scalars: Record<string, unknown>): CollectedData {
  return { scalars, sections: {}, documents: [] };
}

describe('validateBusinessRules — personal_loan DTI', () => {
  it('fails DTI when other-debt monthly payments exceed 40% of gross income', () => {
    const failures = validateBusinessRules('personal_loan', data({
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
    const failures = validateBusinessRules('personal_loan', data({
      'income.gross_monthly_salary': 10000,
      'other_debt_obligations.overdraft_monthly_payment': 2000,
      'other_debt_obligations.personal_loan_monthly_instalment': 1000,
      'other_debt_obligations.retail_credit_monthly_payment': 1000,
    }));
    expect(failures.find((f) => f.message === 'debt_to_income_ratio_exceeds_40_percent')).toBeUndefined();
  });

  it('does not fail DTI based on a debt_obligations repeater section', () => {
    const failures = validateBusinessRules('personal_loan', data({
      'income.gross_monthly_salary': 10000,
    }));
    const withRepeater = validateBusinessRules('personal_loan', {
      scalars: { 'income.gross_monthly_salary': 10000 },
      sections: {
        debt_obligations: [{ installment: 9000 }],
      },
      documents: [],
    });
    expect(failures.find((f) => f.message === 'debt_to_income_ratio_exceeds_40_percent')).toBeUndefined();
    expect(withRepeater.find((f) => f.message === 'debt_to_income_ratio_exceeds_40_percent')).toBeUndefined();
  });
});
