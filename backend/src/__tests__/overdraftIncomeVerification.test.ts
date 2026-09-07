import { describe, it, expect } from 'vitest';
import {
  isNedbankStatementBank,
  overdraftNonNedbankStatementFlag,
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
