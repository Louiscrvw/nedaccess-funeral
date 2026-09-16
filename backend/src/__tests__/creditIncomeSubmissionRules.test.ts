import { describe, expect, it } from 'vitest';
import { validateBusinessRules } from '../services/businessRules';
import { evaluateWhen } from '../services/visibility';
import type { CollectedData } from '../services/validation';
import personalLoanForm from '../PersonalLoan.json';
import overdraftForm from '../Overdraft.json';

function data(scalars: Record<string, unknown>): CollectedData {
  return { scalars, sections: {}, documents: [] };
}

const products = ['personal_loan', 'overdraft'] as const;

describe.each(products)('%s income submit validation', (productKey) => {
  it('blocks salary income when gross and net salary are zero', () => {
    const failures = validateBusinessRules(productKey, data({
      'income.income_type': 'salary',
      'income.gross_monthly_salary': 0,
      'income.net_salary': 0,
    }));

    expect(failures).toEqual(expect.arrayContaining([
      {
        path: 'income.gross_monthly_salary',
        message: 'at_least_one_income_amount_must_be_greater_than_zero',
      },
      {
        path: 'income.gross_monthly_salary',
        message: 'gross_monthly_salary_must_be_greater_than_zero',
      },
      {
        path: 'income.net_salary',
        message: 'net_salary_must_be_greater_than_zero_after_deductions',
      },
    ]));
  });

  it('blocks when every income amount field is still at the default 0', () => {
    const failures = validateBusinessRules(productKey, data({
      'income.income_type': 'salary',
      'income.gross_monthly_salary': 0,
      'income.permanent_allowances': 0,
      'income.commission_six_months_average': 0,
      'income.rental_income': 0,
      'income.other_income': 0,
      'income.net_salary': 0,
    }));

    expect(failures).toContainEqual({
      path: 'income.gross_monthly_salary',
      message: 'at_least_one_income_amount_must_be_greater_than_zero',
    });
  });

  it('blocks commission income when the six-month average is zero', () => {
    const failures = validateBusinessRules(productKey, data({
      'income.income_type': 'commission',
      'income.gross_monthly_salary': 0,
      'income.commission_six_months_average': 0,
      'income.net_salary': 0,
    }));

    expect(failures).toEqual(expect.arrayContaining([
      {
        path: 'income.commission_six_months_average',
        message: 'commission_six_month_average_must_be_greater_than_zero',
      },
    ]));
  });

  it('blocks deductions that reduce calculated net salary to zero or below', () => {
    const failures = validateBusinessRules(productKey, data({
      'income.income_type': 'salary',
      'employment.employment_type': 'Fixed Term',
      'income.gross_monthly_salary': 10000,
      'income.net_salary': 1,
      'payslip.taxation': 10001,
    }));

    expect(failures).toContainEqual({
      path: 'income.net_salary',
      message: 'net_salary_must_be_greater_than_zero_after_deductions',
    });
  });

  it('blocks when all payslip deductions are zero', () => {
    const failures = validateBusinessRules(productKey, data({
      'income.income_type': 'salary',
      'employment.employment_type': 'Permanent Employee',
      'income.gross_monthly_salary': 10000,
      'income.net_salary': 10000,
      'payslip.taxation': 0,
      'payslip.pension_provident': 0,
    }));

    expect(failures).toContainEqual({
      path: 'payslip.taxation',
      message: 'payslip_deductions_must_not_all_be_zero',
    });
  });

  it('accepts when at least one payslip deduction is greater than zero', () => {
    const failures = validateBusinessRules(productKey, data({
      'income.income_type': 'salary',
      'employment.employment_type': 'Permanent Employee',
      'income.gross_monthly_salary': 10000,
      'income.net_salary': 8500,
      'payslip.taxation': 0,
      'payslip.medical_aid': 1500,
    }));

    expect(failures).not.toContainEqual({
      path: 'payslip.taxation',
      message: 'payslip_deductions_must_not_all_be_zero',
    });
  });

  it('allows all payslip deductions at zero when payslip section is hidden', () => {
    const failures = validateBusinessRules(productKey, data({
      'income.income_type': 'commission',
      'employment.employment_type': 'Self-Employed',
      'income.gross_monthly_salary': 0,
      'income.commission_six_months_average': 12000,
      'income.net_salary': 12000,
      'payslip.taxation': 0,
    }));

    expect(failures).not.toContainEqual({
      path: 'payslip.taxation',
      message: 'payslip_deductions_must_not_all_be_zero',
    });
  });

  it('accepts commission income without positive gross salary', () => {
    const failures = validateBusinessRules(productKey, data({
      'income.income_type': 'commission',
      'income.gross_monthly_salary': 0,
      'income.commission_six_months_average': 12000,
      'income.net_salary': 12000,
    }));

    expect(failures.filter((failure) =>
      failure.message.includes('greater_than_zero')
    )).toEqual([]);
  });

  it('rejects monthly income below N$5,000 for salary and commission', () => {
    expect(validateBusinessRules(productKey, data({
      'income.income_type': 'salary',
      'income.gross_monthly_salary': 4999,
      'income.net_salary': 4999,
      'payslip.taxation': 1,
    }))).toContainEqual({
      path: 'income.gross_monthly_salary',
      message: 'minimum_monthly_income_5000_required',
    });

    expect(validateBusinessRules(productKey, data({
      'income.income_type': 'commission',
      'income.commission_six_months_average': 4999,
      'income.net_salary': 4999,
    }))).toContainEqual({
      path: 'income.commission_six_months_average',
      message: 'minimum_monthly_income_5000_required',
    });
  });
});

