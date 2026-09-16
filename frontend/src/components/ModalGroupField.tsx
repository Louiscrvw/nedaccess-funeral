/**
 * ModalGroupField
 *
 * Renders a trigger button for a `modal_group` field type. When clicked, opens
 * a MUI Dialog containing a sub-form for all child fields. On save the flat
 * key/value pairs are merged back into the parent repeater row via `onSave`.
 *
 * Used by RepeaterEditor for the domestic worker beneficiary section.
 */

import { useState, useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Box,
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Stack,
  Typography,
  TextField,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Alert,
  Chip,
  CircularProgress,
} from '@mui/material';
import PersonIcon from '@mui/icons-material/Person';
import EditIcon from '@mui/icons-material/Edit';
import { LookupsApi } from '../lib/api';
import {
  extractDOBFromNamibianID,
  isValidNamibianID,
  validateDOBMatchesID,
} from '../lib/idNumberUtils';
import type { FieldBase } from '../types/form';

// ─── helpers ─────────────────────────────────────────────────────────────────

function calculateAge(dob: string): number {
  if (!dob) return -1;
  const diff = Date.now() - new Date(dob).getTime();
  return diff / (365.25 * 24 * 60 * 60 * 1000);
}

function isModalGroupComplete(fields: FieldBase[], rowValues: Record<string, any>): boolean {
  return fields
    .filter((f) => f.required)
    .every((f) => {
      const v = rowValues[f.key];
      return v !== undefined && v !== null && String(v).trim() !== '';
    });
}

function buildPreviewLine(rowValues: Record<string, any>): string {
  const firstName = String(rowValues['beneficiary_first_name'] ?? '').trim();
  const lastName = String(rowValues['beneficiary_last_name'] ?? '').trim();
  const relationship = String(rowValues['beneficiary_relationship'] ?? '').trim();
  const id = String(rowValues['beneficiary_id_number'] ?? '').trim();

  const name = [firstName, lastName].filter(Boolean).join(' ');
  const parts = [name, relationship ? `(${relationship})` : '', id ? `· ID: ${id}` : ''].filter(Boolean);
  return parts.join(' ');
}

// ─── per-child dropdown component ────────────────────────────────────────────

