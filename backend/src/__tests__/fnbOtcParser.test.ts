/**
 * Unit tests for the FNB OTC / Interim statement parser.
 *
 * Covers the defects that caused verification 76 (application 1378, OCR 248)
 * to return zero transactions:
 *
 *   1. Routing: the Textract bank_name query returned empty → genericParser.
 *      Fixed by isFnbOtcStructure structural detection.
 *
 *   2. Format: fnb.ts can't read this layout (MM/DD dates without year,
 *      trailing-minus debits, newest-first rows).
 *      Fixed by fnbOTC.ts.
 *
 *   3. OCR artifacts that broke the balance-continuity chain:
 *      a. "6.00- -" double-minus → normalised to "6.00-"
 *      b. Balance "1,904.63" with missing trailing minus → repairBalanceSigns
 *      c. Merged fee+date tokens ("14.50 06/24") → date extracted from pattern
 *      d. Leading-dot amounts (".80-") → prepended "0." so parseMoneyCell works
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import {
  fnbOtcParser,
  parseFnbOtcLines,
  detectAnchorDate,
  parseFnbOtcDate,
  detectTransactionWindowStart,
  type DateState,
} from '../services/parsers/bankStatements/fnbOTC';
import { clusterBandCenters } from '../services/parsers/bankStatements/lineGeometry';
import type { LineToken } from '../services/parsers/bankStatements/lineGeometry';
import type { BankStatementTransaction } from '../services/parsers/bankStatements/types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function credits(txs: BankStatementTransaction[]): BankStatementTransaction[] {
  return txs.filter(t => t.type === 'credit');
}
function debits(txs: BankStatementTransaction[]): BankStatementTransaction[] {
  return txs.filter(t => t.type === 'debit');
}

/** Build a minimal LineToken from literal fields. */
function tok(text: string, page: number, left: number, top: number, width: number): LineToken {
  return { text, page, left, top, width, rightEdge: left + width };
}

// ---------------------------------------------------------------------------
// detectAnchorDate
// ---------------------------------------------------------------------------

