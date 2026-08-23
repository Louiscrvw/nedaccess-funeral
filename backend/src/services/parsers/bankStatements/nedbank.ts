/**
 * Nedbank Namibia Statement Parser
 *
 * Layout: Transaction Date | Value Date | Reference No. | Description | Debit | Credit | Balance
 *
 * Textract may emit variable-column-count tables when descriptions wrap.
 * Column positions are resolved from the RIGHT — balance last, credit
 * second-last, debit third-last — matching the Standard Bank approach.
 *
 * Hardened against OCR parse artifacts:
 *   - Money cells parsed through parseMoneyCell (whole-cell shape gate +
 *     8-integer-digit cap) rather than a raw normalizer call.
 *   - Rows validated against the running balance (applyBalanceContinuity).
 *   - No silent fallback to genericParser — returns [] so the caller surfaces
 *     "No credit transactions found in statement" instead.
 */

import type { BankStatementTransaction, BankParser } from './types';
import { parseMoneyCell } from './moneyCell';
import { buildBlockMap, buildGridForTable } from './tableGrid';
import { type DraftTransaction, applyBalanceContinuity } from './balanceContinuity';

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

/** Minimum columns: at least date, description, debit/credit, balance. */
const MIN_COLUMNS = 4;

/**
 * Parse a date string in Nedbank format.
 * Supports DD/MM/YYYY, YYYY-MM-DD and DD MMM YYYY.
 */
export function parseNedbankDate(dateStr: string): Date | null {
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

  // DD MMM YYYY
  const monthName = cleaned.match(/^(\d{1,2})\s+([A-Za-z]{3,})\.?\s+(\d{4})$/);
  if (monthName) {
    const day = parseInt(monthName[1] as string, 10);
    const monthKey = (monthName[2] as string).slice(0, 3).toLowerCase();
    const month = MONTHS[monthKey];
    if (month === undefined) return null;
    const year = parseInt(monthName[3] as string, 10);
    return new Date(year, month, day);
  }

  return null;
}

/** True when a header row is present (contains "date" and "balance" or "debit"). */
function isHeaderRow(row: string[] | undefined): boolean {
  if (!row) return false;
  const joined = row.join(' ').toLowerCase();
  return joined.includes('date') && (joined.includes('balance') || joined.includes('debit'));
}

/**
 * Resolve column positions using header labels, with right-anchored fallbacks.
 *
 * Nedbank statements have a Transaction Date column (the one used for income
 * dating) and a Value Date column.  When headers are found, prefer the column
 * that contains both "transaction" and "date" as the date column; otherwise
 * default to column 0.
 *
 * The Description column is resolved directly when a header label is present,
 * so that Reference No. and Value Date columns are not included in descriptions.
 */
function resolveColumns(
  header: string[],
  n: number,
): { dateCol: number; descCol: number | null; debitCol: number; creditCol: number; balanceCol: number } {
  const h = header.map(x => x.toLowerCase());

  // Prefer "transaction date" over plain "date" (avoids picking value date)
  let dateCol = h.findIndex(x => x.includes('transaction') && x.includes('date'));
  if (dateCol === -1) dateCol = h.findIndex(x => x.includes('date'));

  let descCol = h.findIndex(x => x.includes('description') || x.includes('particular'));
  let debitCol = h.findIndex(x => x.includes('debit') || x.includes('money out'));
  let creditCol = h.findIndex(x => x.includes('credit') || x.includes('money in'));
  let balanceCol = h.findIndex(x => x.includes('balance'));

  // Right-anchored fallbacks
  if (balanceCol === -1) balanceCol = n - 1;
  if (creditCol === -1) creditCol = n - 2;
  if (debitCol === -1) debitCol = n - 3;
  if (dateCol === -1) dateCol = 0;

  return {
    dateCol,
    descCol: descCol === -1 ? null : descCol,
    debitCol,
    creditCol,
    balanceCol,
  };
}

