/**
 * EnhancedFieldRenderer - Unified field rendering component
 * 
 * Consolidates field rendering logic from AgentApplicationWizardPage and FieldRenderer.
 * Supports both plain state management and react-hook-form.
 * 
 * Source of truth: AgentApplicationWizardPage field rendering (lines 3040-3160)
 * Enhancements from: FieldRenderer (OCR badges, accessibility, formatting)
 */

import { memo, useEffect, type ReactNode } from 'react';
import { Controller, type Control } from 'react-hook-form';
import {
  TextField,
  MenuItem,
  Switch,
  FormControlLabel,
  FormHelperText,
  FormControl,
  FormLabel,
  RadioGroup,
  Radio,
  Stack,
  Typography,
  Box,
  Alert,
  InputAdornment,
} from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { LookupsApi } from '../lib/api';
import SignaturePad from './SignaturePad';
import SignatureField from './SignatureField';
import { PreFilledFieldBadge } from './PreFilledFieldBadge';
import FormattedTextField from './FormattedTextField';
import { DependentDropdownField } from './DependentDropdownField';
import { getTodayDateString, shouldAutoPrefillToday } from '../lib/formSchemaUtils';
import { isFieldRequired } from '../lib/formConditions';
import type { FieldBase } from '../types/form';

/**
 * OCR Metadata for pre-filled fields
 */
export interface OcrMetadata {
  isPreFilled?: boolean;
  confidence?: number;
  source?: string;
}

/**
 * Resolve a relative date token (e.g. "today", "today+60") to an ISO date string.
 * Falls through to the raw value for already-resolved ISO strings.
 */
function resolveRelativeDate(token: string | undefined): string | undefined {
  if (!token) return undefined;
  if (token === 'today') return new Date().toISOString().slice(0, 10);
  const m = token.match(/^today\+(\d+)$/);
  if (m) {
    const d = new Date();
    d.setDate(d.getDate() + parseInt(m[1], 10));
    return d.toISOString().slice(0, 10);
  }
  return token;
}

/**
 * Resolve the field's user-facing guidance copy.
 * Canonical key is `helperText`; we also accept the legacy `helpText` and `help`
 * keys that exist in older product JSONs so the renderer keeps working until
 * everything is migrated. Returns undefined when there is nothing to show.
 */
function resolveSchemaHelper(field: FieldBase): string | undefined {
  const f = field as any;
  return f.helperText ?? f.helpText ?? f.help ?? undefined;
}

/**
 * Props for EnhancedFieldRenderer
 */
export interface EnhancedFieldRendererProps {
  // Field definition (from JSON schema)
  field: FieldBase;
  fieldPath: string;
  
  // State management mode
  mode: 'form' | 'hookForm';
  
  // Plain state props (used when mode="form")
  value?: any;
  onChange?: (path: string, value: any) => void;
  onBlur?: (path: string) => void;
  error?: string;
  formData?: Record<string, any>; // For conditional logic and dependent dropdowns
  
  // react-hook-form props (used when mode="hookForm")
  control?: Control<any>;
  onPatch?: (path: string, value: any) => void;
  
  // Common props
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  ocrMetadata?: OcrMetadata;
  userRoles?: string[];
}

/**
 * Field wrapper - shows OCR pre-fill indicator if applicable
 */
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

/**
 * Field label with optional OCR badge and required indicator
 */
const FieldLabel = memo(function FieldLabel({ 
  label, 
  required,
  ocrMetadata 
}: { 
  label: string;
  required?: boolean;
  ocrMetadata?: OcrMetadata;
}) {
  return (
    <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.5 }}>
      <Typography component="span">
        {label}
        {required && <span style={{ color: '#d32f2f', marginLeft: '2px' }}>*</span>}
      </Typography>
      {ocrMetadata?.isPreFilled && (
        <PreFilledFieldBadge 
          confidence={ocrMetadata.confidence}
          source={ocrMetadata.source}
        />
      )}
    </Stack>
  );
});

/**
 * Dropdown component (isolated for useQuery hook)
 */
