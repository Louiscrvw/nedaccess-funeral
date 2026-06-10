/**
 * Namibian ID number utilities — server-side equivalents of the frontend idNumberUtils.ts.
 *
 * Namibian ID format: YYMMDD XXXX Z (11 digits, no spaces when stored as a string).
 * The first 6 digits encode the holder's date of birth (YYMMDD).
 */

/**
 * Extract the date of birth encoded in the first 6 digits of a Namibian ID number.
 * Returns an ISO date string (YYYY-MM-DD) or null if the prefix is not a valid date.
 */
export function extractDOBFromNamibianID(idNumber: string): string | null {
  if (!idNumber || idNumber.length < 6) return null;

  const yy = idNumber.substring(0, 2);
  const mm = idNumber.substring(2, 4);
  const dd = idNumber.substring(4, 6);

  const month = parseInt(mm, 10);
  const day = parseInt(dd, 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  // Century heuristic: if YY > current year's last two digits → 1900s, else 2000s.
  const yearNum = parseInt(yy, 10);
  const currentYearLast2 = new Date().getFullYear() % 100;
  const fullYear = yearNum > currentYearLast2 ? `19${yy}` : `20${yy}`;

  return `${fullYear}-${mm}-${dd}`;
}

/**
 * Returns true when the string is exactly 11 digits and the first 6 form a valid YYMMDD date.
 */
export function isValidNamibianID(idNumber: string): boolean {
  if (!idNumber || idNumber.length !== 11) return false;
  if (!/^\d{11}$/.test(idNumber)) return false;
  return extractDOBFromNamibianID(idNumber) !== null;
}

/**
 * Returns true when the DOB encoded in the ID matches the supplied date string (YYYY-MM-DD).
 * Always returns false when the ID is not in Namibian format.
 */
export function validateDOBMatchesID(idNumber: string, dateOfBirth: string): boolean {
  if (!idNumber || !dateOfBirth) return false;
  const extracted = extractDOBFromNamibianID(idNumber);
  if (!extracted) return false;
  return extracted === dateOfBirth;
}
