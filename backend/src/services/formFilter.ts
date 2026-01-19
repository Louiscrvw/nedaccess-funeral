/**
 * Form Filtering Service
 * Server-side form schema filtering based on workflow state and permissions
 * Ensures security-sensitive fields are hidden from client before transmission
 */

import type { FormJson, Section, BaseSection, RepeaterSection, TermsAndConditionsSection, Field, FieldBase } from '../types/form';
import { isVisible, isSectionVisible, type Answers } from './visibility';

export interface FilterContext {
  appStatus?: string;
  appId?: number;
  userRoles?: string[];
  formData?: Record<string, any>;
}

/**
 * Build enhanced form data with app metadata for condition evaluation
 * This mirrors the frontend logic that injects app.status, app.id, etc.
 */
function buildEvaluationContext(context: FilterContext): Answers {
  const { appStatus, appId, formData = {} } = context;
  
  return {
    ...formData,
    app: {
      status: appStatus || 'DRAFT',
      id: appId,
    },
  };
}

/**
 * Filter fields in a section based on visibility conditions
 * Removes hidden fields from the field array
 */
function filterFields(
  fields: Field[],
  answers: Answers,
  userRoles: string[],
): Field[] {
  return fields.filter((field) => {
    // Check if field is visible
    const visible = isVisible(field as FieldBase, { answers, userRoles });
    
    // For group fields, recursively filter nested fields
    if (field.type === 'group' && visible) {
      const groupField = field as any;
      if (groupField.fields && Array.isArray(groupField.fields)) {
        groupField.fields = filterFields(groupField.fields, answers, userRoles);
      }
    }
    
    // For repeater fields, recursively filter nested fields
    if (field.type === 'repeater' && visible) {
      const repeaterField = field as any;
      if (repeaterField.fields && Array.isArray(repeaterField.fields)) {
        repeaterField.fields = filterFields(repeaterField.fields, answers, userRoles);
      }
    }
    
    return visible;
  });
}

/**
 * Filter a single section based on visibility and its fields
 * Returns null if section should be hidden
 */
function filterSection(
  section: Section,
  answers: Answers,
  userRoles: string[],
): Section | null {
  // Check if section itself is visible (now includes role check)
  const sectionVisible = isSectionVisible(section, { answers, userRoles });
  
  if (!sectionVisible) {
    return null;
  }
  
  // Filter fields within the section
  if ('fields' in section && Array.isArray(section.fields)) {
    const filteredFields = filterFields(section.fields, answers, userRoles);
    
    // If all fields are hidden, hide the section (but not if it's a repeater section)
    const isRepeaterSection = 'type' in section && section.type === 'repeater';
    if (filteredFields.length === 0 && !isRepeaterSection) {
      return null;
    }
    
    // Return section with filtered fields
    return {
      ...section,
      fields: filteredFields,
    };
  }
  
  // TermsAndConditionsSection has no fields to filter
  return section;
}

/**
 * Filter entire form schema based on context
 * Removes sections and fields that should not be visible to the client
 * 
 * @param schema - Full form JSON schema
 * @param context - Filter context (status, roles, form data)
 * @returns Filtered form schema with only visible sections/fields
 */
export function filterFormSchema(
  schema: FormJson,
  context: FilterContext,
): FormJson {
  const { userRoles = [] } = context;
  const answers = buildEvaluationContext(context);
  
  // Filter sections
  const filteredSections = schema.sections
    .map((section) => filterSection(section, answers, userRoles))
    .filter((section): section is Section => section !== null);
  
  // Return filtered schema
  return {
    ...schema,
    sections: filteredSections,
  };
}

/**
 * Get all allowed field keys for validation
 * Returns a Set of field keys in "section.field" format that are visible
 * 
 * @param schema - Full form JSON schema
 * @param context - Filter context (status, roles, form data)
 * @returns Set of allowed field keys
 */
