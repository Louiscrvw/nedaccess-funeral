/**
 * FieldRenderingAdapter - Adapter for using EnhancedFieldRenderer with plain state management
 * 
 * This adapter allows AgentApplicationWizardPage (which uses plain useState)
 * to use the unified EnhancedFieldRenderer component.
 * 
 * Purpose: Bridge between plain state and EnhancedFieldRenderer's generic interface
 */

import EnhancedFieldRenderer, { type EnhancedFieldRendererProps, type OcrMetadata } from '../components/EnhancedFieldRenderer';
import type { FieldBase } from '../types/form';
import type { Control } from 'react-hook-form';

/**
 * Props for PlainStateFieldRenderer
 */
export interface PlainStateFieldRendererProps {
  // Field definition
  field: FieldBase;
  fieldPath: string;
  
  // Plain state management
  formData: Record<string, any>;
  onFieldChange: (path: string, value: any) => void;
  onFieldBlur?: (path: string) => void;
  errors?: Record<string, string>;
  
  // Optional props
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  ocrMetadata?: OcrMetadata;
  userRoles?: string[];
}

/**
 * PlainStateFieldRenderer - Adapter component for plain state management
 * 
 * Usage in AgentApplicationWizardPage:
 * ```tsx
 * <PlainStateFieldRenderer
 *   field={field}
 *   fieldPath={fieldPath}
 *   formData={formData}
 *   onFieldChange={handleFieldChange}
 *   onFieldBlur={handleFieldBlur}
 *   errors={errors}
 * />
 * ```
 */
export function PlainStateFieldRenderer(props: PlainStateFieldRendererProps) {
  const {
    field,
    fieldPath,
    formData,
    onFieldChange,
    onFieldBlur,
    errors,
    disabled,
    readOnly,
    required,
    ocrMetadata,
    userRoles,
  } = props;

  return (
    <EnhancedFieldRenderer
      field={field}
      fieldPath={fieldPath}
      mode="form"
      value={formData[fieldPath]}
      onChange={onFieldChange}
      onBlur={onFieldBlur}
      error={errors?.[fieldPath]}
      formData={formData}
      disabled={disabled}
      readOnly={readOnly}
      required={required}
      ocrMetadata={ocrMetadata}
      userRoles={userRoles}
    />
  );
}

/**
 * Props for HookFormFieldRenderer
 */
export interface HookFormFieldRendererProps {
  // Field definition
  field: FieldBase;
  fieldPath: string;
  
  // React-hook-form management
  control: Control<any>;
  formData: Record<string, any>;
  
  // Optional props
  onPatch?: (path: string, value: any) => Promise<void>;
  readOnly?: boolean;
  ocrMetadata?: OcrMetadata;
  userRoles?: string[];
}

/**
 * HookFormFieldRenderer - Adapter component for react-hook-form
 * 
 * Usage in ApplicationFormPage:
 * ```tsx
 * <HookFormFieldRenderer
 *   field={field}
 *   fieldPath={fieldPath}
 *   control={control}
 *   formData={formValues}
 *   onPatch={onPatch}
 *   readOnly={!isEditable}
 *   userRoles={userRoles}
 * />
 * ```
 */
export function HookFormFieldRenderer(props: HookFormFieldRendererProps) {
  const {
    field,
    fieldPath,
    control,
    formData,
    onPatch,
    readOnly,
    ocrMetadata,
    userRoles,
  } = props;

  return (
    <EnhancedFieldRenderer
      field={field}
      fieldPath={fieldPath}
      mode="hookForm"
      control={control}
      formData={formData}
      onPatch={onPatch}
      readOnly={readOnly}
      ocrMetadata={ocrMetadata}
      userRoles={userRoles}
    />
  );
}

export default PlainStateFieldRenderer;
