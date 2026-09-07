/**
 * Display Formatters
 * Helper functions for formatting field values in admin and display contexts
 */

import { formatCurrency, formatFieldValue } from './formatters';
import type { FieldBase, FormJson } from '../types/form';

/**
 * Answer keys written by quote orchestration rather than captured on the form.
 * They have no field definition in the schema, so review tables would otherwise
 * render them as raw plumbing (a JSON fingerprint blob, `[object Object]`).
 */
const INTERNAL_ANSWER_KEYS = new Set(['review_quote.dependants_fingerprint']);

/**
 * Whether an answer row should be omitted from read-only review tables, either
 * because the schema marks the field `hidden` or because it is internal quote
 * plumbing rather than an answer a reviewer needs to see.
 * @param fullKey - Dot-notation answer key, e.g. "review_quote.tracking_id"
 * @param field - Field definition, when one exists in the schema
 */
export function isInternalAnswerField(fullKey: string, field?: FieldBase): boolean {
  return INTERNAL_ANSWER_KEYS.has(fullKey) || field?.hidden === true;
}

/**
 * Parse a value that may already be an object or may still be the JSON string
 * it was persisted as in application_answers.
 */
function parseMaybeJson(value: any): any {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (!trimmed.startsWith('[') && !trimmed.startsWith('{')) return value;
  try {
    return JSON.parse(trimmed);
  } catch {
    return value;
  }
}

type CoverageLine = { label?: string; id?: string; currentAmt?: number; modalPremAmt?: number };

function isCoverageList(value: any): value is CoverageLine[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (line) =>
        line !== null &&
        typeof line === 'object' &&
        ('currentAmt' in line || 'modalPremAmt' in line)
    )
  );
}

/**
 * Render a quote's per-benefit breakdown as one readable line per benefit,
 * e.g. "Death — N$ 500,000.00 — N$ 82.50 / month".
 */
function formatCoverageList(lines: CoverageLine[]): string {
  return lines
    .map((line) => {
      const parts = [line.label || line.id || 'Benefit'];
      if (line.currentAmt !== undefined) parts.push(formatCurrency(line.currentAmt));
      if (line.modalPremAmt !== undefined) parts.push(`${formatCurrency(line.modalPremAmt)} / month`);
      return parts.join(' — ');
    })
    .join('\n');
}

/**
 * Format a field value based on its field definition
 * @param value - The value to format
 * @param field - The field definition
 * @returns Formatted string for display
 */
export function formatValueForDisplay(value: any, field?: FieldBase): string {
  if (value === null || value === undefined || value === '') return '';

  // Objects and arrays are handled before the field definition is consulted:
  // quote-derived values such as the coverage breakdown have no field def, and
  // String(value) on them yields "[object Object]".
  const parsed = parseMaybeJson(value);
  if (isCoverageList(parsed)) {
    return formatCoverageList(parsed);
  }
  if (typeof parsed === 'object') {
    return JSON.stringify(parsed, null, 2);
  }

  // If no field definition, return string representation
  if (!field) return String(parsed);

  // Check for format specification
  const format = (field as any).format;
  const formatOptions = (field as any).formatOptions;

  if (format) {
    return formatFieldValue(parsed, format, formatOptions);
  }

  // Handle field types without explicit format
  switch (field.type) {
    case 'boolean':
      return parsed === true ? 'Yes' : parsed === false ? 'No' : '';
    case 'date':
      // Default date formatting if no format specified
      return formatFieldValue(parsed, 'date-short');
    case 'signature':
      return parsed ? 'SIGNED' : 'NOT SIGNED';
    default:
      return String(parsed);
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

  const parts = fieldKey.split('.');
  const sectionKey = parts.length > 1 ? parts[0] : null;
  const actualFieldKey = parts.length > 1 ? parts[1] : parts[0];

  for (const section of formSchema.sections) {
    // Search within multi_group groups
    if (section.type === 'multi_group' && (section as any).groups) {
      for (const group of (section as any).groups) {
        if (sectionKey && group.key !== sectionKey) continue;
        if (Array.isArray(group.fields)) {
          const field = group.fields.find((f: any) => f.key === actualFieldKey);
          if (field) return field;
        }
      }
      continue;
    }

    if (sectionKey && section.key !== sectionKey) continue;

    if (Array.isArray(section.fields)) {
      const field = section.fields.find(f => f.key === actualFieldKey);
      if (field) return field;

      for (const f of section.fields) {
        if (Array.isArray(f.fields)) {
          const nestedField = f.fields.find(nf => nf.key === actualFieldKey);
          if (nestedField) return nestedField;
        }
      }
    }
  }

  return undefined;
}

/**
 * Resolve section metadata by key, searching both top-level sections and multi_group groups
 */
export function resolveSectionMeta(
  formSchema: FormJson | null,
  sectionKey: string
): { title: string; itemLabel?: string; fields: FieldBase[]; parentTitle?: string } | null {
  if (!formSchema || !formSchema.sections) return null;

  // Check top-level sections first
  const topLevel = formSchema.sections.find(s => s.key === sectionKey);
  if (topLevel) {
    return {
      title: topLevel.title,
      itemLabel: topLevel.itemLabel,
      fields: topLevel.fields || [],
    };
  }

  // Search within multi_group sections' groups
  for (const section of formSchema.sections) {
    if (section.type === 'multi_group' && (section as any).groups) {
      for (const group of (section as any).groups) {
        if (group.key === sectionKey) {
          return {
            title: group.title,
            itemLabel: group.itemLabel,
            fields: group.fields || [],
            parentTitle: section.title,
          };
        }
      }
    }
  }

  return null;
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

