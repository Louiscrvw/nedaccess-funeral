/**
 * Unit tests for the Bank Windhoek statement parser.
 *
 * Regression cover for the defect where multi-dot OCR output ("1.000.00") was
 * parsed as N$100,000 rather than N$1,000, which inflated one credit to 100x
 * its true value, poisoned the pay-cycle anchor, and caused income verification
 * id=66 to report N$1,000.85 average income instead of N$47,659.47.
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import {
  bankWindhoekParser,
  parseBankWindhoekRows,
  parseBankWindhoekDate,
} from '../services/parsers/bankStatements/bankWindhoek';
import type { BankStatementTransaction } from '../services/parsers/bankStatements/types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function credits(txs: BankStatementTransaction[]): BankStatementTransaction[] {
  return txs.filter(t => t.type === 'credit');
}

/** Build a minimal Textract block set from a cell grid (single table). */
function makeBlocks(grid: string[][]): any[] {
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
  return blocks;
}

// ---------------------------------------------------------------------------
// parseBankWindhoekDate
// ---------------------------------------------------------------------------

describe('parseBankWindhoekDate', () => {
  it('parses DD/MM/YYYY (the primary Bank Windhoek format)', () => {
    expect(parseBankWindhoekDate('27/05/2026')).toEqual(new Date(2026, 4, 27));
    expect(parseBankWindhoekDate('08-06-2026')).toEqual(new Date(2026, 5, 8));
  });

  it('parses YYYY-MM-DD and DD MMM YYYY', () => {
    expect(parseBankWindhoekDate('2026-05-27')).toEqual(new Date(2026, 4, 27));
    expect(parseBankWindhoekDate('27 May 2026')).toEqual(new Date(2026, 4, 27));
  });

  it('rejects non-dates', () => {
    expect(parseBankWindhoekDate('')).toBeNull();
    expect(parseBankWindhoekDate('DESCRIPTION')).toBeNull();
    expect(parseBankWindhoekDate('1.000.00')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Money-cell gate
// ---------------------------------------------------------------------------

describe('money-cell gate in parseBankWindhoekRows', () => {
  it('rejects a reference number in what looks like the credit column', () => {
    // A 12-digit reference number in column 5 must NOT become a credit.
    const rows = [
      ['Date', 'Tran', 'Branch', 'Description', 'Debit', 'Credit', 'Balance'],
      ['07-05-2026', '155', '40', 'SOME PAYMENT', '', '264813207064', '1,921.22'],
    ];
    const txs = parseBankWindhoekRows(rows);
    expect(credits(txs)).toHaveLength(0);
  });

  it('accepts a properly formatted credit amount', () => {
    const rows = [
      ['Date', 'Tran', 'Branch', 'Description', 'Debit', 'Credit', 'Balance'],
      ['27-05-2026', '106', '40', 'NAM008 09113237', '', '45,985.49', '46,293.61'],
    ];
    const txs = parseBankWindhoekRows(rows);
    expect(credits(txs)).toHaveLength(1);
    expect(credits(txs)[0]!.amount).toBeCloseTo(45985.49, 2);
  });
});

// ---------------------------------------------------------------------------
// Bug A regression: "1.000.00" must parse as N$1,000 not N$100,000
// ---------------------------------------------------------------------------

describe('Bug A regression: multi-dot OCR output', () => {
  it('"1.000.00" in the credit column is N$1,000.00, not N$100,000.00', () => {
    // This is the exact row shape that corrupted verification id=66 on 08 Jun 2026.
    // The OCR emitted "1.000.00" for a N$1,000 EasyWallet transfer (CAROL).
    const rows = [
      ['Date', 'Tran', 'Branch', 'Description', 'Debit', 'Credit', 'Balance'],
      ['08-06-2026', '107', '40', 'CAROL', '', '1.000.00', '2,959.89'],
    ];
    const txs = parseBankWindhoekRows(rows);
    expect(credits(txs)).toHaveLength(1);
    expect(credits(txs)[0]!.amount).toBeCloseTo(1000.0, 2);
    // Specifically must NOT be 100,000
    expect(credits(txs)[0]!.amount).toBeLessThan(2000);
  });

  it('"1.810.47" in the balance column is accepted and drives continuity correctly', () => {
    // Real sequence: credit 1,880.47 raises balance to 1,880.47,
    // then a N$70.00 debit leaves balance 1,810.47 (OCR: "1.810.47").
    const rows = [
      ['Date', 'Tran', 'Branch', 'Description', 'Debit', 'Credit', 'Balance'],
      ['07-06-2026', '161', '40', 'CREDIT IN', '', '1,880.47', '1,880.47'],
      ['08-06-2026', '155', '40', 'MTC FEE', '70.00', '', '1.810.47'],
    ];
    const txs = parseBankWindhoekRows(rows);
    // Both rows should survive; balance continuity uses the corrected 1810.47.
    expect(txs).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// Balance continuity
// ---------------------------------------------------------------------------

describe('balance continuity in parseBankWindhoekRows', () => {
  it('drops an irreconcilable row and synthesizes a ledger-gap entry in its place', () => {
    // The IMPOSSIBLE row has amount=999 but the balance only fell by 500.
    // Neither the amount nor its negation agrees with the ledger, so the row
    // is replaced by a ledger_gap synthetic transaction representing the real
    // balance movement (-500).
    const rows = [
      ['Date', 'Tran', 'Branch', 'Description', 'Debit', 'Credit', 'Balance'],
      ['27-05-2026', '106', '40', 'SALARY', '', '1,000.00', '1,000.00'],
      ['28-05-2026', '999', '40', 'IMPOSSIBLE', '', '999.00', '500.00'],
    ];
    const txs = parseBankWindhoekRows(rows);
    // The SALARY row is kept; the IMPOSSIBLE row is dropped and replaced by a
    // ledger_gap entry describing the unexplained 500 movement.
    expect(txs.find(t => t.description === 'SALARY')).toBeDefined();
    expect(txs.find(t => t.description === 'IMPOSSIBLE')).toBeUndefined();
    expect(txs.find(t => t.origin === 'ledger_gap')).toBeDefined();
    expect(txs.find(t => t.origin === 'ledger_gap')!.amount).toBeCloseTo(500, 2);
  });

  it('flips a misclassified credit when the running balance fell', () => {
    // A row filed as a credit but the balance moved downward — it is a debit.
    const rows = [
      ['Date', 'Tran', 'Branch', 'Description', 'Debit', 'Credit', 'Balance'],
      ['01-06-2026', '106', '40', 'SALARY', '', '1,000.00', '1,000.00'],
      ['02-06-2026', '155', '40', 'FEE (WRONG SIDE)', '', '50.00', '950.00'],
    ];
    const txs = parseBankWindhoekRows(rows);
    expect(txs).toHaveLength(2);
    expect(txs[1]!.type).toBe('debit');
  });
});

// ---------------------------------------------------------------------------
// Bug 82 regression: space-separator OCR output ("14 083 91" for N$14,083.91)
// ---------------------------------------------------------------------------

describe('Bug 82 regression: space-separator with lost decimal comma', () => {
  it('"14 083 91" credit is parsed as N$14,083.91 not N$1,408,391', () => {
    // record 82: the SALARY row arrived from Textract with a space where the
    // decimal comma should have been ("14 083 91" for N$14,083.91).
    // Ledger confirms: prior balance 12,090.82; after credit balance 26,174.73.
    // delta = 26174.73 - 12090.82 = 14083.91
    const rows = [
      ['Date', 'Tran', 'Branch', 'Description', 'Debit', 'Credit', 'Balance'],
      ['30-04-2026', '106', '40', 'SALARY', '', '1,380.26', '12,090.82'],
      ['31-07-2026', '106', '40', 'SALARY', '', '14 083 91', '26,174.73'],
    ];
    const txs = parseBankWindhoekRows(rows);
    const salaryCredits = credits(txs).filter(t => t.description === 'SALARY');
    // The July salary must be ~14083.91, not 1408391.
    // Pick the largest credit (the July one; the April credit is 1380.26).
    const julySalary = salaryCredits.reduce((max, t) => t.amount > max.amount ? t : max, salaryCredits[0]!);
    expect(julySalary).toBeDefined();
    expect(julySalary!.amount).toBeLessThan(20000);
    expect(julySalary!.amount).toBeCloseTo(14083.91, 1);
  });

  it('"5 800 00" credit is repaired to N$5,800.00 via ledger', () => {
    const rows = [
      ['Date', 'Tran', 'Branch', 'Description', 'Debit', 'Credit', 'Balance'],
      ['27-05-2026', '106', '40', 'SALARY', '', '1,854.23', '1,854.23'],
      ['15-05-2026', '136', '40', 'ATM 136 REFUND', '', '5 800 00', '7,654.23'],
    ];
    const txs = parseBankWindhoekRows(rows);
    const refund = credits(txs).find(t => t.description.includes('ATM'));
    expect(refund).toBeDefined();
    expect(refund!.amount).toBeLessThan(10000);
    expect(refund!.amount).toBeCloseTo(5800, 1);
  });
});

// ---------------------------------------------------------------------------
// Cascade fix: one irreconcilable row must not kill subsequent rows
// ---------------------------------------------------------------------------

describe('cascade fix: irreconcilable row does not cascade', () => {
  it('keeps valid rows that follow a dropped row', () => {
    // Without the cascade fix, the salary row after the bogus row was dropped.
    const rows = [
      ['Date', 'Tran', 'Branch', 'Description', 'Debit', 'Credit', 'Balance'],
      ['01-06-2026', '106', '40', 'INITIAL', '', '1,000.00', '1,000.00'],
      // Irreconcilable: amount 99,999 but balance only moves by 0.01
      ['02-06-2026', '999', '40', 'BAD ROW', '', '99,999.00', '1,000.01'],
      // Good row — must survive
      ['30-06-2026', '106', '40', 'SALARY', '', '14,083.91', '15,083.92'],
    ];
    const txs = parseBankWindhoekRows(rows);
    expect(txs.find(t => t.description === 'SALARY')).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// No silent generic fallback
// ---------------------------------------------------------------------------

describe('no silent generic fallback', () => {
  it('returns [] rather than delegating to the generic parser on an empty table set', () => {
    const txs = bankWindhoekParser.parseTable([]);
    expect(txs).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Golden fixture: OCR 241 / income verification 66
// ---------------------------------------------------------------------------

describe('golden fixture: OCR 241 / income verification 66', () => {
  const fixturePath = path.join(__dirname, 'fixtures', 'bankWindhoek-241-grid.json');
  const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf-8')) as {
    tables: { tableIndex: number; page: number; colCount: number; rows: string[][] }[];
  };

  const parseAll = (): BankStatementTransaction[] =>
    fixture.tables.flatMap(t => parseBankWindhoekRows(t.rows));

  it('the fixture contains the expected 7-column layout across multiple tables', () => {
    const sevenCol = fixture.tables.filter(t => t.colCount === 7);
    expect(sevenCol.length).toBeGreaterThan(0);
  });

  it('recovers the three genuine salary credits (NAM008 09113237)', () => {
    // Real salary amounts for application 1532 / verification id=66.
    const allCredits = credits(parseAll());
    const amounts = allCredits.map(c => Math.round(c.amount * 100) / 100);

    expect(amounts).toContain(45985.49);
    expect(amounts).toContain(65514.66);
    expect(amounts).toContain(40405.85);
  });

  it('never produces a 100,000 credit (the amount that corrupted verification 66)', () => {
    // Before the fix, "1.000.00" (OCR for N$1,000) was parsed as N$100,000.
    // Balance continuity alone was not present in the old parser so it could
    // not catch this; the fix in normalizeAmountString prevents it up-front.
    const allCredits = credits(parseAll());
    expect(allCredits.every(c => c.amount !== 100000)).toBe(true);
    expect(allCredits.every(c => c.amount < 90000)).toBe(true);
  });

  it('the largest credit is a salary payment, not an OCR artifact', () => {
    const allCredits = credits(parseAll());
    const largest = Math.max(...allCredits.map(c => c.amount));

    // Largest genuine credit is 65,514.66; any parsing artifact would be far larger.
    expect(largest).toBeCloseTo(65514.66, 0);
  });
});
