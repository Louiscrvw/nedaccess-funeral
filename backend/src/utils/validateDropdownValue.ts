import { getCodeToLabelMap, isValidCode } from './lookupMapper';

/**
 * Dropdown Value Validation Utilities
 * 
 * Validates dropdown values against lookup tables to ensure data integrity.
 */

/**
 * Validate a dropdown value against its category
 * 
 * @param category - Lookup category name
 * @param value - Value to validate
 * @returns True if value is valid for the category
 * 
 * @example
 * await validateDropdownValue('gender', 'M'); // true
 * await validateDropdownValue('gender', 'Male'); // false (should be code "M", not label)
 * await validateDropdownValue('gender', 'INVALID'); // false
 */
export async function validateDropdownValue(
  category: string,
  value: string | number | null | undefined
): Promise<boolean> {
  // Only treat null/undefined/'' as "not provided". Do NOT use truthiness —
  // numeric 0 and codes like "0_5999" must still be validated against lookups.
  if (value === null || value === undefined || value === '') return true;

  return await isValidCode(category, String(value));
}

/**
 * Validate multiple dropdown values
 * 
 * @param category - Lookup category name
 * @param values - Array of values to validate
 * @returns Object with validation results
 * 
 * @example
 * await validateDropdownValues('gender', ['M', 'F', 'INVALID']);
 * // { valid: true, invalidValues: ['INVALID'], validCount: 2, invalidCount: 1 }
 */
export async function validateDropdownValues(
  category: string,
  values: (string | null | undefined)[]
): Promise<{
  valid: boolean;
  invalidValues: string[];
  validCount: number;
  invalidCount: number;
}> {
  const map = await getCodeToLabelMap(category);
  const invalidValues: string[] = [];
  let validCount = 0;
  
  for (const value of values) {
    if (value === null || value === undefined || value === '') {
      validCount++; // null/undefined/'' is valid (not required)
      continue;
    }
    
    if (map.has(String(value))) {
      validCount++;
    } else {
      invalidValues.push(String(value));
    }
  }
  
  return {
    valid: invalidValues.length === 0,
    invalidValues,
    validCount,
    invalidCount: invalidValues.length,
  };
}

/**
 * Validate dropdown value and throw error if invalid
 * Useful for API endpoints that need to reject invalid values
 * 
 * @param category - Lookup category name
 * @param value - Value to validate
 * @param fieldLabel - Human-readable field label for error messages
 * @throws Error if value is invalid
 * 
 * @example
 * await validateDropdownValueOrThrow('gender', 'M', 'Gender'); // OK
 * await validateDropdownValueOrThrow('gender', 'INVALID', 'Gender'); // throws Error
 */
export async function validateDropdownValueOrThrow(
  category: string,
  value: string,
  fieldLabel: string = 'Field'
): Promise<void> {
  const isValid = await validateDropdownValue(category, value);
  
  if (!isValid) {
    const map = await getCodeToLabelMap(category);
    const validCodes = Array.from(map.keys()).join(', ');
    throw new Error(
      `Invalid value "${value}" for ${fieldLabel}. Valid codes: ${validCodes}`
    );
  }
}

/**
 * Get suggested value for a potentially invalid dropdown value
 * Attempts to find a match by comparing against both codes and labels
 * 
 * @param category - Lookup category name
 * @param value - Value that may be invalid
 * @returns Suggested valid code, or null if no match found
 * 
 * @example
 * await suggestDropdownValue('gender', 'Male'); // "M" (maps label to code)
 * await suggestDropdownValue('gender', 'm'); // "M" (case-insensitive match)
 * await suggestDropdownValue('gender', 'INVALID'); // null
 */
export async function suggestDropdownValue(
  category: string,
  value: string | null | undefined
): Promise<string | null> {
  if (value === null || value === undefined || value === '') return null;
  
  const map = await getCodeToLabelMap(category);
  
  // Exact code match
  if (map.has(value)) {
    return value;
  }
  
  // Case-insensitive code match
  const lowerValue = value.toLowerCase();
  for (const [code, label] of map.entries()) {
    if (code.toLowerCase() === lowerValue) {
      return code;
    }
  }
  
  // Label to code mapping (case-insensitive)
  for (const [code, label] of map.entries()) {
    if (label.toLowerCase() === lowerValue) {
      return code;
    }
  }
  
  return null;
}

/**
 * Batch validate dropdown fields from form answers
 * 
 * @param fieldValidations - Array of field validation specs
 * @returns Validation results for all fields
 * 
 * @example
 * const results = await batchValidateDropdowns([
 *   { category: 'gender', value: 'M', fieldLabel: 'Gender' },
 *   { category: 'marital_status', value: 'S', fieldLabel: 'Marital Status' },
 * ]);
 * // { valid: true, errors: [] }
 */
export async function batchValidateDropdowns(
  fieldValidations: Array<{
    category: string;
    value: string | null | undefined;
    fieldLabel: string;
  }>
): Promise<{
  valid: boolean;
  errors: Array<{
    field: string;
    value: string;
    error: string;
  }>;
}> {
  const errors: Array<{ field: string; value: string; error: string }> = [];
  
  for (const field of fieldValidations) {
    if (!field.value) continue; // Skip null/undefined
    
    try {
      await validateDropdownValueOrThrow(field.category, field.value, field.fieldLabel);
    } catch (err: any) {
      errors.push({
        field: field.fieldLabel,
        value: field.value,
        error: err.message,
      });
    }
  }
  
  return {
    valid: errors.length === 0,
    errors,
  };
}

