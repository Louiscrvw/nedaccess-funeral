/**
 * Display Formatters
 * Helper functions for formatting field values in admin and display contexts
 */

import { formatFieldValue } from './formatters';
import type { FieldBase, FormJson } from '../types/form';

/**
 * Format a field value based on its field definition
 * @param value - The value to format
 * @param field - The field definition
 * @returns Formatted string for display
 */
export function formatValueForDisplay(value: any, field?: FieldBase): string {
  if (value === null || value === undefined || value === '') return '';

  // If no field definition, return string representation
  if (!field) return String(value);

  // Check for format specification
  const format = (field as any).format;
  const formatOptions = (field as any).formatOptions;

  if (format) {
    return formatFieldValue(value, format, formatOptions);
  }

  // Handle field types without explicit format
  switch (field.type) {
    case 'boolean':
      return value === true ? 'Yes' : value === false ? 'No' : '';
    case 'date':
      // Default date formatting if no format specified
      return formatFieldValue(value, 'date-short');
    case 'signature':
      return value ? 'SIGNED' : 'NOT SIGNED';
    default:
      // Handle arrays and objects
      if (typeof value === 'object') {
        return JSON.stringify(value, null, 2);
      }
      return String(value);
  }
}

/**
 * Find a field definition by key in a form schema
 * @param formSchema - The form JSON schema
 * @param fieldKey - The field key (can be dot-notation like "loan_details.loan_amount")
 * @returns Field definition if found
 */
export function findFieldInForm(formSchema: FormJson | null, fieldKey: string): FieldBase | undefined {
  if (!formSchema || !formSchema.sections) return undefined;

  // Split the key to handle section.field notation
  const parts = fieldKey.split('.');
  const sectionKey = parts.length > 1 ? parts[0] : null;
  const actualFieldKey = parts.length > 1 ? parts[1] : parts[0];

  for (const section of formSchema.sections) {
    // If sectionKey is specified, skip non-matching sections
    if (sectionKey && section.key !== sectionKey) continue;

    // Search in section fields
    if (Array.isArray(section.fields)) {
      const field = section.fields.find(f => f.key === actualFieldKey);
      if (field) return field;

      // Search in nested fields (group fields)
      for (const field of section.fields) {
        if (Array.isArray(field.fields)) {
          const nestedField = field.fields.find(nf => nf.key === actualFieldKey);
          if (nestedField) return nestedField;
        }
      }
    }
  }

  return undefined;
}

/**
 * Format all answer values in an answers object based on form schema
 * @param answers - The answers object (flat or nested)
 * @param formSchema - The form JSON schema
 * @returns Object with formatted values
 */
export function formatAnswersForDisplay(
  answers: Record<string, any>,
  formSchema: FormJson | null
): Record<string, string> {
  const formatted: Record<string, string> = {};

  for (const [key, value] of Object.entries(answers)) {
    const field = findFieldInForm(formSchema, key);
    formatted[key] = formatValueForDisplay(value, field);
  }

  return formatted;
}

