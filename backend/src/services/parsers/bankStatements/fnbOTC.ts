/**
 * FNB Namibia Over-the-Counter / Interim Statement Parser
 *
 * Handles the printed "Gold Lifestyle Account" / interim-statement format issued
 * at FNB branches.  AWS Textract produces unreliable TABLE/CELL output for this
 * layout because the SERVICE FEE and DATE columns share a very narrow horizontal
 * gap (~1.4% of page width), causing Textract to merge them in the table grid
 * inconsistently.  At LINE-block granularity the merge does not exist — each
 * token is a separate block.
 *
 * Statement column order (left → right):
 *   DESCRIPTION | TRANSACTION AMOUNT | SERVICE FEE | DATE | ACCOUNT BALANCE
 *
 * Design decisions:
 *   - Operates on LINE blocks only; the TABLE/CELL grid is never used.
 *   - Fields are identified by token shape (money, MM/DD date, plain text)
 *     rather than column index, so Textract's inconsistent column merging does
 *     not cause mis-assignment.
 *   - Money column bands (amount / fee / balance) are self-calibrated by
 *     clustering the right-edge positions of all money tokens in the
 *     transaction window.  No hardcoded coordinates.
 *   - The year is derived from the "BALANCE AS AT" header line and propagated
 *     newest-to-oldest, decrementing when month increases (year boundary).
 *   - MM > 12 is rejected outright, preventing the silent roll-over present in
 *     fnb.ts parseFNBDate.
 *   - Service fees are excluded from transactions (they do not appear in the
 *     running balance movement on the same row).
 *   - applyBalanceContinuity is run over all rows in document order (the ledger
 *     is continuous across pages, unlike the per-table usage elsewhere).
 *   - Returns [] rather than falling back to genericParser, consistent with
 *     standardBank and bankWindhoek.
 */

import type { BankStatementTransaction, BankParser } from './types';
import { parseMoneyCell } from './moneyCell';
import { applyBalanceContinuity, BALANCE_TOLERANCE, type DraftTransaction } from './balanceContinuity';
import {
  extractLineTokens,
  groupIntoRows,
  clusterBandCenters,
  type LineToken,
} from './lineGeometry';

// ---------------------------------------------------------------------------
// Patterns
// ---------------------------------------------------------------------------

/** Short date printed on transaction rows: MM/DD (no year). */
const MM_DD_RE = /^(\d{1,2})\/(\d{1,2})$/;

/**
 * Textract-merged SERVICE FEE + DATE token.
 *
 * The SERVICE FEE and DATE columns are separated by only ~1.4% of page width.
 * Textract sometimes collapses both into one LINE block, producing text like
 * "14.50 06/24" or "5.00 06/26".  The fee precedes the date, separated by a
 * single space.  We silently discard the fee and extract only the date, which
 * is the same strategy as for standalone fee tokens (they are always dropped).
 */
const MERGED_FEE_DATE_RE = /^[\d,.]+[-+]?\s+(\d{1,2}\/\d{1,2})$/;

/**
 * Trailing double-minus OCR artifact pattern.
 *
 * Textract occasionally reads the minus sign in the TRANSACTION AMOUNT column
 * and a stray mark from the adjacent SERVICE FEE / DATE column as "6.00- -"
 * instead of "6.00-".  Stripping the trailing " -" normalises the token so
 * parseMoneyCell can accept it.
 */
const TRAILING_DOUBLE_MINUS_RE = /\s+-\s*$/;

/**
 * Leading decimal point without a leading zero, e.g. ".80-" → "0.80-".
 *
 * Textract occasionally drops the leading "0" from sub-unit amounts such as
 * "0.80" (TRANSACTION DUTY), producing ".80" which parseMoneyCell rejects.
 */
const LEADING_DOT_RE = /^\./;

/** Full date printed on the "BALANCE AS AT" line: YYYY/MM/DD or YYYY-MM-DD. */
const FULL_DATE_RE = /^(\d{4})[\/\-](\d{2})[\/\-](\d{2})$/;

// ---------------------------------------------------------------------------
// Header detection
// ---------------------------------------------------------------------------

/**
 * Locate the "BALANCE AS AT" anchor line on page 1 and extract the year,
 * month, and day.
 *
 * The anchor is the only source of the year for all transaction rows.
 * Returns null when the line cannot be found — the parser returns [] in that
 * case rather than guessing.
 */
