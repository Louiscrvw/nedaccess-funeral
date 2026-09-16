import { z } from 'zod';
import type { FormJson, BaseSection, FieldBase } from '../types/form';
import { isSectionVisible, isFieldVisible, isFieldRequired } from './formConditions';

/** Scalar field types accepted by PATCH /applications/:id/answers (matches backend). */
const SCALAR_FIELD_TYPES = new Set([
  'text',
  'numeric',
  'boolean',
  'date',
  'dropdown',
  'radio',
  'alphanumeric',
  'signature',
]);

function walkScalarFields(fields: FieldBase[], prefix: string, acc: Map<string, FieldBase>): void {
  for (const field of fields) {
    if ((field.type as string) === 'group') {
      walkScalarFields((field as any).fields || [], `${prefix}.${field.key}`, acc);
      continue;
    }
    if ((field.type as string) === 'repeater') continue;
    if (SCALAR_FIELD_TYPES.has(field.type)) {
      acc.set(`${prefix}.${field.key}`, field);
    }
  }
}

/**
 * Map of scalar answer paths (section.field) to their field definitions.
 * Excludes repeater sections, info/display fields, and family_packages sections.
 */
export function flattenScalarFieldMap(form: FormJson | null): Map<string, FieldBase> {
  const map = new Map<string, FieldBase>();
  if (!form) return map;

  for (const section of form.sections) {
    if (section.type === 'repeater' || section.type === 'family_packages') continue;
    if (!('fields' in section) || !section.fields?.length) continue;
    walkScalarFields(section.fields, section.key, map);
  }

  return map;
}

/**
 * Build Zod schema from form definition with dynamic visibility and required logic
 * 
 * @param form - Form definition
 * @param formData - Current form data (for evaluating conditional visibility/required)
 * @param userRoles - User roles (for agent-only fields)
 * @returns Zod validation schema
 */
export function buildFormSchema(
  form: FormJson | null, 
  formData: Record<string, any> = {},
  userRoles?: string[]
): z.ZodObject<any> {
  const shape: Record<string, z.ZodTypeAny> = {};
  
  for (const section of form?.sections || []) {
    // Skip repeater sections
    if (section.type === 'repeater') {
      continue;
    }
    
    // Skip hidden sections
    if (!isSectionVisible(section, formData)) {
      continue;
    }
    
    for (const field of section.fields || []) {
      // Skip hidden fields
      if (!isFieldVisible(field, formData, userRoles)) {
        continue;
      }
      
      let s: z.ZodTypeAny = z.any();
      
      // Set base type
      switch (field.type) {
        case 'numeric':
          s = z.number().optional();
          break;
        case 'text':
        case 'alphanumeric':
        case 'signature':
          s = z.string().optional();
          break;
        case 'boolean':
          s = z.boolean().optional();
          break;
        case 'date':
          s = z.string().optional();
          break;
        default:
          s = z.string().optional();
          break;
      }
      
      // Dynamic required check (static or conditional)
      const required = isFieldRequired(field, formData);
      if (required) {
        s = s.refine((v: any) => v !== undefined && v !== null && v !== '', { 
          message: 'Required' 
        });
      }
      
      // Use the full field name with section prefix to match FieldRenderer
      const fieldName = `${section.key}.${field.key}`;
      shape[fieldName] = s;
    }
  }
  
  return z.object(shape);
}

/**
 * Convert form values to correct types based on field schema
 */
export function convertFormValuesToCorrectTypes(
  values: Record<string, any>, 
  formSections: BaseSection[]
): Record<string, any> {
  const convertedValues: Record<string, any> = {};
  
  formSections.forEach(section => {
    // Skip repeater and group sections; they are saved via PUT /section/:key
    if (section.type === 'repeater' || section.type === 'group') return;
    if (section.fields) {
      section.fields.forEach((field: any) => {
        const fieldKey = `${section.key}.${field.key}`;
        const value = values[fieldKey];
        
        if (value !== undefined && value !== null && value !== '') {
          // Convert based on field type
          switch (field.type) {
            case 'numeric':
              // Ensure numbers are sent as numbers
              if (typeof value === 'number') convertedValues[fieldKey] = value;
              else {
                const n = Number(String(value).trim());
                if (Number.isFinite(n)) convertedValues[fieldKey] = n;
              }
              break;
            case 'alphanumeric':
              // Keep as string (free-form alphanumeric)
              convertedValues[fieldKey] = String(value);
              break;
            case 'text':
            case 'dropdown':
            case 'signature':
              // Keep as string (signature is base64 string)
              convertedValues[fieldKey] = String(value);
              break;
            case 'boolean':
              // Keep as boolean
              if (typeof value === 'boolean') convertedValues[fieldKey] = value;
              else {
                const v = String(value).toLowerCase();
                if (v === 'true') convertedValues[fieldKey] = true;
                else if (v === 'false') convertedValues[fieldKey] = false;
              }
              break;
            case 'date':
              // Keep as string (date format)
              convertedValues[fieldKey] = String(value);
              break;
            default:
              // Default to string
              convertedValues[fieldKey] = String(value);
              break;
          }
        }
      });
    }
  });
  
  return convertedValues;
}

