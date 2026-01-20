/**
 * Form Condition Evaluation Utilities
 * Handles conditional logic for field/section visibility and required state
 */

import type { 
  Primitive, 
  ConditionRule, 
  Condition, 
  VisibilityCondition, 
  FieldBase, 
  BaseSection 
} from '../types/form';

/**
 * Get field value from form data using dot notation
 * 
 * Supports both direct property access and nested paths:
 * - "field_name" -> formData.field_name
 * - "section.field" -> formData.section?.field
 * - "parent.child.grandchild" -> formData.parent?.child?.grandchild
 * 
 * @param formData - The form data object
 * @param path - Field path (supports dot notation)
 * @returns Field value or undefined if not found
 */
export function getFieldValue(
  formData: Record<string, any>,
  path: string
): Primitive {
  if (!formData || typeof formData !== 'object') {
    // console.log('[EMOJI] getFieldValue: formData is not an object', { formData, path });
    return undefined;
  }
  
  // Direct property access (no dots in path)
  if (Object.prototype.hasOwnProperty.call(formData, path)) {
    // console.log(' getFieldValue: Direct property found', { path, value: formData[path] });
    return formData[path];
  }
  
  // Dot-notation path traversal
  const parts = path.split('.');
  let current: any = formData;
  
  // console.log('[SEARCH][EMOJI] getFieldValue: Starting traversal', { path, parts, formDataKeys: Object.keys(formData) });
  
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    // console.log(`  Step ${i}: part="${part}", current type=${typeof current}, current keys=`, 
    //   typeof current === 'object' && current !== null ? Object.keys(current) : 'N/A');
    
    if (current == null || typeof current !== 'object') {
      // console.log('[EMOJI] getFieldValue: Traversal failed - current is not an object', { path, failedAt: i, part });
      return undefined;
    }
    current = current[part];
  }
  
  // console.log(' getFieldValue: Traversal complete', { path, finalValue: current });
  return current;
}

/**
 * Evaluate a single condition rule
 * 
 * @param rule - The condition rule to evaluate
 * @param formData - Current form data
 * @returns true if condition passes, false otherwise
 */
export function evaluateConditionRule(
  rule: ConditionRule,
  formData: Record<string, any>
): boolean {
  const fieldValue = getFieldValue(formData, rule.fieldKey);
  
  // console.log('[formConditions] Evaluating rule:', {
  //   fieldKey: rule.fieldKey,
  //   operator: rule.operator,
  //   expectedValue: rule.value,
  //   actualValue: fieldValue,
  //   formData
  // });
  
  switch (rule.operator) {
    case 'eq':
      // Strict equality
      return fieldValue === rule.value;
      
    case 'neq':
      // Strict inequality
      return fieldValue !== rule.value;
      
    case 'in':
      // Value is in array
      return Array.isArray(rule.value) && rule.value.includes(fieldValue);
      
    case 'nin':
      // Value is not in array
      return Array.isArray(rule.value) && !rule.value.includes(fieldValue);
      
    case 'gt':
      // Greater than (numeric only)
      return typeof fieldValue === 'number' && 
             typeof rule.value === 'number' && 
             fieldValue > rule.value;
      
    case 'lt':
      // Less than (numeric only)
      return typeof fieldValue === 'number' && 
             typeof rule.value === 'number' && 
             fieldValue < rule.value;
      
    case 'gte':
      // Greater than or equal (numeric only)
      return typeof fieldValue === 'number' && 
             typeof rule.value === 'number' && 
             fieldValue >= rule.value;
      
    case 'lte':
      // Less than or equal (numeric only)
      return typeof fieldValue === 'number' && 
             typeof rule.value === 'number' && 
             fieldValue <= rule.value;
      
    case 'truthy':
      // Truthy check (no value required)
      return !!fieldValue;
      
    case 'falsy':
      // Falsy check (no value required)
      return !fieldValue;
      
    default:
      // Unknown operator defaults to visible (fail-safe)
      return true;
  }
}

/**
 * Evaluate complex condition with all/any logic
 * 
 * @param condition - Condition with AND (all) or OR (any) logic
 * @param formData - Current form data
 * @returns true if condition passes, false otherwise
 */
export function evaluateCondition(
  condition: Condition,
  formData: Record<string, any>
): boolean {
  // AND logic: all rules must pass
  if (condition.all && Array.isArray(condition.all)) {
    return condition.all.every(rule => evaluateConditionRule(rule, formData));
  }
  
  // OR logic: at least one rule must pass
  if (condition.any && Array.isArray(condition.any)) {
    return condition.any.some(rule => evaluateConditionRule(rule, formData));
  }
  
  // Default to visible if condition is malformed
  return true;
}

/**
 * Evaluate simple when condition (backward compatible)
 * 
 * @param when - Simple condition with field/equals/in
 * @param formData - Current form data
 * @returns true if condition passes, false otherwise
 */
