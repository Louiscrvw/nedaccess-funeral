/**
 * RepeaterEditor - Unified repeater section component
 * 
 * Handles dynamic arrays of form items (dependants, expenses, etc.)
 * Features table view with inline editing, add/edit/delete functionality
 * 
 * Source: Extracted from AgentApplicationWizardPage.tsx
 */

import { Fragment, useState, useEffect, useRef, useCallback } from 'react';
import { useForm, useFieldArray, FormProvider, Controller } from 'react-hook-form';
import { useQuery } from '@tanstack/react-query';
import {
  Box,
  Stack,
  Typography,
  Button,
  Card,
  CardContent,
  Alert,
  Chip,
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
  IconButton,
  TextField,
  FormControlLabel,
  Switch,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  InputAdornment,
  CircularProgress,
} from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import { ApplicationsApi, LookupsApi } from '../lib/api';
import { DependentDropdownField } from './DependentDropdownField';
import { ModalGroupField } from './ModalGroupField';
import { isFieldVisible } from '../lib/formConditions';
import { extractDOBFromNamibianID } from '../lib/idNumberUtils';
import { mapCategoryToNedbank } from '../hooks/useFuneralApi';
import type { FieldBase } from '../types/form';
import logger from '../lib/logger';

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Handler for numeric field changes - prevents negative values and validates min/max
 */
function handleNumericChange(
  e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  field: any,
  onChange: (value: any) => void
) {
  let value = e.target.value;
  
  // Allow empty (will be validated on blur)
  if (value === '') {
    onChange('');
    return;
  }
  
  // Only allow digits and decimal point
  value = value.replace(/[^0-9.]/g, '');
  
  // Prevent multiple decimal points
  const decimalCount = (value.match(/\./g) || []).length;
  if (decimalCount > 1) return;
  
  const numValue = parseFloat(value);
  
  if (!isNaN(numValue)) {
    // DON'T apply min constraint during typing - only on blur
    // This allows users to type intermediate values (e.g., typing "2024" when min is 1900)
    
    // Apply max constraint to prevent overflow
    if (field.max !== undefined && numValue > field.max) {
      onChange(field.max);
      return;
    }
    
    onChange(numValue);
  } else {
    // Allow partial input like "1."
    onChange(value);
  }
}

/**
 * Handler for numeric field blur - ensures valid value
 */
function handleNumericBlur(
  currentValue: any,
  field: any,
  onChange: (value: any) => void
) {
  // Never auto-fill 0/min on untouched or cleared fields — that bypasses required *
  if (currentValue === '' || currentValue === null || currentValue === undefined) {
    onChange('');
    return;
  }
  
  // Parse to number (handles both string and number inputs)
  const numValue = typeof currentValue === 'string' ? parseFloat(currentValue) : currentValue;
  
  if (isNaN(numValue)) {
    onChange('');
    return;
  }
  
  // Apply min constraint on blur
  if (field.min !== undefined && numValue < field.min) {
    onChange(field.min);
    return;
  }
  
  // Apply max constraint on blur
  if (field.max !== undefined && numValue > field.max) {
    onChange(field.max);
    return;
  }
  
  onChange(numValue);
}

/**
 * DropdownField component that handles both static options and lookup data
 */
function DropdownField({ field, value, onChange, disabled }: {
  field: any;
  value: any;
  onChange: (value: any) => void;
  disabled?: boolean;
}) {
  const { data: lookupOptions = [], isLoading: lookupLoading } = useQuery({
    queryKey: ['lookups', field.optionsCategory],
    queryFn: async () => {
      if (!field.optionsCategory) return [];
      const response = await LookupsApi.list(field.optionsCategory);
      return response.data || [];
    },
    enabled: !!field.optionsCategory,
  });

  // Use lookup data if available, otherwise fall back to static options
  // Deduplicate options by value to prevent duplicate dropdown entries
  const rawOptions = field.optionsCategory && lookupOptions.length > 0 
    ? lookupOptions.map((o: any) => ({ 
        value: o.value ?? o.key ?? o.id ?? o.label, 
        label: o.label ?? String(o.value ?? o.key ?? o.id) 
      }))
    : (Array.isArray(field.options) ? field.options : []);
  
  // Deduplicate by value (keep first occurrence)
  const seen = new Set<string | number>();
  const options = rawOptions.filter((option: any) => {
    const val = option.value ?? option;
    if (seen.has(val)) {
      return false;
    }
    seen.add(val);
    return true;
  });

  // Ensure value exists in options before using it, otherwise use empty string.
  // Do not use truthiness — numeric 0 / codes starting with "0_" are valid values.
  const normalizedValue =
    value === null || value === undefined || value === '' ? '' : String(value);
  const valueExists = options.some((opt: any) => String(opt.value ?? opt) === normalizedValue);
  const safeValue = normalizedValue && valueExists ? normalizedValue : '';

  return (
    <FormControl fullWidth>
      <InputLabel>{field.label}</InputLabel>
      <Select
        value={safeValue}
        onChange={(e) => onChange(String(e.target.value))}
        label={field.label}
        disabled={lookupLoading || disabled}
        sx={disabled ? { 
          bgcolor: 'grey.200',
          '& .MuiInputBase-input': { cursor: 'not-allowed' }
        } : undefined}
      >
        {options.map((option: any) => {
          // Safely extract value and label, ensuring they're primitives
          const optionValue = option?.value ?? option;
          const optionLabel = option?.label ?? option;
          
          // Convert to string to prevent object rendering errors
          const displayValue = typeof optionValue === 'object' ? JSON.stringify(optionValue) : String(optionValue ?? '');
          const displayLabel = typeof optionLabel === 'object' ? JSON.stringify(optionLabel) : String(optionLabel ?? '');
          
          return (
            <MenuItem key={displayValue} value={displayValue}>
              {displayLabel}
            </MenuItem>
          );
        })}
      </Select>
    </FormControl>
  );
}

/**
 * Helper function to deep compare arrays
 */
