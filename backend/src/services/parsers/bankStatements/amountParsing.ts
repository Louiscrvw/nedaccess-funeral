/**
 * Shared locale-aware amount-string normaliser for bank statement parsers.
 *
 * Each bank-specific parser is responsible for stripping its own
 * prefix/suffix characters (currency symbols, "Cr"/"CR" suffixes,
 * parentheses, leading/trailing minus signs, etc.).  This function
 * handles only the final step: deciding whether commas, periods and spaces
 * are decimal separators or thousands-group separators, then returning a
 * plain numeric string that is safe to pass to parseFloat().
 *
 * Algorithm — the trailing-two-digit rule:
 *   A trailing group of exactly two digits after any separator (space,
 *   comma, or period) is unambiguously a decimal fraction, because
 *   thousands groups are always exactly three digits.
 *
 *   If the last separator is followed by exactly 2 digits:
 *     → Strip all separators from the integer part, append "." + the 2 digits.
 *
 *   Otherwise strip spaces (unambiguously thousands when the last group is
 *   not 2 digits), then use the same comma/period disambiguation as before:
 *     - Multiple separators of the same kind: keep only the last.
 *     - Both comma and period: whichever comes last is the decimal.
 *     - Single comma/period with 3 trailing digits: thousands grouping.
 *     - Single comma/period with other digit counts: decimal separator.
 *
 * The `normalizeAmount` function returns an `ambiguous` flag alongside the
 * normalised string, set when the separator role was guessed rather than
 * determined (e.g. single dot + 3 trailing digits could be European decimal
 * or thousands grouping).  Callers that carry balance-continuity context
 * should prioritise validating those rows against the ledger.
 *
 * `normalizeAmountString` is a thin backwards-compatible wrapper for callers
 * that do not need the ambiguity signal.
 *
 * Verified against confirmed real Textract OCR output:
 *   "15,64"        → "15.64"      (Bank Windhoek European-style)
 *   "1 380,26"     → "1380.26"    (space-thousands + European decimal)
 *   "1,462.56"     → "1462.56"    (Bank Windhoek US-style)
 *   "13618,66"     → "13618.66"   (European decimal, no grouping)
 *   "1,234"        → "1234"       (whole number with thousands grouping)
 *   "150.00"       → "150.00"     (plain US decimal, unchanged)
 *   "1.000.00"     → "1000.00"    (record 66: multi-dot OCR artifact)
 *   "1.810.47"     → "1810.47"    (record 66: multi-dot balance)
 *   "2.303.34"     → "2303.34"    (record 66: multi-dot balance)
 *   "14 083 91"    → "14083.91"   (record 82: lost decimal comma → spaces)
 *   "5 800 00"     → "5800.00"    (record 82: lost decimal comma → spaces)
 */

export interface NormalizedAmount {
  /** Plain numeric string safe to pass to parseFloat(). */
  normalised: string;
  /**
   * True when the separator role had to be guessed rather than determined by
   * an unambiguous rule.  The balance-continuity pass uses this to prioritise
   * ledger validation for those rows.
   *
   * Set when: single dot + 3 trailing digits (could be European decimal
   * "1.234" or thousands grouping), or space-only separators with a
   * non-2-digit last group (e.g. "580 000").
   */
  ambiguous: boolean;
}

/**
 * Locale-aware normaliser that returns both the normalised string and an
 * ambiguity flag.  Prefer this over normalizeAmountString when you need to
 * know whether the separator interpretation was certain.
 */
export function normalizeAmount(cleaned: string): NormalizedAmount {
  const s = cleaned.trim();
  if (s === '') return { normalised: '', ambiguous: false };

  // Trailing-two-digit rule: the last separator followed by exactly two
  // digits is unambiguously a decimal fraction (thousands groups are always
  // three digits).  This is the primary fix for the space-separator
  // inflation bug (record 82: "14 083 91" → "14083.91").
  //
  // Note: inside [...] the dot is literal, not a wildcard.
  const twoDigitTail = s.match(/^(.*)[,. ](\d{2})$/);
  if (twoDigitTail) {
    const intPart = (twoDigitTail[1] as string).replace(/[,. ]/g, '');
    const decPart = twoDigitTail[2] as string;
    return { normalised: intPart + '.' + decPart, ambiguous: false };
  }

  // No 2-digit tail. Spaces are now unambiguously thousands separators —
  // strip them before applying the comma/period rules.
  let n = s.replace(/\s/g, '');
  if (n === '') return { normalised: '', ambiguous: false };

  const hadSpaces = /\s/.test(s);

  // Reduce multiple same-type separators to a single instance by keeping
  // only the last (a number has at most one decimal point).
  const commaCount = (n.match(/,/g) || []).length;
  const dotCount   = (n.match(/\./g) || []).length;

  if (commaCount > 1) {
    const last = n.lastIndexOf(',');
    n = n.slice(0, last).replace(/,/g, '') + n.slice(last);
  }
  if (dotCount > 1) {
    const last = n.lastIndexOf('.');
    n = n.slice(0, last).replace(/\./g, '') + n.slice(last);
  }

  const hasComma = n.includes(',');
  const hasDot   = n.includes('.');

  if (hasComma && hasDot) {
    // Both present: whichever comes last is the decimal separator.
    const lastComma = n.lastIndexOf(',');
    const lastDot   = n.lastIndexOf('.');
    if (lastComma > lastDot) {
      n = n.replace(/\./g, '').replace(',', '.');
    } else {
      n = n.replace(/,/g, '');
    }
    return { normalised: n, ambiguous: false };
  }

  if (hasComma) {
    const afterComma = n.slice(n.indexOf(',') + 1);
    if (afterComma.length === 3) {
      // Unambiguous thousands grouping: "1,234" → "1234".
      return { normalised: n.replace(',', ''), ambiguous: false };
    }
    // All other digit counts: decimal separator.
    return { normalised: n.replace(',', '.'), ambiguous: false };
  }

  if (hasDot) {
    const afterDot = n.slice(n.indexOf('.') + 1);
    if (afterDot.length === 3) {
      // Dot + 3 trailing digits is treated as thousands grouping ("1.234"
      // → "1234"), but it is ambiguous: European notation uses the dot as a
      // decimal point, so this could legitimately be 1.234.
      return { normalised: n.replace('.', ''), ambiguous: true };
    }
    // All other counts: dot is a decimal separator — leave unchanged.
    return { normalised: n, ambiguous: false };
  }

  // No separators remain after space-stripping.  The only residual ambiguity
  // is when the original had spaces with a non-2-digit last group
  // (e.g. "580 000" — could be NAD 580,000 or a further OCR corruption).
  return { normalised: n, ambiguous: hadSpaces };
}

/**
 * Backwards-compatible wrapper.  Returns the normalised string only.
 * Prefer normalizeAmount() when the ambiguity signal is useful.
 */
export function normalizeAmountString(cleaned: string): string {
  return normalizeAmount(cleaned).normalised;
}
