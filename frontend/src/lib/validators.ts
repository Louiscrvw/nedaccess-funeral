/**
 * Frontend Validation Utilities
 * 
 * Reusable validation functions for form fields.
 * Provides consistent validation logic across the application.
 */

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

// Validation constants
export const VALIDATION = {
  PHONE: {
    MIN_LENGTH: 9,
    MAX_LENGTH: 15,
    NAMIBIA_CODE: '+264',
    E164_PATTERN: /^\+[1-9]\d{1,14}$/,
  },
  EMAIL: {
    PATTERN: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  },
  NAME: {
    MIN_LENGTH: 2,
    MAX_LENGTH: 160,
    PATTERN: /^[a-zA-ZÀ-ÿ\s'-]+$/u, // Allow unicode letters for international names
  },
  ID_NUMBER: {
    NATIONAL_ID_LENGTH: 11,
    PATTERN: /^[0-9]+$/,
  }
};

export const ERROR_MESSAGES = {
  PHONE_INVALID: 'Phone number must be in international format (e.g., +264812345678)',
  PHONE_REQUIRED: 'Phone number is required',
  PHONE_TOO_SHORT: 'Phone number is too short',
  PHONE_TOO_LONG: 'Phone number is too long',
  EMAIL_INVALID: 'Please enter a valid email address',
  EMAIL_REQUIRED: 'Email address is required',
  NAME_REQUIRED: 'This field is required',
  NAME_TOO_SHORT: 'Must be at least 2 characters',
  NAME_TOO_LONG: 'Must be at most 160 characters',
  NAME_INVALID_CHARS: 'Only letters, spaces, hyphens and apostrophes allowed',
  ID_NUMBER_REQUIRED: 'ID number is required',
  ID_NUMBER_INVALID: 'ID number must contain only digits',
  ID_NUMBER_WRONG_LENGTH: 'ID number must be 11 digits for National ID',
};

/**
 * Validate phone number in E.164 format
 * E.164 format: +[country code][number]
 * Example: +264812345678
 */
export function validatePhone(phone: string, countryCode: string = '+264'): ValidationResult {
  if (!phone || phone.trim() === '') {
    return { valid: false, error: ERROR_MESSAGES.PHONE_REQUIRED };
  }

  const trimmed = phone.trim();

  // Must start with +
  if (!trimmed.startsWith('+')) {
    return { valid: false, error: ERROR_MESSAGES.PHONE_INVALID };
  }

  // Check E.164 pattern
  if (!VALIDATION.PHONE.E164_PATTERN.test(trimmed)) {
    return { valid: false, error: ERROR_MESSAGES.PHONE_INVALID };
  }

  // Check length (excluding +)
  const numberPart = trimmed.slice(1);
  if (numberPart.length < VALIDATION.PHONE.MIN_LENGTH) {
    return { valid: false, error: ERROR_MESSAGES.PHONE_TOO_SHORT };
  }
  if (numberPart.length > VALIDATION.PHONE.MAX_LENGTH) {
    return { valid: false, error: ERROR_MESSAGES.PHONE_TOO_LONG };
  }

  return { valid: true };
}

/**
 * Format phone number to E.164 format
 * Removes spaces, dashes, parentheses
 * Adds + prefix if missing
 * Adds country code if missing
 */
export function formatPhoneForE164(phone: string, countryCode: string = '+264'): string {
  if (!phone) return countryCode;

  // Remove all non-digit characters except +
  let cleaned = phone.replace(/[^\d+]/g, '');

  // If starts with 0, remove it and add country code
  if (cleaned.startsWith('0')) {
    cleaned = countryCode + cleaned.slice(1);
  }
  // If doesn't start with +, add country code
  else if (!cleaned.startsWith('+')) {
    cleaned = countryCode + cleaned;
  }

  return cleaned;
}

/**
 * Validate email address
 */
export function validateEmail(email: string): ValidationResult {
  if (!email || email.trim() === '') {
    return { valid: false, error: ERROR_MESSAGES.EMAIL_REQUIRED };
  }

  const trimmed = email.trim().toLowerCase();

  if (!VALIDATION.EMAIL.PATTERN.test(trimmed)) {
    return { valid: false, error: ERROR_MESSAGES.EMAIL_INVALID };
  }

  return { valid: true };
}

/**
 * Validate name fields (first name, last name, etc.)
 */
export function validateName(name: string, fieldName: string = 'Name'): ValidationResult {
  if (!name || name.trim() === '') {
    return { valid: false, error: ERROR_MESSAGES.NAME_REQUIRED };
  }

  const trimmed = name.trim();

  if (trimmed.length < VALIDATION.NAME.MIN_LENGTH) {
    return { valid: false, error: ERROR_MESSAGES.NAME_TOO_SHORT };
  }

  if (trimmed.length > VALIDATION.NAME.MAX_LENGTH) {
    return { valid: false, error: ERROR_MESSAGES.NAME_TOO_LONG };
  }

  if (!VALIDATION.NAME.PATTERN.test(trimmed)) {
    return { valid: false, error: ERROR_MESSAGES.NAME_INVALID_CHARS };
  }

  return { valid: true };
}

/**
 * Validate ID number based on ID type
 */
export function validateIdNumber(idNumber: string, idType: string): ValidationResult {
  if (!idNumber || idNumber.trim() === '') {
    return { valid: false, error: ERROR_MESSAGES.ID_NUMBER_REQUIRED };
  }

  const trimmed = idNumber.trim();

  // Must contain only digits
  if (!VALIDATION.ID_NUMBER.PATTERN.test(trimmed)) {
    return { valid: false, error: ERROR_MESSAGES.ID_NUMBER_INVALID };
  }

  // Check length for National ID
  if (idType === 'NATIONAL_ID' || idType === 'ID_CARD') {
    if (trimmed.length !== VALIDATION.ID_NUMBER.NATIONAL_ID_LENGTH) {
      return { valid: false, error: ERROR_MESSAGES.ID_NUMBER_WRONG_LENGTH };
    }
  }

  // Passport and Driver's License can have variable lengths
  // so we don't enforce specific length

  return { valid: true };
}

/**
 * Validate required field (generic)
 */
export function validateRequired(value: string | number | boolean | null | undefined, fieldName: string = 'Field'): ValidationResult {
  if (value === null || value === undefined || (typeof value === 'string' && value.trim() === '')) {
    return { valid: false, error: `${fieldName} is required` };
  }

  return { valid: true };
}

/**
 * Validate date is not in the future
 */
export function validateDateNotFuture(date: string, fieldName: string = 'Date'): ValidationResult {
  if (!date) {
    return { valid: false, error: `${fieldName} is required` };
  }

  const inputDate = new Date(date);
  const now = new Date();

  if (inputDate > now) {
    return { valid: false, error: `${fieldName} cannot be in the future` };
  }

  return { valid: true };
}

/**
 * Validate date of birth (must be at least 18 years ago)
 */
export function validateDateOfBirth(dob: string): ValidationResult {
  if (!dob) {
    return { valid: false, error: 'Date of birth is required' };
  }

  const birthDate = new Date(dob);
  const now = new Date();
  const eighteenYearsAgo = new Date(now.getFullYear() - 18, now.getMonth(), now.getDate());

  if (birthDate > now) {
    return { valid: false, error: 'Date of birth cannot be in the future' };
  }

  if (birthDate > eighteenYearsAgo) {
    return { valid: false, error: 'Must be at least 18 years old' };
  }

  const hundredTwentyYearsAgo = new Date(now.getFullYear() - 120, now.getMonth(), now.getDate());
  if (birthDate < hundredTwentyYearsAgo) {
    return { valid: false, error: 'Please enter a valid date of birth' };
  }

  return { valid: true };
}

/**
 * Validate positive number
 */
export function validatePositiveNumber(value: number | string, fieldName: string = 'Value'): ValidationResult {
  const num = typeof value === 'string' ? parseFloat(value) : value;

  if (isNaN(num)) {
    return { valid: false, error: `${fieldName} must be a number` };
  }

  if (num <= 0) {
    return { valid: false, error: `${fieldName} must be greater than 0` };
  }

  return { valid: true };
}

