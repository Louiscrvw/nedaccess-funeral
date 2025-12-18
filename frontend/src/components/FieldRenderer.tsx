import { Controller, useFormContext } from 'react-hook-form';
import React, { memo, type ReactNode } from 'react';
import { TextField, MenuItem, Switch, FormControlLabel, Stack, Typography, Box, Tooltip } from '@mui/material';
import { LookupsApi } from '../lib/api';
import { useQuery } from '@tanstack/react-query';
import SignaturePad from './SignaturePad';
import { PreFilledFieldBadge } from './PreFilledFieldBadge';
import FormattedTextField from './FormattedTextField';
import { DependentDropdownField } from './DependentDropdownField';
import type { FieldBase } from '../types/form';
import { isFieldVisible, isFieldRequired } from '../lib/formConditions';

export interface OcrMetadata {
  isPreFilled?: boolean;
  confidence?: number;
  source?: string;
}

// Moved OUTSIDE FieldRenderer to prevent re-creation on each render
const FieldWrapper = memo(function FieldWrapper({ 
  children, 
  isPreFilled 
}: { 
  children: ReactNode; 
  isPreFilled?: boolean;
}) {
  if (!isPreFilled) return <>{children}</>;
    
    return (
      <Box 
        className="field-prefilled"
        role="group"
        aria-label="Auto-filled field from OCR"
      >
        {children}
      </Box>
    );
});

// Moved OUTSIDE FieldRenderer to prevent re-creation on each render
const FieldLabel = memo(function FieldLabel({ 
  label, 
  ocrMetadata 
}: { 
  label: string;
  ocrMetadata?: OcrMetadata;
}) {
  return (
    <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.5 }}>
      <Typography component="span">{label}</Typography>
      {ocrMetadata?.isPreFilled && (
        <Tooltip title="This field was automatically filled from your uploaded document">
          <Box component="span" aria-label={`Auto-filled with ${ocrMetadata.confidence != null ? ocrMetadata.confidence.toFixed(0) + '% confidence' : 'high confidence'}`}>
            <PreFilledFieldBadge 
              confidence={ocrMetadata.confidence}
              source={ocrMetadata.source}
            />
          </Box>
        </Tooltip>
      )}
    </Stack>
  );
});

interface FieldRendererProps {
  field: FieldBase;
  pathPrefix?: string;
  onPatch?: (path: string, value: any) => Promise<void> | void;
  readOnly?: boolean;
  ocrMetadata?: OcrMetadata;
  formData: Record<string, any>;
  userRoles?: string[];
}

