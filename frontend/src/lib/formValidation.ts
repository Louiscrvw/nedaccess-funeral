/**
 * Form Validation Utilities
 * Validates form submissions with conditional required field logic
 * 
 * Phase 3.1: Unified FormValidationEngine using agent logic as source of truth
 */

import { isFieldVisible, isFieldRequired, isSectionVisible, getFieldValue, evaluateVisibilityCondition } from './formConditions';
import type { FieldBase, BaseSection, FormJson } from '../types/form';

/** Whitelist of system fields that bypass answer-key validation */
const SYSTEM_ANSWER_KEYS = new Set([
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

/** Section keys declared by a schema, including multi_group group keys */
function collectSectionKeys(schema: any): Set<string> {
  const sectionKeys = new Set<string>();
  if (schema?.sections) {
    schema.sections.forEach((section: any) => {
      sectionKeys.add(section.key);
      if (section.type === 'multi_group' && Array.isArray(section.groups)) {
        section.groups.forEach((g: any) => sectionKeys.add(g.key));
      }
    });
  }
  return sectionKeys;
}

/**
 * Validate that answer keys follow the correct format (section.field)
 * Used by agent application wizard to ensure keys are correctly formatted
 *
 * Keys are sorted into three buckets:
 *  - valid:     the key's section exists in the current schema
 *  - stale:     well-formed "section.field", but the section was retired by a
 *               schema change (a draft started on an older form version). These
 *               do not fail validation — an agent has no way to act on them, so
 *               blocking would leave the application permanently unsubmittable.
 *               Prune them with `pruneStaleAnswerKeys` instead.
 *  - malformed: not a usable key at all (no section part), which indicates a
 *               real bug in the calling code and does fail validation.
 */
export function validateAnswerKeys(
  formData: Record<string, any>,
  schema: any
): { valid: boolean; invalidKeys: string[]; staleKeys: string[]; validKeys: string[] } {
  const invalidKeys: string[] = [];
  const staleKeys: string[] = [];
  const validKeys: string[] = [];

  const validSectionKeys = collectSectionKeys(schema);

  Object.keys(formData).forEach(key => {
    // System fields are always valid
    if (SYSTEM_ANSWER_KEYS.has(key)) {
      validKeys.push(key);
      return;
    }

    // Valid formats:
    // 1. section.field (e.g., "employment.employer_name")
    // 2. section (for repeater sections, e.g., "assets", "liabilities")

    const sectionKey = key.includes('.') ? key.split('.')[0] : key;
    if (validSectionKeys.has(sectionKey)) {
      validKeys.push(key);
    } else if (key.includes('.') && sectionKey) {
      staleKeys.push(key);
    } else {
      invalidKeys.push(key);
    }
  });

  return {
    valid: invalidKeys.length === 0,
    invalidKeys,
    staleKeys,
    validKeys: validKeys.slice(0, 5), // Return sample of valid keys
  };
}

/**
 * Strip answers whose section no longer exists in the schema, so a draft started
 * on an older form version can still be saved and submitted.
 *
 * @returns the pruned answers plus the keys that were removed. Removed keys are
 * mapped to null so callers can persist the deletion through PATCH /answers.
 */
export function pruneStaleAnswerKeys(
  formData: Record<string, any>,
  schema: any
): { answers: Record<string, any>; removedKeys: string[] } {
  const { staleKeys } = validateAnswerKeys(formData, schema);
  if (staleKeys.length === 0) return { answers: formData, removedKeys: [] };

  const answers = { ...formData };
  for (const key of staleKeys) {
    delete answers[key];
  }

  return { answers, removedKeys: staleKeys };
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

  const required = isFieldRequired(field, formData);
  const fieldPath = `${sectionKey}.${field.key}`;
  const value = getFieldValue(formData, fieldPath) ?? getFieldValue(formData, field.key);

  // Optional empty fields are valid, but populated optional fields must still
  // satisfy their configured constraints.
  if (isFieldEmpty(value)) {
    return required
      ? {
          path: fieldPath,
          label: field.label || field.key,
          message: `${field.label || field.key} is required`,
          sectionTitle,
          sectionKey,
        }
      : null;
  }

  const constrainedField = field as FieldBase & {
    min?: number;
    max?: number;
    minLength?: number;
    maxLength?: number;
    pattern?: string;
  };

  let message: string | null = null;
  if (field.type === 'numeric') {
    const numericValue = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(numericValue)) {
      message = `${field.label} must be a valid number`;
    } else if (constrainedField.min !== undefined && numericValue < constrainedField.min) {
      message = `${field.label} must be at least ${constrainedField.min.toLocaleString()}`;
    } else if (constrainedField.max !== undefined && numericValue > constrainedField.max) {
      message = `${field.label} must not exceed ${constrainedField.max.toLocaleString()}`;
    }
  } else if (typeof value === 'string') {
    if (constrainedField.minLength !== undefined && value.length < constrainedField.minLength) {
      message = `${field.label} must be at least ${constrainedField.minLength} characters`;
    } else if (constrainedField.maxLength !== undefined && value.length > constrainedField.maxLength) {
      message = `${field.label} must not exceed ${constrainedField.maxLength} characters`;
    } else if (constrainedField.pattern) {
      try {
        if (!new RegExp(constrainedField.pattern).test(value)) {
          message = `${field.label} has an invalid format`;
        }
      } catch {
        // Invalid schema regexes are a configuration issue, not a user error.
      }
    }
  }

  if (message) {
    return {
      path: fieldPath,
      label: field.label || field.key,
      message,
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

      const required = isFieldRequired(field, item);
      const value = item[field.key];

      if (isFieldEmpty(value)) {
        if (required) {
          errors.push({
            path: `${section.key}.${field.key}`, // Don't include index in user-facing path
            label: field.label || field.key,
            message: `${field.label || field.key} is required in ${section.itemLabel || 'item'} #${index + 1}`,
            sectionTitle: section.title,
            sectionKey: section.key,
          });
        }
        return;
      }

      const constrainedField = field as FieldBase & {
        min?: number;
        max?: number;
        minLength?: number;
        maxLength?: number;
      };
      let constraintMessage: string | null = null;
      if (field.type === 'numeric') {
        const numericValue = Number(value);
        if (!Number.isFinite(numericValue)) {
          constraintMessage = `${field.label} must be a valid number`;
        } else if (constrainedField.min !== undefined && numericValue < constrainedField.min) {
          constraintMessage = `${field.label} must be at least ${constrainedField.min.toLocaleString()}`;
        } else if (constrainedField.max !== undefined && numericValue > constrainedField.max) {
          constraintMessage = `${field.label} must not exceed ${constrainedField.max.toLocaleString()}`;
        }
      } else if (typeof value === 'string') {
        if (constrainedField.minLength !== undefined && value.length < constrainedField.minLength) {
          constraintMessage = `${field.label} must be at least ${constrainedField.minLength} characters`;
        } else if (constrainedField.maxLength !== undefined && value.length > constrainedField.maxLength) {
          constraintMessage = `${field.label} must not exceed ${constrainedField.maxLength} characters`;
        }
      }

      if (constraintMessage) {
        errors.push({
          path: `${section.key}.${field.key}`,
          label: field.label || field.key,
          message: `${constraintMessage} in ${section.itemLabel || 'item'} #${index + 1}`,
          sectionTitle: section.title,
          sectionKey: section.key,
        });
      }
    });
  });

  return errors;
}

