/**
 * Form Validation Utilities
 * Validates form submissions with conditional required field logic
 * 
 * Phase 3.1: Unified FormValidationEngine using agent logic as source of truth
 */

import { isFieldVisible, isFieldRequired, isSectionVisible, getFieldValue, evaluateVisibilityCondition } from './formConditions';
import type { FieldBase, BaseSection, FormJson } from '../types/form';

/**
 * Validate that answer keys follow the correct format (section.field)
 * Used by agent application wizard to ensure keys are correctly formatted
 */
export function validateAnswerKeys(
  formData: Record<string, any>,
  schema: any
): { valid: boolean; invalidKeys: string[]; validKeys: string[] } {
  const invalidKeys: string[] = [];
  const validKeys: string[] = [];
  
  // Whitelist of system fields that bypass format validation
  const SYSTEM_FIELDS = new Set([
    'app.status',
    'verification.status',
    'verification.flags',
    'verification.notes',
    'verification.reviewed_by',
    'verification.reviewed_at',
    'invoice_verification.status',
    'invoice_verification.flags',
    'offer_details.approved_amount',
    'offer_details.interest_rate',
    'offer_details.loan_term_months',
    'offer_details.monthly_payment',
    'offer_details.expires_at',
  ]);
  
  // Extract valid section keys from schema (including multi_group group keys)
  const validSectionKeys = new Set<string>();
  if (schema?.sections) {
    schema.sections.forEach((section: any) => {
      validSectionKeys.add(section.key);
      if (section.type === 'multi_group' && Array.isArray(section.groups)) {
        section.groups.forEach((g: any) => validSectionKeys.add(g.key));
      }
    });
  }
  
  // Check each key in formData
  Object.keys(formData).forEach(key => {
    // System fields are always valid
    if (SYSTEM_FIELDS.has(key)) {
      validKeys.push(key);
      return;
    }
    
    // Valid formats:
    // 1. section.field (e.g., "employment.employer_name")
    // 2. section (for repeater sections, e.g., "assets", "liabilities")
    
    if (key.includes('.')) {
      // Format: section.field
      const sectionKey = key.split('.')[0];
      if (validSectionKeys.has(sectionKey)) {
        validKeys.push(key);
      } else {
        invalidKeys.push(key);
      }
    } else {
      // Format: section (for repeater or object sections)
      if (validSectionKeys.has(key)) {
        validKeys.push(key);
      } else {
        invalidKeys.push(key);
      }
    }
  });
  
  return {
    valid: invalidKeys.length === 0,
    invalidKeys,
    validKeys: validKeys.slice(0, 5), // Return sample of valid keys
  };
}

export interface ValidationError {
  path: string;          // Field path (e.g., "employment.employment_type")
  label: string;         // Human-readable label
  message: string;       // Error message
  sectionTitle: string;  // Section name for grouping
  sectionKey: string;    // Section key for navigation
}

/**
 * Check if a field value is empty
 */
function isFieldEmpty(value: any): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string' && value.trim() === '') return true;
  if (Array.isArray(value) && value.length === 0) return true;
  return false;
}

/**
 * Validate a single field
 */
function validateField(
  field: FieldBase,
  formData: Record<string, any>,
  sectionKey: string,
  sectionTitle: string,
  userRoles?: string[]
): ValidationError | null {
  // Check if field is visible
  if (!isFieldVisible(field, formData, userRoles)) {
    return null; // Not visible = not validated
  }

  // Check if field is required
  if (!isFieldRequired(field, formData)) {
    return null; // Not required = not validated
  }

  // Get field value (handle nested paths)
  const fieldPath = `${sectionKey}.${field.key}`;
  const value = getFieldValue(formData, fieldPath) ?? getFieldValue(formData, field.key);

  // Boolean toggle fields: undefined means the user never clicked the switch,
  // which is semantically identical to false (off). Never block on this.
  if (field.type === 'boolean' && (value === undefined || value === null)) {
    return null;
  }

  // Check if value is empty
  if (isFieldEmpty(value)) {
    return {
      path: fieldPath,
      label: field.label || field.key,
      message: `${field.label || field.key} is required`,
      sectionTitle,
      sectionKey,
    };
  }

  return null;
}

/**
 * Validate a repeater section
 */