export function getAllowedFieldKeys(
  schema: FormJson,
  context: FilterContext,
): Set<string> {
  const allowedKeys = new Set<string>();
  const { userRoles = [] } = context;
  const answers = buildEvaluationContext(context);
  
  /**
   * Recursively collect field keys from a field array
   */
  function collectFieldKeys(fields: Field[], sectionKey: string): void {
    for (const field of fields) {
      const fieldKey = `${sectionKey}.${field.key}`;
      
      // Check if field is visible
      const visible = isVisible(field as FieldBase, { answers, userRoles });
      
      if (visible) {
        // For scalar fields, add the key
        if (field.type !== 'group' && field.type !== 'repeater') {
          allowedKeys.add(fieldKey);
        }
        
        // For group fields, recursively collect nested keys
        if (field.type === 'group') {
          const groupField = field as any;
          if (groupField.fields && Array.isArray(groupField.fields)) {
            collectFieldKeys(groupField.fields, sectionKey);
          }
        }
        
        // For repeater fields, we allow the pattern "section.key[index].field"
        // Add the base repeater key pattern
        if (field.type === 'repeater') {
          const repeaterField = field as any;
          if (repeaterField.fields && Array.isArray(repeaterField.fields)) {
            // Add keys for nested fields within repeater
            for (const nestedField of repeaterField.fields) {
              // Allow pattern: section.repeaterKey[*].nestedField
              allowedKeys.add(`${fieldKey}.*`);
            }
          }
        }
      }
    }
  }
  
  // Collect keys from all visible sections
  for (const section of schema.sections) {
    const sectionVisible = isSectionVisible(section, { answers });
    
    if (sectionVisible && 'fields' in section && Array.isArray(section.fields)) {
      collectFieldKeys(section.fields, section.key);
    }
  }
  
  return allowedKeys;
}

/**
 * Validate if a set of submitted field keys are allowed
 * Returns array of disallowed field keys
 * 
 * @param submittedKeys - Keys being submitted
 * @param allowedKeys - Set of allowed keys
 * @returns Array of disallowed keys
 */
export function validateFieldKeys(
  submittedKeys: string[],
  allowedKeys: Set<string>,
): string[] {
  const disallowed: string[] = [];
  
  // System-level fields that are always allowed (not subject to workflow visibility)
  // These are used for workflow visibility conditions (app.status, app.id, etc.)
  const systemFields = new Set<string>([
    'app.status',
    'app.id',
    'app.created_at',
    'app.updated_at',
  ]);
  
  for (const key of submittedKeys) {
    // Skip system fields - they're always allowed
    if (systemFields.has(key)) {
      continue;
    }
    
    // Direct match
    if (allowedKeys.has(key)) {
      continue;
    }
    
    // Check for repeater pattern match (section.repeaterKey[index].field)
    // Look for wildcard patterns like "section.repeaterKey.*"
    const parts = key.split('.');
    let matched = false;
    
    for (let i = parts.length - 1; i >= 0; i--) {
      const pattern = parts.slice(0, i).join('.') + '.*';
      if (allowedKeys.has(pattern)) {
        matched = true;
        break;
      }
    }
    
    if (!matched) {
      disallowed.push(key);
    }
  }
  
  return disallowed;
}

/**
 * Build user-friendly error details for forbidden fields
 * Extracts required status from field conditions
 */
export function buildFieldValidationError(
  disallowedFields: string[],
  currentStatus: string,
  schema: FormJson,
): {
  error: string;
  message: string;
  details: {
    currentStatus: string;
    disallowedFields: string[];
    fieldRequirements: Record<string, { requiredStatus?: string[]; reason: string }>;
  };
} {
  const fieldRequirements: Record<string, { requiredStatus?: string[]; reason: string }> = {};
  
  // Try to extract required status from field conditions
  for (const disallowedKey of disallowedFields) {
    const [sectionKey, fieldKey] = disallowedKey.split('.');
    const section = schema.sections.find((s) => s.key === sectionKey);
    
    if (section && 'fields' in section) {
      const field = section.fields.find((f) => f.key === fieldKey);
      
      if (field && 'visibleWhen' in field && field.visibleWhen) {
        const condition = field.visibleWhen as any;
        
        // Try to extract status requirement from condition
        if ('field' in condition && condition.field === 'app.status') {
          if (Array.isArray(condition.in)) {
            fieldRequirements[disallowedKey] = {
              requiredStatus: condition.in as string[],
              reason: `Field requires application status to be one of: ${condition.in.join(', ')}`,
            };
          } else if (condition.equals) {
            fieldRequirements[disallowedKey] = {
              requiredStatus: [condition.equals as string],
              reason: `Field requires application status to be: ${condition.equals}`,
            };
          }
        } else {
          fieldRequirements[disallowedKey] = {
            reason: 'Field has visibility conditions that are not currently met',
          };
        }
      } else {
        fieldRequirements[disallowedKey] = {
          reason: 'Field is not visible in current application state',
        };
      }
    }
  }
  
  return {
    error: 'forbidden_fields',
    message: `Cannot submit fields that are not visible in current state (${currentStatus})`,
    details: {
      currentStatus,
      disallowedFields,
      fieldRequirements,
    },
  };
}