function FieldRendererInner({ 
  field, 
  pathPrefix = '', 
  onPatch, 
  readOnly,
  ocrMetadata,
  formData,
  userRoles
}: FieldRendererProps) {
  const { control } = useFormContext();
  
  // Evaluate visibility and required state using new condition system
  const visible = isFieldVisible(field, formData, userRoles);
  const required = isFieldRequired(field, formData);
  
  if (!visible) return null;
  
  const name = pathPrefix ? `${pathPrefix}.${field.key}` : field.key;

  // Group field: recurse into nested fields under a namespace
  if ((field as any).type === 'group' && Array.isArray(field.fields)) {
    return (
      <Stack spacing={2}>
        <FieldLabel label={field.label} ocrMetadata={ocrMetadata} />
        {field.fields.map((child) => (
          <FieldRenderer 
            key={child.key} 
            field={child as any} 
            pathPrefix={name} 
            onPatch={onPatch} 
            readOnly={readOnly}
            formData={formData}
            userRoles={userRoles}
          />
        ))}
      </Stack>
    );
  }

  // Signature field
  if (field.type === 'signature') {
    return (
      <FieldWrapper isPreFilled={ocrMetadata?.isPreFilled}>
        <Controller
          name={name}
          control={control}
          render={({ field: rhf, fieldState }) => (
            <Box>
              <FieldLabel label={field.label} ocrMetadata={ocrMetadata} />
              <SignaturePad
                value={rhf.value || ''}
                onChange={(value) => {
                  rhf.onChange(value);
                  if (onPatch) onPatch(name, value);
                }}
                onBlur={rhf.onBlur}
                error={!!fieldState.error}
                helperText={fieldState.error?.message}
                required={required}
                label="" 
                width={field.signatureWidth || 400}
                height={field.signatureHeight || 200}
                disabled={!!readOnly}
              />
            </Box>
          )}
        />
      </FieldWrapper>
    );
  }

  if (field.type === 'boolean') {
    return (
      <FieldWrapper isPreFilled={ocrMetadata?.isPreFilled}>
        <Controller
          name={name}
          control={control}
          render={({ field: rhf }) => (
            <FormControlLabel 
              control={
                <Switch 
                  checked={!!rhf.value} 
                  onChange={(e) => { 
                    rhf.onChange(e.target.checked); 
                    if (onPatch) onPatch(name, e.target.checked); 
                  }} 
                  disabled={!!readOnly}
                  inputProps={{
                    'aria-label': field.label,
                    'aria-describedby': ocrMetadata?.isPreFilled ? `${name}-ocr-hint` : undefined
                  }}
                />
              } 
              label={
                <Stack direction="row" spacing={1} alignItems="center">
                  <span>{field.label}</span>
                  {ocrMetadata?.isPreFilled && (
                    <PreFilledFieldBadge 
                      confidence={ocrMetadata.confidence}
                      source={ocrMetadata.source}
                    />
                  )}
                </Stack>
              } 
            />
          )}
        />
      </FieldWrapper>
    );
  }

  if (field.type === 'dropdown' && field.optionsCategory) {
    // Check if this is a dependent dropdown (has dependsOn property)
    const fieldWithDeps = field as FieldBase & { dependsOn?: string; autoFillTarget?: string };
    
    if (fieldWithDeps.dependsOn) {
      return (
        <DependentDropdownField
          field={{
            key: field.key,
            label: field.label,
            optionsCategory: field.optionsCategory,
            dependsOn: fieldWithDeps.dependsOn,
            autoFillTarget: fieldWithDeps.autoFillTarget,
            required: required,
            helperText: (field as any).helperText,
          }}
          name={name}
          control={control}
          required={required}
          readOnly={readOnly}
          onPatch={onPatch}
        />
      );
    }
    
    return (
      <DropdownField
        field={field}
            name={name}
            control={control}
                required={required} 
        readOnly={readOnly}
        ocrMetadata={ocrMetadata}
          />
    );
  }

  // Determine if we should use FormattedTextField
  const shouldUseFormatting = !!(field as any).format;
  const isNumericField = field.type === 'numeric';
  const inputType = field.type === 'date' ? 'date' : 'text'; // Always use 'text' for numeric to prevent arrow buttons
  
  // Handler for numeric field changes - prevents negative values and validates min/max
  const handleNumericChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>, rhfOnChange: (value: any) => void) => {
    let value = e.target.value;
    
    // Allow empty (will be validated on blur)
    if (value === '') {
      rhfOnChange('');
      return;
    }
    
    // Only allow numeric characters, decimal point, and minus sign (temporarily)
    value = value.replace(/[^0-9.-]/g, '');
    
    // Prevent multiple decimal points
    const decimalCount = (value.match(/\./g) || []).length;
    if (decimalCount > 1) {
      return; // Don't update if multiple decimals
    }
    
    const numValue = parseFloat(value);
    const fieldWithConstraints = field as any;
    
    // If parseable number, apply constraints
    if (!isNaN(numValue)) {
      // Apply min constraint
      if (fieldWithConstraints.min !== undefined && numValue < fieldWithConstraints.min) {
        rhfOnChange(fieldWithConstraints.min);
        if (onPatch) onPatch(name, fieldWithConstraints.min);
        return;
      }
      
      // Apply max constraint  
      if (fieldWithConstraints.max !== undefined && numValue > fieldWithConstraints.max) {
        rhfOnChange(fieldWithConstraints.max);
        if (onPatch) onPatch(name, fieldWithConstraints.max);
        return;
      }
      
      rhfOnChange(numValue);
      if (onPatch) onPatch(name, numValue);
    } else {
      // Allow partial input like "-" or "1." during typing
      rhfOnChange(value);
    }
  };
  
  // Handler for numeric field blur - ensures valid value
  const handleNumericBlur = (currentValue: any, rhfOnChange: (value: any) => void) => {
    const fieldWithConstraints = field as any;
    
    // If empty, null, or undefined, set to min or 0
    if (currentValue === '' || currentValue === null || currentValue === undefined) {
      const defaultValue = fieldWithConstraints.min !== undefined ? fieldWithConstraints.min : 0;
      rhfOnChange(defaultValue);
      if (onPatch) onPatch(name, defaultValue);
      return;
    }
    
    // If it's a string like "-" or ".", convert to valid number
    if (typeof currentValue === 'string') {
      const numValue = parseFloat(currentValue);
      if (isNaN(numValue)) {
        const defaultValue = fieldWithConstraints.min !== undefined ? fieldWithConstraints.min : 0;
        rhfOnChange(defaultValue);
        if (onPatch) onPatch(name, defaultValue);
      } else {
        rhfOnChange(numValue);
        if (onPatch) onPatch(name, numValue);
      }
    }
  };
  
  return (
    <FieldWrapper isPreFilled={ocrMetadata?.isPreFilled}>
      <Box>
        <FieldLabel label={field.label} ocrMetadata={ocrMetadata} />
        <Controller
          name={name}
          control={control}
          render={({ field: rhf, fieldState }) => {
            if (shouldUseFormatting) {
              // Use FormattedTextField for fields with formatting
              return (
                <FormattedTextField
                  label=""
                  required={required}
                  value={rhf.value}
                  onChange={(value) => {
                    rhf.onChange(value);
                    if (onPatch) onPatch(name, value);
                  }}
                  format={(field as any).format}
                  formatOptions={(field as any).formatOptions}
                  error={!!fieldState.error}
                  helperText={fieldState.error?.message}
                  fullWidth
                  readOnly={!!readOnly}
                  inputProps={{
                    'aria-describedby': ocrMetadata?.isPreFilled ? `${name}-ocr-hint` : undefined
                  }}
                />
              );
            } else {
              // Use standard TextField for unformatted fields
              return (
                <TextField 
                  label="" 
                  required={required} 
                  type={inputType} 
                  value={rhf.value ?? ''} 
                  onChange={isNumericField ? (e) => handleNumericChange(e, rhf.onChange) : rhf.onChange}
                  onBlur={isNumericField ? () => handleNumericBlur(rhf.value, rhf.onChange) : undefined}
                  error={!!fieldState.error} 
                  helperText={fieldState.error?.message} 
                  fullWidth 
                  disabled={!!readOnly}
                  inputProps={{
                    inputMode: isNumericField ? 'decimal' as const : undefined,
                    pattern: isNumericField ? '[0-9]*' : undefined,
                    'aria-describedby': ocrMetadata?.isPreFilled ? `${name}-ocr-hint` : undefined
                  }}
                />
              );
            }
          }}
        />
      </Box>
    </FieldWrapper>
  );
}