export function evaluateSimpleWhen(
  when: any,
  formData: Record<string, any>
): boolean {
  const fieldValue = getFieldValue(formData, when.field);
  
  // console.log('[formConditions] Evaluating simple when:', {
  //   field: when.field,
  //   expectedEquals: when.equals,
  //   expectedIn: when.in,
  //   actualValue: fieldValue,
  //   formData
  // });
  
  if (when.equals !== undefined) {
    return fieldValue === when.equals;
  }
  
  if (Array.isArray(when.in)) {
    return when.in.includes(fieldValue);
  }
  
  return true; // Default to visible if condition incomplete
}

/**
 * Evaluate any visibility condition
 * 
 * @param condition - Visibility condition or undefined
 * @param formData - Current form data
 * @returns true if visible (or no condition), false otherwise
 */
export function evaluateVisibilityCondition(
  condition: VisibilityCondition | undefined,
  formData: Record<string, any>
): boolean {
  if (!condition) return true; // No condition = always visible
  
  // Check if it's a complex condition (has 'all' or 'any')
  if ('all' in condition || 'any' in condition) {
    return evaluateCondition(condition as Condition, formData);
  }
  
  // Check if it's a simple condition (has 'field')
  if ('field' in condition) {
    return evaluateSimpleWhen(condition, formData);
  }
  
  // Unknown format, default to visible
  return true;
}

/**
 * Check if a field is visible based on conditions and user roles
 * 
 * @param field - Field definition
 * @param formData - Current form data
 * @param userRoles - User's roles (for agent-only fields)
 * @returns true if field should be visible
 */
export function isFieldVisible(
  field: FieldBase,
  formData: Record<string, any>,
  userRoles?: string[]
): boolean {
  // Check agent-only fields (userside: false)
  const isAgent = userRoles?.includes('agent') || userRoles?.includes('admin');
  if (field.userside === false && !isAgent) {
    return false;
  }
  
  // Check visibility condition
  const result = evaluateVisibilityCondition(field.visibleWhen, formData);
  
  // Debug logging disabled - causes browser crash with excessive logs
  // console.log('[formConditions] Field visibility:', {
  //   fieldKey: field.key,
  //   hasVisibleWhen: !!field.visibleWhen,
  //   visibleWhen: field.visibleWhen,
  //   result,
  //   formData
  // });
  
  return result;
}

/**
 * Check if a section is visible based on conditions
 * 
 * @param section - Section definition
 * @param formData - Current form data
 * @returns true if section should be visible
 */
export function isSectionVisible(
  section: BaseSection,
  formData: Record<string, any>
): boolean {
  return evaluateVisibilityCondition(section.visibleWhen, formData);
}

/**
 * Check if a field is required based on static or conditional rules
 * 
 * @param field - Field definition
 * @param formData - Current form data
 * @returns true if field is required
 */
export function isFieldRequired(
  field: FieldBase,
  formData: Record<string, any>
): boolean {
  // Explicitly required
  if (field.required === true) return true;
  
  // Conditionally required
  if (field.requiredWhen) {
    return evaluateVisibilityCondition(field.requiredWhen, formData);
  }
  
  return false;
}

/**
 * ============================================================================
 * Phase 3.2: Enhanced Conditional Logic
 * ============================================================================
 * Cascading field clearing logic from AgentApplicationWizardPage
 */

/**
 * Get fields that should be cleared when a parent field changes
 * 
 * Used for cascading field clearing logic (e.g., when bank changes, clear branch)
 * 
 * @param schema - Form schema with sections and fields
 * @param changedField - Field path that changed (e.g., "bank.bank_name")
 * @param newValue - New value of the changed field
 * @param formData - Current form data
 * @returns Array of field paths that should be cleared
 */
export function getFieldsToClear(
  schema: any,
  changedField: string,
  newValue: any,
  formData: Record<string, any>
): string[] {
  const fieldsToClear: string[] = [];

  if (!schema?.sections) {
    return fieldsToClear;
  }

  // Build updated form data with the new value
  const updatedFormData = { ...formData, [changedField]: newValue };

  // Check all sections and fields
  for (const section of schema.sections) {
    if (!section.fields) continue;

    const sectionKey = section.key;

    for (const field of section.fields) {
      const fieldPath = `${sectionKey}.${field.key}`;

      // Skip the field that changed
      if (fieldPath === changedField) continue;

      // Check if this field depends on the changed field
      const fieldDependsOn = (field as any).dependsOn;
      if (fieldDependsOn === changedField) {
        // Dependent field should be cleared when parent changes
        fieldsToClear.push(fieldPath);
        
        // Also clear auto-fill target if exists
        const autoFillTarget = (field as any).autoFillTarget;
        if (autoFillTarget) {
          fieldsToClear.push(autoFillTarget);
        }
        continue;
      }

      // Check if field visibility changed
      const wasVisible = isFieldVisible(field, formData);
      const isVisible = isFieldVisible(field, updatedFormData);

      if (wasVisible && !isVisible) {
        // Field became hidden, should be cleared
        fieldsToClear.push(fieldPath);
      }
    }
  }

  return fieldsToClear;
}

/**
 * Helper to evaluate a condition for a specific field value
 * Used for dependent dropdown logic and conditional visibility
 * @deprecated Use evaluateVisibilityCondition directly
 */
export function evaluateFieldCondition(
  condition: VisibilityCondition | undefined,
  formData: Record<string, any>
): boolean {
  return evaluateVisibilityCondition(condition, formData);
}

