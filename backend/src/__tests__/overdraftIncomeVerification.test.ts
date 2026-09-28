import { describe, it, expect } from 'vitest';
import {
  isNedbankStatementBank,
  overdraftNonNedbankStatementFlag,
  personalLoanNonNedbankVendorFlag,
} from '../services/incomeVerification';

describe('isNedbankStatementBank', () => {
  it('accepts nedbank and nedbank_otc layouts', () => {
    expect(isNedbankStatementBank('nedbank')).toBe(true);
    expect(isNedbankStatementBank('nedbank_otc')).toBe(true);
  });

  it('rejects other banks and empty values', () => {
    expect(isNedbankStatementBank('fnb')).toBe(false);
    expect(isNedbankStatementBank('generic')).toBe(false);
    expect(isNedbankStatementBank(undefined)).toBe(false);
    expect(isNedbankStatementBank('')).toBe(false);
  });
});

describe('overdraftNonNedbankStatementFlag', () => {
  it('is CONTINUE for overdraft when the statement is not Nedbank', () => {
    const flag = overdraftNonNedbankStatementFlag('overdraft', 'fnb');
    expect(flag).not.toBeNull();
    expect(flag!.code).toBe('not_nedbank_statement');
    expect(flag!.class).toBe('CONTINUE');
    expect(flag!.message).toContain('fnb');
  });

  it('is null for overdraft Nedbank statements', () => {
    expect(overdraftNonNedbankStatementFlag('overdraft', 'nedbank')).toBeNull();
    expect(overdraftNonNedbankStatementFlag('overdraft', 'nedbank_otc')).toBeNull();
  });

  it('is null for personal loan even when the bank is not Nedbank', () => {
    expect(overdraftNonNedbankStatementFlag('personal_loan', 'fnb')).toBeNull();
    expect(overdraftNonNedbankStatementFlag('vehicle_finance', 'generic')).toBeNull();
  });
});

describe('personalLoanNonNedbankVendorFlag', () => {
  const MSG =
    'Client is not a Nedbank client and the approved vendor is not one approved by Nedbank.';

  it('flags when asset purchase is off and statement is not Nedbank', () => {
    const flag = personalLoanNonNedbankVendorFlag('personal_loan', 'fnb', false, '');
    expect(flag).not.toBeNull();
    expect(flag!.code).toBe('pl_non_nedbank_unapproved_vendor');
    expect(flag!.class).toBe('CONTINUE');
    expect(flag!.message).toBe(MSG);
  });

  it('flags when asset purchase is on, vendor is N/A, and statement is not Nedbank', () => {
    const flag = personalLoanNonNedbankVendorFlag('personal_loan', 'fnb', true, 'n/a');
    expect(flag).not.toBeNull();
    expect(flag!.code).toBe('pl_non_nedbank_unapproved_vendor');
    expect(flag!.class).toBe('CONTINUE');
    expect(flag!.message).toBe(MSG);
  });

  it('is null when asset purchase is on with an approved vendor even if not Nedbank', () => {
    expect(
      personalLoanNonNedbankVendorFlag('personal_loan', 'fnb', true, 'cycle tech')
    ).toBeNull();
  });

  it('is null when statement is Nedbank regardless of toggle/vendor', () => {
    expect(personalLoanNonNedbankVendorFlag('personal_loan', 'nedbank', false, '')).toBeNull();
    expect(personalLoanNonNedbankVendorFlag('personal_loan', 'nedbank_otc', true, 'n/a')).toBeNull();
  });

  it('is null for non-personal_loan products', () => {
    expect(personalLoanNonNedbankVendorFlag('overdraft', 'fnb', false, '')).toBeNull();
    expect(personalLoanNonNedbankVendorFlag('vehicle_finance', 'fnb', true, 'n/a')).toBeNull();
  });

  it('never returns BOUNCE', () => {
    const flag = personalLoanNonNedbankVendorFlag('personal_loan', 'generic', false, null);
    expect(flag!.class).toBe('CONTINUE');
    expect(flag!.class).not.toBe('BOUNCE');
  });
});
