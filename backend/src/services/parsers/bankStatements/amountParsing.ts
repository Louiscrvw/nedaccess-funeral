/**
 * Shared locale-aware amount-string normaliser for bank statement parsers.
 *
 * Each bank-specific parser is responsible for stripping its own
 * prefix/suffix characters (currency symbols, "Cr"/"CR" suffixes,
 * parentheses, leading/trailing minus signs, etc.).  This function
 * handles only the final step: deciding whether commas and periods are
 * decimal separators or thousands-group separators, then returning a
 * plain numeric string that is safe to pass to parseFloat().
 *
 * Algorithm:
 *   1. Strip all spaces — spaces are always a thousands separator in
 *      every observed Namibian bank statement format.
 *   2. If more than one comma or period remains, all but the last
 *      occurrence must be thousands grouping (a number has at most one
 *      decimal point) — strip those leading occurrences.
 *   3. Inspect the last remaining separator and the digit count that
 *      follows it:
 *        - Exactly 2 digits → decimal point (e.g. "15,64" → "15.64").
 *        - Exactly 3 digits → thousands grouping with no explicit
 *          decimal (e.g. "1,234" → "1234").
 *        - Any other count (0, 1, 4+) → treat as decimal to avoid
 *          silently dropping digits.
 *   4. Return the normalised string for the caller to parseFloat().
 *
 * Verified against real Textract OCR output:
 *   "15,64"       → "15.64"    (Bank Windhoek European-style)
 *   "1 380,26"    → "1380.26"  (Bank Windhoek European-style with space-thousands)
 *   "1,462.56"    → "1462.56"  (Bank Windhoek US-style)
 *   "13618,66"    → "13618.66" (Bank Windhoek European-style, no separator)
 *   "1,234"       → "1234"     (whole number with thousands grouping)
 *   "150.00"      → "150.00"   (plain US decimal, unchanged)
 */
export function normalizeAmountString(cleaned: string): string {
  // Step 1: strip spaces (always thousands separators)
  let s = cleaned.replace(/\s/g, '');

  if (s === '') return s;

  // Step 2: if multiple commas or multiple periods, keep only the last
  // instance of whichever is the decimal separator candidate.
  // Count occurrences
  const commaCount = (s.match(/,/g) || []).length;
  const dotCount   = (s.match(/\./g) || []).length;

  if (commaCount > 1) {
    // Multiple commas → all commas are thousands grouping, strip them all
    s = s.replace(/,/g, '');
  }
  if (dotCount > 1) {
    // Multiple dots → all dots are thousands grouping, strip them all
    s = s.replace(/\./g, '');
  }

  // After the above there is at most one comma and at most one period.
  const hasComma = s.includes(',');
  const hasDot   = s.includes('.');

  if (hasComma && hasDot) {
    // Both present: whichever comes last is the decimal separator.
    const lastComma = s.lastIndexOf(',');
    const lastDot   = s.lastIndexOf('.');
    if (lastComma > lastDot) {
      // comma is decimal: strip all dots (thousands) then convert comma → dot
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      // dot is decimal: strip all commas (thousands)
      s = s.replace(/,/g, '');
    }
    return s;
  }

  if (hasComma) {
    // Single comma: use digit count after it to decide
    const afterComma = s.slice(s.indexOf(',') + 1);
    if (afterComma.length === 3) {
      // Thousands grouping (e.g. "1,234"), no decimal
      s = s.replace(',', '');
    } else {
      // Decimal separator (e.g. "15,64")
      s = s.replace(',', '.');
    }
    return s;
  }

  if (hasDot) {
    // Single dot: use digit count after it to decide
    const afterDot = s.slice(s.indexOf('.') + 1);
    if (afterDot.length === 3) {
      // Thousands grouping (e.g. "1.234"), no decimal
      s = s.replace('.', '');
    }
    // else it is already a proper decimal — leave unchanged
    return s;
  }

  // No separators at all — return as-is
  return s;
}
