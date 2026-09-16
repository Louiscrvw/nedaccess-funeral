/**
 * Personal Loan DTI uses other_debt_obligations monthly scalars,
 * matching the PersonalLoan.json form (not a debt_obligations repeater).
 * Nedbank Namibia product limits: amount 5000–250000, term 12–60, min income 5000.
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
      'income.income_type': 'salary',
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
      'income.income_type': 'salary',
      'income.gross_monthly_salary': 10000,
      'other_debt_obligations.overdraft_monthly_payment': 2000,
      'other_debt_obligations.personal_loan_monthly_instalment': 1000,
      'other_debt_obligations.retail_credit_monthly_payment': 1000,
    }));
    expect(failures.find((f) => f.message === 'debt_to_income_ratio_exceeds_40_percent')).toBeUndefined();
  });

  it('does not fail DTI based on a debt_obligations repeater section', () => {
    const failures = validateBusinessRules('personal_loan', data({
      'income.income_type': 'salary',
      'income.gross_monthly_salary': 10000,
    }));
    const withRepeater = validateBusinessRules('personal_loan', {
      scalars: {
        'income.income_type': 'salary',
        'income.gross_monthly_salary': 10000,
      },
      sections: {
        debt_obligations: [{ installment: 9000 }],
      },
      documents: [],
    });
    expect(failures.find((f) => f.message === 'debt_to_income_ratio_exceeds_40_percent')).toBeUndefined();
    expect(withRepeater.find((f) => f.message === 'debt_to_income_ratio_exceeds_40_percent')).toBeUndefined();
  });
});

describe('validateBusinessRules — personal_loan Nedbank product limits', () => {
  it('rejects loan amounts outside N$5,000–N$250,000', () => {
    expect(validateBusinessRules('personal_loan', data({
      'loan_details.loan_amount': 4999,
    }))).toContainEqual({
      path: 'loan_details.loan_amount',
      message: 'loan_amount_must_be_between_5000_and_250000',
    });

    expect(validateBusinessRules('personal_loan', data({
      'loan_details.loan_amount': 250001,
    }))).toContainEqual({
      path: 'loan_details.loan_amount',
      message: 'loan_amount_must_be_between_5000_and_250000',
    });
  });

  it('accepts loan amounts at the Nedbank band edges', () => {
    for (const amount of [5000, 250000]) {
      const failures = validateBusinessRules('personal_loan', data({
        'loan_details.loan_amount': amount,
        'loan_details.loan_term_in_months': 12,
      }));
      expect(failures.find((f) => f.path === 'loan_details.loan_amount')).toBeUndefined();
    }
  });

  it('rejects loan terms outside 12–60 months', () => {
    expect(validateBusinessRules('personal_loan', data({
      'loan_details.loan_term_in_months': 6,
    }))).toContainEqual({
      path: 'loan_details.loan_term_in_months',
      message: 'loan_term_must_be_between_12_and_60_months',
    });

    expect(validateBusinessRules('personal_loan', data({
      'loan_details.loan_term_in_months': 72,
    }))).toContainEqual({
      path: 'loan_details.loan_term_in_months',
      message: 'loan_term_must_be_between_12_and_60_months',
    });
  });

  it('accepts loan terms at 12 and 60 months', () => {
    for (const term of [12, 60]) {
      const failures = validateBusinessRules('personal_loan', data({
        'loan_details.loan_amount': 10000,
        'loan_details.loan_term_in_months': term,
      }));
      expect(failures.find((f) => f.path === 'loan_details.loan_term_in_months')).toBeUndefined();
    }
  });

  it('rejects commission income below the N$5,000 minimum', () => {
    expect(validateBusinessRules('personal_loan', data({
      'income.income_type': 'commission',
      'income.commission_six_months_average': 4000,
      'income.net_salary': 4000,
    }))).toContainEqual({
      path: 'income.commission_six_months_average',
      message: 'minimum_monthly_income_5000_required',
    });
  });

  it('accepts commission income at the N$5,000 minimum', () => {
    const failures = validateBusinessRules('personal_loan', data({
      'income.income_type': 'commission',
      'income.commission_six_months_average': 5000,
      'income.net_salary': 5000,
      'loan_details.loan_amount': 10000,
      'loan_details.loan_term_in_months': 24,
    }));
    expect(failures.find((f) => f.message === 'minimum_monthly_income_5000_required')).toBeUndefined();
  });

  it('no longer rejects loans solely for exceeding 6x annual income', () => {
    const failures = validateBusinessRules('personal_loan', data({
      'income.income_type': 'salary',
      'income.gross_monthly_salary': 5000,
      'income.net_salary': 5000,
      'loan_details.loan_amount': 250000,
      'loan_details.loan_term_in_months': 60,
    }));
    expect(failures.find((f) => f.message === 'loan_amount_exceeds_maximum_based_on_income')).toBeUndefined();
  });
});