export function detectAnchorDate(
  tokens: LineToken[],
): { year: number; month: number; day: number } | null {
  const anchorToken = tokens.find(
    t => t.text.toUpperCase() === 'BALANCE AS AT',
  );
  if (!anchorToken) return null;

  // Find a token on the same row matching YYYY/MM/DD.
  const dateToken = tokens.find(t => {
    if (Math.abs(t.top - anchorToken.top) > 0.012) return false;
    if (t.page !== anchorToken.page) return false;
    return FULL_DATE_RE.test(t.text.trim());
  });
  if (!dateToken) return null;

  const m = dateToken.text.trim().match(FULL_DATE_RE);
  if (!m) return null;

  return {
    year: parseInt(m[1]!, 10),
    month: parseInt(m[2]!, 10),
    day: parseInt(m[3]!, 10),
  };
}

/**
 * Return the Top coordinate at which the transaction window begins on a page.
 *
 * The column-header row contains "BALANCE" as an exact (trimmed, upper-cased)
 * LINE — distinct from "BALANCE AS AT" which is a multi-word line.  The
 * transaction window starts 0.030 below the topmost such header on the page.
 *
 * Returns 0 when no header is found (treat the whole page as transactions).
 */
export function detectTransactionWindowStart(pageTokens: LineToken[]): number {
  const headers = pageTokens
    .filter(t => t.text.trim().toUpperCase() === 'BALANCE')
    .sort((a, b) => a.top - b.top);

  if (headers.length === 0) return 0;
  return headers[0]!.top + 0.030;
}

// ---------------------------------------------------------------------------
// Column-band classification
// ---------------------------------------------------------------------------

/**
 * Classify a money token's role from its right-edge position and the
 * pre-computed band centers.
 *
 * The leftmost band is the transaction amount, the rightmost is the running
 * balance, and any band between them is a service fee (discarded).
 */
function classifyMoneyBand(
  rightEdge: number,
  bands: number[],
): 'amount' | 'fee' | 'balance' {
  if (bands.length < 2) return 'balance';

  let nearestIdx = 0;
  let nearestDist = Math.abs(rightEdge - bands[0]!);
  for (let i = 1; i < bands.length; i++) {
    const d = Math.abs(rightEdge - bands[i]!);
    if (d < nearestDist) {
      nearestDist = d;
      nearestIdx = i;
    }
  }

  if (nearestIdx === bands.length - 1) return 'balance';
  if (nearestIdx === 0) return 'amount';
  return 'fee';
}

// ---------------------------------------------------------------------------
// Date resolution
// ---------------------------------------------------------------------------

/**
 * Mutable state carried through the row loop.
 *
 * Rows are processed newest-to-oldest (FNB OTC statements print newest first).
 * When month increases relative to the previous row, a year boundary has been
 * crossed and year is decremented.
 */
export interface DateState {
  year: number;
  prevMonth: number;
}

/**
 * Parse a short "MM/DD" date token, resolving the year from state.
 *
 * Mutates state.year and state.prevMonth in place.
 * Returns null for tokens that do not match or produce an impossible date.
 */
export function parseFnbOtcDate(raw: string, state: DateState): Date | null {
  const m = raw.trim().match(MM_DD_RE);
  if (!m) return null;

  const month = parseInt(m[1]!, 10);
  const day = parseInt(m[2]!, 10);

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  // Newest-first ordering: a higher month means we stepped back across a year.
  if (month > state.prevMonth) {
    state.year -= 1;
  }
  state.prevMonth = month;

  const date = new Date(state.year, month - 1, day);
  // Guard against dates that roll over (e.g. Feb 30 becomes Mar 2).
  if (date.getMonth() !== month - 1 || date.getDate() !== day) return null;

  return date;
}

// ---------------------------------------------------------------------------
// Balance-sign repair
// ---------------------------------------------------------------------------

/**
 * Pre-pass that corrects balance-column OCR errors before applyBalanceContinuity.
 *
 * Textract occasionally drops the trailing minus on a balance value, making an
 * overdraft balance appear positive (e.g. "1,904.63" instead of "1,904.63-").
 * That single error cascades to drop every subsequent row from
 * applyBalanceContinuity because prevBal never advances past the broken row.
 *
 * Strategy: walk the drafts oldest-to-newest (reversed from collection order).
 * For each row that fails the normal continuity check, try the balance negated.
 * If the negated balance fits the chain, repair the draft in-place.
 * Rows that fail both signs (e.g. ENDO failed-collection rows) are kept
 * unchanged; applyBalanceContinuity drops them later without breaking the
 * chain because prevBal is not updated for them here.
 */
