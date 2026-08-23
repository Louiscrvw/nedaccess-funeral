/**
 * Unit tests for the Standard Bank Namibia statement parser.
 *
 * Regression cover for the defect where a 12-digit voucher reference was read as
 * a credit, producing an extracted average of ~N$24 billion against a declared
 * salary of N$13,897.35.
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import {
  standardBankParser,
  parseStandardBankRows,
  parseStandardBankDate,
  detectLayoutFromLines,
} from '../services/parsers/bankStatements/standardBank';
import { isMoneyShaped, parseMoneyCell } from '../services/parsers/bankStatements/moneyCell';
import { genericParser } from '../services/parsers/bankStatements/generic';
import {
  filterImplausibleCredits,
  DEFAULT_INCOME_SANITY_CONFIG,
} from '../services/bankStatementParser';
import type { BankStatementTransaction } from '../services/parsers/bankStatements/types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Build a minimal Textract block set from a cell grid. */
function makeBlocks(grid: string[][], lineTexts: string[] = []): any[] {
  const blocks: any[] = [];
  const cellIds: string[] = [];

  grid.forEach((row, r) => {
    row.forEach((text, c) => {
      const wordId = `w-${r}-${c}`;
      const cellId = `c-${r}-${c}`;
      if (text) blocks.push({ Id: wordId, BlockType: 'WORD', Text: text });
      blocks.push({
        Id: cellId,
        BlockType: 'CELL',
        RowIndex: r + 1,
        ColumnIndex: c + 1,
        Relationships: text ? [{ Type: 'CHILD', Ids: [wordId] }] : [],
      });
      cellIds.push(cellId);
    });
  });

  blocks.push({ Id: 'table-1', BlockType: 'TABLE', Relationships: [{ Type: 'CHILD', Ids: cellIds }] });
  lineTexts.forEach((t, i) => blocks.push({ Id: `line-${i}`, BlockType: 'LINE', Text: t }));

  return blocks;
}

function credits(txs: BankStatementTransaction[]): BankStatementTransaction[] {
  return txs.filter(t => t.type === 'credit');
}

// ---------------------------------------------------------------------------
// parseStandardBankDate
// ---------------------------------------------------------------------------