function validateRepeaterSection(
  section: BaseSection & { repeater?: boolean; itemLabel?: string },
  formData: Record<string, any>,
  userRoles?: string[]
): ValidationError[] {
  const errors: ValidationError[] = [];
  const sectionData = formData[section.key];

  // If repeater is empty or doesn't exist, it's OPTIONAL - don't require any items
  if (!Array.isArray(sectionData) || sectionData.length === 0) {
    return errors; // No validation errors for empty repeater sections
  }

  // Validate each item in the repeater
  sectionData.forEach((item: any, index: number) => {
    // Check if the item is completely empty (user clicked "Add" but didn't fill anything)
    // If ALL form fields are empty, skip validation for this item
    // Only check fields defined in the schema, ignore metadata like id, _tempId, etc.
    const formFieldKeys = (section.fields || []).map(f => f.key);
    const itemHasAnyData = formFieldKeys.some(key => {
      const value = item[key];
      return !isFieldEmpty(value);
    });

    // Skip validation for completely empty items
    if (!itemHasAnyData) {
      return;
    }

    // Item has some data, so validate required fields
    (section.fields || []).forEach(field => {
      // Check if field is visible for this item
      if (!isFieldVisible(field, item, userRoles)) {
        return;
      }

      // Check if field is required for this item
      if (!isFieldRequired(field, item)) {
        return;
      }

      // Get field value from item
      const value = item[field.key];

      // Check if value is empty
      if (isFieldEmpty(value)) {
        errors.push({
          path: `${section.key}.${field.key}`, // Don't include index in user-facing path
          label: field.label || field.key,
          message: `${field.label || field.key} is required in ${section.itemLabel || 'item'} #${index + 1}`,
          sectionTitle: section.title,
          sectionKey: section.key,
        });
      }
    });
  });

  return errors;
}

/**
 * Validate form submission
 * 
 * Walks through all sections, fields, and documents, checking visible required items
 * 
 * @param formDefinition - Form definition from JSON
 * @param formData - Current form data
 * @param userRoles - User's roles (for agent-only fields)
 * @param uploadedDocuments - Array of uploaded documents (with doc_key field)
 * @returns Array of validation errors (empty if valid)
 */
export function validateFormSubmission(
  formDefinition: any,
  formData: Record<string, any>,
  userRoles?: string[],
  uploadedDocuments?: any[]
): ValidationError[] {
  const errors: ValidationError[] = [];

  if (!formDefinition?.sections) {
    return errors;
  }

  // Walk through all sections
  for (const section of formDefinition.sections) {
    // TEMPORARY: Skip assets/liabilities validation entirely
    if (section.key === 'assets' || section.key === 'liabilities') {
      continue;
    }

    // Check if section is visible
    if (!isSectionVisible(section, formData)) {
      continue;
    }

    // Handle repeater sections specially
    if (section.type === 'repeater') {
      const repeaterErrors = validateRepeaterSection(section, formData, userRoles);
      errors.push(...repeaterErrors);
      continue;
    }

    // Financial summary, multi_group, and family_packages sections manage their own data -- skip scalar validation
    if (section.type === 'financial_summary' || section.type === 'multi_group' || section.type === 'family_packages') {
      continue;
    }

    // Validate regular section fields
    for (const field of section.fields || []) {
      const error = validateField(
        field,
        formData,
        section.key,
        section.title,
        userRoles
      );
      if (error) {
        errors.push(error);
      }
    }
  }

  // Validate documents
  if (formDefinition.documents && Array.isArray(formDefinition.documents)) {
    const uploadedDocKeys = new Set((uploadedDocuments || []).map((d: any) => d.doc_key));

    for (const docDef of formDefinition.documents) {
      // Check if document is visible first
      const isVisible = !docDef.visibleWhen || evaluateVisibilityCondition(docDef.visibleWhen, formData);
      
      // Skip if not visible
      if (!isVisible) {
        continue;
      }

      // Check if document is required
      let isRequired = docDef.required === true;

      // Also check conditional requirement (requiredWhen)
      if (docDef.requiredWhen) {
        isRequired = evaluateVisibilityCondition(docDef.requiredWhen, formData);
      }

      // If required and visible, check if uploaded
      if (isRequired && !uploadedDocKeys.has(docDef.key)) {
        errors.push({
          path: `documents.${docDef.key}`,
          label: docDef.label || docDef.key,
          message: `${docDef.label || docDef.key} is required`,
          sectionTitle: 'Required Documents',
          sectionKey: 'documents',
        });
      }
    }
  }

  return errors;
}

/**
 * Format validation errors for display
 * Groups errors by section and formats as readable message
 */
export function formatValidationErrors(errors: ValidationError[]): string {
  if (errors.length === 0) return '';

  // Group errors by section
  const errorsBySection = errors.reduce((acc, error) => {
    if (!acc[error.sectionTitle]) {
      acc[error.sectionTitle] = [];
    }
    acc[error.sectionTitle].push(error);
    return acc;
  }, {} as Record<string, ValidationError[]>);

  // Format as text
  let message = 'Please complete the following required fields:\n\n';

  for (const [sectionTitle, sectionErrors] of Object.entries(errorsBySection)) {
    message += `${sectionTitle}:\n`;
    for (const error of sectionErrors) {
      message += `• ${error.message}\n`;
    }
    message += '\n';
  }

  return message.trim();
}

/**
 * Scroll to first error field in the form
 */
