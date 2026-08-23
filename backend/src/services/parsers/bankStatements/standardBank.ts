/**
 * Standard Bank Namibia Statement Parser
 *
 * Layout (confirmed against real Textract output):
 *   Date | Description | Debits | Credits | Balance
 *
 * Textract emits one TABLE per page region and wraps long descriptions across a
 * variable number of cells, so the same statement yields 5-, 6- and 7-column
 * tables. Column positions are therefore resolved from the RIGHT — balance is
 * always last, credits second-last, debits third-last — and everything between
 * the date and the money columns is description. A fixed `amountCol` cannot work.
 *
 * A single-amount layout (Date | Description | Amount | Balance, sign carried by
 * a trailing '-') is still supported and selected by the layout cascade.
 */

import type { BankStatementTransaction, BankParser } from './types';
import { parseMoneyCell, isMoneyShaped } from './moneyCell';
import { buildBlockMap, buildGridForTable, getLineTexts } from './tableGrid';
import {
  type DraftTransaction,
  applyBalanceContinuity,
  BALANCE_TOLERANCE,
  MIN_EXPLICABLE_RATIO,
  MIN_PAIRS_TO_JUDGE_BALANCE_COLUMN,
  continuityScore,
} from './balanceContinuity';

export type StandardBankLayout = 'debit_credit' | 'single_amount';

/** Minimum columns needed to carry date, description, debit, credit, balance. */
const MIN_DEBIT_CREDIT_COLUMNS = 5;

/** Minimum columns needed to carry date, description, amount, balance. */
const MIN_SINGLE_AMOUNT_COLUMNS = 4;

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

/** Two-digit years below this map to 2000s, at or above to 1900s. */
const CENTURY_PIVOT = 50;

function expandTwoDigitYear(yy: number): number {
  return yy < CENTURY_PIVOT ? 2000 + yy : 1900 + yy;
}

/**
 * Parse a Standard Bank date cell.
 *
 * Supports DD/MM/YYYY, DD/MM/YY, YYYY-MM-DD, DD MMM YYYY and DD MMM YY.
 * The two-digit-year forms matter: real statements print "05 Aug 26", and
 * rejecting them caused every row to be skipped.
 */
export function parseStandardBankDate(dateStr: string): Date | null {
  if (!dateStr) return null;

  const cleaned = dateStr.trim();

  // DD/MM/YYYY or DD-MM-YYYY
  const numericFull = cleaned.match(/^(\d{1,2})[/\-](\d{1,2})[/\-](\d{4})$/);
  if (numericFull) {
    const day = parseInt(numericFull[1] as string, 10);
    const month = parseInt(numericFull[2] as string, 10) - 1;
    const year = parseInt(numericFull[3] as string, 10);
    return new Date(year, month, day);
  }

  // YYYY-MM-DD or YYYY/MM/DD
  const isoLike = cleaned.match(/^(\d{4})[/\-](\d{1,2})[/\-](\d{1,2})$/);
  if (isoLike) {
    const year = parseInt(isoLike[1] as string, 10);
    const month = parseInt(isoLike[2] as string, 10) - 1;
    const day = parseInt(isoLike[3] as string, 10);
    return new Date(year, month, day);
  }

  // DD/MM/YY or DD-MM-YY
  const numericShort = cleaned.match(/^(\d{1,2})[/\-](\d{1,2})[/\-](\d{2})$/);
  if (numericShort) {
    const day = parseInt(numericShort[1] as string, 10);
    const month = parseInt(numericShort[2] as string, 10) - 1;
    const year = expandTwoDigitYear(parseInt(numericShort[3] as string, 10));
    return new Date(year, month, day);
  }

  // DD MMM YYYY or DD MMM YY
  const monthName = cleaned.match(/^(\d{1,2})\s+([A-Za-z]{3,})\.?\s+(\d{2}|\d{4})$/);
  if (monthName) {
    const day = parseInt(monthName[1] as string, 10);
    const monthKey = (monthName[2] as string).slice(0, 3).toLowerCase();
    const month = MONTHS[monthKey];
    if (month === undefined) return null;

    const rawYear = monthName[3] as string;
    const year = rawYear.length === 2
      ? expandTwoDigitYear(parseInt(rawYear, 10))
      : parseInt(rawYear, 10);

    return new Date(year, month, day);
  }

  return null;
}