function ageLastBirthday(value: unknown): number | null {
  if (!value) return null;
  const dob = new Date(String(value));
  if (Number.isNaN(dob.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const month = today.getMonth() - dob.getMonth();
  if (month < 0 || (month === 0 && today.getDate() < dob.getDate())) age--;
  return age;
}

function validateLifeCoverSectionRules(
  sectionKey: string,
  formData: Record<string, any>,
  sectionTitle: string
): ValidationError[] {
  const errors: ValidationError[] = [];
  const add = (path: string, label: string, message: string) => {
    errors.push({ path, label, message, sectionTitle, sectionKey });
  };
  const number = (key: string) => {
    const parsed = Number(formData[key]);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const enabled = (key: string) => formData[key] === true || formData[key] === 'true' || formData[key] === 1;

  if (sectionKey === 'life_assured') {
    const age = ageLastBirthday(formData['life_assured.date_of_birth']);
    if (age !== null && (age < 18 || age > 64)) {
      add('life_assured.date_of_birth', 'Date of birth', 'Life assured must be between 18 and 64 years old');
    }
  }

  if (sectionKey === 'death_cover') {
    const deathCover = number('death_cover.death_cover_amount');
    if (
      enabled('death_cover.add_accidental_death') &&
      number('death_cover.accidental_death_cover_amount') > deathCover
    ) {
      add(
        'death_cover.accidental_death_cover_amount',
        'Accidental Death cover amount',
        'Accidental Death cover cannot exceed the Death benefit cover'
      );
    }

    if (enabled('death_cover.add_grocery')) {
      const grocery = number('death_cover.grocery_cover_amount');
      const cap = Math.min(5000, deathCover * 0.1);
      if (grocery > cap) {
        add(
          'death_cover.grocery_cover_amount',
          'Grocery monthly cover amount',
          `Grocery cover cannot exceed N$${cap.toLocaleString()} (10% of Death cover, capped at N$5,000)`
        );
      }
    }

    if (enabled('death_cover.add_funeral_rider') && enabled('funeral_main.include_funeral_main')) {
      add(
        'death_cover.add_funeral_rider',
        'Funeral rider',
        'Funeral cannot be selected as both a Death rider and a main cover'
      );
    }
  }

  if (sectionKey === 'funeral_main') {
    const mainCover = number('funeral_main.cover_amount');
    if (enabled('death_cover.add_funeral_rider') && enabled('funeral_main.include_funeral_main')) {
      add(
        'funeral_main.include_funeral_main',
        'Funeral main cover',
        'Funeral cannot be selected as both a Death rider and a main cover'
      );
    }
    if (
      enabled('funeral_main.add_accidental_death') &&
      number('funeral_main.accidental_death_cover_amount') > mainCover
    ) {
      add(
        'funeral_main.accidental_death_cover_amount',
        'Accidental Death cover amount',
        'Accidental Death cover cannot exceed the Funeral main cover'
      );
    }
  }

  if (sectionKey === 'funeral_family_members') {
    const members = Array.isArray(formData.funeral_family_members) ? formData.funeral_family_members : [];
    const relationships = members.map((member: any) => String(member?.relationship ?? '').toLowerCase());
    if (relationships.filter((relationship: string) => relationship === 'spouse').length > 1) {
      add('funeral_family_members', 'Funeral family members', 'Only one spouse may be added');
    }
    if (relationships.filter((relationship: string) => relationship === 'child').length > 4) {
      add('funeral_family_members', 'Funeral family members', 'No more than four children may be added');
    }
    if (members.length + 1 > 10) {
      add('funeral_family_members', 'Funeral family members', 'A policy may cover no more than ten lives');
    }
    members.forEach((member: any, index: number) => {
      const relationship = String(member?.relationship ?? '').toLowerCase();
      const age = ageLastBirthday(member?.date_of_birth);
      if (relationship === 'spouse' && age !== null && (age < 18 || age > 64)) {
        add('funeral_family_members', 'Funeral family members', `Spouse #${index + 1} must be between 18 and 64 years old`);
      }
      if (relationship === 'child' && age !== null && age > 18) {
        add('funeral_family_members', 'Funeral family members', `Child #${index + 1} must be 18 years old or younger`);
      }
    });
  }

  if (sectionKey === 'funeral_family_cover') {
    const familyCover = number('funeral_family_cover.cover_amount');
    const parentCover = enabled('death_cover.add_funeral_rider')
      ? number('death_cover.funeral_rider_cover_amount')
      : enabled('funeral_main.include_funeral_main')
        ? number('funeral_main.cover_amount')
        : number('death_cover.death_cover_amount');
    if (parentCover > 0 && familyCover > parentCover) {
      add(
        'funeral_family_cover.cover_amount',
        'Funeral Family cover amount',
        'Funeral Family cover cannot exceed its parent cover'
      );
    }
  }

  if (sectionKey === 'discounts' && enabled('discounts.staff_application')) {
    if (!String(formData['discounts.staff_number'] ?? '').trim()) {
      add('discounts.staff_number', 'Staff number', 'Staff number is required for a staff application');
    }
  }

  if (sectionKey === 'death_beneficiaries') {
    const beneficiaries = Array.isArray(formData.death_beneficiaries) ? formData.death_beneficiaries : [];
    if (beneficiaries.length > 0) {
      const total = beneficiaries.reduce(
        (sum: number, beneficiary: any) => sum + Number(beneficiary?.percentage_of_proceeds || 0),
        0
      );
      if (Math.abs(total - 100) > 0.01) {
        add('death_beneficiaries', 'Death beneficiaries', 'Beneficiary percentages must total 100%');
      }
    }
  }

  if (sectionKey === 'funeral_beneficiary') {
    const age = ageLastBirthday(formData['funeral_beneficiary.beneficiary_date_of_birth']);
    if (age !== null && age < 18) {
      add(
        'funeral_beneficiary.beneficiary_date_of_birth',
        'Beneficiary date of birth',
        'Funeral beneficiary must be 18 years or older'
      );
    }
  }

  return errors;
}

/**
 * Validate one visible section before allowing forward navigation.
 * Final submission still validates the complete form and the backend remains
 * authoritative for all business rules.
 */
export function validateFormSection(
  formDefinition: any,
  sectionKey: string,
  formData: Record<string, any>,
  userRoles?: string[]
): ValidationError[] {
  const section = formDefinition?.sections?.find((candidate: any) => candidate.key === sectionKey);
  if (!section || !isSectionVisible(section, formData)) return [];

  let errors: ValidationError[] = [];
  if (section.type === 'repeater') {
    errors = validateRepeaterSection(section, formData, userRoles);
  } else if (!['financial_summary', 'multi_group', 'family_packages'].includes(section.type)) {
    for (const field of section.fields || []) {
      const error = validateField(field, formData, section.key, section.title, userRoles);
      if (error) errors.push(error);
    }
  }

  if (formDefinition.productKey === 'life_cover') {
    errors.push(...validateLifeCoverSectionRules(sectionKey, formData, section.title));
  }

  const seen = new Set<string>();
  return errors.filter((error) => {
    const key = `${error.path}:${error.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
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