describe.each([
  ['Personal Loan', personalLoanForm],
  ['Overdraft', overdraftForm],
] as const)('%s payslip conditions', (_name, form) => {
  const payslipSection = form.sections.find((section) => section.key === 'payslip');
  const payslipDocument = form.documents.find((document) => document.key === 'payslip');
  const incomeSection = form.sections.find((section) => section.key === 'income');
  const grossField = incomeSection?.fields.find((field) => field.key === 'gross_monthly_salary');
  const commissionField = incomeSection?.fields.find((field) => field.key === 'commission_six_months_average');
  const taxationField = payslipSection?.fields.find((field) => field.key === 'taxation');

  it('shows the section and requires the document for salary income', () => {
    const answers = {
      'income.income_type': 'salary',
      'employment.employment_type': 'Self-Employed',
    };
    expect(evaluateWhen(payslipSection?.visibleWhen, { answers })).toBe(true);
    expect(evaluateWhen(payslipDocument?.requiredWhen, { answers })).toBe(true);
  });

  it('shows the section and requires the document for covered employment types', () => {
    const answers = {
      'income.income_type': 'commission',
      'employment.employment_type': 'Permanent Employee',
    };
    expect(evaluateWhen(payslipSection?.visibleWhen, { answers })).toBe(true);
    expect(evaluateWhen(payslipDocument?.requiredWhen, { answers })).toBe(true);
  });

  it('hides the section and does not require the document for other commission earners', () => {
    const answers = {
      'income.income_type': 'commission',
      'employment.employment_type': 'Self-Employed',
    };
    expect(evaluateWhen(payslipSection?.visibleWhen, { answers })).toBe(false);
    expect(evaluateWhen(payslipDocument?.requiredWhen, { answers })).toBe(false);
  });

  it('requires gross only for salary and commission average only for commission', () => {
    expect(evaluateWhen((grossField as any)?.requiredWhen, {
      answers: { 'income.income_type': 'salary' },
    })).toBe(true);
    expect(evaluateWhen((grossField as any)?.requiredWhen, {
      answers: { 'income.income_type': 'commission' },
    })).toBe(false);
    expect(evaluateWhen((commissionField as any)?.requiredWhen, {
      answers: { 'income.income_type': 'commission' },
    })).toBe(true);
    expect(evaluateWhen((commissionField as any)?.requiredWhen, {
      answers: { 'income.income_type': 'salary' },
    })).toBe(false);
  });

  it('keeps taxation optional in form schema (at-least-one rule enforced in business rules)', () => {
    expect(taxationField?.required).toBe(false);
    expect((taxationField as any)?.requiredWhen).toBeUndefined();
  });
});