/**
 * Choose the layout from column-header labels, wherever they were found.
 * Returns null when the labels are not conclusive.
 */
function layoutFromLabels(labels: string[]): StandardBankLayout | null {
  const joined = labels.map(l => l.toLowerCase());
  const hasDebit = joined.some(l => l.includes('debit') || l.includes('withdrawal'));
  const hasCredit = joined.some(l => l.includes('credit') || l.includes('deposit'));
  if (hasDebit && hasCredit) return 'debit_credit';

  const hasAmount = joined.some(l => l.includes('amount'));
  if (hasAmount) return 'single_amount';

  return null;
}

/**
 * Detect the layout from LINE blocks.
 *
 * On these statements the column headers are printed above the table, so
 * Textract emits them as LINE blocks and row 0 of the TABLE is already a
 * transaction. That is precisely the case the in-table header lookup misses.
 */
export function detectLayoutFromLines(blocks: any[]): StandardBankLayout | null {
  const labels = getLineTexts(blocks)
    .map(t => t.trim().toLowerCase())
    .filter(t => t.length > 0 && t.length <= 20);
  return layoutFromLabels(labels);
}

/** True when the row looks like a column-header row rather than a transaction. */
function isHeaderRow(row: string[] | undefined): boolean {
  if (!row) return false;
  const joined = row.join(' ').toLowerCase();
  return joined.includes('date') && (joined.includes('balance') || joined.includes('amount') || joined.includes('debit'));
}

/**
 * Infer the layout from the data itself.
 *
 * In a debit/credit layout exactly one of the two money columns is populated per
 * row and the other is blank; in a single-amount layout the cell three from the
 * right is description text.
 */
function inferLayoutFromRows(rows: string[][]): StandardBankLayout | null {
  let debitCredit = 0;
  let singleAmount = 0;

  for (const row of rows) {
    if (!row) continue;
    const n = row.length;
    if (n < MIN_SINGLE_AMOUNT_COLUMNS) continue;
    if (!isMoneyShaped(row[n - 1])) continue;

    if (n >= MIN_DEBIT_CREDIT_COLUMNS) {
      const debitFilled = isMoneyShaped(row[n - 3]);
      const creditFilled = isMoneyShaped(row[n - 2]);
      const debitBlank = (row[n - 3] || '').trim() === '';
      const creditBlank = (row[n - 2] || '').trim() === '';

      if ((debitFilled && creditBlank) || (creditFilled && debitBlank)) {
        debitCredit++;
        continue;
      }
    }

    const amountFilled = isMoneyShaped(row[n - 2]);
    const thirdIsText = !isMoneyShaped(row[n - 3]) && (row[n - 3] || '').trim() !== '';
    if (amountFilled && thirdIsText) singleAmount++;
  }

  if (debitCredit === 0 && singleAmount === 0) return null;
  return debitCredit >= singleAmount ? 'debit_credit' : 'single_amount';
}

function buildDescription(cells: string[]): string {
  return cells
    .map(c => (c || '').trim())
    .filter(c => c !== '')
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}


/**
 * Parse one table's cell grid into transactions.
 *
 * Exposed separately from parseTable so tests can supply a plain string[][]
 * fixture instead of Textract block JSON.
 */
