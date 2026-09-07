/**
 * Form Visibility Hook
 * Reactively evaluates form visibility based on current form data
 */

import { useMemo } from 'react';
import type { FormJson, BaseSection } from '../types/form';
import { 
  isFieldVisible, 
  isSectionVisible, 
  isFieldRequired 
} from '../lib/formConditions';

interface UseFormVisibilityOptions {
  form: FormJson | null;
  formData: Record<string, any>;
  userRoles?: string[];
}

interface VisibilityState {
  visibleSections: BaseSection[];
  fieldVisibility: Map<string, boolean>;
  fieldRequired: Map<string, boolean>;
  fieldsToClear: string[]; // Fields that became hidden and should be cleared
}

/**
 * Hook that reactively evaluates form visibility based on current form data
 * Re-evaluates whenever formData changes
 * 
 * @param options - Configuration options
 * @returns Visibility state including visible sections and field visibility/required maps
 * 
 * @example
 * ```typescript
 * const { visibleSections, fieldVisibility, fieldRequired } = useFormVisibility({
 *   form: formDefinition,
 *   formData: getValues(),
 *   userRoles: ['user']
 * });
 * 
 * // Check if a specific field is visible
 * const isVisible = fieldVisibility.get('section.field');
 * 
 * // Check if a specific field is required
 * const isRequired = fieldRequired.get('section.field');
 * ```
 */
export function useFormVisibility({
  form,
  formData,
  userRoles
}: UseFormVisibilityOptions): VisibilityState {
  
  // Memoize visibility calculations to avoid unnecessary re-renders
  const visibilityState = useMemo(() => {
    if (!form) {
      return {
        visibleSections: [],
        fieldVisibility: new Map(),
        fieldRequired: new Map(),
        fieldsToClear: []
      };
    }

    const visibleSections: BaseSection[] = [];
    const fieldVisibility = new Map<string, boolean>();
    const fieldRequired = new Map<string, boolean>();
    const fieldsToClear: string[] = [];
    
    // Evaluate each section
    for (const section of form.sections) {
      // Skip sections that are only shown at the review/preview step
      if ((section as any).previewOnly) {
        continue;
      }

      const restrictedToRoles = (section as any).restrictedToRoles as string[] | undefined;
      if (restrictedToRoles?.length) {
        const allowed = (userRoles || []).some((role) => restrictedToRoles.includes(role));
        if (!allowed) {
          continue;
        }
      }

      // Repeater sections store rows via PUT /section/:key — not scalar field paths
      if (section.type === 'repeater') {
        if (isSectionVisible(section, formData)) {
          visibleSections.push(section);
        }
        continue;
      }

      // Custom section types (family_packages, financial_summary, multi_group) manage
      // their own data and have no top-level fields array — handle them separately.
      const isFieldlessSection =
        section.type === 'family_packages' ||
        section.type === 'financial_summary' ||
        section.type === 'multi_group';

      if (isFieldlessSection) {
        if (isSectionVisible(section, formData)) {
          visibleSections.push(section);
        }
        continue;
      }

      // Safety check: ensure section has fields array
      if (!section.fields || !Array.isArray(section.fields)) {
        console.warn('[useFormVisibility] Section missing fields array:', section.key);
        continue;
      }

      const sectionVisible = isSectionVisible(section, formData);
      
      if (!sectionVisible) {
        // Section is hidden - mark all fields as hidden and add to clear list
        for (const field of section.fields) {
          const fieldKey = `${section.key}.${field.key}`;
          fieldVisibility.set(fieldKey, false);
          fieldRequired.set(fieldKey, false);

          // If field has a value, add it to clear list
          const fieldValue = formData[fieldKey];
          const hasValue = fieldValue !== undefined && fieldValue !== null && fieldValue !== '';
          if (hasValue) {
            fieldsToClear.push(fieldKey);
          }
        }
        continue; // Skip to next section
      }
      
      // Section passes visibility condition - now evaluate individual fields
      // We need to check if at least one field is visible before adding the section
      let hasVisibleField = false;
      
      for (const field of section.fields) {
        const fieldKey = `${section.key}.${field.key}`;
        const visible = isFieldVisible(field, formData, userRoles);
        
        // Field can only be required if it's visible
        const required = visible ? isFieldRequired(field, formData) : false;
        
        fieldVisibility.set(fieldKey, visible);
        fieldRequired.set(fieldKey, required);

        if (visible) {
          hasVisibleField = true;
        }

        // If field became hidden and has a value, add to clear list
        if (!visible) {
          const fieldValue = formData[fieldKey];
          const hasValue = fieldValue !== undefined && fieldValue !== null && fieldValue !== '';
          if (hasValue) {
            fieldsToClear.push(fieldKey);
          }
        }
      }
      
      if (hasVisibleField) {
        visibleSections.push(section);
      }
    }
    
    return {
      visibleSections,
      fieldVisibility,
      fieldRequired,
      fieldsToClear
    };
  }, [form, formData, userRoles]);
  
  return visibilityState;
}

