/**
 * Balance-continuity check shared across bank-specific parsers.
 *
 * A statement records every movement twice: once as a printed amount, once as
 * a step in the running balance column.  OCR errors in the two recordings are
 * uncorrelated, so the balance column is the authoritative source of truth when
 * the two disagree.
 *
 * The algorithm:
 *   1. Determine chronological ordering by comparing forward vs. reverse
 *      continuity scores (unchanged from original behaviour).
 *   2. Process rows in chronological order with a running ledger.
 *   3. For each row:
 *        a. Agrees with ledger: keep, mark origin = 'parsed'.
 *        b. Sign disagrees: flip type, mark origin = 'sign_corrected'.
 *        c. Disagreement with digit match: repair amount from ledger,
 *           mark origin = 'repaired'.
 *        d. Disagreement without digit match: synthesize an unattributed
 *           ledger-gap transaction (origin = 'ledger_gap'), drop the
 *           irreconcilable row.
 *        e. After ANY outcome, re-anchor previousBalance to the current
 *           row's printed balance — this is the cascade fix.  The original
 *           bug kept previousBalance stale on a drop, which caused every
 *           subsequent row in the same table to fail continuity too.
 *
 * Digit-match rule for repair (case c):
 *   Strip all non-digits from the raw cell text and from the centesimal
 *   representation of the ledger delta.  Accept the repair only when they
 *   are identical.  Examples:
 *     "14 083 91" → "1408391" == round(14083.91 × 100) = "1408391" ✓
 *     "1.000.00"  → "100000"  == round(1000.00  × 100) = "100000"  ✓
 *     "5 800 00"  → "580000"  == round(5800.00   × 100) = "580000"  ✓
 *   The ledger can never invent an amount the statement did not print.
 *
 * Originally private to standardBank.ts.  Extracted here so Bank Windhoek,
 * Nedbank, FNB OTC and future parsers share the same proven implementation.
 */

import type { BankStatementTransaction } from './types';

/**
 * A parsed row that also carries the running balance from the statement plus
 * optional repair context used by applyBalanceContinuity.
 */
export interface DraftTransaction extends BankStatementTransaction {
  balance: number;
  /**
   * The raw OCR text of the amount cell before any normalisation.
   * When present, enables digit-matched amount repair.
   */
  rawAmountText?: string;
  /** The raw OCR text of the balance cell (for future balance repair). */
  rawBalanceText?: string;
  /** Propagated from parseMoneyCell — the normaliser was uncertain. */
  ambiguousAmount?: boolean;
}

/** Balance continuity tolerance, in currency units. */
export const BALANCE_TOLERANCE = 0.05;

/**
 * Below this share of explicable pairs the column is not behaving like a
 * running balance, so it is not evidence we can drop rows on.
 * Only applied once there are enough pairs to judge.
 */
export const MIN_EXPLICABLE_RATIO = 0.5;
export const MIN_PAIRS_TO_JUDGE_BALANCE_COLUMN = 3;

/**
 * Score a candidate ordering.
 *
 * `strict` counts pairs where the amount and its sign both agree with the
 * balance movement; `explicable` also counts pairs that would agree if the
 * debit/credit classification were flipped.
 */
export function continuityScore(sequence: DraftTransaction[]): { strict: number; explicable: number } {
  let strict = 0;
  let explicable = 0;

  for (let i = 1; i < sequence.length; i++) {
    const previous = sequence[i - 1] as DraftTransaction;
    const current = sequence[i] as DraftTransaction;
    const delta = current.balance - previous.balance;
    const signed = current.type === 'credit' ? current.amount : -current.amount;

    if (Math.abs(delta - signed) <= BALANCE_TOLERANCE) {
      strict++;
      explicable++;
    } else if (Math.abs(delta + signed) <= BALANCE_TOLERANCE) {
      explicable++;
    }
  }

  return { strict, explicable };
}

/**
 * Strip all non-digit characters and return the resulting string.
 * Used for the digit-match repair comparison.
 */
function digitsOnly(s: string): string {
  return s.replace(/\D/g, '');
}

/**
 * Return the centesimal integer string for an amount: the digits that would
 * appear in the raw cell text if only the decimal point were removed.
 *
 * e.g.  14083.91 → "1408391"    1000.00 → "100000"    600 → "60000"
 */
