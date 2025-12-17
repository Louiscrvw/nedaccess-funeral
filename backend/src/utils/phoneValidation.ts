/**
 * Phone number validation utilities with country-specific rules
 */

export interface PhoneValidationRule {
  length: number;
  pattern: RegExp;
  name: string;
}

export const PHONE_VALIDATION_RULES: Record<string, PhoneValidationRule> = {
  '+264': { length: 9, pattern: /^[0-9]{9}$/, name: 'Namibia' },      // e.g., 812345678
  '+27': { length: 9, pattern: /^[0-9]{9}$/, name: 'South Africa' },  // e.g., 821234567
  '+267': { length: 8, pattern: /^[0-9]{8}$/, name: 'Botswana' },     // e.g., 71234567
  '+260': { length: 9, pattern: /^[0-9]{9}$/, name: 'Zambia' },       // e.g., 971234567
  '+263': { length: 9, pattern: /^[0-9]{9}$/, name: 'Zimbabwe' },     // e.g., 712345678
  '+1': { length: 10, pattern: /^[0-9]{10}$/, name: 'USA/Canada' },   // e.g., 5551234567
  '+44': { length: 10, pattern: /^[0-9]{10}$/, name: 'UK' },          // e.g., 7123456789
};

export interface PhoneValidationResult {
  valid: boolean;
  error?: string;
}

/**
 * Validate a phone number against country-specific rules
 * @param countryCode - The country code (e.g., '+264')
 * @param number - The phone number without country code
 * @returns Validation result with error message if invalid
 */
export function validatePhoneNumber(
  countryCode: string,
  number: string
): PhoneValidationResult {
  const rule = PHONE_VALIDATION_RULES[countryCode];
  
  if (!rule) {
    return { valid: false, error: `Unsupported country code: ${countryCode}` };
  }
  
  // Remove any whitespace from the number
  const cleaned = number.replace(/\s+/g, '');
  
  if (cleaned.length !== rule.length) {
    return {
      valid: false,
      error: `${rule.name} phone numbers must be ${rule.length} digits`,
    };
  }
  
  if (!rule.pattern.test(cleaned)) {
    return {
      valid: false,
      error: `Invalid ${rule.name} phone number format`,
    };
  }
  
  return { valid: true };
}

/**
 * Parse a full phone number in E.164 format into country code and number
 * @param fullNumber - Full phone number (e.g., '+264812345678')
 * @returns Object with country code and number, or null if invalid
 */
export function parsePhoneNumber(fullNumber: string): {
  countryCode: string;
  number: string;
} | null {
  if (!fullNumber || !fullNumber.startsWith('+')) {
    return null;
  }
  
  const match = fullNumber.match(/^(\+\d{1,3})(.+)$/);
  if (!match || !match[1] || !match[2]) {
    return null;
  }
  
  return {
    countryCode: match[1],
    number: match[2].replace(/\s+/g, ''),
  };
}

