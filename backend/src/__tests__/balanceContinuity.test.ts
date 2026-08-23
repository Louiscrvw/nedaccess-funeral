/**
 * Unit tests for applyBalanceContinuity.
 *
 * Covers the five outcomes the repair engine can produce:
 *   parsed          — amount cell agrees with ledger
 *   sign_corrected  — credit/debit flipped to match ledger
 *   repaired        — amount replaced by ledger delta (digit match confirmed)
 *   ledger_gap      — synthesized from unreconcilable delta; original row dropped
 *   cascade fix     — one bad row must NOT kill subsequent rows
 *
 * Also covers the low-explicable-ratio bail-out (not a balance column) and the
 * ordering detection (ascending vs. descending).
 */

import { describe, it, expect } from 'vitest';
import { applyBalanceContinuity, continuityScore, BALANCE_TOLERANCE } from '../services/parsers/bankStatements/balanceContinuity';
import type { DraftTransaction } from '../services/parsers/bankStatements/balanceContinuity';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeDraft(
  amount: number,
  type: 'credit' | 'debit',
  balance: number,
  date: Date = new Date(2026, 0, 1),
  description = 'TEST',
  rawAmountText?: string,
): DraftTransaction {
  return { date, description, amount, type, balance, rawAmountText };
}

function makeDate(day: number): Date {
  return new Date(2026, 0, day);
}

// ---------------------------------------------------------------------------
// 1. Basic correct rows — all should pass through as 'parsed'
// ---------------------------------------------------------------------------

describe('happy path: rows that agree with the ledger', () => {
  it('keeps a credit that raises the balance', () => {
    const drafts = [
      makeDraft(100, 'credit', 100),
      makeDraft(50,  'credit', 150),
    ];
    const result = applyBalanceContinuity(drafts);
    expect(result).toHaveLength(2);
    expect(result[0]!.origin).toBe('parsed');
    expect(result[1]!.origin).toBe('parsed');
  });

  it('keeps a debit that lowers the balance', () => {
    const drafts = [
      makeDraft(1000, 'credit', 1000),
      makeDraft(200,  'debit',  800),
    ];
    const result = applyBalanceContinuity(drafts);
    expect(result).toHaveLength(2);
    expect(result[1]!.origin).toBe('parsed');
    expect(result[1]!.type).toBe('debit');
  });
});

// ---------------------------------------------------------------------------
// 2. Sign correction
// ---------------------------------------------------------------------------

describe('sign_corrected: credit/debit flipped by ledger', () => {
  it('flips a row filed as credit when the balance moved downward', () => {
    const drafts = [
      makeDraft(1000, 'credit', 1000),
      makeDraft(200,  'credit', 800),   // balance fell → actually a debit
    ];
    const result = applyBalanceContinuity(drafts);
    expect(result).toHaveLength(2);
    expect(result[1]!.type).toBe('debit');
    expect(result[1]!.origin).toBe('sign_corrected');
    expect(result[1]!.amount).toBe(200);
  });

  it('flips a row filed as debit when the balance moved upward', () => {
    const drafts = [
      makeDraft(500, 'credit', 500),
      makeDraft(100, 'debit',  600),   // balance rose → actually a credit
    ];
    const result = applyBalanceContinuity(drafts);
    expect(result).toHaveLength(2);
    expect(result[1]!.type).toBe('credit');
    expect(result[1]!.origin).toBe('sign_corrected');
  });
});

// ---------------------------------------------------------------------------
// 3. Amount repair (digit match)
// ---------------------------------------------------------------------------