export function parseStandardBankRows(
  rows: string[][],
  layoutHint?: StandardBankLayout
): BankStatementTransaction[] {
  if (!rows || rows.length === 0) return [];

  const headerPresent = isHeaderRow(rows[0]);
  const dataRows = (headerPresent ? rows.slice(1) : rows).filter((r): r is string[] => Array.isArray(r));
  if (dataRows.length === 0) return [];

  const layout =
    (headerPresent ? layoutFromLabels(rows[0] as string[]) : null) ??
    layoutHint ??
    inferLayoutFromRows(dataRows) ??
    'debit_credit';

  const minColumns = layout === 'debit_credit' ? MIN_DEBIT_CREDIT_COLUMNS : MIN_SINGLE_AMOUNT_COLUMNS;
  const drafts: DraftTransaction[] = [];

  for (const row of dataRows) {
    if (!row) continue;
    const n = row.length;
    if (n < minColumns) continue;

    const date = parseStandardBankDate(row[0] || '');
    if (!date) continue;

    // Every other Namibian parser requires a running balance; so does this one.
    const balanceCell = parseMoneyCell(row[n - 1]);
    if (!balanceCell) continue;
    const balance = balanceCell.negative ? -balanceCell.value : balanceCell.value;

    if (layout === 'debit_credit') {
      const rawDebitText = (row[n - 3] || '').trim();
      const rawCreditText = (row[n - 2] || '').trim();
      const debit = parseMoneyCell(rawDebitText);
      const credit = parseMoneyCell(rawCreditText);
      const description = buildDescription(row.slice(1, n - 3));

      let amount: number;
      let type: 'credit' | 'debit';
      let rawAmountText: string;
      let ambiguousAmount: boolean;

      if (debit && !credit) {
        amount = debit.value;
        type = 'debit';
        rawAmountText = rawDebitText;
        ambiguousAmount = debit.ambiguous;
      } else if (credit && !debit) {
        amount = credit.value;
        type = 'credit';
        rawAmountText = rawCreditText;
        ambiguousAmount = credit.ambiguous;
      } else if (debit && credit) {
        // Ambiguous. Treat as a debit so a stray value can never inflate income;
        // the balance-continuity pass corrects the sign when the ledger disagrees.
        amount = debit.value;
        type = 'debit';
        rawAmountText = rawDebitText;
        ambiguousAmount = debit.ambiguous;
      } else {
        continue;
      }

      if (amount === 0) continue;
      drafts.push({ date, description, amount, type, balance, rawAmountText, ambiguousAmount });
    } else {
      const rawAmountText = (row[n - 2] || '').trim();
      const amountCell = parseMoneyCell(rawAmountText);
      if (!amountCell) continue;
      if (amountCell.value === 0) continue;

      const description = buildDescription(row.slice(1, n - 2));
      const isDebit = amountCell.explicitDebit || (amountCell.negative && !amountCell.explicitCredit);

      drafts.push({
        date,
        description,
        amount: amountCell.value,
        type: isDebit ? 'debit' : 'credit',
        balance,
        rawAmountText,
        ambiguousAmount: amountCell.ambiguous,
      });
    }
  }

  return applyBalanceContinuity(drafts);
}

/**
 * Standard Bank-specific parser implementation.
 *
 * Deliberately does NOT fall back to genericParser. That fallback silently
 * handed whole statements to a positional parser that mapped reference numbers
 * as credits; returning [] instead lets income verification raise
 * "No credit transactions found in statement".
 */
export const standardBankParser: BankParser = {
  bankType: 'standard_bank',
  bankNames: ['standard bank', 'standard bank namibia', 'stanbic', 'sbsa'],

  parseTable(tableBlocks: any[]): BankStatementTransaction[] {
    const transactions: BankStatementTransaction[] = [];

    const blockMap = buildBlockMap(tableBlocks);
    const tables = tableBlocks.filter(b => b.BlockType === 'TABLE');

    // Headers usually sit above the table as LINE blocks, so resolve the layout
    // once for the document and let each table override it if it has its own.
    const layoutHint = detectLayoutFromLines(tableBlocks) ?? undefined;

    for (const table of tables) {
      const grid = buildGridForTable(table, blockMap);
      if (grid.length === 0) continue;
      transactions.push(...parseStandardBankRows(grid, layoutHint));
    }

    if (transactions.length === 0) {
      console.warn('[STANDARD_BANK_PARSER] No transactions parsed; not falling back to generic parser');
    }

    return transactions;
  },
};

export default standardBankParser;