function arraysEqual(a: any[], b: any[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((val, idx) => {
    const bVal = b[idx];
    if (typeof val === 'object' && val !== null && typeof bVal === 'object' && bVal !== null) {
      return JSON.stringify(val) === JSON.stringify(bVal);
    }
    return val === bVal;
  });
}

// ============================================================================
// Main RepeaterEditor Component
// ============================================================================

export interface RepeaterEditorProps {
  applicationId: string | number;
  sectionKey: string;
  itemLabel?: string;
  fields: any[];
  initialItems?: any[];
  formData: Record<string, any>;
  onDataChange?: (sectionKey: string, data: any[]) => void;
  maxItems?: number;
  /** Called whenever a cell is committed (inline blur or in-form Save). Used by funeral
   *  flows to fire per-row Nedbank lookups (CoverAmountRanges, DependentList) only after
   *  the user actually saves a value — never on form open. */
  onCellSaved?: (params: { rowIndex: number; fieldKey: string; row: Record<string, any> }) => void;
  /** Per-row dynamic dropdown options keyed as { rowIndex: { fieldKey: options[] } }.
   *  Currently used to restrict `relationship_to_you` to the values Nedbank's
   *  DependentList endpoint accepts for the row's age/gender/category. */
  dynamicOptions?: Record<number, Record<string, Array<{ value: string; label: string }>>>;
  /** Minimum number of rows that must remain; delete is disabled when at this limit. */
  minItems?: number;
  /** Async validation called before committing a row (Add / Update).
   *  Returns an error string to block the add, or null to allow it. */
  onValidateDependant?: (
    row: Record<string, any>,
    savedRows: Record<string, any>[],
    editIndex: number | null,
  ) => Promise<string | null>;
  /** For funeral products: fetch Nedbank relationship types when category + DOB + gender
   *  are all filled. Returns array of { code, description } or null on failure. */
  onFetchRelationTypes?: (params: {
    category: string;
    dob: string;
    gender: string;
  }) => Promise<Array<{ code: string; description: string }> | null>;
  /** For funeral products: max allowed count per Nedbank category string (e.g. { Spouse: 1, Child: 7 }).
   *  Used to show "Spouse: X of 1 added" counters beneath the saved rows table. */
  funeralCategoryLimits?: Record<string, number>;
  /** For funeral products: minimum age per Nedbank category string (e.g. { Sibling: 0, DomesticWorker: 15 }).
   *  When a category has ageRangeMin < 18 and the entered DOB shows the person is under 18,
   *  the id_number field becomes optional. */
  funeralCategoryAgeRangeMin?: Record<string, number>;
  /** Main member's ID number — passed to ModalGroupField for beneficiary ID uniqueness check. */
  mainMemberIdNumber?: string;
}

// Static fallback for ageRangeMin per category — used before the Nedbank API cache is populated
const CATEGORY_AGE_RANGE_MIN_FALLBACK: Record<string, number> = {
  Sibling: 0,
  Cousin: 0,
  Relatives: 0,
  DomesticWorker: 15,
  Child: 0,
};

export function RepeaterEditor({ 
  applicationId, 
  sectionKey, 
  itemLabel, 
  fields, 
  initialItems, 
  formData,
  onDataChange,
  maxItems,
  onCellSaved,
  dynamicOptions,
  minItems,
  onValidateDependant,
  onFetchRelationTypes,
  funeralCategoryLimits,
  funeralCategoryAgeRangeMin,
  mainMemberIdNumber,
}: RepeaterEditorProps) {
  const methods = useForm();
  const { control, reset, getValues, setValue, watch } = methods as any;
  const { fields: items, append, replace, update } = useFieldArray({ control, name: `${sectionKey}Items` });
  const [saving, setSaving] = useState(false);
  const [saveLoading, setSaveLoading] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveOk, setSaveOk] = useState<string | null>(null);
  const [savedRows, setSavedRows] = useState<any[]>(Array.isArray(initialItems) ? initialItems : []);
  const editorRef = useRef<HTMLDivElement | null>(null);
  const [editIndex, setEditIndex] = useState<number | null>(null);
  const [editingCell, setEditingCell] = useState<{rowIndex: number, fieldKey: string} | null>(null);
  const hasLocalEdits = useRef(false);
  const previousInitialItems = useRef<any[]>(Array.isArray(initialItems) ? initialItems : []);
  const isSyncingFromProps = useRef(false);
  /** Tracks which modal_group field keys the user has explicitly saved in the current editor session */
  const completedModalKeys = useRef<Set<string>>(new Set());

  // ── Funeral relationship type state ────────────────────────────────────────
  const [relationTypeOptions, setRelationTypeOptions] = useState<Array<{ code: string; description: string }>>([]);
  const [relationTypeLoading, setRelationTypeLoading] = useState(false);
  const [relationTypeError, setRelationTypeError] = useState<string | null>(null);

  // ── Watch editor fields for funeral relationship type fetch ─────────────
  const watchedCategory = onFetchRelationTypes ? watch(`${sectionKey}Editor.relationship_to_you`) : undefined;
  const watchedDob = onFetchRelationTypes ? watch(`${sectionKey}Editor.date_of_birth`) : undefined;
  const watchedGender = onFetchRelationTypes ? watch(`${sectionKey}Editor.gender`) : undefined;

  // Stable ref so the effect below doesn't depend on the function reference identity
  const onFetchRelationTypesRef = useRef(onFetchRelationTypes);
  useEffect(() => { onFetchRelationTypesRef.current = onFetchRelationTypes; }, [onFetchRelationTypes]);

  useEffect(() => {
    if (!onFetchRelationTypes) return;

    setRelationTypeOptions([]);
    setRelationTypeError(null);

    if (!watchedCategory || !watchedDob || !watchedGender) {
      setValue(`${sectionKey}Editor.relationship_code`, '');
      setValue(`${sectionKey}Editor.relationship_description`, '');
      return;
    }

    // Preserve the current code so we can restore it if it's still valid after the new fetch
    const existingCode = getValues(`${sectionKey}Editor.relationship_code`) || '';

    // Clear while loading
    setValue(`${sectionKey}Editor.relationship_code`, '');
    setValue(`${sectionKey}Editor.relationship_description`, '');

    let cancelled = false;
    setRelationTypeLoading(true);
    setRelationTypeError(null);
    onFetchRelationTypesRef.current!({ category: watchedCategory, dob: watchedDob, gender: watchedGender })
      .then((types) => {
        if (cancelled) return;
        if (types && 'error' in types) {
          setRelationTypeError((types as { error: string }).error);
          setRelationTypeOptions([]);
          return;
        }
        const opts = (types as Array<{ code: string; description: string }>) ?? [];
        setRelationTypeOptions(opts);
        // If editing a row that already has a valid relationship code, pre-select it
        if (existingCode) {
          const match = opts.find((o) => o.code === existingCode);
          if (match) {
            setValue(`${sectionKey}Editor.relationship_code`, match.code);
            setValue(`${sectionKey}Editor.relationship_description`, match.description);
          }
        }
      })
      .catch(() => { if (!cancelled) { setRelationTypeOptions([]); setRelationTypeError(null); } })
      .finally(() => { if (!cancelled) setRelationTypeLoading(false); });

    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchedCategory, watchedDob, watchedGender, sectionKey]);

  // Helper to map category value (lowercase) to Nedbank display name for counters
  const toNedbankCategory = useCallback((raw: string): string => {
    const MAP: Record<string, string> = {
      spouse: 'Spouse', child: 'Child', parent: 'Parent',
      grandparent: 'Grandparent', relatives: 'Relatives',
      sibling: 'Sibling', cousin: 'Cousin', domestic_worker: 'DomesticWorker',
    };
    return MAP[String(raw).toLowerCase()] ?? raw;
  }, []);

  // Propagate savedRows changes back to parent - but NOT when syncing from props
  useEffect(() => {
    // Only propagate if this change came from user action, not from prop sync
    if (onDataChange && !isSyncingFromProps.current && savedRows.length >= 0) {
      onDataChange(sectionKey, savedRows);
    }
  }, [savedRows, sectionKey, onDataChange]);

  // Load existing section data - only sync if no local edits or content actually changed
  useEffect(() => {
    const existing = Array.isArray(initialItems) ? initialItems : [];
    const prevItems = previousInitialItems.current;
    
    // Check if content actually changed (deep comparison)
    const contentChanged = !arraysEqual(existing, prevItems);
    
    // Only sync if:
    // 1. No local edits have been made, OR
    // 2. Content actually changed (not just reference)
    if (!hasLocalEdits.current || contentChanged) {
      // Mark that we're syncing from props to prevent onDataChange callback
      isSyncingFromProps.current = true;
      
      logger.debug('REPEATER_EDITOR', 'Syncing from initialItems', {
        sectionKey,
        itemCount: existing.length,
        hasLocalEdits: hasLocalEdits.current,
        contentChanged
      });
      
      reset({ [`${sectionKey}Items`]: existing, [`${sectionKey}Editor`]: {} });
      replace(existing.map((row: any, idx: number) => ({ id: `${idx}`, ...row })));
      
      // Update savedRows to reflect initialItems changes (for auto-generated policies)
      const newSavedRows = existing.length > 0 ? [...existing] : [];
      setSavedRows(newSavedRows);
      
      // Update previous reference
      previousInitialItems.current = newSavedRows;
      
      // Reset local edits flag if content changed from parent
      if (contentChanged) {
        hasLocalEdits.current = false;
      }
      
      // Clear sync flag after state updates complete
      // Use setTimeout to ensure this happens after React's state update cycle
      setTimeout(() => {
        isSyncingFromProps.current = false;
      }, 0);
    }
  }, [initialItems, sectionKey, reset, replace]);

  function coerceRow(row: any): any {
    const out: any = {};
    for (const f of fields) {
      // modal_group child values are stored as flat keys — pass them through directly
      if (f.type === 'modal_group') {
        const childFields: FieldBase[] = (f as any).fields ?? [];
        for (const cf of childFields) {
          const cv = row?.[cf.key];
          if (cv !== undefined) out[cf.key] = cv;
        }
        continue;
      }
      const v = row?.[f.key];
      if (v === undefined) continue;
      if (f.type === 'numeric') {
        if (v === '' || v === null) {
          // Allow empty optional numeric fields, skip required ones
          if (!f.required) {
            out[f.key] = null;
          }
          // For required fields, skip (don't include) so validation catches it as missing
        } else {
          const n = typeof v === 'number' ? v : Number(v);
          if (Number.isFinite(n)) {
            out[f.key] = n;
          } else if (f.required) {
            // For required fields with invalid numbers, skip (don't include) so validation catches it
            // Don't set to undefined as that causes "expected number, received undefined"
          } else {
            // For optional fields with invalid numbers, set to null
            out[f.key] = null;
          }
        }
      } else {
        // For text/dropdown/etc fields: convert empty string to null for intentional deletion
        // This ensures cleared fields are saved as null rather than being skipped
        if (v === '' || v === null) {
          out[f.key] = null;
        } else {
          out[f.key] = v;
        }
      }
    }
    return out;
  }

  const saveImpl = async () => {
    setSaving(true);
    setSaveError(null);
    setSaveOk(null);
    try {
      // Use savedRows directly since inline edits update savedRows immediately
      const data = savedRows
        .map(coerceRow)
        .filter((r: any) => {
          return (fields || []).some((f) => {
            const v = r?.[f.key];
            return v !== undefined && v !== null && String(v) !== '';
          });
        });
      await ApplicationsApi.updateSection(applicationId, sectionKey, data);
      setSavedRows(data);
      setSaveOk(`Saved ${data.length} row${data.length === 1 ? '' : 's'}`);
      // Reset local edits flag after successful save
      hasLocalEdits.current = false;
      previousInitialItems.current = data;
    } catch (e: any) {
      const msg = e?.response?.data?.message || e?.response?.data?.error || e?.message || 'Failed to save rows';
      setSaveError(msg);
    } finally {
      setSaving(false);
    }
  };

  // Handle inline cell edit save
  const handleCellSave = (rowIndex: number, fieldKey: string, value: any) => {
    const updatedRows = [...savedRows];
    if (!updatedRows[rowIndex]) {
      updatedRows[rowIndex] = {};
    }
    updatedRows[rowIndex] = { ...updatedRows[rowIndex], [fieldKey]: value };
    setSavedRows(updatedRows);
    setEditingCell(null);
    // Mark that user has made local edits
    hasLocalEdits.current = true;
    // Notify parent (used by funeral flows to fire per-row Nedbank lookups)
    if (onCellSaved) {
      try {
        onCellSaved({ rowIndex, fieldKey, row: updatedRows[rowIndex] });
      } catch (e) {
        logger.warn('REPEATER_EDITOR', 'onCellSaved callback failed', { error: (e as Error).message });
      }
    }
  };

  // All rows can be deleted; minItems is enforced only at submit-time validation
  const canDelete = (_idx: number) => true;

  // Delete a row and immediately persist to DB
  const handleDeleteRow = async (idx: number) => {
    const updatedRows = savedRows.filter((_, i) => i !== idx);
    setSaving(true);
    setSaveError(null);
    setSaveOk(null);
    try {
      const data = updatedRows
        .map(coerceRow)
        .filter((r: any) => (fields || []).some((f) => {
          const v = r?.[f.key];
          return v !== undefined && v !== null && String(v) !== '';
        }));
      await ApplicationsApi.updateSection(applicationId, sectionKey, data);
      setSavedRows(data);
      replace(data.map((row: any, i: number) => ({ id: `${i}`, ...row })));
      hasLocalEdits.current = false;
      previousInitialItems.current = data;
      setSaveOk(`Row deleted`);
      // Clear edit state if deleting the row being edited
      if (editIndex === idx) {
        setEditIndex(null);
        setValue(`${sectionKey}Editor`, {});
      } else if (editIndex !== null && editIndex > idx) {
        setEditIndex(editIndex - 1);
      }
      if (onDataChange) {
        onDataChange(sectionKey, data);
      }
    } catch (e: any) {
      const msg = e?.response?.data?.message || e?.response?.data?.error || e?.message || 'Failed to delete row';
      setSaveError(msg);
    } finally {
      setSaving(false);
    }
  };

  // Render inline editable cell
  const renderEditableCell = (rowIndex: number, field: any, value: any) => {
    const isEditing = editingCell?.rowIndex === rowIndex && editingCell?.fieldKey === field.key;
    const cellValue = value ?? '';

    if (!isEditing || field.readonly === true) {
      return (
        <TableCell 
          key={field.key}
          onClick={field.readonly === true ? undefined : () => setEditingCell({ rowIndex, fieldKey: field.key })}
          sx={field.readonly === true
            ? { color: 'text.secondary' }
            : { cursor: 'pointer', '&:hover': { backgroundColor: 'action.hover' } }
          }
        >
          {cellValue}
        </TableCell>
      );
    }

    // Render appropriate input based on field type
    if (field.type === 'text' || field.type === 'alphanumeric') {
      return (
        <TableCell key={field.key} sx={{ p: 0 }}>
          <TextField
            size="small"
            value={cellValue}
            autoFocus
            onBlur={(e) => handleCellSave(rowIndex, field.key, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                setEditingCell(null);
              }
            }}
            onChange={(e) => {
              const updatedRows = [...savedRows];
              if (!updatedRows[rowIndex]) {
                updatedRows[rowIndex] = {};
              }
              updatedRows[rowIndex] = { ...updatedRows[rowIndex], [field.key]: e.target.value };
              setSavedRows(updatedRows);
              hasLocalEdits.current = true;
            }}
            inputProps={{
              ...(field.type === 'alphanumeric' ? { pattern: '[a-zA-Z0-9]*' } : {}),
              maxLength: (field as any).maxLength,
            }}
            sx={{ '& .MuiInputBase-input': { py: 1 } }}
          />
        </TableCell>
      );
    }

    if (field.type === 'numeric') {
      return (
        <TableCell key={field.key} sx={{ p: 0 }}>
          <TextField
            size="small"
            type="text"
            value={cellValue}
            autoFocus
            onBlur={(e) => {
              handleNumericBlur(
                e.target.value,
                field,
                (finalValue) => handleCellSave(rowIndex, field.key, finalValue)
              );
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                setEditingCell(null);
              }
            }}
            onChange={(e) => {
              handleNumericChange(e, field, (value) => {
                const updatedRows = [...savedRows];
                if (!updatedRows[rowIndex]) {
                  updatedRows[rowIndex] = {};
                }
                updatedRows[rowIndex] = { ...updatedRows[rowIndex], [field.key]: value };
                setSavedRows(updatedRows);
                hasLocalEdits.current = true;
              });
            }}
            inputProps={{ inputMode: 'decimal' as const, pattern: '[0-9]*' }}
            InputProps={field.format === 'currency' ? {
              startAdornment: <InputAdornment position="start">N$</InputAdornment>
            } : undefined}
            sx={{ '& .MuiInputBase-input': { py: 1 } }}
          />
        </TableCell>
      );
    }

    if (field.type === 'date') {
      return (
        <TableCell key={field.key} sx={{ p: 0 }}>
          <TextField
            size="small"
            type="date"
            value={cellValue}
            autoFocus
            onBlur={(e) => handleCellSave(rowIndex, field.key, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                setEditingCell(null);
              }
            }}
            onChange={(e) => {
              const updatedRows = [...savedRows];
              if (!updatedRows[rowIndex]) {
                updatedRows[rowIndex] = {};
              }
              updatedRows[rowIndex] = { ...updatedRows[rowIndex], [field.key]: e.target.value };
              setSavedRows(updatedRows);
              hasLocalEdits.current = true;
            }}
            slotProps={{ inputLabel: { shrink: true } }}
            sx={{ '& .MuiInputBase-input': { py: 1 } }}
          />
        </TableCell>
      );
    }

    if (field.type === 'dropdown') {
      // Per-row dynamic options override (used for funeral DependentList → relationship_to_you).
      const dyn = dynamicOptions?.[rowIndex]?.[field.key];
      const fieldForDropdown = dyn && dyn.length > 0
        ? { ...field, options: dyn, optionsCategory: undefined }
        : field;
      return (
        <TableCell key={field.key} sx={{ p: 0 }}>
          <DropdownField
            field={fieldForDropdown}
            value={cellValue}
            onChange={(newValue) => handleCellSave(rowIndex, field.key, newValue)}
          />
        </TableCell>
      );
    }

    // Default: text input
    return (
      <TableCell key={field.key} sx={{ p: 0 }}>
        <TextField
          size="small"
          value={cellValue}
          autoFocus
          onBlur={(e) => handleCellSave(rowIndex, field.key, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.currentTarget.blur();
            } else if (e.key === 'Escape') {
              setEditingCell(null);
            }
          }}
          onChange={(e) => {
            const updatedRows = [...savedRows];
            if (!updatedRows[rowIndex]) {
              updatedRows[rowIndex] = {};
            }
            updatedRows[rowIndex] = { ...updatedRows[rowIndex], [field.key]: e.target.value };
            // Auto-populate date_of_birth when id_number is edited inline
            if (field.key === 'id_number' && e.target.value.length >= 6) {
              const dobField = fields.find((f: any) => f.key === 'date_of_birth');
              const currentDob = updatedRows[rowIndex]['date_of_birth'];
              if (dobField && (!currentDob || dobField.readonly === true)) {
                const extracted = extractDOBFromNamibianID(e.target.value);
                if (extracted) updatedRows[rowIndex]['date_of_birth'] = extracted;
              }
            }
            setSavedRows(updatedRows);
            hasLocalEdits.current = true;
          }}
          inputProps={{ maxLength: (field as any).maxLength }}
          sx={{ '& .MuiInputBase-input': { py: 1 } }}
        />
      </TableCell>
    );
  };

  return (
    <FormProvider {...methods}>
      <Stack spacing={2}>
        {saveError && <Alert severity="error">{saveError}</Alert>}
        {saveOk && <Alert severity="success">{saveOk}</Alert>}
        
        <Card ref={editorRef}>
          <CardContent>
            <Stack spacing={2}>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Typography variant="subtitle2" color="text.secondary">
                  {editIndex === null ? `Add ${itemLabel || 'Item'}` : `Edit ${itemLabel || 'Item'} #${(editIndex ?? 0) + 1}`}
                </Typography>
                {maxItems && (
                  <Typography variant="caption" color={savedRows.length >= maxItems ? 'error.main' : 'text.secondary'}>
                    {savedRows.length}/{maxItems} {itemLabel || 'Items'}
                  </Typography>
                )}
              </Box>
              
              {fields.map((field) => {
                const fieldPath = `${sectionKey}Editor.${field.key}`;
                
                // For repeater fields, check visibility based on current editor item's data.
                // Merge parent formData first so visibleWhen conditions referencing parent-level
                // fields (e.g. setup_plan.cover_plan) are resolved correctly; row data wins on conflict.
                const editorData = getValues(`${sectionKey}Editor`) || {};
                const visible = isFieldVisible(field, { ...formData, ...editorData }, []);
                
                if (!visible) return null;

                return (
                  <Fragment key={field.key}>
                  <Box>
                    {field.type === 'text' && (
                      <Controller
                        name={fieldPath}
                        control={control}
                        defaultValue=""
                        render={({ field: controllerField }) => (
                          <TextField
                            {...controllerField}
                            fullWidth
                            label={field.label}
                            required={field.required}
                            disabled={field.readonly === true}
                            sx={field.readonly ? { 
                              bgcolor: 'grey.200',
                              '& .MuiInputBase-input': { cursor: 'not-allowed' }
                            } : undefined}
                            inputProps={{ maxLength: (field as any).maxLength }}
                            helperText={(field as any).helperText}
                            onChange={(e) => {
                              controllerField.onChange(e);
                              // Auto-populate date_of_birth when id_number is entered
                              if (field.key === 'id_number' && e.target.value.length >= 6) {
                                const dobField = fields.find((f: any) => f.key === 'date_of_birth');
                                const currentDob = getValues(`${sectionKey}Editor.date_of_birth`);
                                if (dobField && (!currentDob || dobField.readonly === true)) {
                                  const extracted = extractDOBFromNamibianID(e.target.value);
                                  if (extracted) setValue(`${sectionKey}Editor.date_of_birth`, extracted);
                                }
                              }
                            }}
                          />
                        )}
                      />
                    )}
                    {field.type === 'numeric' && (
                      <Controller
                        name={fieldPath}
                        control={control}
                        defaultValue=""
                        render={({ field: controllerField }) => (
                          <TextField
                            fullWidth
                            type="text"
                            label={field.label}
                            value={controllerField.value ?? ''}
                            onChange={(e) => handleNumericChange(e, field, controllerField.onChange)}
                            onBlur={() => handleNumericBlur(controllerField.value, field, controllerField.onChange)}
                            required={field.required}
                            disabled={field.readonly === true}
                            sx={field.readonly ? { 
                              bgcolor: 'grey.200',
                              '& .MuiInputBase-input': { cursor: 'not-allowed' }
                            } : undefined}
                            inputProps={{ inputMode: 'decimal' as const, pattern: '[0-9]*' }}
                            InputProps={field.format === 'currency' ? {
                              startAdornment: <InputAdornment position="start">N$</InputAdornment>
                            } : undefined}
                          />
                        )}
                      />
                    )}
                    {field.type === 'date' && (
                      <Controller
                        name={fieldPath}
                        control={control}
                        defaultValue=""
                        render={({ field: controllerField }) => (
                          <TextField
                            {...controllerField}
                            fullWidth
                            type="date"
                            label={field.label}
                            required={field.required}
                            helperText={(field as any).helperText}
                            sx={field.readonly ? { 
                              bgcolor: 'grey.200',
                              '& .MuiInputBase-input': { cursor: 'not-allowed', pointerEvents: 'none' }
                            } : undefined}
                            slotProps={{ inputLabel: { shrink: true } }}
                            inputProps={{
                              ...(field.maxAge !== undefined ? { max: new Date().toISOString().split('T')[0] } : {}),
                              ...(field.readonly === true ? { readOnly: true } : {}),
                            }}
                            onChange={(e) => {
                              controllerField.onChange(e);
                              if (onCellSaved) {
                                const rowIndex = editIndex !== null ? editIndex : savedRows.length;
                                const currentData = getValues(`${sectionKey}Editor`) || {};
                                try {
                                  onCellSaved({ rowIndex, fieldKey: field.key, row: { ...currentData, [field.key]: e.target.value } });
                                } catch (err) {
                                  logger.warn('REPEATER_EDITOR', 'onCellSaved (editor date) failed', { error: (err as Error).message });
                                }
                              }
                            }}
                          />
                        )}
                      />
                    )}
                    {field.type === 'boolean' && (
                      <Controller
                        name={fieldPath}
                        control={control}
                        defaultValue={false}
                        render={({ field: controllerField }) => (
                          <FormControlLabel
                            control={
                              <Switch
                                checked={controllerField.value || false}
                                onChange={(e) => controllerField.onChange(e.target.checked)}
                                disabled={field.readonly === true}
                              />
                            }
                            label={field.label}
                            disabled={field.readonly === true}
                          />
                        )}
                      />
                    )}
                    {field.type === 'dropdown' && (
                      <>
                        {(field as any).dependsOn ? (
                          <DependentDropdownField
                            field={{
                              key: field.key,
                              label: field.label,
                              optionsCategory: field.optionsCategory,
                              dependsOn: (field as any).dependsOn,
                              autoFillTarget: (field as any).autoFillTarget,
                              required: field.required,
                              helperText: (field as any).helperText,
                            }}
                            name={fieldPath}
                            control={control}
                            required={field.required || false}
                            readOnly={field.readonly === true}
                          />
                        ) : (
                          <Controller
                            name={fieldPath}
                            control={control}
                            defaultValue=""
                            render={({ field: controllerField }) => {
                              const targetRow = editIndex !== null ? editIndex : savedRows.length;
                              const dyn = dynamicOptions?.[targetRow]?.[field.key];
                              const fieldForDropdown = dyn && dyn.length > 0
                                ? { ...field, options: dyn, optionsCategory: undefined }
                                : field;
                              return (
                                <DropdownField
                                  field={fieldForDropdown}
                                  value={controllerField.value}
                                  onChange={(newValue) => {
                                    controllerField.onChange(newValue);
                                    if (onCellSaved) {
                                      const rowIndex = editIndex !== null ? editIndex : savedRows.length;
                                      const currentData = getValues(`${sectionKey}Editor`) || {};
                                      try {
                                        onCellSaved({ rowIndex, fieldKey: field.key, row: { ...currentData, [field.key]: newValue } });
                                      } catch (e) {
                                        logger.warn('REPEATER_EDITOR', 'onCellSaved (editor dropdown) failed', { error: (e as Error).message });
                                      }
                                    }
                                  }}
                                  disabled={field.readonly === true}
                                />
                              );
                            }}
                          />
                        )}
                      </>
                    )}
                    {field.type === 'alphanumeric' && (
                      <Controller
                        name={fieldPath}
                        control={control}
                        defaultValue=""
                        render={({ field: controllerField }) => (
                          <TextField
                            {...controllerField}
                            fullWidth
                            label={field.label}
                            required={field.required}
                            disabled={field.readonly === true}
                            sx={field.readonly ? { 
                              bgcolor: 'grey.200',
                              '& .MuiInputBase-input': { cursor: 'not-allowed' }
                            } : undefined}
                            inputProps={{ pattern: '[a-zA-Z0-9]*' }}
                          />
                        )}
                      />
                    )}
                    {field.type === 'modal_group' && (
                      <ModalGroupField
                        fieldDef={field}
                        rowValues={getValues(`${sectionKey}Editor`) || {}}
                        mainMemberIdNumber={mainMemberIdNumber}
                        onSave={(partial) => {
                          completedModalKeys.current.add(field.key);
                          Object.entries(partial).forEach(([k, v]) => {
                            setValue(`${sectionKey}Editor.${k}`, v);
                          });
                        }}
                      />
                    )}
                  </Box>
                  {/* Dynamic relationship type dropdown — rendered immediately after gender */}
                  {field.key === 'gender' && onFetchRelationTypes && (
                    <Box>
                      <FormControl fullWidth>
                        <InputLabel>Relationship type *</InputLabel>
                        <Select
                          value={getValues(`${sectionKey}Editor.relationship_code`) || ''}
                          label="Relationship type *"
                          disabled={relationTypeLoading || relationTypeOptions.length === 0}
                          onChange={(e) => {
                            const code = e.target.value as string;
                            const found = relationTypeOptions.find((o) => o.code === code);
                            setValue(`${sectionKey}Editor.relationship_code`, code);
                            setValue(`${sectionKey}Editor.relationship_description`, found?.description || '');
                          }}
                        >
                          {relationTypeOptions.map((opt) => (
                            <MenuItem key={opt.code} value={opt.code}>
                              {opt.description}
                            </MenuItem>
                          ))}
                        </Select>
                      </FormControl>
                      {relationTypeLoading && (
                        <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 0.5 }}>
                          <CircularProgress size={14} />
                          <Typography variant="caption" color="text.secondary">
                            Loading relationship types from Nedbank...
                          </Typography>
                        </Stack>
                      )}
                      {!relationTypeLoading && watchedCategory && watchedDob && watchedGender && relationTypeOptions.length === 0 && (
                        <Typography variant="caption" color="warning.main" sx={{ mt: 0.5, display: 'block' }}>
                          No relationship types available for this combination. Please check the category, date of birth, and gender.
                        </Typography>
                      )}
                    </Box>
                  )}
                  </Fragment>
                );
              })}

              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                <Button 
                  type="button" 
                  variant="contained" 
                  onClick={() => {
                    const draft = getValues(`${sectionKey}Editor`) || {};
                    const coerced = coerceRow(draft);

                    // Include relationship_code and relationship_description (not in schema fields)
                    if (onFetchRelationTypes) {
                      const code = draft.relationship_code || '';
                      const desc = draft.relationship_description || '';
                      if (code) coerced.relationship_code = code;
                      if (desc) coerced.relationship_description = desc;
                    }
                    
                    // Check if user has entered ANYTHING at all
                    const hasAny = Object.keys(coerced).some(key => {
                      const v = coerced[key];
                      return v !== undefined && v !== null && String(v) !== '';
                    });
                    
                    if (!hasAny) {
                      setSaveError('Please fill in at least one field');
                      return;
                    }
                    
                    // Validate ALL required fields that are currently visible in the editor.
                    // Merge parent formData so cross-section visibleWhen references resolve correctly.
                    const visibleFields = (fields || []).filter((f) => isFieldVisible(f as any, { ...formData, ...coerced }, undefined));

                    // Determine if id_number is optional because the dependant is a minor
                    // in a category that allows under-18 members.
                    let idIsOptionalForMinor = false;
                    if (funeralCategoryAgeRangeMin !== undefined) {
                      const rawCat = String(coerced['relationship_to_you'] ?? '');
                      const nedbankCat = mapCategoryToNedbank(rawCat) ?? rawCat;
                      const ageRangeMap = { ...CATEGORY_AGE_RANGE_MIN_FALLBACK, ...funeralCategoryAgeRangeMin };
                      const catMin = nedbankCat ? (ageRangeMap[nedbankCat] ?? 99) : 99;
                      const dobVal = String(coerced['date_of_birth'] ?? '');
                      if (catMin < 18 && dobVal) {
                        const diffMs = Date.now() - new Date(dobVal).getTime();
                        idIsOptionalForMinor = diffMs / (365.25 * 24 * 60 * 60 * 1000) < 18;
                      }
                    }

                    const missingRequired = visibleFields.filter((f) => {
                      if (!f.required) return false;
                      if (f.key === 'id_number' && idIsOptionalForMinor) return false;
                      const v = coerced?.[f.key];
                      return v === undefined || v === null || String(v).trim() === '';
                    });
                    
                    if (missingRequired.length > 0) {
                      setSaveError(`Please fill in required fields: ${missingRequired.map(f => f.label).join(', ')}`);
                      return;
                    }

                    // Relationship type is required whenever the fetch is applicable.
                    // Do NOT gate on options having loaded — that was the race condition.
                    if (onFetchRelationTypes && watchedCategory && watchedDob && watchedGender) {
                      if (relationTypeLoading) {
                        setSaveError('Please wait — relationship types are still loading.');
                        return;
                      }
                      if (!coerced.relationship_code) {
                        setSaveError(
                          relationTypeOptions.length > 0
                            ? 'Please select a relationship type'
                            : (relationTypeError || 'No relationship types available for this combination. Please check the category, date of birth, and gender.')
                        );
                        return;
                      }
                    }

                    // modal_group completeness check.
                    // Primary: if the user explicitly saved the modal this session, trust the ref.
                    // Fallback: check coerced (which now includes modal_group child keys via coerceRow).
                    const incompleteModal = visibleFields.find((f) => {
                      if (f.type !== 'modal_group') return false;
                      if (completedModalKeys.current.has(f.key)) return false;
                      const childFields: any[] = f.fields ?? [];
                      return childFields
                        .filter((c: any) => c.required)
                        .some((c: any) => {
                          const v = coerced?.[c.key] ?? draft?.[c.key];
                          return v === undefined || v === null || String(v).trim() === '';
                        });
                    });
                    if (incompleteModal) {
                      setSaveError(`Please complete the "${incompleteModal.label}" section by clicking the Nominate Beneficiary button`);
                      return;
                    }

                    // Age constraint check for date fields with maxAge
                    const ageViolations = visibleFields.filter((f) => {
                      if (f.type !== 'date' || !f.maxAge) return false;
                      const val = coerced?.[f.key];
                      if (!val) return false;
                      const ageYears = (Date.now() - new Date(val as string).getTime()) / (365.25 * 24 * 60 * 60 * 1000);
                      return ageYears > f.maxAge;
                    });
                    if (ageViolations.length > 0) {
                      setSaveError(`${ageViolations.map(f => f.label).join(', ')}: age must not exceed ${ageViolations[0]!.maxAge} years`);
                      return;
                    }

                    setSaveError(null);

                    const commitRow = () => {
                      let savedRowIndex: number;
                      if (editIndex !== null) {
                        update(editIndex, coerced);
                        const next = [...(savedRows || items.map((x: any) => x))];
                        next[editIndex] = coerced;
                        setSavedRows(next);
                        hasLocalEdits.current = true;
                        savedRowIndex = editIndex;
                      } else {
                        append(coerced);
                        setSavedRows([...(savedRows || items.map((x: any) => x)), coerced]);
                        hasLocalEdits.current = true;
                        savedRowIndex = (savedRows?.length ?? items.length);
                      }
                      setValue(`${sectionKey}Editor`, {});
                      completedModalKeys.current.clear();
                      setEditIndex(null);
                      setRelationTypeOptions([]);
                      if (onCellSaved) {
                        Object.keys(coerced).forEach((fieldKey) => {
                          try {
                            onCellSaved({ rowIndex: savedRowIndex, fieldKey, row: coerced });
                          } catch (e) {
                            logger.warn('REPEATER_EDITOR', 'onCellSaved callback failed', { error: (e as Error).message });
                          }
                        });
                      }
                    };

                    if (onValidateDependant) {
                      setSaveLoading(true);
                      onValidateDependant(coerced, savedRows, editIndex)
                        .then((err) => {
                          if (err) {
                            setSaveError(err);
                          } else {
                            commitRow();
                          }
                        })
                        .catch(() => {
                          // API failure is non-blocking — still commit the row
                          commitRow();
                        })
                        .finally(() => setSaveLoading(false));
                    } else {
                      commitRow();
                    }
                  }}
                  disabled={(editIndex === null && !!maxItems && savedRows.length >= maxItems) || saveLoading || relationTypeLoading}
                >
                  {saveLoading
                    ? 'Checking...'
                    : editIndex === null
                      ? `Add ${itemLabel || 'Row'}`
                      : `Update ${itemLabel || 'Row'}`}
                </Button>
                <Button 
                  type="button" 
                  variant="outlined" 
                  color="inherit" 
                  onClick={() => {
                    reset({
                      [`${sectionKey}Items`]: getValues(`${sectionKey}Items`),
                      [`${sectionKey}Editor`]: {},
                    });
                    completedModalKeys.current.clear();
                    setEditIndex(null); 
                  }}
                >
                  Clear
                </Button>
              </Stack>
            </Stack>
          </CardContent>
        </Card>

        {savedRows.length > 0 && (() => {
          // Helper: Get summary fields for repeater table display (excludes modal_group)
          const getSummaryFields = (fieldList: any[], maxFields: number = 3) => {
            // Take first N fields, prioritizing shorter field types; skip modal_group entries
            const priorityOrder = ['dropdown', 'text', 'alphanumeric', 'date', 'numeric'];
            
            const sortedFields = [...fieldList]
              .filter((f) => f.type !== 'modal_group')
              .sort((a, b) => {
                const aIndex = priorityOrder.indexOf(a.type);
                const bIndex = priorityOrder.indexOf(b.type);
                if (aIndex !== -1 && bIndex === -1) return -1;
                if (aIndex === -1 && bIndex !== -1) return 1;
                return 0;
              });
            
            return sortedFields.slice(0, maxFields);
          };

          // True if any saved row is a domestic worker (beneficiary chip column needed)
          const hasDomesticWorkers = savedRows.some(
            (r) => String(r?.relationship_to_you ?? '').toLowerCase() === 'domestic_worker'
          );

          // Helper: Truncate text for display
          const truncateText = (text: any, maxLength: number = 30) => {
            const str = String(text ?? '');
            if (str.length <= maxLength) return str;
            return str.substring(0, maxLength) + '...';
          };

          return (
          <Box sx={{ mt: 2 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1 }}>
              Saved items ({savedRows.length})
            </Typography>
            
            {/* Mobile view - cards */}
            <Stack spacing={1} sx={{ display: { xs: 'flex', sm: 'none' } }}>
              {savedRows.map((row, idx) => {
                const summaryFields = getSummaryFields(fields || [], 3);
                return (
                <Card key={`saved-${idx}`} variant="outlined">
                  <CardContent>
                    <Stack spacing={1}>
                      {/* Row number */}
                      <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, p: 0.5, bgcolor: 'action.hover', borderRadius: 1 }}>
                        <Typography component="span" variant="caption" color="text.secondary" fontWeight="bold">
                          Item
                        </Typography>
                        <Typography component="span" variant="body2" fontWeight="bold">
                          #{idx + 1}
                        </Typography>
                      </Box>
                      {/* Summary fields only */}
                      {summaryFields.map((f) => {
                        const cellValue = row?.[f.key] ?? '';
                        return (
                          <Box 
                            key={f.key} 
                            sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, p: 0.5 }}
                          >
                            <Typography component="span" variant="caption" color="text.secondary">
                              {f.label}
                            </Typography>
                            <Typography component="span" variant="body2">
                              {truncateText(cellValue, 30)}
                            </Typography>
                          </Box>
                        );
                      })}
                      {String(row?.relationship_to_you ?? '').toLowerCase() === 'domestic_worker' && (
                        <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, p: 0.5 }}>
                          <Typography component="span" variant="caption" color="text.secondary">
                            Beneficiary
                          </Typography>
                          {row?.beneficiary_first_name
                            ? <Chip size="small" color="success" variant="outlined" label={`${row.beneficiary_first_name} ${row.beneficiary_last_name ?? ''}`.trim()} />
                            : <Chip size="small" color="warning" variant="outlined" label="No beneficiary" />
                          }
                        </Box>
                      )}
                      <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1 }}>
                        <Button 
                          size="small" 
                          variant="text"
                          startIcon={<EditIcon />}
                          onClick={() => {
                            setSaveError(null);
                            setEditIndex(idx);
                            setValue(`${sectionKey}Editor`, savedRows[idx] || {}, { shouldValidate: true, shouldDirty: true });
                            setTimeout(() => {
                              const el = editorRef.current;
                              if (el && typeof el.scrollIntoView === 'function') {
                                el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                              }
                            }, 100)
                          }}
                        >
                          Edit
                        </Button>
                        <Button
                          size="small"
                          variant="text"
                          color="error"
                          startIcon={<DeleteIcon />}
                          disabled={!canDelete(idx) || saving}
                          onClick={() => handleDeleteRow(idx)}
                        >
                          Delete
                        </Button>
                      </Box>
                    </Stack>
                  </CardContent>
                </Card>
                );
              })}
            </Stack>
            
            {/* Desktop view - table with summary columns only */}
            <Box sx={{ display: { xs: 'none', sm: 'block' } }}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>#</TableCell>
                    {(() => {
                      const summaryFields = getSummaryFields(fields || [], 3);
                      return summaryFields.map((f) => (
                        <TableCell key={f.key}>{f.label}</TableCell>
                      ));
                    })()}
                    {hasDomesticWorkers && <TableCell>Beneficiary</TableCell>}
                    <TableCell align="right">Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {savedRows.map((row, idx) => (
                    <TableRow key={`row-${idx}`}>
                      <TableCell>{idx + 1}</TableCell>
                      {(() => {
                        const summaryFields = getSummaryFields(fields || [], 3);
                        return summaryFields.map((f) => (
                          <TableCell key={f.key}>
                            {row?.[f.key] !== undefined && row?.[f.key] !== null && row?.[f.key] !== '' 
                              ? truncateText(row?.[f.key], 30)
                              : '-'
                            }
                          </TableCell>
                        ));
                      })()}
                      {hasDomesticWorkers && (
                        <TableCell>
                          {String(row?.relationship_to_you ?? '').toLowerCase() === 'domestic_worker' && row?.beneficiary_first_name
                            ? (
                              <Chip
                                size="small"
                                color="success"
                                variant="outlined"
                                label={`${row.beneficiary_first_name} ${row.beneficiary_last_name ?? ''}`.trim()}
                              />
                            )
                            : String(row?.relationship_to_you ?? '').toLowerCase() === 'domestic_worker'
                            ? <Chip size="small" color="warning" variant="outlined" label="No beneficiary" />
                            : null
                          }
                        </TableCell>
                      )}
                      <TableCell align="right">
                        <IconButton
                          size="small"
                          onClick={() => {
                            setSaveError(null);
                            setEditIndex(idx);
                            setValue(`${sectionKey}Editor`, savedRows[idx] || {}, { shouldValidate: true, shouldDirty: true });
                            setTimeout(() => {
                              const el = editorRef.current;
                              if (el && typeof el.scrollIntoView === 'function') {
                                el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                              }
                            }, 100)
                          }}
                        >
                          <EditIcon fontSize="small" />
                        </IconButton>
                        <IconButton
                          size="small"
                          color="error"
                          disabled={!canDelete(idx) || saving}
                          onClick={() => handleDeleteRow(idx)}
                        >
                          <DeleteIcon fontSize="small" />
                        </IconButton>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Box>
          </Box>
          );
        })()}

        {/* Funeral category counters */}
        {funeralCategoryLimits && Object.keys(funeralCategoryLimits).length > 0 && (
          <Box sx={{ mt: 1 }}>
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
              {Object.entries(funeralCategoryLimits).map(([category, maxAllowed]) => {
                const count = savedRows.filter((r) => toNedbankCategory(r.relationship_to_you ?? '') === category).length;
                const atMax = count >= maxAllowed;
                return (
                  <Chip
                    key={category}
                    size="small"
                    label={`${category}: ${count} of ${maxAllowed} added`}
                    color={atMax ? 'error' : 'default'}
                    variant={atMax ? 'filled' : 'outlined'}
                  />
                );
              })}
            </Stack>
          </Box>
        )}
      </Stack>
    </FormProvider>
  );
}

export default RepeaterEditor;
