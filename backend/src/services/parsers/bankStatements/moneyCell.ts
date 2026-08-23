/**
 * Money-shaped cell gate for bank statement parsers.
 *
 * normalizeAmountString() answers "what number is this text?". This module
 * answers the prior question: "is this cell a monetary amount at all?".
 *
 * Textract splits wrapped descriptions across a variable number of cells, so a
 * reference or account number frequently lands in a column a positional parser
 * would otherwise read as an amount. parseFloat('264816626881') succeeds, which
 * is how a 12-digit voucher reference became a N$264-billion credit. Requiring
 * the WHOLE cell to look like printed money, and capping the integer digits at a
 * plausible Namibian ceiling, rejects those cells regardless of layout detection.
 */

import { normalizeAmount } from './amountParsing';

/**
 * NAD 99,999,999.99. Personal-account statements never legitimately exceed this,
 * while every observed bogus reference number is 11 digits or longer.
 */
export const MAX_INTEGER_DIGITS = 8;

/**
 * Whole-cell money shapes:
 *   grouped   1 234 567.89 | 1,462.56 | 1.234.567,89 | 14 083 91 | 5 800 00
 *   ungrouped 150.00 | 13618,66 | 200
 *
 * The trailing-two-digit variant `\d{1,3}(?:[ ,.]\d{3})*[ .]\d{2}` admits
 * space-separated OCR output where the decimal comma was lost and replaced by
 * a space ("14 083 91" for N$14,083.91).  The integer digit cap in
 * parseMoneyCell still prevents reference numbers from slipping through.
 */
const GROUPED_MONEY = /^\d{1,3}(?:[ ,.]\d{3})*(?:[,. ]\d{1,2})?$/;
const PLAIN_MONEY = /^\d+(?:[,. ]\d{1,2})?$/;

const CURRENCY_PREFIX = /^(?:N\$|NAD|ZAR|R)\s*/i;
const CREDIT_SUFFIX = /\s*CR$/i;
const DEBIT_SUFFIX = /\s*DR$/i;

export interface MoneyCell {
  /** Always positive; sign lives in `negative`. */
  value: number;
  /** Parentheses, or a leading/trailing minus. */
  negative: boolean;
  /** Cell carried an explicit "Cr" suffix. */
  explicitCredit: boolean;
  /** Cell carried an explicit "Dr" suffix. */
  explicitDebit: boolean;
  /**
   * The normaliser was uncertain about the separator role (e.g. a single dot
   * before 3 digits could be European decimal or thousands grouping, or a
   * space-separated value whose last group is not 2 digits).  The
   * balance-continuity pass uses this as a hint to prioritise ledger
   * validation for the row.
   */
  ambiguous: boolean;
}

/**
 * Parse a cell only if the entire cell is a monetary amount.
 *
 * Returns null for descriptions, references, account numbers, blank cells and
 * any value exceeding maxIntegerDigits.
 */
export function parseMoneyCell(
  raw: string | undefined | null,
  maxIntegerDigits: number = MAX_INTEGER_DIGITS
): MoneyCell | null {
  if (!raw) return null;

  let s = raw.trim();
  if (s === '') return null;

  // Currency marker must be a prefix, not an incidental letter inside a word.
  s = s.replace(CURRENCY_PREFIX, '').trim();

  let explicitCredit = false;
  let explicitDebit = false;
  if (CREDIT_SUFFIX.test(s)) {
    explicitCredit = true;
    s = s.replace(CREDIT_SUFFIX, '').trim();
  } else if (DEBIT_SUFFIX.test(s)) {
    explicitDebit = true;
    s = s.replace(DEBIT_SUFFIX, '').trim();
  }

  const parenthesised = s.startsWith('(') && s.endsWith(')');
  if (parenthesised) {
    s = s.slice(1, -1).trim();
  }

  const leadingMinus = s.startsWith('-');
  const trailingMinus = s.endsWith('-');
  if (leadingMinus) s = s.slice(1).trim();
  if (trailingMinus) s = s.slice(0, -1).trim();

  if (s === '') return null;
  if (!GROUPED_MONEY.test(s) && !PLAIN_MONEY.test(s)) return null;

  const { normalised, ambiguous } = normalizeAmount(s);
  const value = parseFloat(normalised);
  if (isNaN(value) || !isFinite(value)) return null;

  const integerDigits = (normalised.split('.')[0] || '').replace(/\D/g, '').length;
  if (integerDigits > maxIntegerDigits) return null;

  return {
    value,
    negative: parenthesised || leadingMinus || trailingMinus,
    explicitCredit,
    explicitDebit,
    ambiguous,
  };
}

/** True when the entire cell is a monetary amount within the digit cap. */
export function isMoneyShaped(
  raw: string | undefined | null,
  maxIntegerDigits: number = MAX_INTEGER_DIGITS
): boolean {
  return parseMoneyCell(raw, maxIntegerDigits) !== null;
}

/** Signed convenience wrapper: negative markers produce a negative number. */
export function parseMoneyValue(
  raw: string | undefined | null,
  maxIntegerDigits: number = MAX_INTEGER_DIGITS
): number | null {
  const cell = parseMoneyCell(raw, maxIntegerDigits);
  if (!cell) return null;
  return cell.negative ? -cell.value : cell.value;
}