function repairBalanceSigns(drafts: DraftTransaction[]): DraftTransaction[] {
  if (drafts.length < 2) return drafts;

  const ordered = [...drafts].reverse(); // oldest-first
  const repaired: DraftTransaction[] = [];
  let prevBal: number | null = null;

  for (const draft of ordered) {
    if (prevBal === null) {
      repaired.push(draft);
      prevBal = draft.balance;
      continue;
    }

    const delta = draft.balance - prevBal;
    const signed = draft.type === 'credit' ? draft.amount : -draft.amount;

    if (
      Math.abs(delta - signed) <= BALANCE_TOLERANCE ||
      Math.abs(delta + signed) <= BALANCE_TOLERANCE
    ) {
      // Balance is correct as-is (debit/credit flip handled by
      // applyBalanceContinuity).
      repaired.push(draft);
      prevBal = draft.balance;
    } else {
      const negBal = -draft.balance;
      const negDelta = negBal - prevBal;
      if (
        Math.abs(negDelta - signed) <= BALANCE_TOLERANCE ||
        Math.abs(negDelta + signed) <= BALANCE_TOLERANCE
      ) {
        // Negated balance fits: OCR dropped the minus sign on this balance.
        const fixed = { ...draft, balance: negBal };
        repaired.push(fixed);
        prevBal = negBal;
      } else {
        // Neither sign reconciles (e.g., a failed ENDO collection attempt
        // where the balance did not change). Keep as-is so applyBalanceContinuity
        // can drop it cleanly; crucially, prevBal is NOT updated, so the
        // chain resumes from the last valid balance.
        repaired.push(draft);
      }
    }
  }

  return repaired.reverse(); // restore newest-first order for applyBalanceContinuity
}

// ---------------------------------------------------------------------------
// Core parser
// ---------------------------------------------------------------------------

/**
 * Parse an FNB OTC statement from a flat array of LINE tokens.
 *
 * Exposed separately from parseTable so tests can supply hand-crafted token
 * arrays without constructing Textract JSON.
 */
