/**
 * Tests for detectUnpaidDebitOrders — outcome-token × instrument-token matcher.
 *
 * Each test row is a debit transaction with a real-world description variant.
 * The test verifies both TRUE positives (should detect) and FALSE positives
 * (should NOT detect ordinary debits or unrelated transactions).
 */
import { describe, it, expect } from 'vitest';
import { detectUnpaidDebitOrders } from '../services/incomeVerification';
import type { BankStatementTransaction } from '../services/parsers/bankStatements/types';

function makeDebit(description: string): BankStatementTransaction {
  return {
    date: new Date('2024-06-15'),
    description,
    amount: 50,
    type: 'debit',
  };
}

function makeCredit(description: string): BankStatementTransaction {
  return {
    date: new Date('2024-06-15'),
    description,
    amount: 50,
    type: 'credit',
  };
}

// ---- TRUE POSITIVES ----------------------------------------------------------

const shouldDetect: string[] = [
  // Original literal patterns from the old implementation
  'ENDO COLLECTION UNSUCCESSFUL',
  'UNPAID DEBIT ORDER',
  'DEBIT ORDER NOT PROVIDED FOR',
  'DISHONOURED DEBIT ORDER',
  'DISHONORED COLLECTION FEE',
  'FAILED DEBIT ORDER',
  'UNSUCCESSFUL COLLECTION',
  'RETURNED DEBIT ORDER',
  'BOUNCED DEBIT ORDER',
  'INSUFFICIENT FUNDS DEBIT ORDER',
  'DEBIT ORDER REVERSED',
  // New variants that the old pattern list missed
  'UNSUCCESSFUL DEBIT ORDER FEE',
  'RETURN NAEDO COLLECTION',
  'REVERSAL STOP ORDER ABC COMPANY',
  'FAILED NAEDO COLLECTION',
  'RETURNED AEDO FEE',
  'UNPAID STOP ORDER NETFLIX',
  'DO UNSUCCESSFUL PAYMENT',
  'DISHONOURED DO JULY',
  'BOUNCED AEDO COLLECTION',
  'RETURN DEBIT ORD BANK CHARGES',
  'NOT PAID COLLECTION AMOUNT',
];

// ---- FALSE POSITIVES (should NOT be detected) --------------------------------

const shouldNotDetect: string[] = [
  // Regular debit orders that succeeded
  'DEBIT ORDER VODACOM',
  'NAEDO COLLECTION SALARY ADVANCE',
  'STOP ORDER INSURANCE',
  // Salary / ATM / card transactions
  'SALARY PAYMENT EMPLOYER',
  'ATM WITHDRAWAL CASH',
  'PURCHASE SHOPRITE',
  // Partial matches that must not trip the detector
  'RETURNED PARCEL DELIVERY',      // "returned" but no instrument token
  'BOUNCED CHEQUE PAYMENT',        // "bounced" — cheque is not in instrument list, so safe
  'INSUFFICIENT FUNDS NOTICE',     // no instrument token
  'REVERSAL OF CREDIT TRANSFER',   // "reversal" but no instrument token
];

describe('detectUnpaidDebitOrders — token-pair matcher', () => {
  describe('TRUE POSITIVES — should detect unpaid debit orders', () => {
    for (const desc of shouldDetect) {
      it(`detects: "${desc}"`, () => {
        const result = detectUnpaidDebitOrders([makeDebit(desc)]);
        expect(result.count).toBe(1);
        expect(result.transactions).toHaveLength(1);
      });
    }
  });

  describe('FALSE POSITIVES — credits are never counted', () => {
    it('ignores credit transactions even if description matches', () => {
      const result = detectUnpaidDebitOrders([makeCredit('UNPAID DEBIT ORDER')]);
      expect(result.count).toBe(0);
    });
  });

  describe('FALSE POSITIVES — non-matching debit descriptions', () => {
    for (const desc of shouldNotDetect) {
      it(`ignores: "${desc}"`, () => {
        const result = detectUnpaidDebitOrders([makeDebit(desc)]);
        expect(result.count).toBe(0);
      });
    }
  });

  describe('deduplication per month', () => {
    it('counts the same description only once per month', () => {
      const tx = [
        { ...makeDebit('UNPAID DEBIT ORDER DSTV'), date: new Date('2024-06-10') },
        { ...makeDebit('UNPAID DEBIT ORDER DSTV'), date: new Date('2024-06-15') },
        { ...makeDebit('UNPAID DEBIT ORDER DSTV'), date: new Date('2024-07-02') },
      ];
      const result = detectUnpaidDebitOrders(tx);
      // June counts once, July counts once → 2 total
      expect(result.count).toBe(2);
    });

    it('counts distinct descriptions separately in the same month', () => {
      const tx = [
        { ...makeDebit('UNPAID DEBIT ORDER DSTV'), date: new Date('2024-06-10') },
        { ...makeDebit('DISHONOURED COLLECTION INSURANCE'), date: new Date('2024-06-15') },
      ];
      const result = detectUnpaidDebitOrders(tx);
      expect(result.count).toBe(2);
    });
  });
});