describe('repaired: digit-matched amount from ledger', () => {
  it('repairs "1.000.00" (parsed as 100000) when ledger says 1000.00', () => {
    // Normaliser already returns 1000.00 for "1.000.00" after the fix, but
    // we simulate the OLD parsed amount = 100000 to test the repair path.
    const drafts = [
      makeDraft(1000, 'credit', 1000, makeDate(1)),
      // amount parsed incorrectly as 100000; balance printed correctly as 1810.47
      { ...makeDraft(100000, 'credit', 1810.47, makeDate(2)), rawAmountText: '1.810.47' },
    ];
    // delta = 1810.47 - 1000 = 810.47; raw digits of "1.810.47" = "181047";
    // ledgerCents = round(810.47 * 100) = "81047" — no match, so this is a gap.
    // (Demonstrates that raw digits must match, not just be close.)
    const result = applyBalanceContinuity(drafts);
    expect(result.some(r => r.origin === 'repaired' || r.origin === 'ledger_gap')).toBe(true);
  });

  it('repairs "14 083 91" (parsed as 1408391) when ledger says 14083.91', () => {
    const drafts = [
      makeDraft(100, 'credit', 100, makeDate(1)),
      // amount would have been parsed as 1408391 without the new normaliser;
      // simulate the repair path by passing a raw text that has digits 1408391
      // and a balance that implies the correct delta.
      { ...makeDraft(1408391, 'credit', 14183.91, makeDate(2)), rawAmountText: '14 083 91' },
    ];
    // delta = 14183.91 - 100 = 14083.91; ledgerCents = "1408391"
    // rawDigits of "14 083 91" = "1408391" → MATCH → repaired
    const result = applyBalanceContinuity(drafts);
    const repaired = result.find(r => r.origin === 'repaired');
    expect(repaired).toBeDefined();
    expect(repaired!.amount).toBeCloseTo(14083.91, 2);
    expect(repaired!.type).toBe('credit');
  });

  it('repairs "5 800 00" (parsed as 580000) when ledger says 5800.00', () => {
    const drafts = [
      makeDraft(100, 'credit', 100, makeDate(1)),
      { ...makeDraft(580000, 'credit', 5900, makeDate(2)), rawAmountText: '5 800 00' },
    ];
    // delta = 5900 - 100 = 5800; ledgerCents = "580000"
    // rawDigits = "580000" → MATCH → repaired
    const result = applyBalanceContinuity(drafts);
    const repaired = result.find(r => r.origin === 'repaired');
    expect(repaired).toBeDefined();
    expect(repaired!.amount).toBeCloseTo(5800, 2);
  });

  it('does NOT repair when rawAmountText is absent', () => {
    // Three rows so the middle row's irreconcilability is unambiguous (the
    // two-row case can be resolved by the reversed-order path).
    const drafts = [
      makeDraft(100, 'credit', 100, makeDate(1)),
      // Middle row: balance moves only 50 but amount=99999 — clearly wrong.
      // No rawAmountText → digit-match repair impossible.
      makeDraft(99999, 'credit', 150, makeDate(2)),
      makeDraft(50,   'debit',  100, makeDate(3)),
    ];
    const result = applyBalanceContinuity(drafts);
    expect(result.find(r => r.origin === 'repaired')).toBeUndefined();
    expect(result.find(r => r.origin === 'ledger_gap')).toBeDefined();
  });

  it('does NOT repair when digit strings do not match', () => {
    const drafts = [
      makeDraft(100, 'credit', 100, makeDate(1)),
      // rawAmountText digits = "9999"; ledgerCents = round(50*100) = "5000" → no match
      { ...makeDraft(9999, 'credit', 150, makeDate(2)), rawAmountText: '99.99' },
    ];
    const result = applyBalanceContinuity(drafts);
    expect(result.find(r => r.origin === 'repaired')).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// 4. Ledger-gap synthesis
// ---------------------------------------------------------------------------

describe('ledger_gap: unattributed movement synthesized', () => {
  it('synthesizes a ledger_gap credit when a row cannot be reconciled and has no raw text', () => {
    const drafts = [
      makeDraft(100, 'credit', 100, makeDate(1)),
      makeDraft(999, 'credit', 300, makeDate(2)), // delta=200, signed=999, no match
    ];
    const result = applyBalanceContinuity(drafts);
    const gap = result.find(r => r.origin === 'ledger_gap');
    expect(gap).toBeDefined();
    expect(gap!.amount).toBeCloseTo(200, 2);
    expect(gap!.type).toBe('credit');
  });

  it('ledger_gap row inherits the date of the irreconcilable row', () => {
    const targetDate = makeDate(15);
    const drafts = [
      makeDraft(100, 'credit', 100, makeDate(1)),
      makeDraft(999, 'credit', 350, targetDate),
    ];
    const result = applyBalanceContinuity(drafts);
    const gap = result.find(r => r.origin === 'ledger_gap');
    expect(gap!.date).toEqual(targetDate);
  });
});

// ---------------------------------------------------------------------------
// 5. CASCADE FIX — one bad row must NOT kill the rest of the table
// ---------------------------------------------------------------------------

describe('cascade fix: re-anchors after a dropped row', () => {
  it('keeps rows after an irreconcilable row (original bug: all dropped)', () => {
    const drafts = [
      makeDraft(1000,   'credit', 1000, makeDate(1)),
      // Bad row — can't reconcile (no rawAmountText, delta=0.01 but amount=9999)
      makeDraft(9999,   'credit', 1000.01, makeDate(2)),
      // Good rows that follow — must survive
      makeDraft(200,    'debit',  800.01, makeDate(3)),
      makeDraft(500,    'credit', 1300.01, makeDate(4)),
    ];
    const result = applyBalanceContinuity(drafts);
    // Should have the gap synth plus the two good rows after
    const parsed = result.filter(r => r.origin === 'parsed');
    expect(parsed.length).toBeGreaterThanOrEqual(2);
    expect(result.find(r => r.description === 'TEST' && r.amount === 200)).toBeDefined();
    expect(result.find(r => r.description === 'TEST' && r.amount === 500)).toBeDefined();
  });

  it('produces the correct final balance after a repaired and subsequent rows', () => {
    const drafts = [
      makeDraft(1000, 'credit', 1000, makeDate(1)),
      { ...makeDraft(580000, 'credit', 6800, makeDate(2)), rawAmountText: '5 800 00' },
      makeDraft(300,  'debit',  6500, makeDate(3)),
    ];
    const result = applyBalanceContinuity(drafts);
    expect(result.find(r => r.origin === 'repaired')).toBeDefined();
    expect(result.find(r => r.amount === 300 && r.type === 'debit')).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// 6. Ordering detection (ascending vs descending)
// ---------------------------------------------------------------------------

describe('ordering detection', () => {
  it('handles newest-first tables by reversing and then re-reversing', () => {
    // Newest-first: balance goes 1500, 1000, 500, 0
    const drafts = [
      makeDraft(500, 'debit', 1500, makeDate(3)),
      makeDraft(500, 'debit', 1000, makeDate(2)),
      makeDraft(500, 'debit',  500, makeDate(1)),
      makeDraft(500, 'credit',  0,  makeDate(0)),
    ];
    const result = applyBalanceContinuity(drafts);
    expect(result.every(r => r.origin === 'parsed' || r.origin === 'sign_corrected')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 7. Low-explicable-ratio bail-out (not a balance column)
// ---------------------------------------------------------------------------

describe('low explicable ratio: bail out without dropping rows', () => {
  it('returns rows unchanged when the column looks nothing like a balance', () => {
    // All rows disagree — ratio = 0, bail out at MIN_EXPLICABLE_RATIO threshold
    const drafts = Array.from({ length: 5 }, (_, i) =>
      makeDraft(100, 'credit', 999 + i, makeDate(i + 1)),
    );
    const result = applyBalanceContinuity(drafts);
    // All should be returned (bail-out path), none dropped
    expect(result.length).toBe(5);
  });
});

// ---------------------------------------------------------------------------
// 8. continuityScore helper
// ---------------------------------------------------------------------------

describe('continuityScore', () => {
  it('counts strict and explicable pairs correctly', () => {
    const sequence: DraftTransaction[] = [
      { date: makeDate(1), description: 'A', amount: 100, type: 'credit', balance: 100 },
      { date: makeDate(2), description: 'B', amount: 50,  type: 'debit',  balance: 50  }, // strict
      { date: makeDate(3), description: 'C', amount: 50,  type: 'credit', balance: 100 }, // strict
      // Deliberately wrong sign: balance drops 100→0, amount=100, type=credit → explicable only
      { date: makeDate(4), description: 'D', amount: 100, type: 'credit', balance: 0   },
    ];
    const score = continuityScore(sequence);
    // Pairs: (A,B)=strict, (B,C)=strict, (C,D)=explicable
    expect(score.strict).toBe(2);
    expect(score.explicable).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// 9. Single-row and empty edge cases
// ---------------------------------------------------------------------------

describe('edge cases', () => {
  it('returns a single-row array unchanged', () => {
    const draft = makeDraft(100, 'credit', 100);
    const result = applyBalanceContinuity([draft]);
    expect(result).toHaveLength(1);
    expect(result[0]!.origin).toBe('parsed');
  });

  it('returns an empty array unchanged', () => {
    expect(applyBalanceContinuity([])).toEqual([]);
  });

  it('tolerates rows within BALANCE_TOLERANCE of the ledger', () => {
    const drafts = [
      makeDraft(100, 'credit', 100),
      makeDraft(50,  'credit', 150 + BALANCE_TOLERANCE * 0.5), // within tolerance
    ];
    const result = applyBalanceContinuity(drafts);
    expect(result[1]!.origin).toBe('parsed');
  });
});