describe('parseStandardBankDate', () => {
  it('parses the two-digit-year form real statements actually print', () => {
    // Rejecting "05 Aug 26" caused every row to be skipped, silently handing the
    // whole statement to the generic parser.
    expect(parseStandardBankDate('05 Aug 26')).toEqual(new Date(2026, 7, 5));
    expect(parseStandardBankDate('31 Jul 26')).toEqual(new Date(2026, 6, 31));
  });

  it('still parses the four-digit and numeric forms', () => {
    expect(parseStandardBankDate('01/03/2026')).toEqual(new Date(2026, 2, 1));
    expect(parseStandardBankDate('2026-03-01')).toEqual(new Date(2026, 2, 1));
    expect(parseStandardBankDate('15 March 2026')).toEqual(new Date(2026, 2, 15));
    expect(parseStandardBankDate('01/03/26')).toEqual(new Date(2026, 2, 1));
  });

  it('rejects non-dates', () => {
    expect(parseStandardBankDate('SAPMT/BLUEVOUCHER')).toBeNull();
    expect(parseStandardBankDate('')).toBeNull();
    expect(parseStandardBankDate('05 Xyz 26')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Money-shaped cell gate
// ---------------------------------------------------------------------------

describe('money cell gate', () => {
  it('rejects reference and account numbers', () => {
    expect(isMoneyShaped('264816626881')).toBe(false);
    expect(isMoneyShaped('60006432041')).toBe(false);
    expect(isMoneyShaped('ISSUANCE SAPP:')).toBe(false);
    expect(isMoneyShaped('(INTERNATIONAL)ACC')).toBe(false);
    expect(isMoneyShaped('Tran I')).toBe(false);
    expect(isMoneyShaped('')).toBe(false);
  });

  it('accepts printed money across locale formats', () => {
    expect(parseMoneyCell('1,600.00')?.value).toBe(1600);
    expect(parseMoneyCell('13618,66')?.value).toBeCloseTo(13618.66, 2);
    expect(parseMoneyCell('1 234 567.89')?.value).toBeCloseTo(1234567.89, 2);
    expect(parseMoneyCell('200')?.value).toBe(200);
    expect(parseMoneyCell('N$ 350.00')?.value).toBe(350);
  });

  it('reads Standard Bank negative and Cr/Dr markers', () => {
    expect(parseMoneyCell('105.00-')?.negative).toBe(true);
    expect(parseMoneyCell('(105.00)')?.negative).toBe(true);
    expect(parseMoneyCell('1500.00Cr')?.explicitCredit).toBe(true);
    expect(parseMoneyCell('1500.00Dr')?.explicitDebit).toBe(true);
  });

  it('caps integer digits at a plausible Namibian ceiling', () => {
    expect(isMoneyShaped('99999999.99')).toBe(true);
    expect(isMoneyShaped('123456789')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Layout handling
// ---------------------------------------------------------------------------

describe('standardBankParser layouts', () => {
  it('parses the happy 5-column layout: salary in Credits, fee in Debits', () => {
    // Newest-first, and the balances form a real ledger: 6.53 + 13,754.37 = 13,760.90.
    const rows = [
      ['31 Mar 26', 'P1605198600017/3555/310326BN', '', '13,754.37', '13,760.90'],
      ['30 Mar 26', 'MONTHLY MANAGEMENT FEE', '350.00', '', '6.53'],
    ];
    const txs = parseStandardBankRows(rows, 'debit_credit');

    expect(txs).toHaveLength(2);
    const salary = txs.find(t => t.type === 'credit');
    expect(salary?.amount).toBeCloseTo(13754.37, 2);
    const fee = txs.find(t => t.type === 'debit');
    expect(fee?.amount).toBeCloseTo(350, 2);
  });

  it('THE BUG: a reference number between description and amount must not become a credit', () => {
    const rows = [
      ['09 Feb 26', 'SAPMT/BLUEVOUCHER', 'ISSUANCE SAPP:', '264816626881', '200.00', '', '1,955.06'],
    ];
    const txs = parseStandardBankRows(rows, 'debit_credit');

    expect(txs).toHaveLength(1);
    const tx = txs[0]!;
    expect(tx.amount).toBeCloseTo(200, 2);
    expect(tx.type).toBe('debit');
    expect(tx.description).toContain('264816626881');
    expect(credits(txs)).toHaveLength(0);
  });

  it('FEE POS PURCHASE with an account number in a middle cell yields the 6.07 debit', () => {
    const rows = [
      ['11 Feb 26', 'FEE POS PURCHASE', '(INTERNATIONAL)ACC', '60006432041', '6.07', '', '790.19'],
    ];
    const txs = parseStandardBankRows(rows, 'debit_credit');

    expect(txs).toHaveLength(1);
    expect(txs[0]!.amount).toBeCloseTo(6.07, 2);
    expect(txs[0]!.type).toBe('debit');
  });

  it('picks the debit/credit layout when headers exist only as LINE blocks', () => {
    // Row 0 of the TABLE is already a transaction, which is what broke the
    // original in-table header lookup.
    const grid = [
      ['31 Mar 26', 'SALARY', '', '13,754.37', '13,760.90'],
      ['30 Mar 26', 'FEE', '350.00', '', '6.53'],
    ];
    const blocks = makeBlocks(grid, ['Date', 'Description', 'Debits', 'Credits', 'Balance']);

    expect(detectLayoutFromLines(blocks)).toBe('debit_credit');

    const txs = standardBankParser.parseTable(blocks);
    expect(txs).toHaveLength(2);
    expect(credits(txs)).toHaveLength(1);
    expect(credits(txs)[0]!.amount).toBeCloseTo(13754.37, 2);
  });

  it('still parses a genuine 4-column Amount layout', () => {
    const rows = [
      ['Date', 'Description', 'Amount', 'Balance'],
      ['01/03/2026', 'SALARY PAYMENT', '1500.00', '5000.00'],
      ['02/03/2026', 'ATM WITHDRAWAL', '105.00-', '4895.00'],
    ];
    const txs = parseStandardBankRows(rows);

    expect(txs).toHaveLength(2);
    expect(txs[0]!).toMatchObject({ amount: 1500, type: 'credit' });
    expect(txs[1]!).toMatchObject({ amount: 105, type: 'debit' });
  });

  it('resolves a debit/credit conflict as a debit so income is never inflated', () => {
    const rows = [
      ['11 Feb 26', 'FEE POS PURCHASE', '6.07', '9,999.00', '790.19'],
    ];
    const txs = parseStandardBankRows(rows, 'debit_credit');

    expect(txs).toHaveLength(1);
    expect(txs[0]!.type).toBe('debit');
    expect(txs[0]!.amount).toBeCloseTo(6.07, 2);
  });

  it('skips rows without a plausible running balance', () => {
    const rows = [
      ['11 Feb 26', 'FOOTER TOTAL', '6.07', '', 'TOTAL'],
    ];
    expect(parseStandardBankRows(rows, 'debit_credit')).toHaveLength(0);
  });

  it('ignores narrow metadata tables such as "Account number:"', () => {
    expect(parseStandardBankRows([['Account number:', '60006432041']])).toHaveLength(0);
  });

  it('returns [] rather than delegating to the generic parser', () => {
    // Falling back to genericParser is what silently produced the bad credits.
    const blocks = makeBlocks([
      ['no date here', 'nothing', 'parseable', 'at all'],
    ]);
    expect(standardBankParser.parseTable(blocks)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Balance continuity
// ---------------------------------------------------------------------------

describe('balance continuity', () => {
  it('flips a misclassified credit when the running balance fell', () => {
    const rows = [
      ['01 Mar 26', 'OPENING', '', '100.00', '1,000.00'],
      ['02 Mar 26', 'MISFILED', '', '50.00', '950.00'],
    ];
    const txs = parseStandardBankRows(rows, 'debit_credit');

    expect(txs).toHaveLength(2);
    expect(txs[1]!.type).toBe('debit');
    expect(txs[1]!.amount).toBeCloseTo(50, 2);
  });

  it('drops an irreconcilable row and synthesizes a ledger-gap entry in its place', () => {
    // OPENING: balance=1000, debit=100. Delta from nothing → kept as anchor.
    // IMPOSSIBLE: balance=950, credit=999. delta=950-1000=-50, signed=999.
    //   Neither matches → replaced by a ledger_gap synth for the -50 movement.
    const rows = [
      ['01 Mar 26', 'OPENING',   '', '100.00', '1,000.00'],
      ['02 Mar 26', 'IMPOSSIBLE', '', '999.00',   '950.00'],
    ];
    const txs = parseStandardBankRows(rows, 'debit_credit');

    expect(txs.find(t => t.description === 'OPENING')).toBeDefined();
    expect(txs.find(t => t.description === 'IMPOSSIBLE')).toBeUndefined();
    expect(txs.find(t => t.origin === 'ledger_gap')).toBeDefined();
  });

  it('keeps rows in a newest-first table', () => {
    const rows = [
      ['03 Aug 26', 'FEE B', '15.00', '', '6,492.85'],
      ['03 Aug 26', 'FEE A', '20.00', '', '6,507.85'],
    ];
    expect(parseStandardBankRows(rows, 'debit_credit')).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// Generic parser guard
// ---------------------------------------------------------------------------

describe('genericParser positional fallback guard', () => {
  it('does not map a reference number as a credit', () => {
    // Same 7-column shape, with row 0 a transaction rather than a header.
    const blocks = makeBlocks([
      ['05 Aug 26', 'SAPMT/BLUEVOUCHER', 'ISSUANCE SAPP:', '264813207064', '1,600.00', '', '4,615.95'],
      ['03 Aug 26', 'SAPMT/MTU_Other', 'TN MOBILE SAPP:', '264853207064', '20.00', '', '6,507.85'],
    ]);
    const txs = genericParser.parseTable(blocks);

    expect(txs.every(t => t.amount < 1_000_000)).toBe(true);
    expect(credits(txs).some(t => t.amount > 1_000_000)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Income-layer backstop
// ---------------------------------------------------------------------------

describe('filterImplausibleCredits', () => {
  const makeCredit = (amount: number): BankStatementTransaction => ({
    date: new Date('2026-03-31'),
    description: 'SALARY',
    amount,
    type: 'credit',
  });

  it('removes a poisoned credit and flags the application', () => {
    const { credits: kept, parseQualityFlags } = filterImplausibleCredits(
      [makeCredit(13897.35), makeCredit(264816626881)],
      { ...DEFAULT_INCOME_SANITY_CONFIG, declaredIncome: 13897.35 },
    );

    expect(kept).toHaveLength(1);
    expect(kept[0]!.amount).toBeCloseTo(13897.35, 2);
    expect(parseQualityFlags).toHaveLength(1);
    // Non-INFO flags force a FLAGGED status upstream.
    expect(parseQualityFlags[0]!.startsWith('INFO:')).toBe(false);
  });

  it('leaves a normal statement untouched', () => {
    const { credits: kept, parseQualityFlags } = filterImplausibleCredits(
      [makeCredit(13504.37), makeCredit(13754.37), makeCredit(14203.87)],
      { ...DEFAULT_INCOME_SANITY_CONFIG, declaredIncome: 13897.35 },
    );

    expect(kept).toHaveLength(3);
    expect(parseQualityFlags).toHaveLength(0);
  });

  it('applies the absolute ceiling when declared income is unknown', () => {
    const { credits: kept } = filterImplausibleCredits(
      [makeCredit(13897.35), makeCredit(264816626881)],
      DEFAULT_INCOME_SANITY_CONFIG,
    );

    expect(kept).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Golden fixture — real (redacted) Textract grid from the failing application
// ---------------------------------------------------------------------------

describe('golden fixture: OCR 154 / application 1443', () => {
  const fixturePath = path.join(__dirname, 'fixtures', 'standardBank-5col-grid.json');
  const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf-8')) as {
    tables: { tableIndex: number; colCount: number; rows: string[][] }[];
  };

  const parseAll = (): BankStatementTransaction[] =>
    fixture.tables.flatMap(t => parseStandardBankRows(t.rows));

  it('covers the 2-, 5-, 6- and 7-column table shapes Textract produced', () => {
    const shapes = new Set(fixture.tables.map(t => t.colCount));
    expect(shapes).toEqual(new Set([2, 5, 6, 7]));
  });

  it('produces no credit anywhere near the declared salary ceiling', () => {
    const declaredIncome = 13897.35;
    const largest = Math.max(...credits(parseAll()).map(c => c.amount));

    expect(largest).toBeLessThan(declaredIncome * 2);
    expect(largest).toBeGreaterThan(declaredIncome * 0.5);
  });

  it('recovers the real salary credits', () => {
    const amounts = credits(parseAll()).map(c => Math.round(c.amount * 100) / 100);
    expect(amounts).toContain(13897.17);
    expect(amounts).toContain(13754.37);
  });

  it('parses every transaction row of each transaction table', () => {
    for (const table of fixture.tables) {
      if (table.colCount < 5) continue;
      expect(parseStandardBankRows(table.rows)).toHaveLength(table.rows.length);
    }
  });
});