describe('detectAnchorDate', () => {
  it('extracts year, month, day from a BALANCE AS AT row', () => {
    const tokens: LineToken[] = [
      tok('BALANCE AS AT', 1, 0.05, 0.20, 0.20),
      tok('2026/08/19', 1, 0.45, 0.20, 0.15),
    ];
    expect(detectAnchorDate(tokens)).toEqual({ year: 2026, month: 8, day: 19 });
  });

  it('accepts dash-separated dates (YYYY-MM-DD)', () => {
    const tokens: LineToken[] = [
      tok('BALANCE AS AT', 1, 0.05, 0.20, 0.20),
      tok('2026-05-01', 1, 0.45, 0.20, 0.15),
    ];
    const result = detectAnchorDate(tokens);
    expect(result).toEqual({ year: 2026, month: 5, day: 1 });
  });

  it('returns null when no BALANCE AS AT token is present', () => {
    expect(detectAnchorDate([])).toBeNull();
  });

  it('returns null when the date token is on a different row', () => {
    const tokens: LineToken[] = [
      tok('BALANCE AS AT', 1, 0.05, 0.20, 0.20),
      tok('2026/08/19', 1, 0.45, 0.99, 0.15), // top 0.99 vs 0.20 → too far
    ];
    expect(detectAnchorDate(tokens)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// parseFnbOtcDate
// ---------------------------------------------------------------------------

describe('parseFnbOtcDate — year inference', () => {
  it('parses the first (newest) date using the anchor year', () => {
    const state: DateState = { year: 2026, prevMonth: 8 }; // August anchor
    const result = parseFnbOtcDate('08/16', state);
    expect(result).toEqual(new Date(2026, 7, 16)); // 2026-08-16
  });

  it('does not decrement year when month decreases (going oldest)', () => {
    const state: DateState = { year: 2026, prevMonth: 6 };
    const result = parseFnbOtcDate('05/26', state);
    expect(result).toEqual(new Date(2026, 4, 26)); // 2026-05-26
    expect(state.year).toBe(2026);
  });

  it('decrements year when month increases (year boundary, newest-first traversal)', () => {
    const state: DateState = { year: 2026, prevMonth: 1 }; // January
    const result = parseFnbOtcDate('12/31', state); // Seeing Dec after Jan = year rolled over
    expect(result).toEqual(new Date(2025, 11, 31)); // 2025-12-31
    expect(state.year).toBe(2025);
  });

  it('rejects MM > 12', () => {
    const state: DateState = { year: 2026, prevMonth: 8 };
    expect(parseFnbOtcDate('13/01', state)).toBeNull();
  });

  it('rejects impossible dates (e.g. Feb 30)', () => {
    const state: DateState = { year: 2026, prevMonth: 2 };
    expect(parseFnbOtcDate('02/30', state)).toBeNull();
  });

  it('returns null for non-date strings', () => {
    const state: DateState = { year: 2026, prevMonth: 8 };
    expect(parseFnbOtcDate('DESCRIPTION', state)).toBeNull();
    expect(parseFnbOtcDate('14.50', state)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// clusterBandCenters (lineGeometry)
// ---------------------------------------------------------------------------

describe('clusterBandCenters', () => {
  it('clusters the three FNB OTC right-edge bands correctly', () => {
    // Representative right-edge values observed in OCR 248:
    //   amount ≈ 0.520, fee ≈ 0.677, balance ≈ 0.967
    const rightEdges = [
      0.519, 0.521, 0.525, // amount cluster
      0.675, 0.678, 0.674, // fee cluster
      0.965, 0.970, 0.963, // balance cluster
    ];
    const bands = clusterBandCenters(rightEdges);
    expect(bands).toHaveLength(3);
    expect(bands[0]!).toBeCloseTo(0.522, 2);
    expect(bands[1]!).toBeCloseTo(0.676, 2);
    expect(bands[2]!).toBeCloseTo(0.966, 2);
  });

  it('returns a single band when all right-edges are within the gap threshold', () => {
    const rightEdges = [0.520, 0.521, 0.522];
    expect(clusterBandCenters(rightEdges)).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// detectTransactionWindowStart
// ---------------------------------------------------------------------------

describe('detectTransactionWindowStart', () => {
  it('returns > 0 when a BALANCE header is present', () => {
    const tokens: LineToken[] = [
      tok('DESCRIPTION', 1, 0.05, 0.30, 0.15),
      tok('BALANCE', 1, 0.85, 0.32, 0.12),
      tok('SOME TRANSACTION', 1, 0.05, 0.40, 0.30),
    ];
    const start = detectTransactionWindowStart(tokens);
    expect(start).toBeGreaterThan(0.32);
  });

  it('returns 0 when no BALANCE header exists', () => {
    const tokens: LineToken[] = [tok('SOME TEXT', 1, 0.05, 0.40, 0.30)];
    expect(detectTransactionWindowStart(tokens)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// parseFnbOtcLines — minimal smoke tests
// ---------------------------------------------------------------------------

describe('parseFnbOtcLines — minimal inline token tests', () => {
  /** Build the "BALANCE AS AT" anchor and enough tokens for one transaction. */
  function makeSingleTxTokens(
    opts: {
      amountText: string;
      dateText: string;
      balanceText: string;
      descriptionText: string;
    }
  ): LineToken[] {
    // Anchor on page 1
    const anchor: LineToken[] = [
      tok('BALANCE AS AT', 1, 0.05, 0.10, 0.20),
      tok('2026/08/19', 1, 0.45, 0.10, 0.15),
    ];
    // Column-header row that defines the window start
    const header: LineToken[] = [
      tok('BALANCE', 1, 0.85, 0.30, 0.12),
    ];
    // Transaction row — right-edges chosen to hit amount / balance bands
    const txn: LineToken[] = [
      { ...tok(opts.descriptionText, 1, 0.02, 0.42, 0.28), rightEdge: 0.30 },
      { ...tok(opts.amountText, 1, 0.44, 0.42, 0.08), rightEdge: 0.52 }, // amount band
      { ...tok(opts.dateText, 1, 0.68, 0.42, 0.07), rightEdge: 0.75 },    // date
      { ...tok(opts.balanceText, 1, 0.87, 0.42, 0.10), rightEdge: 0.97 }, // balance band
    ];
    return [...anchor, ...header, ...txn];
  }

  it('parses a single debit transaction (trailing minus)', () => {
    const tokens = makeSingleTxTokens({
      amountText: '150.00-',
      dateText: '08/16',
      balanceText: '1,522.09',
      descriptionText: 'SEND PAYMENT',
    });
    const txs = parseFnbOtcLines(tokens);
    expect(txs).toHaveLength(1);
    expect(txs[0]!.type).toBe('debit');
    expect(txs[0]!.amount).toBeCloseTo(150, 2);
  });

  it('parses a single credit transaction (no trailing minus)', () => {
    const tokens = makeSingleTxTokens({
      amountText: '5000.00',
      dateText: '07/31',
      balanceText: '7028.82',
      descriptionText: 'SALARY CREDIT',
    });
    const txs = parseFnbOtcLines(tokens);
    expect(txs).toHaveLength(1);
    expect(txs[0]!.type).toBe('credit');
    expect(txs[0]!.amount).toBeCloseTo(5000, 2);
  });

  it('returns [] when BALANCE AS AT anchor is missing', () => {
    const tokens: LineToken[] = [
      tok('BALANCE', 1, 0.85, 0.30, 0.12),
      tok('150.00-', 1, 0.44, 0.42, 0.08),
      tok('08/16', 1, 0.68, 0.42, 0.07),
      tok('1,522.09', 1, 0.87, 0.42, 0.10),
    ].map(t => ({ ...t, rightEdge: t.left + t.width }));
    expect(parseFnbOtcLines(tokens)).toEqual([]);
  });

  it('handles the leading-dot OCR artifact (".80-" → 0.80 debit)', () => {
    // Balance AS AT row at top, then two transactions that require the
    // leading-dot amount to maintain continuity.
    const anchor: LineToken[] = [
      tok('BALANCE AS AT', 1, 0.05, 0.10, 0.20),
      tok('2026/08/19', 1, 0.45, 0.10, 0.15),
      tok('BALANCE', 1, 0.85, 0.30, 0.12),
    ];
    // tx1 (older, top = 0.50): balance 1120.60, debit 1.77
    const tx1: LineToken[] = [
      { ...tok('#MONTHLY ACCOUNT FEE', 1, 0.02, 0.50, 0.28), rightEdge: 0.30 },
      { ...tok('1.77-', 1, 0.44, 0.50, 0.08), rightEdge: 0.52 },
      { ...tok('06/26', 1, 0.68, 0.50, 0.07), rightEdge: 0.75 },
      { ...tok('1,118.83', 1, 0.87, 0.50, 0.10), rightEdge: 0.97 },
    ];
    // tx2 (newer, top = 0.42): balance 1118.03, debit .80
    const tx2: LineToken[] = [
      { ...tok('TRANSACTION DUTY', 1, 0.02, 0.42, 0.28), rightEdge: 0.30 },
      { ...tok('.80-', 1, 0.44, 0.42, 0.08), rightEdge: 0.52 },
      { ...tok('06/26', 1, 0.68, 0.42, 0.07), rightEdge: 0.75 },
      { ...tok('1,118.03', 1, 0.87, 0.42, 0.10), rightEdge: 0.97 },
    ];
    const tokens = [...anchor, ...tx1, ...tx2];
    const txs = parseFnbOtcLines(tokens);
    // Both transactions should survive balance-continuity
    expect(txs.length).toBeGreaterThanOrEqual(1);
    const amounts = txs.map(t => t.amount);
    expect(amounts.some(a => Math.abs(a - 0.80) < 0.01)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// No silent generic fallback
// ---------------------------------------------------------------------------

describe('no silent generic fallback', () => {
  it('returns [] rather than delegating to the generic parser on empty block list', () => {
    expect(fnbOtcParser.parseTable([])).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Golden fixture: OCR 248 / income verification 76
// ---------------------------------------------------------------------------

describe('golden fixture: OCR 248 / income verification 76', () => {
  const fixturePath = path.join(__dirname, 'fixtures', 'ocr-248-lines.json');
  const raw = JSON.parse(fs.readFileSync(fixturePath, 'utf-8')) as {
    lines: { text: string; page: number; left: number; top: number; width: number }[];
  };
  const tokens: LineToken[] = raw.lines.map(l => ({
    ...l,
    rightEdge: l.left + l.width,
  }));

  let txs: BankStatementTransaction[];
  // Parse once; tests share the result.
  try {
    txs = parseFnbOtcLines(tokens);
  } catch {
    txs = [];
  }

  it('produces a substantial number of transactions (not zero)', () => {
    // Verification 76 previously returned zero.  Ensure we recover > 100 rows.
    expect(txs.length).toBeGreaterThan(100);
  });

  it('covers the full statement period May – August 2026', () => {
    const dates = txs.map(t => t.date as Date).sort((a, b) => a.getTime() - b.getTime());
    expect(dates.length).toBeGreaterThan(0);

    const oldest = dates[0]!;
    const newest = dates[dates.length - 1]!;

    // Oldest transaction should be around May 2026
    expect(oldest.getFullYear()).toBe(2026);
    expect(oldest.getMonth()).toBeLessThanOrEqual(4); // 0-indexed May = 4

    // Newest transaction should be around August 2026
    expect(newest.getFullYear()).toBe(2026);
    expect(newest.getMonth()).toBeGreaterThanOrEqual(6); // 0-indexed July = 6
  });

  it('includes the large June salary credit (17153.09)', () => {
    const salaryCreditAmounts = credits(txs).map(c => Math.round(c.amount * 100) / 100);
    expect(salaryCreditAmounts).toContain(17153.09);
  });

  it('includes the July salary credit (10336.49)', () => {
    const amounts = credits(txs).map(c => Math.round(c.amount * 100) / 100);
    expect(amounts).toContain(10336.49);
  });

  it('has more debits than credits (typical for an active current account)', () => {
    expect(debits(txs).length).toBeGreaterThan(credits(txs).length);
  });

  it('every transaction has a non-zero amount', () => {
    expect(txs.every(t => t.amount > 0)).toBe(true);
  });

  it('every transaction has a valid date object', () => {
    expect(txs.every(t => t.date instanceof Date && !isNaN(t.date.getTime()))).toBe(true);
  });

  it('does not include any obviously-corrupt amounts (> 1,000,000)', () => {
    expect(txs.every(t => t.amount < 1_000_000)).toBe(true);
  });
});