export function parseFnbOtcLines(tokens: LineToken[]): BankStatementTransaction[] {
  // -----------------------------------------------------------------------
  // 1. Anchor date — required for year resolution
  // -----------------------------------------------------------------------
  const anchor = detectAnchorDate(tokens);
  if (!anchor) {
    console.warn('[FNB_OTC_PARSER] BALANCE AS AT anchor not found; returning []');
    return [];
  }

  // -----------------------------------------------------------------------
  // 2. Identify transaction window per page
  // -----------------------------------------------------------------------
  const pages = [...new Set(tokens.map(t => t.page))].sort((a, b) => a - b);

  /** Tokens in the transaction window across all pages, in document order. */
  const txnTokens: LineToken[] = [];
  for (const page of pages) {
    const pageTokens = tokens.filter(t => t.page === page);
    const windowStart = detectTransactionWindowStart(pageTokens);
    const below = windowStart > 0
      ? pageTokens.filter(t => t.top > windowStart)
      : pageTokens;
    txnTokens.push(...below);
  }

  // -----------------------------------------------------------------------
  // 3. Self-calibrate column bands from money right-edge positions
  // -----------------------------------------------------------------------
  //
  // The FNB OTC format prints a 4-digit branch code ("0458") on some rows at
  // the far left of the page (right-edge ≈ 0.07), well outside any money
  // column.  parseMoneyCell accepts it as a valid 4-digit integer, which would
  // introduce a spurious leftmost band and reclassify the genuine transaction
  // amount column as a fee (middle band), causing the parser to discard all
  // amounts.  Filtering to right-edge > 0.40 safely excludes all tokens that
  // lie left of the TRANSACTION AMOUNT column (verified: right-edge ≈ 0.52).
  const MIN_MONEY_COLUMN_RIGHT_EDGE = 0.40;

  const moneyRightEdges = txnTokens
    .filter(t => t.rightEdge >= MIN_MONEY_COLUMN_RIGHT_EDGE && parseMoneyCell(t.text) !== null)
    .map(t => t.rightEdge);

  if (moneyRightEdges.length === 0) {
    console.warn('[FNB_OTC_PARSER] No money tokens in transaction window; returning []');
    return [];
  }

  const bands = clusterBandCenters(moneyRightEdges);

  if (bands.length < 2) {
    console.warn(`[FNB_OTC_PARSER] Expected ≥2 money column bands, got ${bands.length}; returning []`);
    return [];
  }

  // -----------------------------------------------------------------------
  // 4. Parse rows page by page
  // -----------------------------------------------------------------------
  const state: DateState = { year: anchor.year, prevMonth: anchor.month };
  const drafts: DraftTransaction[] = [];

  for (const page of pages) {
    const pageTokens = tokens.filter(t => t.page === page);
    const windowStart = detectTransactionWindowStart(pageTokens);
    const txnPageTokens = windowStart > 0
      ? pageTokens.filter(t => t.top > windowStart)
      : pageTokens;

    const rows = groupIntoRows(txnPageTokens);

    for (const row of rows) {
      let dateToken: LineToken | null = null;
      let amountToken: LineToken | null = null;
      let balanceToken: LineToken | null = null;
      const descTokens: LineToken[] = [];

      // Sort left-to-right so the rightmost token in each band wins when
      // multiple tokens map to the same band (e.g. branch code "0458" at
      // far-left is overwritten by the genuine transaction amount to its right).
      const sortedRow = [...row].sort((a, b) => a.left - b.left);

      for (const token of sortedRow) {
        if (!token.text) continue;

        // Normalise OCR artifacts before parsing:
        //   • "6.00- -" → "6.00-"  (trailing double-minus)
        //   • ".80-"    → "0.80-"  (missing leading zero)
        const normalizedText = token.text
          .replace(TRAILING_DOUBLE_MINUS_RE, '')
          .replace(LEADING_DOT_RE, '0.');
        const normalizedToken: LineToken = normalizedText === token.text
          ? token
          : { ...token, text: normalizedText };

        const money = parseMoneyCell(normalizedToken.text);
        if (money !== null) {
          const band = classifyMoneyBand(normalizedToken.rightEdge, bands);
          if (band === 'balance') {
            balanceToken = normalizedToken;
          } else if (band === 'amount') {
            amountToken = normalizedToken;
          }
          // fee tokens are intentionally dropped
          continue;
        }

        if (MM_DD_RE.test(token.text.trim())) {
          dateToken = token;
          continue;
        }

        // Textract occasionally merges the SERVICE FEE and DATE columns into
        // one LINE block (e.g. "14.50 06/24") when the gap between those two
        // columns is too narrow.  Extract only the date part; the fee is
        // discarded, consistent with how standalone fee tokens are handled.
        const mergedMatch = MERGED_FEE_DATE_RE.exec(token.text.trim());
        if (mergedMatch) {
          dateToken = { ...token, text: mergedMatch[1]! };
          continue;
        }

        descTokens.push(token);
      }

      if (!dateToken || !amountToken || !balanceToken) continue;

      const date = parseFnbOtcDate(dateToken.text, state);
      if (!date) continue;

      const balanceCell = parseMoneyCell(balanceToken.text);
      if (!balanceCell) continue;
      const balance = balanceCell.negative ? -balanceCell.value : balanceCell.value;

      const amountCell = parseMoneyCell(amountToken.text);
      if (!amountCell || amountCell.value === 0) continue;

      const isDebit = amountCell.negative || amountCell.explicitDebit;

      const description = descTokens
        .sort((a, b) => a.left - b.left)
        .map(t => t.text)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();

      drafts.push({
        date,
        description,
        amount: amountCell.value,
        type: isDebit ? 'debit' : 'credit',
        balance,
        rawAmountText: amountToken.text,
        ambiguousAmount: amountCell.ambiguous,
      });
    }
  }

  if (drafts.length === 0) {
    console.warn('[FNB_OTC_PARSER] No transactions parsed; returning []');
    return [];
  }

  // Repair OCR errors in the balance column (e.g. missing trailing minus)
  // before the stricter applyBalanceContinuity pass runs.
  const repairedDrafts = repairBalanceSigns(drafts);
  return applyBalanceContinuity(repairedDrafts);
}

// ---------------------------------------------------------------------------
// BankParser implementation
// ---------------------------------------------------------------------------

export const fnbOtcParser: BankParser = {
  bankType: 'fnb_otc',
  // Routing is structural (isFnbOtcStructure in index.ts), not by bank name.
  bankNames: [],

  parseTable(allBlocks: any[]): BankStatementTransaction[] {
    const tokens = extractLineTokens(allBlocks);
    if (tokens.length === 0) return [];
    return parseFnbOtcLines(tokens);
  },
};

export default fnbOtcParser;
