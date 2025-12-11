/**
 * DependentDropdownField - A dropdown that filters options based on a parent field's value
 * 
 * Used for cascading dropdowns like bank -> branch where the branch options
 * depend on the selected bank.
 * 
 * Features:
 * - Watches parent field value and refetches options when it changes
 * - Clears current selection when parent changes
 * - Can auto-fill a target field with extracted value from selected option
 */

import { memo, useEffect, useRef } from 'react';
import { Controller, useFormContext, useWatch } from 'react-hook-form';
import { useQuery } from '@tanstack/react-query';
import { Box, TextField, MenuItem, CircularProgress, Typography } from '@mui/material';
import { LookupsApi } from '../lib/api';

interface DependentDropdownFieldProps {
  /** Field definition from form schema */
  field: {
    key: string;
    label: string;
    optionsCategory?: string;
    dependsOn?: string;           // Parent field path (e.g., 'bank.bank_name')
    autoFillTarget?: string;      // Target field to auto-fill (e.g., 'bank.branch_name')
    required?: boolean;
    helperText?: string;
  };
  /** Full field name/path (e.g., 'bank.branch') */
  name: string;
  /** React Hook Form control */
  control: any;
  /** Whether field is required */
  required: boolean;
  /** Whether field is read-only */
  readOnly?: boolean;
  /** Callback when value changes (for auto-save) */
  onPatch?: (name: string, value: any) => void;
}

/**
 * Extract branch name from label format "Branch Name (Code)"
 * Returns just the branch name portion
 */
function extractNameFromLabel(label: string): string {
  const match = label.match(/^(.+?)\s*\(\d+\)$/);
  return match ? match[1].trim() : label;
}

export const DependentDropdownField = memo(function DependentDropdownField({
  field,
  name,
  control,
  required,
  readOnly,
  onPatch,
}: DependentDropdownFieldProps) {
  const { setValue, getValues } = useFormContext();
  
  // Watch the parent field value
  const parentValue = useWatch({
    control,
    name: field.dependsOn || '',
  });
  
  // Track previous parent value to detect changes
  const prevParentValueRef = useRef<string | undefined>(undefined);
  
  // Fetch options filtered by parent value
  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['lookups', field.optionsCategory, parentValue],
    queryFn: async () => {
      if (!field.optionsCategory) return [];
      const response = await LookupsApi.list(field.optionsCategory, '', parentValue || undefined);
      return response.data || [];
    },
    enabled: !!field.optionsCategory && !!parentValue, // Only fetch when parent has value
    staleTime: 5 * 60 * 1000, // 5 minutes
  });
  
  // Map and deduplicate options
  const rawOptions: { value: string; label: string }[] = (data || []).map((o: any) => ({
    value: o.value ?? o.key ?? o.id ?? o.label,
    label: o.label ?? String(o.value ?? o.key ?? o.id),
  }));
  
  const seen = new Set<string>();
  const options: { value: string; label: string }[] = rawOptions.filter((opt) => {
    const val = opt.value;
    if (seen.has(val)) return false;
    seen.add(val);
    return true;
  });
  
  // Clear selection when parent value changes
  useEffect(() => {
    if (prevParentValueRef.current !== undefined && prevParentValueRef.current !== parentValue) {
      // Parent changed, clear this field and any auto-fill target
      setValue(name, '');
      if (field.autoFillTarget) {
        setValue(field.autoFillTarget, '');
      }
      if (onPatch) {
        onPatch(name, '');
        if (field.autoFillTarget) {
          onPatch(field.autoFillTarget, '');
        }
      }
    }
    prevParentValueRef.current = parentValue;
  }, [parentValue, name, field.autoFillTarget, setValue, onPatch]);
  
  // Handle selection change with auto-fill
  const handleChange = (value: string, rhfOnChange: (value: string) => void) => {
    rhfOnChange(value);
    
    // Auto-fill target field if configured
    if (field.autoFillTarget && value) {
      const selectedOption = options.find(opt => opt.value === value);
      if (selectedOption) {
        // Extract name from label (e.g., "Windhoek Main" from "Windhoek Main (461609)")
        const extractedName = extractNameFromLabel(selectedOption.label);
        setValue(field.autoFillTarget, extractedName);
        if (onPatch) {
          onPatch(field.autoFillTarget, extractedName);
        }
      }
    }
    
    if (onPatch) {
      onPatch(name, value);
    }
  };
  
  // Show placeholder when no parent selected
  if (!parentValue) {
    return (
      <Box>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>
          {field.label}
        </Typography>
        <TextField
          select
          label=""
          value=""
          fullWidth
          disabled
          helperText={`Select ${field.dependsOn?.split('.').pop() || 'parent'} first`}
        >
          <MenuItem value="">
            <em>Select {field.dependsOn?.split('.').pop() || 'parent'} first</em>
          </MenuItem>
        </TextField>
      </Box>
    );
  }
  
  return (
    <Box>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>
        {field.label}
      </Typography>
      <Controller
        name={name}
        control={control}
        render={({ field: rhf, fieldState }) => (
          <TextField
            select
            label=""
            required={required}
            value={rhf.value ?? ''}
            onChange={(e) => handleChange(e.target.value, rhf.onChange)}
            error={!!fieldState.error}
            helperText={fieldState.error?.message || field.helperText}
            fullWidth
            disabled={!!readOnly || isLoading}
            InputProps={{
              endAdornment: isFetching ? (
                <CircularProgress size={20} sx={{ mr: 2 }} />
              ) : undefined,
            }}
          >
            {options.length === 0 && !isLoading ? (
              <MenuItem value="" disabled>
                <em>No options available</em>
              </MenuItem>
            ) : (
              options.map((opt) => (
                <MenuItem key={opt.value} value={opt.value}>
                  {opt.label}
                </MenuItem>
              ))
            )}
          </TextField>
        )}
      />
    </Box>
  );
});

export default DependentDropdownField;

