/**
 * Validation Error Parser
 * 
 * Parses Zod validation errors from backend API responses into a structured format
 * that can be used to display field-level errors in forms.
 */

export interface FieldError {
  field: string;
  messages: string[];
}

export interface ParsedValidationError {
  type: 'validation';
  generalErrors: string[];
  fieldErrors: Map<string, string[]>;
  hasErrors: boolean;
}

/**
 * Parse Zod validation error from backend response
 * 
 * Backend returns errors in this format:
 * {
 *   error: "invalid_body",
 *   details: {
 *     _errors: ["general error"],
 *     fieldName: {
 *       _errors: ["field specific error"]
 *     }
 *   }
 * }
 */
export function parseValidationError(error: any): ParsedValidationError | null {
  // Check if this is a validation error
  const responseData = error?.response?.data;
  if (!responseData) {
    return null;
  }

  const errorCode = responseData.error;
  if (errorCode !== 'invalid_body' && errorCode !== 'validation_failed') {
    return null;
  }

  const details = responseData.details;
  if (!details || typeof details !== 'object') {
    return null;
  }

  const generalErrors: string[] = [];
  const fieldErrors = new Map<string, string[]>();

  // Extract general errors (at root level)
  if (Array.isArray(details._errors) && details._errors.length > 0) {
    generalErrors.push(...details._errors);
  }

  // Extract field-specific errors (including section.field keys from answers PATCH)
  Object.keys(details).forEach(key => {
    if (key === '_errors') return; // Skip root errors, already handled

    const fieldData = details[key];

    // Zod format(): { _errors: [...] } or nested
    if (fieldData && typeof fieldData === 'object') {
      if (Array.isArray(fieldData._errors) && fieldData._errors.length > 0) {
        fieldErrors.set(key, fieldData._errors);
      }

      // Handle deeply nested fields (e.g., address.city)
      if (Object.keys(fieldData).some(k => k !== '_errors')) {
        Object.keys(fieldData).forEach(nestedKey => {
          if (nestedKey === '_errors') return;

          const nestedData = fieldData[nestedKey];
          if (nestedData && typeof nestedData === 'object' && Array.isArray(nestedData._errors)) {
            const fullPath = `${key}.${nestedKey}`;
            fieldErrors.set(fullPath, nestedData._errors);
          }
        });
      }
    } else if (typeof fieldData === 'string') {
      fieldErrors.set(key, [fieldData]);
    }
  });

  if (generalErrors.length === 0 && fieldErrors.size === 0) {
    return null;
  }

  return {
    type: 'validation',
    generalErrors,
    fieldErrors,
    hasErrors: true,
  };
}

/**
 * Get the first error message for a specific field
 */
export function getFieldError(fieldErrors: Map<string, string[]>, fieldName: string): string | null {
  const errors = fieldErrors.get(fieldName);
  return errors && errors.length > 0 ? errors[0] : null;
}

/**
 * Get all fields with errors
 */
export function getAllFieldErrors(fieldErrors: Map<string, string[]>): FieldError[] {
  const result: FieldError[] = [];
  
  fieldErrors.forEach((messages, field) => {
    if (messages.length > 0) {
      result.push({ field, messages });
    }
  });
  
  return result;
}

/**
 * Format field name for display (convert camelCase/snake_case to Title Case)
 */
export function formatFieldName(fieldName: string): string {
  // Handle nested paths (e.g., "address.city" -> "Address City")
  const parts = fieldName.split('.');
  
  return parts
    .map(part => {
      // Convert camelCase or snake_case to spaces
      const spaced = part
        .replace(/([A-Z])/g, ' $1') // camelCase
        .replace(/_/g, ' ') // snake_case
        .trim();
      
      // Capitalize first letter of each word
      return spaced
        .split(' ')
        .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
        .join(' ');
    })
    .join(' ');
}

/**
 * Create a user-friendly error summary message
 */
export function createErrorSummary(parsedError: ParsedValidationError): string {
  const parts: string[] = [];
  
  if (parsedError.generalErrors.length > 0) {
    parts.push(...parsedError.generalErrors);
  }
  
  if (parsedError.fieldErrors.size > 0) {
    const fieldCount = parsedError.fieldErrors.size;
    const fieldNames = Array.from(parsedError.fieldErrors.keys())
      .map(formatFieldName)
      .join(', ');
    
    parts.push(`Validation failed for ${fieldCount} field(s): ${fieldNames}`);
  }
  
  return parts.join('. ') || 'Validation failed';
}

