/**
 * Utilities for handling Namibian ID numbers
 * Format: YYMMDDXXXXX (11 digits)
 * First 6 digits: YYMMDD (date of birth)
 */

/**
 * Extract date of birth from Namibian ID number
 * @param idNumber - The ID number (should be 11 digits, but we only need first 6)
 * @returns Date string in YYYY-MM-DD format, or null if invalid
 */
export function extractDOBFromNamibianID(idNumber: string): string | null {
  if (!idNumber || idNumber.length < 6) return null;
  
  const yy = idNumber.substring(0, 2);
  const mm = idNumber.substring(2, 4);
  const dd = idNumber.substring(4, 6);
  
  // Validate month and day
  const month = parseInt(mm, 10);
  const day = parseInt(dd, 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  
  // Determine century: compare with current year
  // If YY > current year's last 2 digits, assume 1900s, otherwise 2000s
  const yearNum = parseInt(yy, 10);
  const currentYearLast2 = new Date().getFullYear() % 100;
  const fullYear = yearNum > currentYearLast2 ? `19${yy}` : `20${yy}`;
  
  return `${fullYear}-${mm}-${dd}`;
}

/**
 * Validate that a date of birth matches what would be extracted from an ID number
 * @param idNumber - The ID number
 * @param dateOfBirth - The date of birth to validate (YYYY-MM-DD format)
 * @returns true if they match, false otherwise
 */
export function validateDOBMatchesID(idNumber: string, dateOfBirth: string): boolean {
  if (!idNumber || !dateOfBirth) return false;
  const extractedDOB = extractDOBFromNamibianID(idNumber);
  return extractedDOB === dateOfBirth;
}

/**
 * Check if an ID number is valid Namibian format
 * @param idNumber - The ID number to validate
 * @returns true if valid format (11 digits with valid date)
 */
export function isValidNamibianID(idNumber: string): boolean {
  if (!idNumber || idNumber.length !== 11) return false;
  if (!/^\d{11}$/.test(idNumber)) return false;
  
  // Check if we can extract a valid DOB
  const dob = extractDOBFromNamibianID(idNumber);
  return dob !== null;
}