const DropdownFieldInternal = memo(function DropdownFieldInternal({
  field,
  value,
  onChange,
  required,
  disabled,
  readOnly,
  error,
  ocrMetadata,
}: {
  field: FieldBase;
  value: any;
  onChange: (value: any) => void;
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  error?: string;
  ocrMetadata?: OcrMetadata;
}) {
  const q = useQuery({
    queryKey: ['lookups', field.optionsCategory],
    queryFn: async () => (await LookupsApi.list(field.optionsCategory as string)).data as any[],
    enabled: !!field.optionsCategory,
  });
  
  const sourceOptions: any[] = (field as any).options?.length ? (field as any).options : (q.data || []);

  // Map and deduplicate options — always stringify values so codes like
  // "under_6000" / legacy "0_5999" never coerce through numeric parsers.
  const rawOptions: Array<{ value: string; label: string }> = sourceOptions.map((o: any) => ({
    value: String(o.value ?? o.key ?? o.id ?? o.label ?? ''),
    label: String(o.label ?? o.value ?? o.key ?? o.id ?? ''),
  }));
  const seen = new Set<string>();
  const options = rawOptions.filter((opt) => {
    const val = opt.value;
    if (!val || seen.has(val)) return false;
    seen.add(val);
    return true;
  });

  const schemaHelper = resolveSchemaHelper(field);
  const selectValue =
    value === null || value === undefined || value === '' ? '' : String(value);

  return (
    <FieldWrapper isPreFilled={ocrMetadata?.isPreFilled}>
      <Box>
        <FieldLabel label={field.label} ocrMetadata={ocrMetadata} />
        <TextField 
          select 
          fullWidth
          value={selectValue} 
          onChange={(e) => onChange(String(e.target.value))} 
          required={required}
          disabled={disabled || readOnly}
          error={!!error}
          helperText={error || schemaHelper}
          inputProps={{
            'aria-describedby': ocrMetadata?.isPreFilled ? `${field.key}-ocr-hint` : undefined
          }}
        >
          {options.map((opt) => (
            <MenuItem key={opt.value} value={opt.value}>{opt.label}</MenuItem>
          ))}
        </TextField>
      </Box>
    </FieldWrapper>
  );
});

/**
 * Internal radio button group renderer -- supports both optionsCategory and inline options
 */
const RadioFieldInternal = memo(function RadioFieldInternal({
  field,
  value,
  onChange,
  required,
  disabled,
  readOnly,
  error,
}: {
  field: FieldBase;
  value: any;
  onChange: (value: any) => void;
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  error?: string;
}) {
  const q = useQuery({
    queryKey: ['lookups', field.optionsCategory],
    queryFn: async () => (await LookupsApi.list(field.optionsCategory as string)).data as any[],
    enabled: !!field.optionsCategory,
  });

  const lookupOptions = q.data || [];

  const rawOptions = field.optionsCategory && lookupOptions.length > 0
    ? lookupOptions.map((o: any) => ({
        value: o.value ?? o.key ?? o.id ?? o.label,
        label: o.label ?? String(o.value ?? o.key ?? o.id)
      }))
    : (Array.isArray(field.options) ? field.options : []);

  const seen = new Set<string | number>();
  const options = rawOptions.filter((opt: any) => {
    const val = opt.value;
    if (seen.has(val)) return false;
    seen.add(val);
    return true;
  });

  return (
    <FormControl
      component="fieldset"
      required={required}
      disabled={disabled || readOnly}
      error={!!error}
      fullWidth
    >
      <FormLabel component="legend" sx={{ mb: 0.5, fontWeight: 500 }}>
        {field.label}
        {required && <Typography component="span" color="error.main"> *</Typography>}
      </FormLabel>
      <RadioGroup
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((opt) => (
          <FormControlLabel
            key={opt.value}
            value={opt.value}
            control={<Radio size="small" />}
            label={opt.label}
            disabled={disabled || readOnly || (opt as any).disabled === true}
          />
        ))}
      </RadioGroup>
      {(error || resolveSchemaHelper(field)) && (
        <FormHelperText>{error || resolveSchemaHelper(field)}</FormHelperText>
      )}
    </FormControl>
  );
});

/**
 * Main EnhancedFieldRenderer component
 */