function ModalDropdownField({
  field,
  value,
  onChange,
}: {
  field: FieldBase;
  value: any;
  onChange: (v: string) => void;
}) {
  const { data: lookupOptions = [], isLoading } = useQuery({
    queryKey: ['lookups', field.optionsCategory],
    queryFn: async () => {
      if (!field.optionsCategory) return [];
      const response = await LookupsApi.list(field.optionsCategory);
      return response.data || [];
    },
    enabled: !!field.optionsCategory,
  });

  const rawOptions =
    field.optionsCategory && lookupOptions.length > 0
      ? lookupOptions.map((o: any) => ({
          value: String(o.value ?? o.key ?? o.id ?? o.label ?? ''),
          label: String(o.label ?? o.value ?? o.key ?? o.id ?? ''),
        }))
      : Array.isArray(field.options)
      ? field.options
      : [];

  const seen = new Set<string>();
  const options = rawOptions.filter((o: any) => {
    if (seen.has(o.value)) return false;
    seen.add(o.value);
    return true;
  });

  const valueExists = options.some((o: any) => o.value === String(value ?? ''));
  const safeValue =
    value !== null && value !== undefined && value !== '' && valueExists
      ? String(value)
      : '';

  return (
    <FormControl fullWidth required={field.required}>
      <InputLabel>{field.label}</InputLabel>
      <Select
        value={safeValue}
        onChange={(e) => onChange(String(e.target.value))}
        label={field.label}
        disabled={isLoading}
        endAdornment={isLoading ? <CircularProgress size={16} sx={{ mr: 2 }} /> : undefined}
      >
        {options.map((o: any) => (
          <MenuItem key={o.value} value={o.value}>
            {o.label}
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  );
}

// ─── public props ─────────────────────────────────────────────────────────────

export interface ModalGroupFieldProps {
  fieldDef: FieldBase;
  /** Current flat key values from the parent editor row */
  rowValues: Record<string, any>;
  /** Passed from the page for beneficiary ID ≠ main member ID check */
  mainMemberIdNumber?: string;
  /** Called when the user saves the modal; partial contains all child field flat keys */
  onSave: (partial: Record<string, any>) => void;
}

// ─── component ───────────────────────────────────────────────────────────────

export function ModalGroupField({
  fieldDef,
  rowValues,
  mainMemberIdNumber,
  onSave,
}: ModalGroupFieldProps) {
  const childFields: FieldBase[] = fieldDef.fields ?? [];
  const triggerLabel = fieldDef.triggerLabel ?? 'Open';
  const modalTitle = fieldDef.modalTitle ?? fieldDef.label;

  const hasData = isModalGroupComplete(childFields, rowValues);

  const [open, setOpen] = useState(false);
  const [localValues, setLocalValues] = useState<Record<string, any>>({});
  const [error, setError] = useState<string | null>(null);

  const handleOpen = useCallback(() => {
    // Pre-populate from current rowValues
    const initial: Record<string, any> = {};
    childFields.forEach((f) => {
      if (rowValues[f.key] !== undefined) initial[f.key] = rowValues[f.key];
    });
    setLocalValues(initial);
    setError(null);
    setOpen(true);
  }, [childFields, rowValues]);

  const handleClose = () => {
    setOpen(false);
    setError(null);
  };

  const handleFieldChange = (key: string, value: any) => {
    setLocalValues((prev) => {
      const next = { ...prev, [key]: value };
      // Auto-populate beneficiary DOB from ID number (same logic as dependant editor)
      if (key === 'beneficiary_id_number' && typeof value === 'string' && value.length >= 6) {
        const currentDob = prev['beneficiary_date_of_birth'];
        if (!currentDob) {
          const extracted = extractDOBFromNamibianID(value);
          if (extracted) next['beneficiary_date_of_birth'] = extracted;
        }
      }
      return next;
    });
  };

  const handleSave = () => {
    // Required field check
    const missing = childFields.filter((f) => {
      if (!f.required) return false;
      const v = localValues[f.key];
      return v === undefined || v === null || String(v).trim() === '';
    });
    if (missing.length > 0) {
      setError(`Please fill in: ${missing.map((f) => f.label).join(', ')}`);
      return;
    }

    // Beneficiary ID: accept Namibian ID, passport, or birth certificate (5–11 characters)
    const benIdRaw = String(localValues['beneficiary_id_number'] ?? '').trim();
    if (benIdRaw) {
      if (benIdRaw.length < 5) {
        setError('ID / Passport number must be at least 5 characters');
        return;
      }
      if (benIdRaw.length > 11) {
        setError('ID / Passport number must not exceed 11 characters');
        return;
      }
    }

    // Beneficiary DOB must match what is encoded in the ID number (only for Namibian format IDs)
    const benDobRaw = String(localValues['beneficiary_date_of_birth'] ?? '').trim();
    if (benIdRaw && benDobRaw && isValidNamibianID(benIdRaw) && !validateDOBMatchesID(benIdRaw, benDobRaw)) {
      setError('Beneficiary date of birth does not match the ID number');
      return;
    }

    // Beneficiary age ≥ 18
    const dob = localValues['beneficiary_date_of_birth'];
    if (dob) {
      const age = calculateAge(String(dob));
      if (age < 18) {
        setError('Beneficiary must be at least 18 years old');
        return;
      }
    }

    // Beneficiary ID must not match main member ID
    const benId = String(localValues['beneficiary_id_number'] ?? '').trim();
    if (mainMemberIdNumber && benId && benId === mainMemberIdNumber.trim()) {
      setError('Beneficiary ID number cannot be the same as the main member\'s ID number');
      return;
    }

    setError(null);
    onSave({ ...localValues });
    setOpen(false);
  };

  const previewLine = hasData ? buildPreviewLine(rowValues) : '';

  return (
    <>
      <Stack spacing={0.5}>
        <Button
          variant="outlined"
          color={hasData ? 'success' : 'warning'}
          startIcon={hasData ? <EditIcon /> : <PersonIcon />}
          onClick={handleOpen}
          sx={{ alignSelf: 'flex-start' }}
        >
          {hasData
            ? `Edit Beneficiary · ${String(rowValues['beneficiary_first_name'] ?? '')} ${String(rowValues['beneficiary_last_name'] ?? '')}`.trim()
            : triggerLabel}
        </Button>

        {hasData && previewLine && (
          <Typography variant="caption" color="text.secondary" sx={{ pl: 0.5 }}>
            {previewLine}
          </Typography>
        )}

        {!hasData && (
          <Typography variant="caption" color="warning.main" sx={{ pl: 0.5 }}>
            Beneficiary details required for domestic worker
          </Typography>
        )}
      </Stack>

      <Dialog open={open} onClose={handleClose} fullWidth maxWidth="sm">
        <DialogTitle>
          <Stack direction="row" alignItems="center" spacing={1}>
            <PersonIcon color="primary" />
            <span>{modalTitle}</span>
            {hasData && (
              <Chip label="Saved" color="success" size="small" variant="outlined" sx={{ ml: 'auto' }} />
            )}
          </Stack>
        </DialogTitle>

        <DialogContent dividers>
          <Stack spacing={2} sx={{ pt: 0.5 }}>
            {error && <Alert severity="error">{error}</Alert>}

            {childFields.map((field) => {
              const val = localValues[field.key] ?? '';

              if (field.type === 'dropdown') {
                return (
                  <ModalDropdownField
                    key={field.key}
                    field={field}
                    value={val}
                    onChange={(v) => handleFieldChange(field.key, v)}
                  />
                );
              }

              if (field.type === 'date') {
                return (
                  <TextField
                    key={field.key}
                    label={field.label}
                    type="date"
                    fullWidth
                    required={field.required}
                    value={val}
                    onChange={(e) => handleFieldChange(field.key, e.target.value)}
                    InputLabelProps={{ shrink: true }}
                    helperText={field.helperText}
                  />
                );
              }

              // text / alphanumeric / default
              return (
                <TextField
                  key={field.key}
                  label={field.label}
                  fullWidth
                  required={field.required}
                  value={val}
                  onChange={(e) => handleFieldChange(field.key, e.target.value)}
                  helperText={field.helperText}
                  inputProps={{
                    ...(field.type === 'alphanumeric' ? { pattern: '[a-zA-Z0-9 ]*' } : {}),
                    maxLength: (field as any).maxLength ?? (field.key === 'beneficiary_id_number' ? 11 : undefined),
                  }}
                />
              );
            })}
          </Stack>
        </DialogContent>

        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button variant="outlined" color="inherit" onClick={handleClose}>
            Cancel
          </Button>
          <Button variant="contained" onClick={handleSave}>
            Save Beneficiary
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

export default ModalGroupField;
