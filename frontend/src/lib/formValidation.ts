import type { FormJson } from '../types/form';

/**
 * Validates that all answer keys follow the required 'section.field' format
 * 
 * @param answers - The form answers object to validate
 * @param formDefinition - The form definition containing sections and fields
 * @returns Validation result with invalid keys and example valid keys
 */
export function validateAnswerKeys(
  answers: Record<string, any>,
  formDefinition: FormJson
): { valid: boolean; invalidKeys: string[]; validKeys: string[] } {
  const validKeys = new Set<string>();
  
  // Build set of valid keys from form definition
  formDefinition.sections.forEach(section => {
    if (!section.fields || !Array.isArray(section.fields)) return;
    section.fields.forEach(field => {
      validKeys.add(`${section.key}.${field.key}`);
    });
  });
  
  // System-level fields that are allowed but not in form definition
  // These are used for workflow visibility conditions (app.status, app.id, etc.)
  const systemFields = new Set<string>([
    'app.status',
    'app.id',
    'app.created_at',
    'app.updated_at',
  ]);
  
  const invalidKeys: string[] = [];
  
  // Check each answer key
  Object.keys(answers).forEach(key => {
    // Check if key has section.field format (must contain at least one dot)
    if (!key.includes('.')) {
      invalidKeys.push(key);
    } else if (!validKeys.has(key) && !systemFields.has(key)) {
      // Key has dot but is not a valid field key and not a system field
      invalidKeys.push(key);
    }
  });
  
  return {
    valid: invalidKeys.length === 0,
    invalidKeys,
    validKeys: Array.from(validKeys).slice(0, 10) // First 10 for error message
  };
}

/**
 * Helper function to get the full field key in 'section.field' format
 */
export function getFullFieldKey(sectionKey: string, fieldKey: string): string {
  return `${sectionKey}.${fieldKey}`;
}

/**
 * Helper function to parse a full field key into its components
 */
export function parseFullFieldKey(fullKey: string): { sectionKey: string; fieldKey: string } {
  const parts = fullKey.split('.');
  if (parts.length !== 2) {
    throw new Error(`Invalid field key format: ${fullKey}. Expected "section.field"`);
  }
  return {
    sectionKey: parts[0],
    fieldKey: parts[1]
  };
}