// Separate component for dropdown to isolate the useQuery hook
const DropdownField = memo(function DropdownField({
  field,
  name,
  control,
  required,
  readOnly,
  ocrMetadata,
}: {
  field: FieldBase;
  name: string;
  control: any;
  required: boolean;
  readOnly?: boolean;
  ocrMetadata?: OcrMetadata;
}) {
  const q = useQuery({
    queryKey: ['lookups', field.optionsCategory],
    queryFn: async () => (await LookupsApi.list(field.optionsCategory as string)).data as any[],
  });
  
  // Map and deduplicate options by value to prevent duplicate dropdown entries
  const rawOptions = (q.data || []).map((o: any) => ({ 
    value: o.value ?? o.key ?? o.id ?? o.label, 
    label: o.label ?? String(o.value ?? o.key ?? o.id) 
  }));
  const seen = new Set<string | number>();
  const options = rawOptions.filter((opt: any) => {
    const val = opt.value;
    if (seen.has(val)) {
      return false;
    }
    seen.add(val);
    return true;
  });

  return (
    <FieldWrapper isPreFilled={ocrMetadata?.isPreFilled}>
      <Box>
        <FieldLabel label={field.label} ocrMetadata={ocrMetadata} />
        <Controller
          name={name}
          control={control}
          render={({ field: rhf, fieldState }) => (
            <TextField 
              select 
              label="" 
              required={required} 
              value={rhf.value ?? ''} 
              onChange={(e) => { rhf.onChange(e); }} 
              error={!!fieldState.error} 
              helperText={fieldState.error?.message} 
              fullWidth 
              disabled={!!readOnly}
              inputProps={{
                'aria-describedby': ocrMetadata?.isPreFilled ? `${name}-ocr-hint` : undefined
              }}
            >
              {options.map((opt) => (
                <MenuItem key={opt.value} value={opt.value}>{opt.label}</MenuItem>
              ))}
            </TextField>
          )}
        />
      </Box>
    </FieldWrapper>
  );
});

// Helper to extract dependent field keys from a visibility condition
function getDependentFieldKeys(condition: FieldBase['visibleWhen']): string[] {
  if (!condition) return [];
  
  const keys: string[] = [];
  
  // SimpleWhen format: { field, equals/in }
  if ('field' in condition) {
    keys.push(condition.field);
  }
  
  // Condition format: { all/any: ConditionRule[] }
  if ('all' in condition && condition.all) {
    keys.push(...condition.all.map(rule => rule.fieldKey));
  }
  if ('any' in condition && condition.any) {
    keys.push(...condition.any.map(rule => rule.fieldKey));
  }
  
  return keys;
}

// Memoize FieldRenderer to prevent unnecessary re-renders
const FieldRenderer = memo(FieldRendererInner, (prevProps, nextProps) => {
  // Only re-render if meaningful props changed
  // Key comparison - if the field key changed, always re-render
  if (prevProps.field.key !== nextProps.field.key) return false;
  
  // Check if the field's own value changed in formData
  const prevValue = prevProps.formData[prevProps.field.key];
  const nextValue = nextProps.formData[nextProps.field.key];
  if (prevValue !== nextValue) return false;
  
  // Check readOnly state
  if (prevProps.readOnly !== nextProps.readOnly) return false;
  
  // Check path prefix
  if (prevProps.pathPrefix !== nextProps.pathPrefix) return false;
  
  // Check OCR metadata
  if (prevProps.ocrMetadata?.isPreFilled !== nextProps.ocrMetadata?.isPreFilled) return false;
  
  // For fields with visibility conditions, check if dependent fields changed
  const field = nextProps.field;
  const visibilityDeps = getDependentFieldKeys(field.visibleWhen);
  for (const depKey of visibilityDeps) {
    if (prevProps.formData[depKey] !== nextProps.formData[depKey]) return false;
  }
  
  // For fields with required conditions, check if dependent fields changed
  const requiredDeps = getDependentFieldKeys(field.requiredWhen);
  for (const depKey of requiredDeps) {
    if (prevProps.formData[depKey] !== nextProps.formData[depKey]) return false;
  }
  
  // Props are equal, skip re-render
  return true;
});

export default FieldRenderer;