/** Today's date in YYYY-MM-DD format (for readonly date prefills). */
export function getTodayDateString(): string {
  return new Date().toISOString().split('T')[0];
}

/** Resolve sections from agent or user form schema payloads. */
export function getFormSections(
  formSchema: { sections?: BaseSection[]; schema?: { sections?: BaseSection[] } } | null | undefined
): BaseSection[] {
  if (!formSchema) return [];
  return formSchema.sections || formSchema.schema?.sections || [];
}

/** Map a signature field path to its paired date field path. */
export function resolveSignatureDateFieldKey(signatureFieldKey: string): string | null {
  if (signatureFieldKey.endsWith('.signature') || signatureFieldKey.endsWith('_signature')) {
    return `${signatureFieldKey}_date`;
  }
  return null;
}

/** Whether a readonly date field should auto-fill with today's date. */
export function shouldAutoPrefillToday(field: { type?: string; readonly?: boolean; key?: string; prefillToday?: boolean }): boolean {
  if (field.type !== 'date' || !field.readonly) return false;
  if (field.prefillToday === true) return true;
  if (field.key === 'signature_date' || field.key?.endsWith('_signature_date')) return true;
  return false;
}

/** Check whether a scalar field path exists in the form schema. */
export function fieldExistsInSchema(formSchema: any, fieldPath: string): boolean {
  for (const section of getFormSections(formSchema)) {
    if (section.type === 'repeater' || section.type === 'group') continue;
    for (const field of (section as any).fields || []) {
      if (`${section.key}.${field.key}` === fieldPath) return true;
    }
  }
  return false;
}

/**
 * Extract default values from form schema
 * Returns object with fieldName: defaultValue for fields that have defaults
 */
export function extractSchemaDefaults(formSections: BaseSection[]): Record<string, any> {
  const defaults: Record<string, any> = {};
  
  formSections.forEach(section => {
    // Skip repeater sections - they don't have default values
    if (section.type === 'repeater' || section.type === 'group') return;
    
    if (section.fields) {
      section.fields.forEach((field: any) => {
        const formFieldName = `${section.key}.${field.key}`;
        
        // Apply default value if defined in schema.
        // Skip numeric 0 defaults except Income/Payslip — those tabs intentionally
        // start at 0 and enforce "at least one field > 0" in validateCreditIncomeRules.
        if (field.defaultValue !== undefined) {
          const isNumericZeroDefault =
            (field.type === 'numeric' || typeof field.defaultValue === 'number') &&
            field.defaultValue === 0;
          const allowZeroDefault =
            section.key === 'income' || section.key === 'payslip';
          if (!isNumericZeroDefault || allowZeroDefault) {
            defaults[formFieldName] = field.defaultValue;
          }
        } else if (shouldAutoPrefillToday(field)) {
          defaults[formFieldName] = getTodayDateString();
        }
      });
    }
  });
  
  return defaults;
}

/**
 * Merge schema defaults with saved answers
 * Saved answers take precedence over defaults
 */
export function mergeDefaultsWithAnswers(
  schemaDefaults: Record<string, any>,
  savedAnswers: Record<string, any>
): Record<string, any> {
  return {
    ...schemaDefaults,
    ...savedAnswers
  };
}

/**
 * Map saved answers to form structure
 */
export function mapAnswersToFormStructure(
  answers: Record<string, any>, 
  formSections: BaseSection[]
): Record<string, any> {
  const mappedAnswers: Record<string, any> = {};
  
  // Iterate through form sections to find matching fields
  formSections.forEach(section => {
    if (section.fields) {
      section.fields.forEach((field: any) => {
        const fieldKey = field.key;
        const sectionKey = section.key;
        
        // The actual form field name is sectionKey.fieldKey (matching FieldRenderer logic)
        const formFieldName = `${sectionKey}.${fieldKey}`;
        
        // Check if this exact key exists in answers
        if (answers.hasOwnProperty(formFieldName)) {
          mappedAnswers[formFieldName] = answers[formFieldName];
        }
        
        // Also try other possible formats as fallback
        const possibleKeys = [
          fieldKey,
          `${sectionKey}_${fieldKey}`,
          `${sectionKey}Items.${fieldKey}`
        ];
        
        for (const key of possibleKeys) {
          if (answers.hasOwnProperty(key) && !mappedAnswers[formFieldName]) {
            mappedAnswers[formFieldName] = answers[key];
            break;
          }
        }
      });
    }
  });
  
  return mappedAnswers;
}