function toCents(amount: number): string {
  return String(Math.round(amount * 100));
}

/**
 * Re-check parsed rows against the running balance and apply repairs.
 *
 * Returns the repaired, chronologically-ordered list of transactions.
 * Each transaction carries an `origin` field describing what happened.
 *
 * Rows may run oldest- or newest-first, and a table whose rows all share one
 * date cannot be ordered by date at all.  Pick whichever direction the running
 * balance itself agrees with.
 */
export function applyBalanceContinuity(drafts: DraftTransaction[]): DraftTransaction[] {
  if (drafts.length < 2) {
    return drafts.map(d => ({ ...d, origin: d.origin ?? 'parsed' } as DraftTransaction));
  }

  const reversed = drafts.slice().reverse();
  const forwardScore = continuityScore(drafts);
  const reverseScore = continuityScore(reversed);

  const ascending =
    forwardScore.strict !== reverseScore.strict
      ? forwardScore.strict > reverseScore.strict
      : forwardScore.explicable >= reverseScore.explicable;

  const best = ascending ? forwardScore : reverseScore;
  const pairs = drafts.length - 1;

  if (pairs >= MIN_PAIRS_TO_JUDGE_BALANCE_COLUMN && best.explicable / pairs < MIN_EXPLICABLE_RATIO) {
    // Not behaving like a running balance column — return as-is to avoid
    // discarding valid rows on bad evidence.
    return drafts.map(d => ({ ...d, origin: d.origin ?? 'parsed' } as DraftTransaction));
  }

  const ordered = ascending ? drafts.slice() : reversed;
  const kept: DraftTransaction[] = [];
  let previousBalance: number | null = null;

  for (const raw of ordered) {
    // Shallow copy so we can set fields without mutating the caller's array.
    const draft = { ...raw } as DraftTransaction;

    if (previousBalance === null) {
      draft.origin = 'parsed';
      kept.push(draft);
      previousBalance = draft.balance;
      continue;
    }

    const delta = draft.balance - previousBalance;
    const signed = draft.type === 'credit' ? draft.amount : -draft.amount;

    if (Math.abs(delta - signed) <= BALANCE_TOLERANCE) {
      // Perfect agreement.
      draft.origin = 'parsed';
      kept.push(draft);

    } else if (Math.abs(delta + signed) <= BALANCE_TOLERANCE) {
      // Sign is wrong — flip the type.
      draft.type = draft.type === 'credit' ? 'debit' : 'credit';
      draft.origin = 'sign_corrected';
      kept.push(draft);

    } else {
      // Disagreement. Attempt digit-matched amount repair when raw cell text
      // is available.
      let repaired = false;

      if (draft.rawAmountText !== undefined && draft.rawAmountText !== '') {
        const rawDigits = digitsOnly(draft.rawAmountText);
        const absDelta = Math.abs(delta);
        const ledgerCents = toCents(absDelta);

        if (rawDigits !== '' && rawDigits === ledgerCents) {
          // The raw cell contains exactly the digits of the ledger value —
          // OCR only corrupted separators, not digits.  Repair the amount.
          draft.amount = absDelta;
          draft.type = delta > 0 ? 'credit' : 'debit';
          draft.origin = 'repaired';
          kept.push(draft);
          repaired = true;
        }
      }

      if (!repaired) {
        // Cannot reconcile this row.  Synthesize an unattributed transaction
        // to represent the balance movement, then drop the irreconcilable row.
        // origin='ledger_gap' excludes it from income selection and raises a
        // flag in parseBankStatementForVerification.
        if (Math.abs(delta) > BALANCE_TOLERANCE) {
          const gap: DraftTransaction = {
            date: draft.date,
            description: '[unattributed ledger movement]',
            amount: Math.abs(delta),
            type: delta > 0 ? 'credit' : 'debit',
            balance: draft.balance,
            origin: 'ledger_gap',
          };
          kept.push(gap);
        }
        // The irreconcilable row itself is dropped (not pushed to kept).
      }
    }

    // CASCADE FIX: re-anchor previousBalance on every iteration regardless of
    // outcome.  The original bug only updated previousBalance when a row was
    // kept, leaving a permanent discrepancy that caused every subsequent row
    // in the same table to fail continuity.
    previousBalance = draft.balance;
  }

  return ascending ? kept : kept.reverse();
}
