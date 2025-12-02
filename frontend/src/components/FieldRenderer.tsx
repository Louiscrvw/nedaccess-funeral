import { Controller, useFormContext } from 'react-hook-form';
import type { ReactNode } from 'react';
import { TextField, MenuItem, Switch, FormControlLabel, Stack, Typography, Box, Tooltip } from '@mui/material';
import { LookupsApi } from '../lib/api';
import { useQuery } from '@tanstack/react-query';
import SignaturePad from './SignaturePad';
import { PreFilledFieldBadge } from './PreFilledFieldBadge';
import FormattedTextField from './FormattedTextField';
import type { FieldBase } from '../types/form';
import { isFieldVisible, isFieldRequired } from '../lib/formConditions';

export interface OcrMetadata {
  isPreFilled?: boolean;
  confidence?: number;
  source?: string;
}

export default function FieldRenderer({ 
  field, 
  pathPrefix = '', 
  onPatch, 
  readOnly,
  ocrMetadata,
  formData,
  userRoles
}: { 
  field: FieldBase; 
  pathPrefix?: string; 
  onPatch?: (path: string, value: any) => Promise<void> | void; 
  readOnly?: boolean;
  ocrMetadata?: OcrMetadata;
  formData: Record<string, any>;
  userRoles?: string[];
}) {
  const { control } = useFormContext();
  
  // Evaluate visibility and required state using new condition system
  const visible = isFieldVisible(field, formData, userRoles);
  const required = isFieldRequired(field, formData);
  
  if (!visible) return null;
  
  const name = pathPrefix ? `${pathPrefix}.${field.key}` : field.key;

  // Wrapper component for pre-filled fields
  const FieldWrapper = ({ children }: { children: ReactNode }) => {
    if (!ocrMetadata?.isPreFilled) return <>{children}</>;
    
    return (
      <Box 
        className="field-prefilled"
        role="group"
        aria-label="Auto-filled field from OCR"
      >
        {children}
      </Box>
    );
  };

  // Label with OCR badge
  const FieldLabel = ({ label }: { label: string }) => (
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

  // Group field: recurse into nested fields under a namespace
  if ((field as any).type === 'group' && Array.isArray(field.fields)) {
    return (
      <Stack spacing={2}>
        <FieldLabel label={field.label} />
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
      <FieldWrapper>
        <Controller
          name={name}
          control={control}
          render={({ field: rhf, fieldState }) => (
            <Box>
              <FieldLabel label={field.label} />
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
      <FieldWrapper>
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
    const q = useQuery({
      queryKey: ['lookups', field.optionsCategory],
      queryFn: async () => (await LookupsApi.list(field.optionsCategory as string)).data as any[],
    });
    // Map and deduplicate options by value to prevent duplicate dropdown entries
    const rawOptions = (q.data || []).map((o: any) => ({ value: o.value ?? o.key ?? o.id ?? o.label, label: o.label ?? String(o.value ?? o.key ?? o.id) }));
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
      <FieldWrapper>
        <Box>
          <FieldLabel label={field.label} />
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
  }

  // Determine if we should use FormattedTextField
  const shouldUseFormatting = !!(field as any).format;
  const inputType = field.type === 'numeric' ? 'number' : field.type === 'date' ? 'date' : 'text';
  
  return (
    <FieldWrapper>
      <Box>
        <FieldLabel label={field.label} />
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
                  onChange={rhf.onChange} 
                  error={!!fieldState.error} 
                  helperText={fieldState.error?.message} 
                  fullWidth 
                  disabled={!!readOnly}
                  inputProps={{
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


