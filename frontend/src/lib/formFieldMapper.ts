import axios from 'axios';

export interface FieldDefinition {
  key: string;
  label: string;
  type: string;
  format?: string;
  formatOptions?: any;
}

export interface SectionDefinition {
  key: string;
  title: string;
  description?: string;
  fields: FieldDefinition[];
}

export interface FormDefinition {
  productKey: string;
  title: string;
  sections: SectionDefinition[];
}

let formDefinitionsCache: Record<string, FormDefinition> = {};

export async function getFormDefinition(productKey: string): Promise<FormDefinition | null> {
  // Check cache first
  if (formDefinitionsCache[productKey]) {
    return formDefinitionsCache[productKey];
  }

  try {
    // Fetch form definition from backend
    // Note: This would need a backend endpoint like /api/products/:productKey/form-definition
    // For now, return null and rely on fallback formatting
    console.warn(`Form definition API not implemented for ${productKey}. Using fallback formatting.`);
    return null;
  } catch (error) {
    console.error(`Failed to fetch form definition for ${productKey}:`, error);
    return null;
  }
}

export function getFieldLabel(
  formDef: FormDefinition | null, 
  fieldKey: string
): string {
  if (!formDef) return formatFieldKey(fieldKey);

  // Search all sections for the field
  for (const section of formDef.sections) {
    const field = section.fields.find(f => f.key === fieldKey);
    if (field) return field.label;
  }

  // Fallback to formatted key
  return formatFieldKey(fieldKey);
}

export function formatFieldKey(key: string): string {
  // Convert snake_case to Title Case
  return key
    .split('_')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

export function getSectionTitle(
  formDef: FormDefinition | null,
  sectionKey: string
): string {
  if (!formDef) return formatFieldKey(sectionKey);

  const section = formDef.sections.find(s => s.key === sectionKey);
  return section?.title || formatFieldKey(sectionKey);
}

export function getFieldDefinition(
  formDef: FormDefinition | null,
  fieldKey: string
): FieldDefinition | null {
  if (!formDef) return null;

  for (const section of formDef.sections) {
    const field = section.fields.find(f => f.key === fieldKey);
    if (field) return field;
  }

  return null;
}

export function formatFieldValue(
  field: FieldDefinition | null,
  value: any
): string {
  if (value === null || value === undefined) return '-';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.join(', ');

  // Apply format if specified
  if (field?.format === 'currency' && typeof value === 'number') {
    const symbol = field.formatOptions?.currencySymbol || 'N$';
    const position = field.formatOptions?.currencyPosition || 'prefix';
    const formatted = value.toLocaleString('en-NA', { 
      minimumFractionDigits: 2,
      maximumFractionDigits: 2 
    });
    return position === 'prefix' ? `${symbol} ${formatted}` : `${formatted} ${symbol}`;
  }

  return String(value);
}