export function scrollToFirstError(fieldPath: string): void {
  // Try multiple selectors to find the field
  const selectors = [
    `[name="${fieldPath}"]`,
    `[name="${fieldPath.split('.').pop()}"]`,
    `#${fieldPath.replace(/\./g, '-')}`,
  ];

  for (const selector of selectors) {
    const element = document.querySelector(selector);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'center' });
      
      // Try to focus the element if it's focusable
      if (element instanceof HTMLElement && 'focus' in element) {
        setTimeout(() => (element as any).focus(), 300);
      }
      return;
    }
  }

  // If specific field not found, try to find the section
  const sectionKey = fieldPath.split('.')[0];
  const sectionElement = document.querySelector(`[data-section="${sectionKey}"]`);
  if (sectionElement) {
    sectionElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

/**
 * ============================================================================
 * Phase 3.1: Unified FormValidationEngine
 * ============================================================================
 * Consolidated validation logic using agent page as source of truth
 * Supports both plain state and react-hook-form
 */

export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
  invalidKeys?: string[];
  validKeys?: string[];
}

/**
 * FormValidationEngine - Unified validation logic for all form types
 * 
 * Uses AgentApplicationWizardPage validation as the source of truth.
 * Consolidates field-level, form-level, and conditional validation.
 * 
 * Usage:
 * ```typescript
 * const engine = new FormValidationEngine();
 * const result = engine.validateForm(schema, formData, userRoles);
 * if (!result.valid) {
 *   // Handle errors
 * }
 * ```
 */
export class FormValidationEngine {
  /**
   * Validate a single field
   * Returns error message or null if valid
   */
  validateField(
    field: FieldBase,
    value: any,
    formData: Record<string, any>,
    userRoles?: string[]
  ): string | null {
    // Check if field is visible
    if (!isFieldVisible(field, formData, userRoles)) {
      return null; // Not visible = not validated
    }

    // Check if field is required
    if (!isFieldRequired(field, formData)) {
      return null; // Not required = not validated
    }

    // Boolean toggle fields: undefined means the switch was never clicked (= off = false).
    // Never block on this.
    if (field.type === 'boolean' && (value === undefined || value === null)) {
      return null;
    }

    // Check if value is empty
    if (isFieldEmpty(value)) {
      return `${field.label || field.key} is required`;
    }

    // Field-specific validation can be added here
    // (e.g., min/max for numeric, pattern for text, etc.)
    const fieldWithConstraints = field as any;

    // Numeric min/max validation
    if (field.type === 'numeric' && value !== null && value !== undefined && value !== '') {
      const numValue = typeof value === 'string' ? parseFloat(value) : value;
      
      if (!isNaN(numValue)) {
        if (fieldWithConstraints.min !== undefined && numValue < fieldWithConstraints.min) {
          return `${field.label} must be at least ${fieldWithConstraints.min}`;
        }
        if (fieldWithConstraints.max !== undefined && numValue > fieldWithConstraints.max) {
          return `${field.label} must not exceed ${fieldWithConstraints.max}`;
        }
      }
    }

    return null;
  }

  /**
   * Validate entire form
   * Returns validation result with all errors
   */
  validateForm(
    schema: FormJson | any,
    formData: Record<string, any>,
    userRoles?: string[],
    uploadedDocuments?: any[]
  ): ValidationResult {
    const errors = validateFormSubmission(
      schema,
      formData,
      userRoles,
      uploadedDocuments
    );

    return {
      valid: errors.length === 0,
      errors,
    };
  }

  /**
   * Check if a field is required based on conditional logic
   */
  isFieldRequired(
    field: FieldBase,
    formData: Record<string, any>
  ): boolean {
    return isFieldRequired(field, formData);
  }

  /**
   * Validate answer keys format (section.field)
   * Used by agent application wizard
   */
  validateAnswerKeys(
    schema: FormJson | any,
    answers: Record<string, any>
  ): ValidationResult {
    const result = validateAnswerKeys(answers, schema);
    
    return {
      valid: result.valid,
      errors: [],
      invalidKeys: result.invalidKeys,
      validKeys: result.validKeys,
    };
  }

  /**
   * Validate a repeater section
   */
  validateRepeaterSection(
    section: BaseSection & { repeater?: boolean; itemLabel?: string },
    formData: Record<string, any>,
    userRoles?: string[]
  ): ValidationError[] {
    return validateRepeaterSection(section, formData, userRoles);
  }

  /**
   * Batch validate multiple fields
   * Useful for validating a section or step
   */
  validateFields(
    fields: FieldBase[],
    formData: Record<string, any>,
    sectionKey: string,
    userRoles?: string[]
  ): Record<string, string> {
    const errors: Record<string, string> = {};

    fields.forEach(field => {
      const fieldPath = `${sectionKey}.${field.key}`;
      const value = getFieldValue(formData, fieldPath);
      const error = this.validateField(field, value, formData, userRoles);
      
      if (error) {
        errors[fieldPath] = error;
      }
    });

    return errors;
  }
}

/**
 * Default singleton instance for convenience
 */
export const formValidationEngine = new FormValidationEngine();