function buildDescription(
  row: string[],
  descCol: number | null,
  dateCol: number,
  firstMoneyCol: number,
): string {
  if (descCol !== null && descCol < row.length) {
    return (row[descCol] || '').trim();
  }
  return row
    .slice(dateCol + 1, firstMoneyCol)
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
export function parseNedbankRows(rows: string[][]): BankStatementTransaction[] {
  if (!rows || rows.length === 0) return [];

  const headerPresent = isHeaderRow(rows[0]);
  const dataRows = (headerPresent ? rows.slice(1) : rows).filter((r): r is string[] => Array.isArray(r));
  if (dataRows.length === 0) return [];

  const sampleWidth = (rows[0] || dataRows[0] || []).length;
  const { dateCol, descCol, debitCol, creditCol, balanceCol } = resolveColumns(
    headerPresent ? (rows[0] as string[]) : new Array(sampleWidth).fill(''),
    sampleWidth,
  );

  const drafts: DraftTransaction[] = [];

  for (const row of dataRows) {
    if (!row) continue;
    const n = row.length;
    if (n < MIN_COLUMNS) continue;

    const date = parseNedbankDate(row[dateCol] || '');
    if (!date) continue;

    const balanceCellIdx = balanceCol < n ? balanceCol : n - 1;
    const balanceCell = parseMoneyCell(row[balanceCellIdx]);
    if (!balanceCell) continue;
    const balance = balanceCell.negative ? -balanceCell.value : balanceCell.value;

    const effectiveDebitCol = debitCol < n ? debitCol : n - 3;
    const effectiveCreditCol = creditCol < n ? creditCol : n - 2;

    const rawDebitText = (row[effectiveDebitCol] || '').trim();
    const rawCreditText = (row[effectiveCreditCol] || '').trim();
    const debit = parseMoneyCell(rawDebitText);
    const credit = parseMoneyCell(rawCreditText);

    let amount: number;
    let type: 'credit' | 'debit';
    let rawAmountText: string;
    let ambiguousAmount: boolean;

    if (credit && !debit) {
      amount = credit.value;
      type = 'credit';
      rawAmountText = rawCreditText;
      ambiguousAmount = credit.ambiguous;
    } else if (debit && !credit) {
      amount = debit.value;
      type = 'debit';
      rawAmountText = rawDebitText;
      ambiguousAmount = debit.ambiguous;
    } else if (debit && credit) {
      amount = debit.value;
      type = 'debit';
      rawAmountText = rawDebitText;
      ambiguousAmount = debit.ambiguous;
    } else {
      continue;
    }

    if (amount === 0) continue;

    const firstMoneyCol = Math.min(effectiveDebitCol, effectiveCreditCol, balanceCellIdx);
    const description = buildDescription(row, descCol, dateCol, firstMoneyCol);

    drafts.push({ date, description, amount, type, balance, rawAmountText, ambiguousAmount });
  }

  return applyBalanceContinuity(drafts);
}

/**
 * Nedbank-specific parser implementation.
 *
 * Deliberately does NOT fall back to genericParser.  That fallback silently
 * handed whole statements to a positional parser that could map reference
 * numbers as credits; returning [] lets income verification raise
 * "No credit transactions found in statement" instead.
 */
export const nedbankParser: BankParser = {
  bankType: 'nedbank',
  bankNames: ['nedbank', 'nedbank namibia', 'ned bank'],

  parseTable(tableBlocks: any[]): BankStatementTransaction[] {
    const transactions: BankStatementTransaction[] = [];

    const blockMap = buildBlockMap(tableBlocks);
    const tables = tableBlocks.filter(b => b.BlockType === 'TABLE');

    for (const table of tables) {
      const grid = buildGridForTable(table, blockMap);
      if (grid.length === 0) continue;
      transactions.push(...parseNedbankRows(grid));
    }

    if (transactions.length === 0) {
      console.warn('[NEDBANK_PARSER] No transactions parsed; not falling back to generic parser');
    }

    return transactions;
  },
};

export default nedbankParser;