export function EnhancedFieldRenderer(props: EnhancedFieldRendererProps) {
  const {
    field,
    fieldPath,
    mode,
    value,
    onChange,
    onBlur,
    error,
    formData,
    control,
    onPatch,
    disabled,
    readOnly,
    required: requiredProp,
    ocrMetadata,
  } = props;

  const required = requiredProp !== undefined ? requiredProp : isFieldRequired(field, formData || {});
  const isReadonly = readOnly || (field as any).readonly;
  const isDisabled = disabled || isReadonly;
  const fieldPattern = (field as FieldBase & { pattern?: string }).pattern;
  const isEmailInput =
    field.key.toLowerCase().includes('email') ||
    (field.label || '').toLowerCase().includes('email') ||
    (fieldPattern || '').includes('@');
  const digitsOnlyInput =
    !!fieldPattern &&
    (/\[0-9\]\{\d+\}/.test(fieldPattern) || /\\d\{\d+\}/.test(fieldPattern));

  // Readonly single-option dropdowns (e.g. locked Nedbank bank) — set the value in form state
  useEffect(() => {
    if (mode !== 'form' || field.type !== 'dropdown' || !isReadonly || value || !onChange) return;
    const inlineOptions = (field as any).options;
    if (Array.isArray(inlineOptions) && inlineOptions.length === 1) {
      onChange(fieldPath, inlineOptions[0].value);
    } else if ((field as any).defaultValue !== undefined) {
      onChange(fieldPath, (field as any).defaultValue);
    }
  }, [mode, field, fieldPath, isReadonly, value, onChange]);

  // Readonly signature dates are not user-editable — prefill today when first shown
  useEffect(() => {
    if (mode !== 'form' || field.type !== 'date' || !isReadonly || value || !onChange) return;
    if (!shouldAutoPrefillToday(field as any)) return;
    onChange(fieldPath, getTodayDateString());
  }, [mode, field, fieldPath, isReadonly, value, onChange]);

  // Handlers for numeric fields (from Agent page - source of truth)
  const handleNumericChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>, updateFn: (value: any) => void) => {
    let inputValue = e.target.value;
    
    // Allow empty (will be validated on blur)
    if (inputValue === '') {
      updateFn('');
      return;
    }
    
    // Only allow numeric characters and decimal point
    inputValue = inputValue.replace(/[^0-9.]/g, '');
    
    // Prevent multiple decimal points
    const decimalCount = (inputValue.match(/\./g) || []).length;
    if (decimalCount > 1) {
      return;
    }
    
    // Free typing - no validation during input
    updateFn(inputValue);
  };

  const handleNumericBlur = (currentValue: any, updateFn: (value: any) => void) => {
    const f = field as any;

    let numValue = typeof currentValue === 'string' ? parseFloat(currentValue) : currentValue;

    // Never auto-fill 0/min on untouched fields — except Income/Payslip, which
    // intentionally default to 0 and enforce at least one amount > 0.
    const allowZeroFill =
      fieldPath.startsWith('income.') || fieldPath.startsWith('payslip.');
    if (currentValue === '' || currentValue === null || currentValue === undefined || isNaN(numValue)) {
      if (allowZeroFill) {
        updateFn(f.min !== undefined ? f.min : 0);
      } else {
        updateFn('');
      }
      return;
    }

    if (f.min !== undefined && numValue < f.min) numValue = f.min;
    if (f.max !== undefined && numValue > f.max) numValue = f.max;

    // Snap to nearest step increment, then re-clamp to stay within min/max
    if (f.step && f.step > 0) {
      numValue = Math.round(numValue / f.step) * f.step;
      if (f.min !== undefined) numValue = Math.max(numValue, f.min);
      if (f.max !== undefined) numValue = Math.min(numValue, f.max);
    }

    updateFn(numValue);
  };

  // ===== PLAIN STATE MODE (mode="form") =====
  if (mode === 'form') {
    if (!onChange) {
      console.error('[EnhancedFieldRenderer] mode="form" requires onChange prop');
      return null;
    }

    const handleChange = (newValue: any) => {
      onChange(fieldPath, newValue);
      if (onPatch) onPatch(fieldPath, newValue);
    };

    const handleBlurEvent = () => {
      if (onBlur) onBlur(fieldPath);
    };

    // INFO field (Alert display) - Agent source of truth
    if ((field as any).type === 'info') {
      return (
        <Alert severity="info">
          <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.5 }}>
            {field.label}
          </Typography>
          <Typography variant="body2">
            {(field as any).content}
          </Typography>
        </Alert>
      );
    }

    // TEXT field
    if (field.type === 'text') {
      const schemaHelper = resolveSchemaHelper(field);
      return (
        <FieldWrapper isPreFilled={ocrMetadata?.isPreFilled}>
          <Box>
            <FieldLabel label={field.label} required={required} ocrMetadata={ocrMetadata} />
            <TextField
              fullWidth
              multiline={field.multiline === true}
              minRows={field.multiline === true ? (field.rows ?? 5) : undefined}
              type={isEmailInput ? 'email' : 'text'}
              value={value || ''}
              onChange={(e) => {
                let next = e.target.value;
                if (digitsOnlyInput) {
                  next = next.replace(/\D/g, '').slice(0, field.maxLength ?? 10);
                }
                handleChange(next);
              }}
              onBlur={handleBlurEvent}
              required={required}
              disabled={isDisabled}
              error={!!error}
              helperText={error || schemaHelper}
              placeholder={(field as any).placeholder}
              sx={isReadonly ? { 
                bgcolor: 'grey.200',
                '& .MuiInputBase-input': { cursor: 'not-allowed' }
              } : undefined}
              inputProps={{
                maxLength: field.maxLength,
                minLength: field.minLength,
                inputMode: digitsOnlyInput ? 'numeric' : isEmailInput ? 'email' : undefined,
                pattern: fieldPattern,
                'aria-describedby': ocrMetadata?.isPreFilled ? `${fieldPath}-ocr-hint` : undefined
              }}
            />
          </Box>
        </FieldWrapper>
      );
    }

    // NUMERIC field - with currency prefix from Agent (source of truth)
    if (field.type === 'numeric') {
      const fieldWithFormat = field as any;
      const isCurrency = fieldWithFormat.format === 'currency';
      const schemaHelper = resolveSchemaHelper(field);

      return (
        <FieldWrapper isPreFilled={ocrMetadata?.isPreFilled}>
          <Box>
            <FieldLabel label={field.label} required={required} ocrMetadata={ocrMetadata} />
            <TextField
              fullWidth
              type="text"
              value={value ?? ''}
              onChange={(e) => handleNumericChange(e, handleChange)}
              onBlur={() => {
                handleNumericBlur(value, handleChange);
                handleBlurEvent();
              }}
              required={required}
              disabled={isDisabled}
              error={!!error}
              helperText={error || schemaHelper}
              sx={isReadonly ? { 
                bgcolor: 'grey.200',
                '& .MuiInputBase-input': { cursor: 'not-allowed' }
              } : undefined}
              inputProps={{ 
                inputMode: 'decimal' as const, 
                pattern: '[0-9]*',
                'aria-describedby': ocrMetadata?.isPreFilled ? `${fieldPath}-ocr-hint` : undefined
              }}
              slotProps={{
                input: isCurrency ? {
                  startAdornment: <InputAdornment position="start">N$</InputAdornment>
                } : undefined
              }}
            />
          </Box>
        </FieldWrapper>
      );
    }

    // DATE field
    if (field.type === 'date') {
      const schemaHelper = resolveSchemaHelper(field);
      const dateField = field as any;
      return (
        <FieldWrapper isPreFilled={ocrMetadata?.isPreFilled}>
          <Box>
            <FieldLabel label={field.label} required={required} ocrMetadata={ocrMetadata} />
            <TextField
              fullWidth
              type="date"
              value={value || ''}
              onChange={(e) => handleChange(e.target.value)}
              onBlur={handleBlurEvent}
              required={required}
              disabled={isDisabled}
              error={!!error}
              helperText={error || schemaHelper}
              sx={isReadonly ? { 
                bgcolor: 'grey.200',
                '& .MuiInputBase-input': { cursor: 'not-allowed' }
              } : undefined}
              slotProps={{ inputLabel: { shrink: true } }}
              inputProps={{
                min: resolveRelativeDate(dateField.minDate),
                max: resolveRelativeDate(dateField.maxDate),
                'aria-describedby': ocrMetadata?.isPreFilled ? `${fieldPath}-ocr-hint` : undefined
              }}
            />
          </Box>
        </FieldWrapper>
      );
    }

    // BOOLEAN field (Switch)
    if (field.type === 'boolean') {
      const schemaHelper = resolveSchemaHelper(field);
      return (
        <FieldWrapper isPreFilled={ocrMetadata?.isPreFilled}>
          <Box>
            <FormControlLabel
              control={
                <Switch
                  checked={value || false}
                  onChange={(e) => handleChange(e.target.checked)}
                  disabled={isDisabled}
                  inputProps={{
                    'aria-label': field.label,
                    'aria-required': required || undefined,
                    'aria-describedby': ocrMetadata?.isPreFilled ? `${fieldPath}-ocr-hint` : undefined
                  }}
                />
              }
              label={
                <Stack direction="row" spacing={0.5} alignItems="center">
                  <span>{field.label}</span>
                  {required && (
                    <Typography component="span" color="error.main">*</Typography>
                  )}
                  {ocrMetadata?.isPreFilled && (
                    <PreFilledFieldBadge 
                      confidence={ocrMetadata.confidence}
                      source={ocrMetadata.source}
                    />
                  )}
                </Stack>
              }
              disabled={isDisabled}
            />
            {(error || schemaHelper) && (
              <FormHelperText error={!!error} sx={{ mt: 0.5, ml: 0 }}>
                {error || schemaHelper}
              </FormHelperText>
            )}
          </Box>
        </FieldWrapper>
      );
    }

    // DROPDOWN field (with dependent support from Agent)
    if (field.type === 'dropdown') {
      const fieldWithDeps = field as any;

      // For dependent dropdowns in plain state mode, we need to handle them differently
      // since DependentDropdownField requires react-hook-form
      if (fieldWithDeps.dependsOn && formData) {
        // Note: Dependent dropdowns in plain state mode require special handling
        // The AgentApplicationWizardPage has DependentDropdownFieldWrapper for this
        // For now, we'll fall back to regular dropdown (will be enhanced in Phase 3)
        console.warn('[EnhancedFieldRenderer] Dependent dropdown in plain state mode not fully supported yet');
      }

      // Regular dropdown
      return (
        <DropdownFieldInternal
          field={field}
          value={value}
          onChange={handleChange}
          required={required}
          disabled={isDisabled}
          readOnly={isReadonly}
          error={error}
          ocrMetadata={ocrMetadata}
        />
      );
    }

    // RADIO field
    if (field.type === 'radio') {
      return (
        <RadioFieldInternal
          field={field}
          value={value}
          onChange={handleChange}
          required={required}
          disabled={isDisabled}
          readOnly={isReadonly}
          error={error}
        />
      );
    }

    // ALPHANUMERIC field (from Agent)
    if (field.type === 'alphanumeric') {
      const schemaHelper = resolveSchemaHelper(field);
      return (
        <FieldWrapper isPreFilled={ocrMetadata?.isPreFilled}>
          <Box>
            <FieldLabel label={field.label} required={required} ocrMetadata={ocrMetadata} />
            <TextField
              fullWidth
              value={value || ''}
              onChange={(e) => handleChange(e.target.value)}
              onBlur={handleBlurEvent}
              required={required}
              disabled={isDisabled}
              error={!!error}
              helperText={error || schemaHelper}
              sx={isReadonly ? { 
                bgcolor: 'grey.200',
                '& .MuiInputBase-input': { cursor: 'not-allowed' }
              } : undefined}
              inputProps={{ 
                pattern: '[a-zA-Z0-9]*',
                'aria-describedby': ocrMetadata?.isPreFilled ? `${fieldPath}-ocr-hint` : undefined
              }}
            />
          </Box>
        </FieldWrapper>
      );
    }

    // SIGNATURE field (from Agent)
    if (field.type === 'signature') {
      const schemaHelper = resolveSchemaHelper(field);
      return (
        <FieldWrapper isPreFilled={ocrMetadata?.isPreFilled}>
          <Box>
            <FieldLabel label={field.label} required={required} ocrMetadata={ocrMetadata} />
            <SignatureField
              label=""
              value={value}
              onChange={handleChange}
              required={required}
              disabled={isDisabled}
            />
            {schemaHelper && (
              <FormHelperText sx={{ mt: 0.5, ml: 0 }}>
                {schemaHelper}
              </FormHelperText>
            )}
          </Box>
        </FieldWrapper>
      );
    }

    console.warn(`[EnhancedFieldRenderer] Unsupported field type: ${field.type}`);
    return null;
  }

  // ===== REACT-HOOK-FORM MODE (mode="hookForm") =====
  if (mode === 'hookForm') {
    if (!control) {
      console.error('[EnhancedFieldRenderer] mode="hookForm" requires control prop');
      return null;
    }

    // INFO field
    if ((field as any).type === 'info') {
      return (
        <Alert severity="info">
          <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.5 }}>
            {field.label}
          </Typography>
          <Typography variant="body2">
            {(field as any).content}
          </Typography>
        </Alert>
      );
    }

    // TEXT field
    if (field.type === 'text') {
      const schemaHelper = resolveSchemaHelper(field);
      return (
        <FieldWrapper isPreFilled={ocrMetadata?.isPreFilled}>
          <Box>
            <FieldLabel label={field.label} required={required} ocrMetadata={ocrMetadata} />
            <Controller
              name={fieldPath}
              control={control}
              render={({ field: rhf, fieldState }) => (
                <TextField
                  fullWidth
                  multiline={field.multiline === true}
                  minRows={field.multiline === true ? (field.rows ?? 5) : undefined}
                  type={isEmailInput ? 'email' : 'text'}
                  value={rhf.value || ''}
                  onChange={(e) => {
                    let next = e.target.value;
                    if (digitsOnlyInput) {
                      next = next.replace(/\D/g, '').slice(0, field.maxLength ?? 10);
                    }
                    rhf.onChange(next);
                    if (onPatch) onPatch(fieldPath, next);
                  }}
                  onBlur={rhf.onBlur}
                  required={required}
                  disabled={isDisabled}
                  error={!!fieldState.error}
                  helperText={fieldState.error?.message || schemaHelper}
                  placeholder={(field as any).placeholder}
                  sx={isReadonly ? { 
                    bgcolor: 'grey.200',
                    '& .MuiInputBase-input': { cursor: 'not-allowed' }
                  } : undefined}
                  inputProps={{
                    maxLength: field.maxLength,
                    minLength: field.minLength,
                    inputMode: digitsOnlyInput ? 'numeric' : isEmailInput ? 'email' : undefined,
                    pattern: fieldPattern,
                    'aria-describedby': ocrMetadata?.isPreFilled ? `${fieldPath}-ocr-hint` : undefined
                  }}
                />
              )}
            />
          </Box>
        </FieldWrapper>
      );
    }

    // NUMERIC field
    if (field.type === 'numeric') {
      const fieldWithFormat = field as any;
      const isCurrency = fieldWithFormat.format === 'currency';
      const schemaHelper = resolveSchemaHelper(field);

      return (
        <FieldWrapper isPreFilled={ocrMetadata?.isPreFilled}>
          <Box>
            <FieldLabel label={field.label} required={required} ocrMetadata={ocrMetadata} />
            <Controller
              name={fieldPath}
              control={control}
              render={({ field: rhf, fieldState }) => (
                <TextField
                  fullWidth
                  type="text"
                  value={rhf.value ?? ''}
                  onChange={(e) => {
                    handleNumericChange(e, (val) => {
                      rhf.onChange(val);
                      if (onPatch) onPatch(fieldPath, val);
                    });
                  }}
                  onBlur={() => {
                    handleNumericBlur(rhf.value, (val) => {
                      rhf.onChange(val);
                      if (onPatch) onPatch(fieldPath, val);
                    });
                    rhf.onBlur();
                  }}
                  required={required}
                  disabled={isDisabled}
                  error={!!fieldState.error}
                  helperText={fieldState.error?.message || schemaHelper}
                  sx={isReadonly ? { 
                    bgcolor: 'grey.200',
                    '& .MuiInputBase-input': { cursor: 'not-allowed' }
                  } : undefined}
                  inputProps={{ 
                    inputMode: 'decimal' as const, 
                    pattern: '[0-9]*',
                    'aria-describedby': ocrMetadata?.isPreFilled ? `${fieldPath}-ocr-hint` : undefined
                  }}
                  InputProps={isCurrency ? {
                    startAdornment: <InputAdornment position="start">N$</InputAdornment>
                  } : undefined}
                />
              )}
            />
          </Box>
        </FieldWrapper>
      );
    }

    // DATE field
    if (field.type === 'date') {
      const schemaHelper = resolveSchemaHelper(field);
      const dateField = field as any;
      return (
        <FieldWrapper isPreFilled={ocrMetadata?.isPreFilled}>
          <Box>
            <FieldLabel label={field.label} required={required} ocrMetadata={ocrMetadata} />
            <Controller
              name={fieldPath}
              control={control}
              render={({ field: rhf, fieldState }) => (
                <TextField
                  fullWidth
                  type="date"
                  value={rhf.value || ''}
                  onChange={(e) => {
                    rhf.onChange(e);
                    if (onPatch) onPatch(fieldPath, e.target.value);
                  }}
                  onBlur={rhf.onBlur}
                  required={required}
                  disabled={isDisabled}
                  error={!!fieldState.error}
                  helperText={fieldState.error?.message || schemaHelper}
                  sx={isReadonly ? { 
                    bgcolor: 'grey.200',
                    '& .MuiInputBase-input': { cursor: 'not-allowed' }
                  } : undefined}
                  slotProps={{ inputLabel: { shrink: true } }}
                  inputProps={{
                    min: resolveRelativeDate(dateField.minDate),
                    max: resolveRelativeDate(dateField.maxDate),
                    'aria-describedby': ocrMetadata?.isPreFilled ? `${fieldPath}-ocr-hint` : undefined
                  }}
                />
              )}
            />
          </Box>
        </FieldWrapper>
      );
    }

    // BOOLEAN field
    if (field.type === 'boolean') {
      const schemaHelper = resolveSchemaHelper(field);
      return (
        <FieldWrapper isPreFilled={ocrMetadata?.isPreFilled}>
          <Box>
            <Controller
              name={fieldPath}
              control={control}
              render={({ field: rhf, fieldState }) => (
                <>
                  <FormControlLabel
                    control={
                      <Switch
                        checked={!!rhf.value}
                        onChange={(e) => {
                          rhf.onChange(e.target.checked);
                          if (onPatch) onPatch(fieldPath, e.target.checked);
                        }}
                        disabled={isDisabled}
                        inputProps={{
                          'aria-label': field.label,
                          'aria-required': required || undefined,
                          'aria-describedby': ocrMetadata?.isPreFilled ? `${fieldPath}-ocr-hint` : undefined
                        }}
                      />
                    }
                    label={
                      <Stack direction="row" spacing={0.5} alignItems="center">
                        <span>{field.label}</span>
                        {required && (
                          <Typography component="span" color="error.main">*</Typography>
                        )}
                        {ocrMetadata?.isPreFilled && (
                          <PreFilledFieldBadge 
                            confidence={ocrMetadata.confidence}
                            source={ocrMetadata.source}
                          />
                        )}
                      </Stack>
                    }
                    disabled={isDisabled}
                  />
                  {(fieldState.error?.message || schemaHelper) && (
                    <FormHelperText error={!!fieldState.error} sx={{ mt: 0.5, ml: 0 }}>
                      {fieldState.error?.message || schemaHelper}
                    </FormHelperText>
                  )}
                </>
              )}
            />
          </Box>
        </FieldWrapper>
      );
    }

    // DROPDOWN field
    if (field.type === 'dropdown') {
      const fieldWithDeps = field as any;

      // Dependent dropdown
      if (fieldWithDeps.dependsOn) {
        return (
          <DependentDropdownField
            field={{
              key: field.key,
              label: field.label,
              optionsCategory: field.optionsCategory,
              dependsOn: fieldWithDeps.dependsOn,
              autoFillTarget: fieldWithDeps.autoFillTarget,
              required,
              helperText: resolveSchemaHelper(field),
            }}
            name={fieldPath}
            control={control}
            required={!!required}
            readOnly={!!isReadonly}
            onPatch={onPatch}
          />
        );
      }

      // Regular dropdown
      return (
        <Controller
          name={fieldPath}
          control={control}
          render={({ field: rhf, fieldState }) => (
            <DropdownFieldInternal
              field={field}
              value={rhf.value}
              onChange={(val) => {
                rhf.onChange(val);
                if (onPatch) onPatch(fieldPath, val);
              }}
              required={required}
              disabled={isDisabled}
              readOnly={isReadonly}
              error={fieldState.error?.message}
              ocrMetadata={ocrMetadata}
            />
          )}
        />
      );
    }

    // RADIO field (hook-form)
    if (field.type === 'radio') {
      return (
        <Controller
          name={fieldPath}
          control={control}
          render={({ field: rhf, fieldState }) => (
            <RadioFieldInternal
              field={field}
              value={rhf.value}
              onChange={(val) => {
                rhf.onChange(val);
                if (onPatch) onPatch(fieldPath, val);
              }}
              required={required}
              disabled={isDisabled}
              readOnly={isReadonly}
              error={fieldState.error?.message}
            />
          )}
        />
      );
    }

    // ALPHANUMERIC field
    if (field.type === 'alphanumeric') {
      const schemaHelper = resolveSchemaHelper(field);
      return (
        <FieldWrapper isPreFilled={ocrMetadata?.isPreFilled}>
          <Box>
            <FieldLabel label={field.label} required={required} ocrMetadata={ocrMetadata} />
            <Controller
              name={fieldPath}
              control={control}
              render={({ field: rhf, fieldState }) => (
                <TextField
                  fullWidth
                  value={rhf.value || ''}
                  onChange={(e) => {
                    rhf.onChange(e);
                    if (onPatch) onPatch(fieldPath, e.target.value);
                  }}
                  onBlur={rhf.onBlur}
                  required={required}
                  disabled={isDisabled}
                  error={!!fieldState.error}
                  helperText={fieldState.error?.message || schemaHelper}
                  sx={isReadonly ? { 
                    bgcolor: 'grey.200',
                    '& .MuiInputBase-input': { cursor: 'not-allowed' }
                  } : undefined}
                  inputProps={{ 
                    pattern: '[a-zA-Z0-9]*',
                    'aria-describedby': ocrMetadata?.isPreFilled ? `${fieldPath}-ocr-hint` : undefined
                  }}
                />
              )}
            />
          </Box>
        </FieldWrapper>
      );
    }

    // SIGNATURE field
    if (field.type === 'signature') {
      const schemaHelper = resolveSchemaHelper(field);
      return (
        <FieldWrapper isPreFilled={ocrMetadata?.isPreFilled}>
          <Box>
            <FieldLabel label={field.label} required={required} ocrMetadata={ocrMetadata} />
            <Controller
              name={fieldPath}
              control={control}
              render={({ field: rhf, fieldState }) => (
                <SignaturePad
                  value={rhf.value || ''}
                  onChange={(val) => {
                    rhf.onChange(val);
                    if (onPatch) onPatch(fieldPath, val);
                  }}
                  onBlur={rhf.onBlur}
                  error={!!fieldState.error}
                  helperText={fieldState.error?.message || schemaHelper}
                  required={required}
                  label=""
                  width={(field as any).signatureWidth || 400}
                  height={(field as any).signatureHeight || 200}
                  disabled={!!isDisabled}
                />
              )}
            />
          </Box>
        </FieldWrapper>
      );
    }

    console.warn(`[EnhancedFieldRenderer] Unsupported field type: ${field.type}`);
    return null;
  }

  console.error(`[EnhancedFieldRenderer] Invalid mode: ${mode}`);
  return null;
}

export default EnhancedFieldRenderer;
