import { Fragment, useState, useEffect, useCallback, useMemo, useRef, type ChangeEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm, useFieldArray, FormProvider, Controller } from 'react-hook-form';
import {
  Box,
  Typography,
  Paper,
  Stepper,
  Step,
  StepLabel,
  Button,
  Stack,
  Card,
  CardContent,
  Alert,
  CircularProgress,
  Skeleton,
  TextField,
  Autocomplete,
  FormControl,
  FormLabel,
  InputLabel,
  Select,
  MenuItem,
  Divider,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Switch,
  FormControlLabel,
  RadioGroup,
  Radio,
  FormHelperText,
  Tabs,
  Tab,
  LinearProgress,
  Chip,
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
  IconButton,
  InputAdornment,
  Backdrop
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import SaveIcon from '@mui/icons-material/Save';
import SendIcon from '@mui/icons-material/Send';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import NedAccessLoadingScreen from '../components/NedAccessLoadingScreen';
import { DocumentPreview } from '../components/DocumentPreview';
import { 
  AccountBalance as AccountBalanceIcon,
  Favorite as FavoriteIcon,
  Shield as ShieldIcon,
  AccountBalanceWallet as AccountBalanceWalletIcon,
  Assessment as AssessmentIcon,
  Security as SecurityIcon,
  CreditCard as CreditCardIcon,
} from '@mui/icons-material';
import { AgentApi, ProductsApi, LookupsApi, FormsApi, UploadsApi, DocumentsApi, ApplicationsApi, AgentProfileApi, FuneralApi } from '../lib/api';
import logger from '../lib/logger';
import SignatureField from '../components/SignatureField';
import { DependentDropdownField } from '../components/DependentDropdownField';
import { ModalGroupField } from '../components/ModalGroupField';
import PlainStateFieldRenderer from '../adapters/FieldRenderingAdapter';
import MultiGroupSection from '../components/MultiGroupSection';
import { useNotificationHelpers } from '../contexts/NotificationContext';
import { useIsMobile } from '../hooks/useResponsive';
import { useFormVisibility } from '../hooks/useFormVisibility';
import { useNetSalaryCalculation } from '../hooks/useNetSalaryCalculation';
import { useVafFinanceCalculations } from '../hooks/useVafFinanceCalculations';
import { useVafNetSalaryCalculation } from '../hooks/useVafNetSalaryCalculation';
import { useFeatureFlag } from '../hooks/useFeatureFlags';
import { useFuneralApi, mapCategoryToNedbank, type FixedSectionEligibility } from '../hooks/useFuneralApi';
import { useLifeCoverApi } from '../hooks/useLifeCoverApi';
import { validateAnswerKeys, pruneStaleAnswerKeys, validateFormSection, validateFormSubmission, formatValidationErrors, scrollToFirstError } from '../lib/formValidation';
import { parseValidationError } from '../lib/validationErrorParser';
import { evaluateCondition, isFieldVisible } from '../lib/formConditions';
import { calculateTotalPremium } from '../lib/funeralPremiumCalculator';
import {
  extractSchemaDefaults,
  mergeDefaultsWithAnswers,
  flattenScalarFieldMap,
  getFormSections,
  getTodayDateString,
  resolveSignatureDateFieldKey,
  fieldExistsInSchema,
} from '../lib/formSchemaUtils';
import type { FormJson, DocumentDefinition } from '../types/form';
import { useAuthStore } from '../app/auth';
import { extractDOBFromNamibianID, validateDOBMatchesID, isValidNamibianID } from '../lib/idNumberUtils';
import { formatDateDMY } from '../lib/date';
import FinancialSummaryGrid from '../components/FinancialSummaryGrid';
import ReviewQuoteSection from '../components/ReviewQuoteSection';
import { FamilyPackageEditor } from '../components/FamilyPackageEditor';

// Map icon names from JSON to actual MUI icon components
const PRODUCT_ICON_MAP: Record<string, React.ComponentType<any>> = {
  AccountBalance: AccountBalanceIcon,
  Favorite: FavoriteIcon,
  Shield: ShieldIcon,
  AccountBalanceWallet: AccountBalanceWalletIcon,
  Assessment: AssessmentIcon,
  Security: SecurityIcon,
  CreditCard: CreditCardIcon,
};

// Helper to get icon component
function getProductIcon(iconName?: string) {
  if (!iconName) return AccountBalanceIcon; // default
  return PRODUCT_ICON_MAP[iconName] || AccountBalanceIcon;
}

/** Map backend Zod draft-save errors to user-facing section messages */
function humanizeDraftFieldError(path: string, messages: string[]): string {
  const lower = path.toLowerCase();
  if (lower.includes('work_contact_number')) {
    return 'Work Contact Number (HR or Line Manager) must be exactly 10 digits';
  }
  if (lower.includes('email')) {
    return 'Work Contact Email must be a valid address that includes @';
  }
  const first = messages.find((m) => typeof m === 'string' && m.trim()) || 'Invalid value';
  return `${path}: ${first}`;
}

// ── Family Supporter Benefit — cover cap helpers ──────────────────────────────

const FS_AMOUNT_VALUES = ['500', '1000', '1500', '2000', '2500'];
const FS_PERIOD_VALUES = ['3_months', '6_months', '9_months', '12_months'];

const FS_AMOUNT_LABELS: Record<string, string> = {
  '500':  'N$500 per month',
  '1000': 'N$1,000 per month',
  '1500': 'N$1,500 per month',
  '2000': 'N$2,000 per month',
  '2500': 'N$2,500 per month',
};

const FS_PERIOD_LABELS: Record<string, string> = {
  '3_months':  '3 months',
  '6_months':  '6 months',
  '9_months':  '9 months',
  '12_months': '12 months',
};

function computeFamilySupporterOptions(headroom: number) {
  // Keep amounts where at least the minimum period (3 months) fits within headroom
  const amounts = FS_AMOUNT_VALUES.filter(a => Number(a) * 3 <= headroom);
  // Keep periods where the chosen monthly amount fits within headroom
  const periodsFor = (amount: string) =>
    FS_PERIOD_VALUES.filter(p => Number(amount) * Number(p.split('_')[0]) <= headroom);
  return {
    amounts: amounts.map(v => ({ value: v, label: FS_AMOUNT_LABELS[v] ?? v })),
    periodsFor: (amount: string) =>
      periodsFor(amount).map(v => ({ value: v, label: FS_PERIOD_LABELS[v] ?? v })),
    disabled: amounts.length === 0,
  };
}

// Wrapper for DependentDropdownField that works with plain state (non-react-hook-form)
function DependentDropdownFieldWrapper({ 
  field, 
  fieldPath, 
  formData, 
  onFieldChange 
}: { 
  field: any; 
  fieldPath: string; 
  formData: Record<string, any>; 
  onFieldChange: (path: string, value: any) => void;
}) {
  const parentFieldPath = (field as any).dependsOn;
  const rawParentValue = formData[parentFieldPath];
  const prevParentValueRef = useRef<string | undefined>(undefined);

  const isBankParent = parentFieldPath?.endsWith('.bank');
  const { data: bankOptions } = useQuery({
    queryKey: ['lookups', 'bank_name'],
    queryFn: async () => (await LookupsApi.list('bank_name')).data || [],
    enabled: isBankParent && !!rawParentValue,
    staleTime: 10 * 60 * 1000,
  });

  const parentValue = useMemo(() => {
    if (!rawParentValue) return rawParentValue;
    if (!isBankParent) return rawParentValue;
    const banks = bankOptions || [];
    if (banks.some((b: any) => b.value === rawParentValue)) return rawParentValue;
    const byLabel = banks.find((b: any) => b.label === rawParentValue);
    if (byLabel) return byLabel.value;
    if (rawParentValue === 'Nedbank Namibia') return 'Nedbank';
    return rawParentValue;
  }, [rawParentValue, isBankParent, bankOptions]);

  const currentValue = formData[fieldPath] || '';

  const { data, isLoading, isError } = useQuery({
    queryKey: ['lookups', field.optionsCategory, parentValue],
    queryFn: async () => {
      if (!field.optionsCategory) return [];
      try {
        const response = await LookupsApi.list(field.optionsCategory, '', parentValue || undefined);
        return response.data || [];
      } catch (err: any) {
        if (err?.response?.status === 404) return [];
        throw err;
      }
    },
    enabled: !!field.optionsCategory && !!parentValue,
    staleTime: 5 * 60 * 1000,
  });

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
      onFieldChange(fieldPath, '');
      if ((field as any).autoFillTarget) {
        onFieldChange((field as any).autoFillTarget, '');
      }
    }
    prevParentValueRef.current = parentValue;
  }, [parentValue, fieldPath, field, onFieldChange]);

  if (!parentValue) {
    return (
      <FormControl fullWidth>
        <InputLabel>{field.label}</InputLabel>
        <Select value="" fullWidth disabled label={field.label}>
          <MenuItem value="">
            <em>Select {parentFieldPath?.split('.').pop() || 'parent'} first</em>
          </MenuItem>
        </Select>
        <FormHelperText>{field.helperText || `Select ${parentFieldPath?.split('.').pop() || 'bank'} first to see branches`}</FormHelperText>
      </FormControl>
    );
  }

  const branchHelperText = isError
    ? 'Unable to load branches. Please try again.'
    : (!isLoading && options.length === 0)
      ? 'No branches found for the selected bank. Please contact support if this persists.'
      : field.helperText;

  return (
    <FormControl fullWidth error={isError || (!isLoading && options.length === 0 && field.required)}>
      <InputLabel>{field.label}</InputLabel>
      <Select
        value={currentValue}
        onChange={(e) => {
          const newValue = e.target.value;
          onFieldChange(fieldPath, newValue);
          
          // Auto-fill target field if configured
          if ((field as any).autoFillTarget) {
            const selectedOption = options.find(opt => opt.value === newValue);
            if (selectedOption) {
              // Extract branch name from label (e.g., "Main Branch (500)" -> "Main Branch")
              const extractedLabel = selectedOption.label.replace(/\s*\([^)]*\)\s*$/, '').trim();
              onFieldChange((field as any).autoFillTarget, extractedLabel);
            }
          }
        }}
        label={field.label}
        disabled={isLoading || field.readonly === true}
      >
        {options.length === 0 && !isLoading ? (
          <MenuItem value="" disabled>
            <em>No branches available</em>
          </MenuItem>
        ) : (
          options.map((option) => (
            <MenuItem key={option.value} value={option.value}>
              {option.label}
            </MenuItem>
          ))
        )}
      </Select>
      {branchHelperText && <FormHelperText>{branchHelperText}</FormHelperText>}
    </FormControl>
  );
}

// Resolves a field's effective max, honouring maxFromField when present
function resolveFieldMax(field: any, formData: Record<string, any>): any {
  if (!field.maxFromField) return field;
  const resolved = Number(formData[field.maxFromField]);
  if (!resolved || isNaN(resolved)) return field;
  const effectiveMax = field.max !== undefined ? Math.min(field.max, resolved) : resolved;
  return { ...field, max: effectiveMax };
}

// Handler for numeric field changes - prevents negative values and validates min/max
function handleNumericChange(
  e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  field: any,
  onChange: (value: any) => void
) {
  let value = e.target.value;
  
  // Allow empty
  if (value === '') {
    onChange('');
    return;
  }
  
  // Only allow numeric characters, decimal point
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

// Handler for numeric field blur - ensures valid value
function handleNumericBlur(
  currentValue: any,
  field: any,
  onChange: (value: any) => void
) {
  const incomePayslipZeroFillKeys = new Set([
    'gross_monthly_salary',
    'permanent_allowances',
    'pension_or_retirement_annuities',
    'thirteenth_cheque_bonus',
    'disability_grant',
    'overtime_and_non_recurring_income',
    'commission_six_months_average',
    'maintenance',
    'rental_income',
    'other_income',
    'taxation',
    'union_fees',
    'pension_provident',
    'medical_aid',
    'assurance',
    'payslip_admin_orders',
    'garnishee_orders',
    'other_deductions',
    'housing_deductions',
    'vehicle_deductions',
    'non_current_month_deductions',
  ]);

  // Income/Payslip restore 0; other sections stay blank so required * can fail
  if (currentValue === '' || currentValue === null || currentValue === undefined) {
    if (incomePayslipZeroFillKeys.has(field.key)) {
      onChange(field.min !== undefined ? field.min : 0);
      return;
    }
    onChange('');
    return;
  }
  
  // Parse to number (handles both string and number inputs)
  const numValue = typeof currentValue === 'string' ? parseFloat(currentValue) : currentValue;
  
  if (isNaN(numValue)) {
    if (incomePayslipZeroFillKeys.has(field.key)) {
      onChange(field.min !== undefined ? field.min : 0);
      return;
    }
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

// DropdownField component that handles both static options and lookup data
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

function RepeaterRadioField({ field, value, onChange, disabled }: {
  field: any;
  value: any;
  onChange: (value: any) => void;
  disabled?: boolean;
}) {
  const { data: lookupOptions = [] } = useQuery({
    queryKey: ['lookups', field.optionsCategory],
    queryFn: async () => {
      if (!field.optionsCategory) return [];
      const response = await LookupsApi.list(field.optionsCategory);
      return response.data || [];
    },
    enabled: !!field.optionsCategory,
  });

  const rawOptions = field.optionsCategory && lookupOptions.length > 0
    ? lookupOptions.map((o: any) => ({
        value: o.value ?? o.key ?? o.id ?? o.label,
        label: o.label ?? String(o.value ?? o.key ?? o.id)
      }))
    : (Array.isArray(field.options) ? field.options : []);

  const seen = new Set<string | number>();
  const options = rawOptions.filter((option: any) => {
    const val = option.value ?? option;
    if (seen.has(val)) return false;
    seen.add(val);
    return true;
  });

  return (
    <FormControl component="fieldset" disabled={disabled} fullWidth size="small">
      <FormLabel component="legend" sx={{ fontSize: '0.875rem', mb: 0.5 }}>
        {field.label}
      </FormLabel>
      <RadioGroup
        row
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((opt: any) => (
          <FormControlLabel
            key={opt.value}
            value={opt.value}
            control={<Radio size="small" />}
            label={opt.label}
            disabled={disabled}
          />
        ))}
      </RadioGroup>
    </FormControl>
  );
}

// Helper function to deep compare arrays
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

// Static fallback for ageRangeMin per category — used before the Nedbank API cache is populated
const CATEGORY_AGE_RANGE_MIN_FALLBACK_PAGE: Record<string, number> = {
  Sibling: 0,
  Cousin: 0,
  Relatives: 0,
  DomesticWorker: 15,
  Child: 0,
};

// Repeater Editor component for adding multiple rows
function RepeaterEditor({ 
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
}: { 
  applicationId: string | number; 
  sectionKey: string; 
  itemLabel?: string;
  fields: any[]; 
  initialItems?: any[];
  formData: Record<string, any>;
  onDataChange?: (sectionKey: string, data: any[]) => void;
  maxItems?: number;
  /** Optional per-row save callback (used by funeral dependants for live API hits). */
  onCellSaved?: (params: { rowIndex: number; fieldKey: string; row: Record<string, any> }) => void;
  /** Per-row dynamic dropdown options keyed by rowIndex -> fieldKey -> options. */
  dynamicOptions?: Record<number, Record<string, Array<{ value: string; label: string }>>>;
  /** Minimum number of rows that must remain; delete is disabled when at this limit. */
  minItems?: number;
  /** Async validation called on Add/Update press before committing; returns error string or null. */
  onValidateDependant?: (row: Record<string, any>, existingRows: Record<string, any>[], editIndex: number | null) => Promise<string | null>;
  /** Funeral: fetch Nedbank relationship types when category + DOB + gender are all filled. */
  onFetchRelationTypes?: (params: { category: string; dob: string; gender: string }) => Promise<Array<{ code: string; description: string }> | { error: string } | null>;
  /** Funeral: max allowed count per Nedbank category (e.g. { Spouse: 1, Child: 7 }). */
  funeralCategoryLimits?: Record<string, number>;
  /** Funeral: minimum age per Nedbank category — used to make id_number optional for minors. */
  funeralCategoryAgeRangeMin?: Record<string, number>;
  /** Main member's ID number — passed to ModalGroupField for beneficiary ID uniqueness check. */
  mainMemberIdNumber?: string;
}) {
  const methods = useForm();
  const { control, reset, getValues, setValue, watch } = methods as any;
  const { fields: items, append, replace, update } = useFieldArray({ control, name: `${sectionKey}Items` });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveOk, setSaveOk] = useState<string | null>(null);
  const [saveLoading, setSaveLoading] = useState(false);
  const [savedRows, setSavedRows] = useState<any[]>(Array.isArray(initialItems) ? initialItems : []);
  const editorRef = useRef<HTMLDivElement | null>(null);
  const [editIndex, setEditIndex] = useState<number | null>(null);
  const [editingCell, setEditingCell] = useState<{rowIndex: number, fieldKey: string} | null>(null);
  const hasLocalEdits = useRef(false);
  const previousInitialItems = useRef<any[]>(Array.isArray(initialItems) ? initialItems : []);
  const isSyncingFromProps = useRef(false);

  // ── Funeral relationship type state ────────────────────────────────────────
  const [relationTypeOptions, setRelationTypeOptions] = useState<Array<{ code: string; description: string }>>([]);
  const [relationTypeLoading, setRelationTypeLoading] = useState(false);
  const [relationTypeError, setRelationTypeError] = useState<string | null>(null);

  // Watch the three fields that together trigger a DependentList API call
  const watchedCategory = onFetchRelationTypes ? watch(`${sectionKey}Editor.relationship_to_you`) : undefined;
  const watchedDob = onFetchRelationTypes ? watch(`${sectionKey}Editor.date_of_birth`) : undefined;
  const watchedGender = onFetchRelationTypes ? watch(`${sectionKey}Editor.gender`) : undefined;

  // Stable ref so the effect doesn't capture a stale callback closure
  const onFetchRelationTypesRef = useRef(onFetchRelationTypes);
  useEffect(() => { onFetchRelationTypesRef.current = onFetchRelationTypes; }, [onFetchRelationTypes]);

  useEffect(() => {
    if (!onFetchRelationTypes) return;

    setRelationTypeOptions([]);
    setRelationTypeError(null);
    // Preserve any already-saved code so it can be restored if still valid after fetch
    const existingCode = getValues(`${sectionKey}Editor.relationship_code`) || '';
    setValue(`${sectionKey}Editor.relationship_code`, '');
    setValue(`${sectionKey}Editor.relationship_description`, '');

    if (!watchedCategory || !watchedDob || !watchedGender) return;

    let cancelled = false;
    setRelationTypeLoading(true);
    onFetchRelationTypesRef.current!({ category: watchedCategory, dob: watchedDob, gender: watchedGender })
      .then((result) => {
        if (cancelled) return;
        if (result && 'error' in result) {
          setRelationTypeError(result.error);
          setRelationTypeOptions([]);
          return;
        }
        const opts = result ?? [];
        setRelationTypeError(null);
        setRelationTypeOptions(opts);
        // When editing an existing row, restore the pre-saved code if it is still valid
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

  // Maps a form category value (lowercase) to the Nedbank display name for counters
  const toNedbankCategory = (raw: string): string => {
    const MAP: Record<string, string> = {
      spouse: 'Spouse', child: 'Child', parent: 'Parent',
      grandparent: 'Grandparent', relatives: 'Relatives',
      sibling: 'Sibling', cousin: 'Cousin', domestic_worker: 'DomesticWorker',
    };
    return MAP[String(raw).toLowerCase()] ?? raw;
  };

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
        const childFields: any[] = (f as any).fields ?? [];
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

    const isDobLockedByNamibianId = field.key === 'date_of_birth' && isValidNamibianID(savedRows[rowIndex]?.id_number || '');
    if (!isEditing || field.readonly === true || isDobLockedByNamibianId) {
      return (
        <TableCell 
          key={field.key}
          onClick={field.readonly === true || isDobLockedByNamibianId ? undefined : () => setEditingCell({ rowIndex, fieldKey: field.key })}
          sx={field.readonly === true || isDobLockedByNamibianId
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
              // When a valid Namibian ID is entered, derive DOB from it and lock the field.
              // Alphanumeric IDs (passport / birth certificate) leave DOB freely editable.
              if (field.key === 'id_number' && isValidNamibianID(e.target.value)) {
                const dobField = fields.find((f: any) => f.key === 'date_of_birth');
                if (dobField) {
                  const extracted = extractDOBFromNamibianID(e.target.value);
                  if (extracted) updatedRows[rowIndex]['date_of_birth'] = extracted;
                }
              }
              setSavedRows(updatedRows);
              hasLocalEdits.current = true;
            }}
            slotProps={{ htmlInput: field.type === 'alphanumeric' ? { pattern: '[a-zA-Z0-9]*' } : {} }}
            inputProps={{ maxLength: field.maxLength }}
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
                resolveFieldMax(field, formData),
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
              handleNumericChange(e, resolveFieldMax(field, formData), (value) => {
                const updatedRows = [...savedRows];
                if (!updatedRows[rowIndex]) {
                  updatedRows[rowIndex] = {};
                }
                updatedRows[rowIndex] = { ...updatedRows[rowIndex], [field.key]: value };
                setSavedRows(updatedRows);
                hasLocalEdits.current = true;
              });
            }}
            slotProps={{
              htmlInput: { inputMode: 'decimal' as const, pattern: '[0-9]*' },
              input: field.format === 'currency' ? {
                startAdornment: <InputAdornment position="start">N$</InputAdornment>
              } : undefined
            }}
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
      const rowDyn = dynamicOptions?.[rowIndex]?.[field.key];
      const fieldForRender = rowDyn && rowDyn.length > 0
        ? { ...field, options: rowDyn, optionsCategory: undefined }
        : field;
      return (
        <TableCell key={field.key} sx={{ p: 0 }}>
          <DropdownField
            field={fieldForRender}
            value={cellValue}
            onChange={(newValue) => handleCellSave(rowIndex, field.key, newValue)}
          />
        </TableCell>
      );
    }

    if (field.type === 'radio') {
      return (
        <TableCell key={field.key} sx={{ p: 0.5 }}>
          <RepeaterRadioField
            field={field}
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
            setSavedRows(updatedRows);
            hasLocalEdits.current = true;
          }}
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
                
                // For repeater fields, watch the editor data to make visibility reactive
                const editorData = watch(`${sectionKey}Editor`) || {};
                const visible = isFieldVisible(field, editorData, []);
                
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
                            inputProps={{ maxLength: field.maxLength }}
                            helperText={(field as any).helperText}
                            onChange={(e) => {
                              controllerField.onChange(e);
                              // When a valid Namibian ID is entered, derive DOB from it and lock the field.
                              // Alphanumeric IDs (passport / birth certificate) leave DOB freely editable.
                              if (field.key === 'id_number' && isValidNamibianID(e.target.value)) {
                                const dobField = fields.find((f: any) => f.key === 'date_of_birth');
                                if (dobField) {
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
                            onChange={(e) => handleNumericChange(e, resolveFieldMax(field, formData), controllerField.onChange)}
                            onBlur={() => handleNumericBlur(controllerField.value, resolveFieldMax(field, formData), controllerField.onChange)}
                            required={field.required}
                            disabled={field.readonly === true}
                            sx={field.readonly ? { 
                              bgcolor: 'grey.200',
                              '& .MuiInputBase-input': { cursor: 'not-allowed' }
                            } : undefined}
                            slotProps={{
                              htmlInput: { inputMode: 'decimal' as const, pattern: '[0-9]*' },
                              input: field.format === 'currency' ? {
                                startAdornment: <InputAdornment position="start">N$</InputAdornment>
                              } : undefined
                            }}
                          />
                        )}
                      />
                    )}
                    {field.type === 'date' && (
                      <Controller
                        name={fieldPath}
                        control={control}
                        defaultValue=""
                        render={({ field: controllerField }) => {
                          const isDobLockedInEditor = field.key === 'date_of_birth' && isValidNamibianID(editorData.id_number || '');
                          const isLocked = field.readonly === true || isDobLockedInEditor;
                          return (
                            <TextField
                              {...controllerField}
                              fullWidth
                              type="date"
                              label={field.label}
                              required={field.required}
                              disabled={isDobLockedInEditor}
                              helperText={isDobLockedInEditor ? 'Locked — derived from Namibian ID' : (field as any).helperText}
                              sx={isLocked ? {
                                bgcolor: 'grey.100',
                                '& .MuiInputBase-input': { cursor: 'not-allowed', pointerEvents: 'none' }
                              } : undefined}
                              slotProps={{
                                inputLabel: { shrink: true },
                                htmlInput: {
                                  ...(field.maxAge !== undefined ? { max: new Date().toISOString().split('T')[0] } : {}),
                                  ...(isLocked ? { readOnly: true } : {}),
                                },
                              }}
                              onChange={(e) => {
                                controllerField.onChange(e);
                                if (onCellSaved) {
                                  const rowIndex = editIndex !== null ? editIndex : savedRows.length;
                                  const currentData = getValues(`${sectionKey}Editor`) || {};
                                  try {
                                    onCellSaved({ rowIndex, fieldKey: field.key, row: { ...currentData, [field.key]: e.target.value } });
                                  } catch (e) {}
                                }
                              }}
                            />
                          );
                        }}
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
                              const rowDyn = dynamicOptions?.[targetRow]?.[field.key];
                              const fieldForRender = rowDyn && rowDyn.length > 0
                                ? { ...field, options: rowDyn, optionsCategory: undefined }
                                : field;
                              return (
                                <DropdownField
                                  field={fieldForRender}
                                  value={controllerField.value}
                                  onChange={(newValue) => {
                                    controllerField.onChange(newValue);
                                    if (onCellSaved) {
                                      const rowIndex = editIndex !== null ? editIndex : savedRows.length;
                                      const currentData = getValues(`${sectionKey}Editor`) || {};
                                      try {
                                        onCellSaved({ rowIndex, fieldKey: field.key, row: { ...currentData, [field.key]: newValue } });
                                      } catch (e) {}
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
                    {field.type === 'radio' && (
                      <Controller
                        name={fieldPath}
                        control={control}
                        defaultValue=""
                        render={({ field: controllerField }) => (
                          <RepeaterRadioField
                            field={field}
                            value={controllerField.value}
                            onChange={controllerField.onChange}
                            disabled={field.readonly === true}
                          />
                        )}
                      />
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
                            slotProps={{ htmlInput: { pattern: '[a-zA-Z0-9]*' } }}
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
                          value={watch(`${sectionKey}Editor.relationship_code`) || ''}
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
                      {!relationTypeLoading && relationTypeError && (
                        <Typography variant="caption" color="error.main" sx={{ mt: 0.5, display: 'block' }}>
                          {relationTypeError}
                        </Typography>
                      )}
                      {!relationTypeLoading && !relationTypeError && watchedCategory && watchedDob && watchedGender && relationTypeOptions.length === 0 && (
                        <Typography variant="caption" color="warning.main" sx={{ mt: 0.5, display: 'block' }}>
                          No relationship types available for this combination.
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

                    // Include relationship fields set by the dynamic dropdown (not in schema fields)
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
                    
                    // Validate ALL required fields that are currently visible in the editor
                    const visibleFields = (fields || []).filter((f) => isFieldVisible(f as any, coerced, undefined));

                    const missingRequired = visibleFields.filter((f) => {
                      if (!f.required) return false;
                      const v = coerced?.[f.key];
                      return v === undefined || v === null || String(v).trim() === '';
                    });
                    
                    if (missingRequired.length > 0) {
                      setSaveError(`Please fill in required fields: ${missingRequired.map(f => f.label).join(', ')}`);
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

                    // modal_group completeness check — all required child fields must be present
                    const incompleteModal = visibleFields.find((f) => {
                      if (f.type !== 'modal_group') return false;
                      const childFields: any[] = (f as any).fields ?? [];
                      return childFields
                        .filter((c: any) => c.required)
                        .some((c: any) => {
                          const v = coerced?.[c.key];
                          return v === undefined || v === null || String(v).trim() === '';
                        });
                    });
                    if (incompleteModal) {
                      setSaveError(`Please complete the "${incompleteModal.label}" section by clicking the Nominate Beneficiary button`);
                      return;
                    }

                    // ID number minimum length (applies to all sections that have an id_number field)
                    const idNumValue: string = String(coerced.id_number || '').trim();
                    if (idNumValue && idNumValue.length < 5) {
                      setSaveError('ID / Passport / Birth Certificate number must be at least 5 characters');
                      return;
                    }

                    // DOB must match the Namibian ID when a valid one is present
                    if (isValidNamibianID(idNumValue)) {
                      const expectedDob = extractDOBFromNamibianID(idNumValue);
                      if (expectedDob && coerced.date_of_birth !== expectedDob) {
                        setSaveError('Date of birth does not match the Namibian ID number');
                        return;
                      }
                    }

                    const commitRow = () => {
                      // Auto-assign a stable sequential ID for dependant rows
                      const rowToCommit = sectionKey === 'dependants'
                        ? {
                            ...coerced,
                            dependant_id: editIndex !== null
                              ? (savedRows[editIndex]?.dependant_id || `DEPENDENT${editIndex + 1}`)
                              : `DEPENDENT${savedRows.length + 1}`,
                          }
                        : coerced;

                      let committedRowIndex: number;
                      if (editIndex !== null) {
                        update(editIndex, rowToCommit);
                        const next = [...(savedRows || items.map((x: any) => x))];
                        next[editIndex] = rowToCommit;
                        setSavedRows(next);
                        hasLocalEdits.current = true;
                        committedRowIndex = editIndex;
                      } else {
                        append(rowToCommit);
                        const next = [...(savedRows || items.map((x: any) => x)), rowToCommit];
                        setSavedRows(next);
                        hasLocalEdits.current = true;
                        committedRowIndex = next.length - 1;
                      }
                      if (onCellSaved) {
                        for (const k of Object.keys(rowToCommit)) {
                          try {
                            onCellSaved({ rowIndex: committedRowIndex, fieldKey: k, row: rowToCommit });
                          } catch (e) {
                            logger.warn('REPEATER_EDITOR', 'onCellSaved (commit) failed', { error: (e as Error).message });
                          }
                        }
                      }
                      setSaveError(null);
                      setValue(`${sectionKey}Editor`, {});
                      setEditIndex(null);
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
                          // non-blocking — allow commit if API fails
                          commitRow();
                        })
                        .finally(() => setSaveLoading(false));
                    } else {
                      commitRow();
                    }
                  }}
                  disabled={saveLoading || relationTypeLoading || (() => {
                    // Standard maxItems check
                    const maxReached = editIndex === null && !!maxItems && savedRows.length >= maxItems;
                    if (maxReached) return true;
                    
                    // Special check for dependants section: limit domestic workers to 5
                    if (sectionKey === 'dependants') {
                      const currentEditorData = watch(`${sectionKey}Editor`) || {};
                      const isCurrentRowDomesticWorker = currentEditorData.relationship_to_you === 'employee';
                      
                      // Count existing domestic workers (exclude the row being edited if applicable)
                      const existingDomesticWorkers = savedRows.filter((row: any, idx: number) => {
                        // Skip the row being edited (we'll check that separately)
                        if (editIndex !== null && idx === editIndex) return false;
                        return row.relationship_to_you === 'employee';
                      });
                      
                      // If adding a new domestic worker OR changing a non-domestic-worker to domestic worker
                      if (isCurrentRowDomesticWorker && existingDomesticWorkers.length >= 5) {
                        return true;
                      }
                    }
                    
                    return false;
                  })()}
                >
                  {saveLoading
                    ? 'Checking...'
                    : editIndex === null ? `Add ${itemLabel || 'Row'}` : `Update ${itemLabel || 'Row'}`}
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
                    setEditIndex(null); 
                  }}
                >
                  Clear
                </Button>
              </Stack>
              
              {sectionKey === 'dependants' && (() => {
                const currentEditorData = watch(`${sectionKey}Editor`) || {};
                const isCurrentRowDomesticWorker = currentEditorData.relationship_to_you === 'employee';
                
                const existingDomesticWorkers = savedRows.filter((row: any, idx: number) => {
                  if (editIndex !== null && idx === editIndex) return false;
                  return row.relationship_to_you === 'employee';
                });
                
                if (isCurrentRowDomesticWorker && existingDomesticWorkers.length >= 5) {
                  return (
                    <Alert severity="warning" sx={{ mt: 1 }}>
                      Maximum of 5 domestic workers reached. You cannot add more domestic workers.
                    </Alert>
                  );
                }
                return null;
              })()}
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

          // Helper: Truncate text for display
          const truncateText = (text: any, maxLength: number = 30) => {
            const str = String(text ?? '');
            if (str.length <= maxLength) return str;
            return str.substring(0, maxLength) + '...';
          };

          // True if any saved row is a domestic worker (beneficiary chip column needed)
          const hasDomesticWorkers = savedRows.some(
            (r) => String(r?.relationship_to_you ?? '').toLowerCase() === 'domestic_worker'
          );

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

interface Client {
  id: number;
  email: string;
  firstName: string;
  lastName: string;
  cellPhone: string;
}

interface Product {
  id?: number;
  key: string;
  name: string;
  description?: string;
}

// Document upload component for agent applications
function AgentDocumentUpload({ 
  applicationId, 
  docDef,
  formData 
}: { 
  applicationId: string | number; 
  docDef: any;
  formData: Record<string, any>;
}) {
  const [uploadStatus, setUploadStatus] = useState<'idle' | 'uploading' | 'success' | 'error'>('idle');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [documentId, setDocumentId] = useState<number | null>(null);
  const { showSuccess, showError } = useNotificationHelpers();
  const queryClient = useQueryClient();
  
  // Query existing documents for this application
  const { 
    data: existingDocs, 
    isLoading: documentsLoading 
  } = useQuery({
    queryKey: ['applicationDocuments', applicationId],
    queryFn: async () => {
      const { data } = await ApplicationsApi.listDocuments(String(applicationId));
      return data.items || [];
    },
    enabled: !!applicationId,
    staleTime: 30000, // 30 seconds
  });
  
  // Find matching document for this doc key
  const existingDoc = useMemo(() => {
    return existingDocs?.find((d: any) => d.doc_key === docDef.key);
  }, [existingDocs, docDef.key]);
  
  // Initialize state from existing document
  useEffect(() => {
    if (existingDoc && !documentId) {
      setUploadStatus('success');
      setDocumentId(existingDoc.id);
      logger.debug('AGENT_DOC_UPLOAD', 'Document already uploaded', { 
        label: docDef.label, 
        documentId: existingDoc.id 
      });
    }
  }, [existingDoc, documentId, docDef.label]);
  
  // Evaluate if document is required based on form state
  const isRequired = useMemo(() => {
    if (docDef.required) return true;
    if (docDef.requiredWhen) {
      return evaluateCondition(docDef.requiredWhen, formData);
    }
    return false;
  }, [docDef, formData]);

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate file type
    if (docDef.accept && !docDef.accept.includes(file.type)) {
      showError('Invalid File Type', `Please upload: ${docDef.accept.join(', ')}`);
      return;
    }

    // Validate file size
    const maxBytes = (docDef.maxSizeMB || 10) * 1024 * 1024;
    if (file.size > maxBytes) {
      showError('File Too Large', `Maximum size: ${docDef.maxSizeMB || 10}MB`);
      return;
    }

    setUploadStatus('uploading');
    setUploadProgress(0);
    setErrorMessage(null);

    try {
      // Step 1: Upload file to blob storage (get tempId)
      logger.info('AGENT_DOC_UPLOAD', 'Uploading file', {
        fileName: file.name,
        fileSize: file.size,
        fileType: file.type,
        docKey: docDef.key
      });

      const uploadResponse = await UploadsApi.uploadLocal(file);
      const { tempId, mimeType, sizeBytes } = uploadResponse;
      const tempIdNum = Number(tempId); // Convert string to number

      setUploadProgress(50);

      logger.info('AGENT_DOC_UPLOAD', 'File uploaded, registering document', {
        tempId: tempIdNum,
        mimeType,
        sizeBytes,
        applicationId,
        docKey: docDef.key
      });

      // Step 2: Register document with application
      const reg = await DocumentsApi.register(String(applicationId), {
        docKey: docDef.key,
        tempId: tempIdNum, // Use number instead of string
        mimeType,
        sizeBytes
      });

      setUploadProgress(100);
      setUploadStatus('success');
      
      // Get document ID for viewing
      const id = reg?.data?.applicationDocumentId;
      if (id) {
        setDocumentId(id);
        
        // Invalidate documents cache to trigger refetch
        queryClient.invalidateQueries({ queryKey: ['applicationDocuments', applicationId] });
      }
      
      showSuccess('Document Uploaded', `${docDef.label} uploaded successfully`);
      
      logger.info('AGENT_DOC_UPLOAD', 'Document registered successfully', {
        applicationId,
        docKey: docDef.key,
        tempId,
        documentId: id
      });
    } catch (error: any) {
      setUploadStatus('error');
      const errorMsg = error?.response?.data?.message || error.message || 'Upload failed';
      setErrorMessage(errorMsg);
      showError('Upload Failed', errorMsg);
      
      logger.error('AGENT_DOC_UPLOAD', 'Upload failed', {
        error: error,
        errorMessage: errorMsg,
        applicationId,
        docKey: docDef.key
      });
    }
  };

  const handleViewDocument = () => {
    if (!documentId) return;
    // Open document in new tab
    const baseUrl = import.meta.env.VITE_API_BASE_URL || '';
    const url = `${baseUrl}/applications/${applicationId}/documents/${documentId}/content`;
    window.open(url, '_blank');
  };
  
  const prettyAccept = (accept: string[]) => {
    return accept.map(t => {
      if (t === 'application/pdf') return 'PDF';
      if (t === 'image/jpeg' || t === 'image/jpg') return 'JPG';
      if (t === 'image/png') return 'PNG';
      return t;
    }).join(', ');
  };

  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Stack spacing={2}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 2 }}>
          <Box sx={{ flex: 1, minWidth: 200 }}>
            <Typography variant="body1" fontWeight={500}>
              {docDef.label}
            </Typography>
            <Stack direction="row" spacing={1} sx={{ mt: 1, flexWrap: 'wrap', gap: 0.5 }}>
              {isRequired && <Chip size="small" color="error" label="Required" />}
              {docDef.accept && <Chip size="small" variant="outlined" label={prettyAccept(docDef.accept)} />}
              {docDef.maxSizeMB && <Chip size="small" variant="outlined" label={`<= ${docDef.maxSizeMB}MB`} />}
              {uploadStatus === 'success' && <Chip size="small" color="success" label="Uploaded [OK]" />}
              {uploadStatus === 'error' && <Chip size="small" color="error" label="Failed" />}
            </Stack>
            {existingDoc && uploadStatus === 'success' && (
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                {(existingDoc as any).mime_type} * {(Number((existingDoc as any).size_bytes || 0) / 1024).toFixed(1)} KB
                {(existingDoc as any).created_at && ` * Uploaded ${formatDateDMY((existingDoc as any).created_at)}`}
              </Typography>
            )}
          </Box>
          
          <Stack direction="row" spacing={1}>
            {uploadStatus === 'success' && documentId && (
              <Button
                variant="outlined"
                onClick={handleViewDocument}
              >
                View
              </Button>
            )}
            <Button
              variant={uploadStatus === 'success' ? 'outlined' : 'contained'}
              component="label"
              disabled={uploadStatus === 'uploading'}
              color={uploadStatus === 'error' ? 'error' : 'primary'}
            >
              {uploadStatus === 'uploading' ? `Uploading... ${uploadProgress}%` : uploadStatus === 'success' ? 'Replace' : 'Upload'}
              <input
                type="file"
                hidden
                onChange={handleFile}
                accept={Array.isArray(docDef.accept) ? docDef.accept.join(',') : undefined}
              />
            </Button>
          </Stack>
        </Box>

        {uploadStatus === 'uploading' && (
          <LinearProgress variant="determinate" value={uploadProgress} />
        )}

        {errorMessage && (
          <Alert severity="error">{errorMessage}</Alert>
        )}
      </Stack>
    </Paper>
  );
}

export function UnifiedApplicationFormPage() {
  const ocrEnabled = useFeatureFlag('ocr_enabled', true);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { showSuccess, showWarning, showError } = useNotificationHelpers();
  const isMobile = useIsMobile();
  const [searchParams] = useSearchParams();
  const { id: applicationIdParam } = useParams<{ id?: string }>();
  
  // MODE DETECTION - determines if this is agent or user flow
  const user = useAuthStore((s: any) => s.user);
  const userRoles = (user?.roles || ['user']) as string[];
  const isAgentMode = userRoles.includes('agent');
  
  // Determine if we're in edit mode
  const editMode = !!applicationIdParam;
  const editApplicationId = applicationIdParam ? Number(applicationIdParam) : null;
  
  // User mode: Always start at step 2 (form step, skip client/product selection)
  // Agent mode: Start at step 2 if editing, step 1 if ?clientId= is already in the URL
  // (client was chosen from a client record / dashboard — skip the Select Client step),
  // step 0 (client select) for a fresh create with no pre-selected client.
  const initialClientIdParam = searchParams.get('clientId');
  const [activeStep, setActiveStep] = useState(
    !isAgentMode ? 2 : (editMode ? 2 : (initialClientIdParam ? 1 : 0))
  );
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [formData, setFormData] = useState<Record<string, any>>({});
  const [applicationId, setApplicationId] = useState<number | null>(editApplicationId);
  const [submitDialogOpen, setSubmitDialogOpen] = useState(false);
  const [correctionsLimitDialog, setCorrectionsLimitDialog] = useState<{
    open: boolean;
    correctionCount: number;
    limit: number;
  }>({ open: false, correctionCount: 0, limit: 0 });
  const [isDraftSaving, setIsDraftSaving] = useState(false);
  const [currentSectionIndex, setCurrentSectionIndex] = useState(0);
  const [sectionFieldErrors, setSectionFieldErrors] = useState<Record<string, string>>({});
  const [duplicateDraftConfirm, setDuplicateDraftConfirm] = useState<{ open: boolean; productName?: string; existingAppId?: number; status?: string }>({ open: false });
  const [sectionDataMap, setSectionDataMap] = useState<Record<string, any[]>>({});
  
  // Prefill state
  const [isPrefilling, setIsPrefilling] = useState(false);

  // ── Pre-creation eligibility state (funeral_fixed only) ──────────────────
  // CIS and section checks run at step 1 before the application is created.
  const [preCreationChecking, setPreCreationChecking] = useState(false);
  const [preCreationError, setPreCreationError] = useState<string | null>(null);
  const [preFetchedCisCheck, setPreFetchedCisCheck] = useState<{ passed: true } | null>(null);
  const [preFetchedSectionEligibility, setPreFetchedSectionEligibility] = useState<FixedSectionEligibility | null>(null);
  const [prefillError, setPrefillError] = useState<string | null>(null);
  const [prefilledFields, setPrefilledFields] = useState<string[]>([]);
  
  // Track manually edited DOB fields to prevent overwriting user changes
  const [manuallyEditedFields, setManuallyEditedFields] = useState<Set<string>>(new Set());
  const [justSaved, setJustSaved] = useState(false);
  const justSavedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);


  // Format a readable label for client options
  const formatClientLabel = useCallback((c: any) => {
    const first = c?.firstName ?? c?.first_name ?? '';
    const last = c?.lastName ?? c?.last_name ?? '';
    const combinedName = `${first} ${last}`.trim();
    const primary = combinedName || c?.name || c?.full_name || c?.email || c?.cellPhone || c?.cell_phone || 'Client';
    const secondaryParts = [c?.email, c?.cellPhone || c?.cell_phone].filter(Boolean);
    return secondaryParts.length ? `${primary} (${secondaryParts.join(' * ')})` : primary;
  }, []);

  // Fetch existing application if editing
  const { 
    data: existingApp, 
    isLoading: existingAppLoading,
    error: existingAppError 
  } = useQuery({
    queryKey: ['existingApp', editApplicationId],
    queryFn: async () => {
      if (!editApplicationId) return null;
      // Use correct API based on mode
      const { data } = isAgentMode
        ? await AgentApi.getApplication(String(editApplicationId))
        : await ApplicationsApi.getDetails(editApplicationId);
      return data.application || data;
    },
    enabled: !!editApplicationId,
  });

  // Fetch clients (AGENT MODE ONLY)
  const { data: clients = [], isLoading: clientsLoading } = useQuery({
    queryKey: ['agentClients'],
    queryFn: async () => {
      const response = await AgentApi.listClients({ size: 1000 });
      return response.data.clients || [];
    },
    enabled: isAgentMode, // Only fetch for agents to prevent 403 errors for users
  });

  // Track if we've already loaded app data to prevent infinite loops
  const appDataLoadedRef = useRef(false);
  
  // Pre-populate wizard state from existing application when in edit mode
  useEffect(() => {
    // Only load once per application — run as soon as existingApp is available,
    // regardless of whether the clients list has loaded yet.
    if (existingApp && editMode && !appDataLoadedRef.current) {
      const app = existingApp;
      
      logger.info('AGENT_WIZARD', 'Loading existing application for editing', { 
        applicationId: app.id,
        productKey: app.productKey || app.product_key,
        hasAnswers: !!app.answers
      });
      
      // Mark as loaded to prevent re-runs
      appDataLoadedRef.current = true;
      
      // Set client (if we have client data)
      // Agent applications use client_id, regular applications use user_id (API returns camelCase)
      const clientId = app.clientId || app.userId;
      if (clientId && !selectedClient) {
        if (isAgentMode) {
          // Agent mode: use full client from list if available, otherwise set a minimal
          // placeholder so that submit (which needs the ID) is never blocked by a race
          // between existingApp and the clients list query.
          const client = clients.find((c: Client) => String(c.id) === String(clientId));
          setSelectedClient(client ?? { id: clientId, email: '', firstName: '', lastName: '', cellPhone: '' });
          logger.info('AGENT_WIZARD', client ? 'Client loaded from application' : 'Client set as placeholder (list not yet loaded)', { clientId });
        } else {
          // User mode: Use current user as client (already set by initialization effect)
          // Or create a minimal client object from app data
          if (!selectedClient && user) {
            setSelectedClient({
              id: user.id,
              email: user.email || '',
              firstName: user.firstName || '',
              lastName: user.lastName || '',
              cellPhone: user.cellPhone || ''
            });
            logger.application('User mode: Set current user as client for existing app', { userId: user.id });
          }
        }
      }
      
      // Set product (API returns camelCase: productKey, productName, productId)
      if (app.productKey && !selectedProduct) {
        setSelectedProduct({ 
          key: app.productKey, 
          name: app.productName, 
          id: app.productId 
        });
        logger.info('AGENT_WIZARD', 'Product loaded from application', { productKey: app.productKey });
      }
      
      // Set application ID
      if (!applicationId) {
        setApplicationId(app.id);
      }
      
      // Set form data from existing answers - answers are already in flat "section.field" format
      // Load answers even if formData has defaults - answers should override defaults
      if (app.answers && Object.keys(app.answers).length > 0) {
        // Drop answers whose section was retired by a form schema change. The
        // application is pinned to the form version it was started on, but the
        // wizard always renders the active version, so a long-lived draft can
        // carry keys the current schema knows nothing about.
        const { answers: liveAnswers, removedKeys: staleAnswerKeys } = formSchema
          ? pruneStaleAnswerKeys(app.answers, formSchema)
          : { answers: app.answers, removedKeys: [] as string[] };

        // Don't nest the data - answers are already in the correct format!
        setFormData(liveAnswers);
        logger.info('AGENT_WIZARD', 'Form data loaded from existing application', { 
          fieldCount: Object.keys(liveAnswers).length,
          sampleKeys: Object.keys(liveAnswers).slice(0, 5),
          sampleValues: Object.keys(liveAnswers).slice(0, 3).map(k => ({ [k]: liveAnswers[k] }))
        });

        if (staleAnswerKeys.length > 0) {
          logger.warn('AGENT_WIZARD', 'Dropped answers from a retired form section', {
            applicationId: app.id,
            staleKeys: staleAnswerKeys,
          });
          // Persist the removal so the stale rows do not linger on the application
          ApplicationsApi.patchAnswers(
            String(app.id),
            Object.fromEntries(staleAnswerKeys.map((key) => [key, null]))
          ).catch((err: any) => {
            logger.warn('AGENT_WIZARD', 'Could not clear stale answers (non-blocking)', { error: err?.message });
          });
        }

        // Clean up orphaned conditional field values on form load
        // (values that exist but whose visibleWhen conditions are not met)
        if (formSchema?.sections) {
          const fieldsToClean: string[] = [];
          const loadedAnswers = { ...liveAnswers };
          
          for (const section of formSchema.sections) {
            if (section.type !== 'repeater' && section.type !== 'family_packages' && Array.isArray(section.fields)) {
              for (const field of section.fields) {
                const fieldPath = `${section.key}.${field.key}`;
                
                if (field.visibleWhen && loadedAnswers[fieldPath] !== undefined && loadedAnswers[fieldPath] !== null) {
                  const isVisible = isFieldVisible(field, loadedAnswers, user?.roles || []);
                  
                  if (!isVisible) {
                    logger.info('AGENT_WIZARD', 'Cleaning orphaned conditional field value on load', {
                      fieldPath,
                      oldValue: loadedAnswers[fieldPath],
                      visibleWhen: field.visibleWhen
                    });
                    loadedAnswers[fieldPath] = null;
                    fieldsToClean.push(fieldPath);
                  }
                }
              }
            }
          }
          
          if (fieldsToClean.length > 0) {
            logger.info('AGENT_WIZARD', 'Cleaned orphaned conditional fields on load', {
              fieldCount: fieldsToClean.length,
              fields: fieldsToClean
            });
            setFormData(loadedAnswers);
            
            // Auto-save to persist the cleanup
            setTimeout(() => {
              if (app.id) {
                saveDraftMutation.mutate();
              }
            }, 500);
          }
        }
      }
      
      // Re-apply KYC prefill for fields that were never saved to the DB.
      // This handles the case where an agent reopens a draft before reaching/saving
      // sections like employment — those fields would otherwise remain empty.
      if (isAgentMode && clientId && app.productKey) {
        FormsApi.getPrefill(app.productKey, clientId).then((prefillResponse) => {
          const prefilled = prefillResponse.data.prefilled || {};
          const savedAnswers = app.answers || {};
          const toApply: Record<string, any> = {};
          for (const [key, value] of Object.entries(prefilled)) {
            if (savedAnswers[key] === undefined || savedAnswers[key] === null || savedAnswers[key] === '') {
              toApply[key] = value;
            }
          }
          if (Object.keys(toApply).length > 0) {
            logger.info('AGENT_WIZARD', 'Re-applied KYC prefill for empty fields on edit load', {
              fieldsApplied: Object.keys(toApply)
            });
            setFormData(prev => ({ ...prev, ...toApply }));
          }
        }).catch((err: any) => {
          logger.warn('AGENT_WIZARD', 'KYC prefill on edit load failed (non-blocking)', { error: err?.message });
        });
      }

      // Load sections data into sectionDataMap from initial response
      if (app.sections && Object.keys(app.sections).length > 0) {
        const sectionsToLoad: Record<string, any[]> = {};
        
        console.log('[SECTION_LOAD] app.sections found:', {
          keys: Object.keys(app.sections),
          sections: app.sections
        });
        
        for (const [key, value] of Object.entries(app.sections)) {
          console.log('[SECTION_LOAD] Processing section:', {
            key,
            isArray: Array.isArray(value),
            length: Array.isArray(value) ? value.length : 'N/A',
            value
          });
          
          if (Array.isArray(value)) {
            // Include empty arrays so a DB-stored [] explicitly clears stale in-memory data
            sectionsToLoad[key] = value;
            logger.info('AGENT_WIZARD', 'Loaded repeater section from initial response', {
              sectionKey: key,
              rowCount: value.length,
              data: value
            });
          }
        }
        
        console.log('[SECTION_LOAD] Sections to load:', sectionsToLoad);
        
        if (Object.keys(sectionsToLoad).length > 0) {
          setSectionDataMap(prev => {
            const updated = {
              ...prev,
              ...sectionsToLoad
            };
            console.log('[SECTION_LOAD] Updated sectionDataMap:', updated);
            return updated;
          });
        }
      } else {
        console.log('[SECTION_LOAD] No sections data in app:', {
          hasSections: !!app.sections,
          sections: app.sections
        });
      }
      
      // Ensure we're on the form step
      if (activeStep < 2) {
        setActiveStep(2);
      }
    }
  }, [existingApp, editMode, clients, selectedClient, selectedProduct, applicationId, isAgentMode]);

  // Pre-select client from URL params (only in create mode)
  useEffect(() => {
    if (editMode) return; // Skip in edit mode
    
    const clientIdParam = searchParams.get('clientId');
    if (clientIdParam && clients.length > 0 && !selectedClient) {
      const client = clients.find((c: Client) => String(c.id) === clientIdParam);
      if (client) {
        setSelectedClient(client);
        // Also advance past Step 0 if the clients list resolved after mount
        // (the initialiser already handles the case where clientId is in the URL at
        // mount time, but the list often arrives asynchronously — this closes the race).
        if (activeStep === 0) setActiveStep(1);
        logger.agent('Client pre-selected from URL, advanced to product selection', { clientId: client.id });
      }
    }
  }, [searchParams, clients, selectedClient, editMode, activeStep]);

  // Upgrade placeholder client to full client once the clients list has loaded.
  // This handles the race where existingApp arrives before the clients list,
  // causing a minimal placeholder to be set instead of the full client object.
  useEffect(() => {
    if (!isAgentMode || !selectedClient || clients.length === 0) return;
    // If the current selectedClient is a placeholder (no name/email), swap it for the real one.
    if (!selectedClient.email && !selectedClient.firstName) {
      const fullClient = clients.find((c: Client) => String(c.id) === String(selectedClient.id));
      if (fullClient) {
        setSelectedClient(fullClient);
        logger.info('AGENT_WIZARD', 'Upgraded placeholder client to full client object', { clientId: fullClient.id });
      }
    }
  }, [clients, isAgentMode, selectedClient]);

  // User mode: Auto-set selectedClient to current user (they're creating their own application)
  useEffect(() => {
    if (!isAgentMode && user && !selectedClient) {
      // In user mode, treat the current user as the "selected client"
      setSelectedClient({
        id: user.id,
        email: user.email || '',
        firstName: user.firstName || '',
        lastName: user.lastName || '',
        cellPhone: user.cellPhone || ''
      });
      logger.application('User mode: Auto-selected current user as client', { userId: user.id });
    }
  }, [isAgentMode, user, selectedClient]);

  const { data: products = [], status: productsStatus } = useQuery({
    queryKey: ['products'],
    queryFn: () => ProductsApi.list(),
    select: (data) => data.products ?? [],
  });
  const { data: productsAccreditationError } = useQuery({
    queryKey: ['products'],
    queryFn: () => ProductsApi.list(),
    select: (data) => data.accreditationStatus?.error ?? null,
  });
  const productsLoading = productsStatus === 'pending';

  // MyCover Life health gate from KYC Step 7 (agent + selected client only).
  // Hard-block only when THIS client has completed screening and is restricted (any Yes).
  // Incomplete screening must not block other clients or poison the product picker.
  const clientIdForLifeGate = selectedClient?.id;
  const { data: lifeHealthScreening, isFetching: lifeHealthFetching } = useQuery({
    queryKey: ['lifeHealthScreening', clientIdForLifeGate],
    queryFn: async () => {
      const res = await AgentApi.getLifeHealthScreening(Number(clientIdForLifeGate));
      return res.data;
    },
    enabled: isAgentMode && !!clientIdForLifeGate && !editMode,
    staleTime: 0,
    gcTime: 0,
  });
  const lifeCoverBlocked =
    !lifeHealthFetching &&
    lifeHealthScreening?.complete === true &&
    lifeHealthScreening.lifeCoverRestricted === true;
  const lifeCoverBlockReason =
    lifeHealthScreening?.reason ||
    'This client is not eligible for MyCover Life based on their waiting-period / health answers.';
  const lifeHealthIncomplete =
    !lifeHealthFetching &&
    !!lifeHealthScreening &&
    lifeHealthScreening.complete === false;

  // Fetch form schema when product is selected
  const { data: formSchema, isLoading: schemaLoading, error: schemaError } = useQuery({
    queryKey: [isAgentMode ? 'agentFormSchema' : 'userFormSchema', selectedProduct?.key],
    queryFn: async () => {
      if (!selectedProduct?.key) {
        logger.error('FORM_SCHEMA', 'Form schema fetch called without product key');
        return null;
      }
      
      logger.info('FORM_SCHEMA', 'Fetching form schema', { 
        mode: isAgentMode ? 'agent' : 'user',
        productKey: selectedProduct.key,
        api: isAgentMode ? 'AgentApi.getForm' : 'FormsApi.byProductKey'
      });
      
      try {
        // Use correct API based on mode
        const response = isAgentMode 
          ? await AgentApi.getForm(selectedProduct.key)
          : await FormsApi.byProductKey(selectedProduct.key);
        
        logger.info('FORM_SCHEMA', 'Form schema loaded successfully', { 
          productKey: selectedProduct.key,
          hasSchema: !!(response.data?.schema || response.data?.sections),
          sectionCount: (response.data?.schema?.sections || response.data?.sections)?.length || 0
        });
        
        return response.data;
      } catch (error) {
        logger.error('FORM_SCHEMA', 'Failed to load form schema', { 
          productKey: selectedProduct.key,
          error: error instanceof Error ? error.message : String(error)
        });
        throw error;
      }
    },
    enabled: !!selectedProduct?.key,
    retry: 2
  });

  // Aggregate loading state for critical data
  const isCriticalDataLoading = useMemo(() => {
    // In edit mode, wait for application to load
    if (editMode && editApplicationId) {
      return existingAppLoading || schemaLoading;
    }
    // In create mode, only wait for schema
    return schemaLoading;
  }, [editMode, editApplicationId, existingAppLoading, schemaLoading]);


  // Apply schema default values when form schema loads
  useEffect(() => {
    const sections = getFormSections(formSchema);
    if (sections.length > 0) {
      
      // Extract defaults from schema
      const schemaDefaults = extractSchemaDefaults(sections);
      
      // Only apply defaults if:
      // 1. We have defaults to apply
      // 2. FormData is empty or doesn't have all the default keys
      if (Object.keys(schemaDefaults).length > 0) {
        setFormData(prev => {
          // Merge defaults with existing data (existing data takes precedence)
          const merged = mergeDefaultsWithAnswers(schemaDefaults, prev);
          
          // Only update if something changed
          if (JSON.stringify(merged) !== JSON.stringify(prev)) {
            logger.info('AGENT_WIZARD', 'Applied schema default values', {
              defaultsCount: Object.keys(schemaDefaults).length,
              existingKeysCount: Object.keys(prev).length,
              mergedKeysCount: Object.keys(merged).length
            });
            return merged;
          }
          return prev;
        });
      }
    }
  }, [formSchema]);

  // Prefill agent profile fields when form schema loads (for edit mode and new applications)
  useEffect(() => {
    // Only run in agent mode
    // Note: Agent API returns schema directly, not wrapped in .schema property
    const sections = formSchema?.sections || formSchema?.schema?.sections;
    if (!isAgentMode || !sections) return;
    
    // Only run when we have an applicationId (form is being filled)
    if (!applicationId) return;
    
    // Call prefill with current formData as existingData (can be empty for new apps)
    // The function will only fill fields that are currently empty
    const runAgentProfilePrefill = async () => {
      try {
        logger.info('AGENT_PROFILE_PREFILL', 'Triggering agent profile prefill on schema load');
        // Normalize schema structure (agent API returns directly, user API wraps in .schema)
        const normalizedSchema = formSchema?.sections ? { schema: formSchema } : formSchema;
        await prefillFromAgentProfile(normalizedSchema, formData || {});
      } catch (error: any) {
        logger.warn('AGENT_PROFILE_PREFILL', 'Failed during schema load', {
          error: error?.message
        });
      }
    };
    
    runAgentProfilePrefill();
  }, [formSchema, isAgentMode, applicationId]);
  // Note: formData NOT in deps to avoid infinite loops
  // We only want this to run when schema loads, not every time formData changes

  // Load section data for repeater sections when editing
  useEffect(() => {
    const loadSectionData = async () => {
      if (!editMode || !applicationId || !formSchema?.sections) return;
      
      // Collect all repeater keys: top-level repeater sections + repeater groups inside multi_group
      const repeaterKeys: string[] = [];
      for (const s of formSchema.sections) {
        if (s.type === 'repeater') {
          repeaterKeys.push(s.key);
        } else if (s.type === 'multi_group' && s.groups) {
          for (const g of s.groups) {
            if (g.groupType === 'repeater') repeaterKeys.push(g.key);
          }
        }
      }
      if (repeaterKeys.length === 0) return;
      
      // Skip API call if sections already loaded from initial response
      if (Object.keys(sectionDataMap).length > 0) {
        logger.debug('AGENT_WIZARD', 'Sections already loaded, skipping API call', {
          loadedSections: Object.keys(sectionDataMap)
        });
        return;
      }
      
      try {
        const { data } = await ApplicationsApi.getSections(applicationId);
        const sections = data.sections || {};
        const newSectionData: Record<string, any[]> = {};
        
        for (const key of repeaterKeys) {
          if (sections[key] !== undefined && Array.isArray(sections[key])) {
            // Include empty arrays so a DB-stored [] explicitly clears stale in-memory data
            newSectionData[key] = sections[key];
            logger.info('AGENT_WIZARD', 'Loaded repeater section data', {
              sectionKey: key,
              rowCount: sections[key].length
            });
          }
        }
        
        // Merge with existing sectionDataMap instead of replacing
        // This preserves auto-generated policies that haven't been saved yet
        if (Object.keys(newSectionData).length > 0) {
          setSectionDataMap(prev => ({
            ...prev,
            ...newSectionData
          }));
        } else {
          logger.debug('AGENT_WIZARD', 'No section data loaded from backend', {
            sectionKeys: repeaterKeys,
          });
        }
      } catch (error: any) {
        logger.warn('AGENT_WIZARD', 'Failed to load section data', { error: error?.message });
      }
    };
    
    loadSectionData();
  }, [editMode, applicationId, formSchema?.sections, sectionDataMap]);

  // Auto-calculate net salary for Personal Loan applications (has separate `payslip` section)
  useNetSalaryCalculation({ formData, formSchema, setFormData });

  // Auto-calculate net salary for VehicleFinance (deductions live inside the `income` section)
  useVafNetSalaryCalculation({ formData, formSchema, setFormData });

  // Auto-calculate VAF finance_details totals (Cash incl. VAT, Principal Debt) + prime-linked fields
  const { data: financialConfig } = useQuery({
    queryKey: ['vafFinancialConfig'],
    queryFn: async () => {
      const { data } = await AgentApi.getFinancialConfig();
      return data;
    },
    enabled: formSchema?.productKey === 'vehicle_finance',
    staleTime: 5 * 60 * 1000,
  });
  const vafPrimeRate = financialConfig?.prime_rate ?? 11.25;

  useVafFinanceCalculations({ formData, formSchema, setFormData, primeRate: vafPrimeRate });

  // Helper function to calculate policy split (mirrors backend logic)
  const calculatePolicySplit = useCallback((
    totalAmount: number,
    planType: 'individual' | 'family' | 'parents' | 'extended'
  ): Array<{ amount: number; planType: string }> => {
    const maxPerPolicy = planType === 'extended' ? 20000 : 30000; // Parents use same 30k limit as family
    const fullPolicies = Math.floor(totalAmount / maxPerPolicy);
    const remainder = totalAmount % maxPerPolicy;
    
    const policies: Array<{ amount: number; planType: string }> = [];
    
    // Add full policies (at maximum amount)
    for (let i = 0; i < fullPolicies; i++) {
      policies.push({ amount: maxPerPolicy, planType });
    }
    
    // Add remainder policy if exists
    if (remainder > 0) {
      policies.push({ amount: remainder, planType });
    }
    
    return policies;
  }, []);

  // Helper function to generate temporary policy numbers
  const generateTemporaryPolicyNumbers = useCallback((count: number): string[] => {
    const timestamp = Date.now();
    const policyNumbers: string[] = [];
    
    for (let i = 0; i < count; i++) {
      policyNumbers.push(`TEMP-FC-${timestamp}-${i + 1}`);
    }
    
    return policyNumbers;
  }, []);

  // Memoize plan selection values for stable dependency tracking
  // Handle both dotted (plan_selection.field) and non-dotted (field) keys for compatibility
  const planSelection = useMemo(() => ({
    individual_plan: formData?.['plan_selection.individual_plan'] || formData?.['individual_plan'],
    individual_cover: formData?.['plan_selection.individual_cover'] || formData?.['individual_cover'],
    family_plan: formData?.['plan_selection.family_plan'] || formData?.['family_plan'],
    family_cover: formData?.['plan_selection.family_cover'] || formData?.['family_cover'],
    parents_plan: formData?.['plan_selection.parents_plan'] || formData?.['parents_plan'],
    parents_cover: formData?.['parents_details.overall_cover_amount'] || formData?.['overall_cover_amount'],
    extended_plan: formData?.['plan_selection.extended_plan'] || formData?.['extended_plan']
  }), [
    formData?.['plan_selection.individual_plan'],
    formData?.['individual_plan'],
    formData?.['plan_selection.individual_cover'],
    formData?.['individual_cover'],
    formData?.['plan_selection.family_plan'],
    formData?.['family_plan'],
    formData?.['plan_selection.family_cover'],
    formData?.['family_cover'],
    formData?.['plan_selection.parents_plan'],
    formData?.['parents_plan'],
    formData?.['parents_details.overall_cover_amount'],
    formData?.['overall_cover_amount'],
    formData?.['plan_selection.extended_plan'],
    formData?.['extended_plan']
  ]);

  // Calculate and update policy split preview for Funeral Cover
  useEffect(() => {
    // Extract values once at the start
    const productKey = formSchema?.productKey;
    
    const individualPlan = planSelection.individual_plan;
    const individualCover = planSelection.individual_cover;
    const familyPlan = planSelection.family_plan;
    const familyCover = planSelection.family_cover;
    const parentsPlan = planSelection.parents_plan;
    const parentsCover = planSelection.parents_cover;
    const extendedPlan = planSelection.extended_plan;
    
    if (!formData || !formSchema || productKey !== 'funeral_cover') {
      // Clear policies if not funeral cover product (set to [] so auto-save writes [] to DB)
      setSectionDataMap(prev => {
        if (prev['generated_policies']) {
          return { ...prev, generated_policies: [] };
        }
        return prev;
      });
      return;
    }
    
    // Collect all selected plans (multiple plans can be selected at once)
    const selectedPlans: Array<{ amount: number; planType: 'individual' | 'family' | 'parents' }> = [];
    
    if (individualPlan && individualCover) {
      selectedPlans.push({ amount: Number(individualCover), planType: 'individual' });
      logger.info('AGENT_WIZARD', 'Individual plan selected', { amount: individualCover });
    }
    
    if (familyPlan && familyCover) {
      selectedPlans.push({ amount: Number(familyCover), planType: 'family' });
      logger.info('AGENT_WIZARD', 'Family plan selected', { amount: familyCover });
    }
    
    if (parentsPlan && parentsCover) {
      selectedPlans.push({ amount: Number(parentsCover), planType: 'parents' }); // Parents plan distinct from family
      logger.info('AGENT_WIZARD', 'Parents plan selected', { amount: parentsCover });
    }

    // Build extended policies per-member so each member maps to its own policy/policies
    // and carries a member_index linking it back to the extended_members repeater row.
    const extendedMemberPolicies: Array<{ amount: number; planType: string; memberIndex: number }> = [];
    if (extendedPlan) {
      const extendedMembers = sectionDataMap['extended_members'];
      if (Array.isArray(extendedMembers)) {
        extendedMembers.forEach((member: any, memberIdx: number) => {
          const memberCover = Number(member?.cover_amount || 0);
          if (memberCover > 0) {
            const memberPolicies = calculatePolicySplit(memberCover, 'extended');
            memberPolicies.forEach(p => extendedMemberPolicies.push({ ...p, memberIndex: memberIdx }));
          }
        });
        logger.info('AGENT_WIZARD', 'Extended plan selected', {
          memberCount: extendedMembers.length,
          totalPolicies: extendedMemberPolicies.length,
          members: extendedMembers.map((m: any, i: number) => ({ index: i, name: m?.first_name, cover: m?.cover_amount }))
        });
      }
    }

    const hasAnyPlan = selectedPlans.length > 0 || extendedMemberPolicies.length > 0;

    if (hasAnyPlan) {
      // Calculate split for each standard plan and combine
      let allPolicies: Array<{ amount: number; planType: string; memberIndex?: number }> = [];
      let breakdownParts: string[] = [];
      
      for (const plan of selectedPlans) {
        const policies = calculatePolicySplit(plan.amount, plan.planType);
        const planLabel = plan.planType === 'individual' ? 'Individual' : 
                         plan.planType === 'family' ? 'Family' : 'Parents';
        
        breakdownParts.push(`${planLabel}: ${policies.length} ${policies.length === 1 ? 'policy' : 'policies'}`);
        allPolicies.push(...policies);
      }

      // Add extended member policies
      if (extendedMemberPolicies.length > 0) {
        breakdownParts.push(`Extended: ${extendedMemberPolicies.length} ${extendedMemberPolicies.length === 1 ? 'policy' : 'policies'}`);
        allPolicies.push(...extendedMemberPolicies);
      }
      
      const totalPolicies = allPolicies.length;
      const breakdown = breakdownParts.join('; ');
      
      // Update form data with preview
      setFormData(prev => ({
        ...prev,
        'policy_split_preview.total_policies_count': totalPolicies,
        'policy_split_preview.policy_breakdown': breakdown
      }));
      
      // Generate policies for repeater section
      // Intelligently regenerate policies when cover amounts change
      setSectionDataMap(prev => {
        const existingPolicies = prev['generated_policies'];
        
        // Calculate expected total cover from current selections (standard + extended members)
        const extendedTotalCover = extendedMemberPolicies.reduce((sum, p) => sum + p.amount, 0);
        const expectedTotalCover = selectedPlans.reduce((sum, plan) => sum + plan.amount, 0) + extendedTotalCover;
        const expectedPolicyCount = allPolicies.length;
        
        // Calculate actual total cover from existing policies
        const actualTotalCover = Array.isArray(existingPolicies)
          ? existingPolicies.reduce((sum, p) => sum + (Number(p.cover_amount) || 0), 0)
          : 0;
        const actualPolicyCount = existingPolicies?.length || 0;
        
        // Check if we have existing policies
        const hasExistingPolicies = editMode && 
          Array.isArray(existingPolicies) && 
          existingPolicies.length > 0;
        
        // Only preserve if cover amounts AND policy counts match
        const coverAmountsMatch = actualTotalCover === expectedTotalCover;
        const policyCountsMatch = actualPolicyCount === expectedPolicyCount;
        const shouldPreserve = hasExistingPolicies && coverAmountsMatch && policyCountsMatch;
        
        if (shouldPreserve) {
          logger.debug('AGENT_WIZARD', 'Preserving existing policies - no changes detected', {
            existingPolicyCount: actualPolicyCount,
            totalCover: actualTotalCover,
            policyNumbers: existingPolicies.map((p: any) => p.policy_number || '(null)')
          });
          return prev;
        }
        
        // Log regeneration reason if we had existing policies
        if (hasExistingPolicies) {
          logger.info('AGENT_WIZARD', 'Regenerating policies due to changes', {
            reason: !coverAmountsMatch ? 'cover_amount_changed' : 'policy_count_changed',
            expected: { totalCover: expectedTotalCover, policyCount: expectedPolicyCount },
            actual: { totalCover: actualTotalCover, policyCount: actualPolicyCount }
          });
        }
        
        // Generate new policies from all selected plans (for new applications, empty sections, or TEMP policies)
        const policyNumbers = generateTemporaryPolicyNumbers(allPolicies.length);
        
        const generatedPolicies = allPolicies.map((p, idx) => ({
          policy_number: policyNumbers[idx],
          cover_amount: p.amount,
          plan_type: p.planType.charAt(0).toUpperCase() + p.planType.slice(1), // Capitalize
          policy_status: 'draft',
          member_index: p.memberIndex ?? null,
        }));
        
        logger.info('AGENT_WIZARD', 'Generated policies for all selected plans', {
          selectedPlans: selectedPlans.map(sp => `${sp.planType}: N$${sp.amount}`),
          extendedMemberCount: extendedMemberPolicies.length,
          totalPolicies,
          policyCount: generatedPolicies.length,
          isEditMode: editMode,
          hadExistingPolicies: !!existingPolicies,
          existingPolicyCount: existingPolicies?.length || 0,
          existingWereTemp: existingPolicies?.some((p: any) => p.policy_number?.startsWith('TEMP-'))
        });
        
        // Create new object with new array reference to ensure React detects the change
        const updated = {
          ...prev,
          generated_policies: [...generatedPolicies] // Create new array reference
        };
        
        logger.info('AGENT_WIZARD', 'Updated sectionDataMap with generated policies', {
          sectionKey: 'generated_policies',
          policyCount: updated.generated_policies.length,
          previousHadPolicies: !!prev['generated_policies'],
          policies: updated.generated_policies
        });
        
        return updated;
      });
      
      logger.info('AGENT_WIZARD', 'Policy split calculated for all selected plans', {
        selectedPlans: selectedPlans.map(sp => `${sp.planType}: N$${sp.amount}`),
        totalPolicies,
        breakdown
      });
    } else {
      // Clear preview if no valid selection
      setFormData(prev => {
        const next = { ...prev };
        delete next['policy_split_preview.total_policies_count'];
        delete next['policy_split_preview.policy_breakdown'];
        return next;
      });
      
      // Clear generated policies if no valid selection
      setSectionDataMap(prev => {
        // Check if extended members were explicitly emptied (user deleted all rows)
        const extendedMembers = prev['extended_members'];
        const extendedMembersExplicitlyEmpty = extendedPlan &&
          Array.isArray(extendedMembers) && extendedMembers.length === 0;

        // Preserve backend-loaded policies in edit mode UNLESS the user has
        // explicitly deleted all extended members (in which case policies must go too)
        if (editMode && !extendedMembersExplicitlyEmpty &&
            prev['generated_policies'] && prev['generated_policies'].length > 0) {
          return prev;
        }

        // Set to [] so auto-save writes [] to DB (key must be present, not deleted)
        return { ...prev, generated_policies: [] };
      });
    }
  }, [
    planSelection, // Use memoized plan selection object for stable dependency tracking
    formSchema?.productKey,
    calculatePolicySplit,
    generateTemporaryPolicyNumbers,
    editMode,
    formSchema,
    sectionDataMap['extended_members'] // Extended family members needed for policy generation
    // Note: formData intentionally excluded to avoid infinite loops (effect updates formData)
    // Note: sectionDataMap generally excluded from deps, but extended_members needed for reactive policy updates
    // We check it inside the effect using functional setState
  ]);

  // Calculate and update premium summary for Funeral Cover
  useEffect(() => {
    const productKey = formSchema?.productKey;
    
    if (!formSchema || productKey !== 'funeral_cover') {
      return;
    }
    
    // Debug logging for premium calculation
    logger.info('PREMIUM_CALC', 'Premium calculation triggered', {
      planSelection,
      planSelection_types: {
        individual_plan: typeof planSelection.individual_plan,
        individual_cover: typeof planSelection.individual_cover,
        family_plan: typeof planSelection.family_plan,
        family_cover: typeof planSelection.family_cover,
      },
      formData_plan_keys: {
        'plan_selection.individual_plan': formData?.['plan_selection.individual_plan'],
        'plan_selection.individual_cover': formData?.['plan_selection.individual_cover'],
        'plan_selection.family_plan': formData?.['plan_selection.family_plan'],
        'plan_selection.family_cover': formData?.['plan_selection.family_cover'],
      }
    });
    
    // Build section data map for premium calculation
    // Need to include: plan_selection, parents_details, extended_members
    const calcData: Record<string, Record<string, unknown> | unknown[]> = {
      plan_selection: {
        individual_plan: planSelection.individual_plan,
        individual_cover: planSelection.individual_cover,
        family_plan: planSelection.family_plan,
        family_cover: planSelection.family_cover,
        parents_plan: formData?.['plan_selection.parents_plan'],
        extended_plan: planSelection.extended_plan,
      },
      parents_details: {},
      extended_members: sectionDataMap['extended_members'] || [],
    };
    
    // Populate parents_details from formData
    const parentsFields = [
      'overall_cover_amount',
      'include_father', 'father_first_name', 'father_surname', 'father_id_number', 'father_date_of_birth', 'father_age_band',
      'include_mother', 'mother_first_name', 'mother_surname', 'mother_id_number', 'mother_date_of_birth', 'mother_age_band',
      'include_father_in_law', 'father_in_law_first_name', 'father_in_law_surname', 'father_in_law_id_number', 'father_in_law_date_of_birth', 'father_in_law_age_band',
      'include_mother_in_law', 'mother_in_law_first_name', 'mother_in_law_surname', 'mother_in_law_id_number', 'mother_in_law_date_of_birth', 'mother_in_law_age_band',
    ];
    
    for (const field of parentsFields) {
      const value = formData?.[`parents_details.${field}`];
      if (value !== undefined) {
        (calcData.parents_details as Record<string, unknown>)[field] = value;
      }
    }
    
    // Calculate premiums
    const premiumBreakdown = calculateTotalPremium(calcData as Record<string, Record<string, unknown>>);
    
    // Update form data with premium values
    setFormData(prev => {
      const updated = { ...prev };
      
      // Only set premium values if they're non-zero or the plan is selected
      if (planSelection.individual_plan) {
        updated['premium_summary.individual_premium'] = premiumBreakdown.individualPremium;
      }
      if (planSelection.family_plan) {
        updated['premium_summary.family_premium'] = premiumBreakdown.familyPremium;
      }
      if (formData?.['plan_selection.parents_plan']) {
        updated['premium_summary.parents_premium'] = premiumBreakdown.parentsPremium;
        updated['premium_summary.parents_premium_breakdown'] = premiumBreakdown.parentsBreakdownText;
      }
      if (planSelection.extended_plan) {
        updated['premium_summary.extended_premium'] = premiumBreakdown.extendedPremium;
        updated['premium_summary.extended_premium_breakdown'] = premiumBreakdown.extendedBreakdownText;
      }
      
      updated['premium_summary.total_monthly_premium'] = premiumBreakdown.totalMonthlyPremium;
      
      return updated;
    });
    
    // Log any errors
    if (premiumBreakdown.errors.length > 0) {
      logger.warn('AGENT_WIZARD', 'Premium calculation had errors', {
        errors: premiumBreakdown.errors
      });
    }
    
    logger.debug('AGENT_WIZARD', 'Premium calculated', {
      individualPremium: premiumBreakdown.individualPremium,
      familyPremium: premiumBreakdown.familyPremium,
      parentsPremium: premiumBreakdown.parentsPremium,
      extendedPremium: premiumBreakdown.extendedPremium,
      totalMonthlyPremium: premiumBreakdown.totalMonthlyPremium,
    });
  }, [
    planSelection,
    formData?.['plan_selection.parents_plan'],
    formData?.['parents_details.include_father'],
    formData?.['parents_details.father_date_of_birth'],
    formData?.['parents_details.father_cover_amount'],
    formData?.['parents_details.include_mother'],
    formData?.['parents_details.mother_date_of_birth'],
    formData?.['parents_details.mother_cover_amount'],
    formData?.['parents_details.include_father_in_law'],
    formData?.['parents_details.father_in_law_date_of_birth'],
    formData?.['parents_details.father_in_law_cover_amount'],
    formData?.['parents_details.include_mother_in_law'],
    formData?.['parents_details.mother_in_law_date_of_birth'],
    formData?.['parents_details.mother_in_law_cover_amount'],
    sectionDataMap['extended_members'],
    formSchema?.productKey,
    formSchema,
  ]);

  // Handler to update sectionDataMap when RepeaterEditor data changes
  const handleSectionDataChange = useCallback((sectionKey: string, data: any[]) => {
    setSectionDataMap(prev => ({
      ...prev,
      [sectionKey]: data
    }));
  }, []);

  // Get product key and ID from form schema or selected product
  const productKey = selectedProduct?.key || formSchema?.productKey || formSchema?.product_key;
  const productId = formSchema?.product_id || selectedProduct?.id;

  // Enhance formData with application metadata for conditional visibility
  // This allows visibleWhen conditions to reference app.status, app.id, etc.
  const enhancedFormData = useMemo(() => {
    const appStatus = existingApp?.status || 'DRAFT';
    return {
      ...formData,
      app: {
        status: appStatus,
        id: applicationId,
        productKey: productKey,
        productId: productId,
      }
    };
  }, [formData, existingApp?.status, applicationId, productKey, productId]);

  // When in agent mode, swap any field's optionsCategory with its agentOptionsCategory
  // so agents see labels appropriate for their context (e.g. "Main member only" vs "Myself").
  // When cover_plan is dependants_only, swap any field's optionsCategory with its
  // restrictedOptionsCategory to limit relationship types to the permitted set.
  const isDependantsOnly = formData?.['setup_plan.cover_plan'] === 'dependants_only';

  const resolvedFormSchema = useMemo(() => {
    if (!formSchema || (!isAgentMode && !isDependantsOnly)) return formSchema;
    const swapOptions = (node: any): any => {
      if (Array.isArray(node)) return node.map(swapOptions);
      if (node && typeof node === 'object') {
        const out: Record<string, any> = {};
        for (const k of Object.keys(node)) out[k] = swapOptions(node[k]);
        if (isAgentMode && out.agentOptionsCategory) out.optionsCategory = out.agentOptionsCategory;
        if (isAgentMode && out.agentLabel) out.label = out.agentLabel;
        if (isDependantsOnly && out.restrictedOptionsCategory) out.optionsCategory = out.restrictedOptionsCategory;
        return out;
      }
      return node;
    };
    return swapOptions(formSchema);
  }, [formSchema, isAgentMode, isDependantsOnly]);

  // Conditional visibility logic
  const { visibleSections, fieldVisibility, fieldsToClear } = useFormVisibility({
    form: resolvedFormSchema as FormJson | null,
    formData: enhancedFormData,  // Pass enhanced data with app metadata
    userRoles: user?.roles || [] // Use actual user roles to determine field visibility
  });

  // Track which fields have already been cleared to prevent re-processing
  const clearedFieldsRef = useRef<Set<string>>(new Set());
  
  // Reset cleared fields tracking when application changes
  useEffect(() => {
    clearedFieldsRef.current.clear();
  }, [applicationId]);
  
  // Clear values for fields that became hidden
  useEffect(() => {
    if (fieldsToClear.length === 0 || !applicationId) return;
    
    // Filter out:
    // 1. Fields we've already cleared (prevent infinite loop)
    // 2. Prefilled fields (don't clear data that came from KYC/prefill)
    const newFieldsToClear = fieldsToClear.filter(key => 
      !clearedFieldsRef.current.has(key) && 
      !prefilledFields.includes(key)
    );
    if (newFieldsToClear.length === 0) return;
    
    logger.info('FORM_VISIBILITY', `Clearing ${newFieldsToClear.length} hidden field(s) from agent wizard`, { 
      fieldsToClear: newFieldsToClear,
      skippedPrefilled: fieldsToClear.filter(k => prefilledFields.includes(k)).length
    });

    // Mark these fields as cleared to prevent infinite loop
    for (const key of newFieldsToClear) {
      clearedFieldsRef.current.add(key);
    }

    // Clear from form state - use the full fieldKey, not just the field name
    setFormData(prev => {
      const updated = { ...prev };
      for (const fieldKey of newFieldsToClear) {
        delete updated[fieldKey];
      }
      return updated;
    });
  }, [fieldsToClear, applicationId, prefilledFields]);

  // Clamp currentSectionIndex when sections become hidden
  // This prevents the index from pointing beyond visible sections
  useEffect(() => {
    if (currentSectionIndex >= visibleSections.length && visibleSections.length > 0) {
      setCurrentSectionIndex(visibleSections.length - 1);
    }
  }, [visibleSections.length, currentSectionIndex]);

  // funeral_fixed: auto-populate debit_order.bank = "Nedbank" so the branch
  // cascade can load without user interaction on the locked readonly field.
  // Depends on the current bank value so it re-fires when saved answers load
  // asynchronously and overwrite formData without the key (e.g. legacy drafts).
  // When the product changes away from funeral_fixed (create mode only), clean up
  // any debit_order.* keys that were set while funeral_fixed was selected.
  const debitOrderBank = formData['debit_order.bank'];
  useEffect(() => {
    if (productKey === 'funeral_fixed') {
      if (!debitOrderBank) {
        setFormData(prev => ({ ...prev, 'debit_order.bank': 'Nedbank' }));
      }
    } else if (!editMode) {
      const orphanedKeys = Object.keys(formData).filter(k => k.startsWith('debit_order.'));
      if (orphanedKeys.length > 0) {
        setFormData(prev => {
          const cleaned = { ...prev };
          orphanedKeys.forEach(k => delete cleaned[k]);
          return cleaned;
        });
      }
    }
  }, [productKey, debitOrderBank]);

  // ── isOnFormStep: true when the wizard is on the "Fill Application Form" step ──
  // Used as the primary guard for all funeral API effects so nothing fires
  // during the Select Client / Select Product steps.
  const isOnFormStep = useMemo(() => {
    const steps = isAgentMode
      ? (editMode
          ? ['Fill Application Form', 'Review & Submit']
          : ['Select Client', 'Select Product', 'Fill Application Form', 'Review & Submit'])
      : ['Fill Application Form', 'Review & Submit'];
    const formStepIndex = steps.indexOf('Fill Application Form');
    const adjustedStep = editMode ? activeStep - 2 : activeStep;
    return adjustedStep === formStepIndex;
  }, [isAgentMode, editMode, activeStep]);

  // Validate if current section has all required fields filled
  const isCurrentSectionComplete = useMemo(() => {
    // Determine which step is the "Fill Application Form" step
    const steps = isAgentMode
      ? (editMode 
          ? ['Fill Application Form', 'Review & Submit']
          : ['Select Client', 'Select Product', 'Fill Application Form', 'Review & Submit'])
      : ['Fill Application Form', 'Review & Submit'];
    
    const formStepIndex = steps.indexOf('Fill Application Form');
    const adjustedStep = editMode ? activeStep - 2 : activeStep;
    
    // Only validate when on the Fill Application Form step
    if (adjustedStep !== formStepIndex) return true;
    
    if (!formSchema || !visibleSections || visibleSections.length === 0) return false;
    
    const currentSection = visibleSections[currentSectionIndex];
    if (!currentSection) return false;
    
    // For repeater sections, just check if at least one item exists (optional validation)
    if (currentSection.type === 'repeater') {
      // Repeater sections are always "complete" (user can add 0 or more items)
      return true;
    }

    // Financial summary sections are read-only -- always valid
    if (currentSection.type === 'financial_summary') {
      return true;
    }
    
    // Check regular section fields
    const fields = Array.isArray(currentSection.fields) ? currentSection.fields : [];
    
    for (const field of fields) {
      const fieldPath = `${currentSection.key}.${field.key}`;
      
      // Skip non-visible fields
      const isVisible = fieldVisibility.get(fieldPath);
      if (isVisible === false) continue;
      
      // Check if field is required
      if (field.required) {
        const value = formData[fieldPath];
        
        // Field is incomplete if value is null, undefined, or empty string.
        // Do not use truthiness — 0 is valid for numeric fields, and dropdown
        // codes like "under_6000" / legacy "0_5999" must count as filled.
        if (field.type === 'boolean') {
          if (value === null || value === undefined) return false;
        } else if (value === null || value === undefined || value === '') {
          return false;
        }
      }
    }
    
    return true;
  }, [activeStep, editMode, isAgentMode, formSchema, visibleSections, currentSectionIndex, fieldVisibility, formData]);

  // Stable ref so useFuneralApi can call handleFieldChange even though it is
  // declared later in the component body (hooks must stay in the same order).
  const handleFieldChangeRef = useRef<((key: string, value: any) => void) | null>(null);

  // Stable ref so useFuneralApi can silently save the draft before re-quoting,
  // even though performDraftSave is defined after the hook call below.
  const saveDraftRef = useRef<(() => Promise<void>) | null>(null);

  // ── useFuneralApi hook — all Nedbank MyCover funeral-specific logic ──────────
  const {
    funeralEducation,
    funeralEducationLoading,
    funeralConsentGateActive,
    consentGateSectionIndex,
    epcProductId,
    funeralQuoteGateActive,
    funeralMaxDependents,
    funeralMaxDependentsLoading,
    funeralPolicySections,
    funeralDependentErrors,
    funeralQuoteLoading,
    funeralQuoteError,
    funeralQuoteIsTimeout,
    retryQuote,
    cisCheckLoading,
    cisCheckPassed,
    cisCheckError,
    fixedSectionCheckLoading,
    fixedSectionCheckError,
    fixedSectionEligibility,
    retryFixedSectionCheck,
    consumerCoverCheckLoading,
    consumerCoverCheckError,
    consumerCoverConstraints,
    retryConsumerCoverCheck,
    funeralCategoryLimits,
    funeralCategoryAgeRangeMin,
    FUNERAL_EDUCATION_CONSENT_KEY,
    FUNERAL_EDUCATION_CONSENT_AT_KEY,
    validateDependantRow,
    validateMemberCover,
    fetchDependantRelationTypes,
    fetchFamilyPackageRelationTypes,
    regularDependantsMaxItems,
    familyPackageCoverRange,
    familyPackageCoverRangeLoading,
    familyPackageAvailableSlots,
    trackFuneralConsent,
    issueFuneralPolicy,
    isPolicyIssuing,
    dependantsCoverStale,
    revalidateDependants,
    revalidateDependantsLoading,
    dependantsCoverSnapshot,
    revalidationErrors,
    dependantsQuoteStale,
    clearAndReturnToQuote,
    clearAndReturnToQuoteLoading,
  } = useFuneralApi({
    productKey,
    applicationId,
    isOnFormStep,
    formData,
    formSchema,
    selectedProduct,
    currentSectionIndex,
    visibleSections,
    sectionDataMap,
    showError,
    onFieldChange: (key: string, value: any) => handleFieldChangeRef.current?.(key, value),
    saveDraft: () => saveDraftRef.current?.() ?? Promise.resolve(),
    preFetchedCisCheck,
    preFetchedSectionEligibility,
    navigateToSection: setCurrentSectionIndex,
  });

  const {
    lifeQuoteLoading,
    lifeQuoteError,
    lifeQuoteIsTimeout,
    retryQuote: retryLifeQuote,
    issueLifePolicy,
  } = useLifeCoverApi({
    productKey,
    applicationId,
    formSchema,
    selectedProduct,
    currentSectionIndex,
    visibleSections,
    onFieldChange: (key: string, value: any) => handleFieldChangeRef.current?.(key, value),
    saveDraft: () => saveDraftRef.current?.() ?? Promise.resolve(),
  });

  const quoteLoading = funeralQuoteLoading || lifeQuoteLoading;
  const quoteError = funeralQuoteError || lifeQuoteError;
  const quoteIsTimeout = funeralQuoteIsTimeout || lifeQuoteIsTimeout;
  const retryCurrentQuote =
    (formSchema?.productKey ?? selectedProduct?.key) === 'life_cover' ? retryLifeQuote : retryQuote;

  // True while the consumer cover check is blocking the BYO setup_plan section.
  // Only applies once the main member is known to be covered — a dependants_only
  // plan requests no cover on the main member, so their ceiling can't block it.
  const funeralCoverCheckGateActive =
    (formSchema?.productKey ?? selectedProduct?.key) === 'funeral_cover_tcs' &&
    !!formData['setup_plan.cover_plan'] &&
    formData['setup_plan.cover_plan'] !== 'dependants_only' &&
    (consumerCoverCheckLoading ||
      !!consumerCoverCheckError ||
      (consumerCoverConstraints !== null && consumerCoverConstraints.allowedAmount === 0));

  // Auto-clear Family Supporter selections when main cover increases past the allowed headroom
  useEffect(() => {
    if ((formSchema?.productKey ?? selectedProduct?.key) !== 'funeral_cover_tcs') return;
    if (!consumerCoverConstraints) return;

    const cover   = Number(formData['setup_plan.self_cover_amount'] ?? 0);
    const allowed = Number(formData['setup_plan.allowed_cover_amount'] ?? consumerCoverConstraints.allowedAmount);
    if (!allowed || !cover) return;

    const fsEnabled = formData['optional_benefits.main_family_supporter'];
    if (!fsEnabled) return;

    const monthly = Number(formData['optional_benefits.main_family_supporter_amount'] ?? 0);
    const months  = Number(String(formData['optional_benefits.main_family_supporter_period'] ?? '').split('_')[0]);
    if (monthly > 0 && months > 0 && cover + monthly * months > allowed) {
      handleFieldChange('optional_benefits.main_family_supporter', false);
      handleFieldChange('optional_benefits.main_family_supporter_amount', null);
      handleFieldChange('optional_benefits.main_family_supporter_period', null);
      showError(
        'Family Supporter benefit removed',
        'The Family Supporter benefit has been removed because your selected cover amount no longer allows it.',
      );
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formData['setup_plan.self_cover_amount']]);

  // Auto-clear Family Supporter and Waiver of Premium when no dependants or family packages remain
  useEffect(() => {
    if ((formSchema?.productKey ?? selectedProduct?.key) !== 'funeral_cover_tcs') return;

    const dependants = sectionDataMap['dependants'] ?? [];
    const familyPackages = (sectionDataMap['family_packages'] ?? []).filter(
      (p: any) => Array.isArray(p?.members) && p.members.length > 0,
    );
    if (dependants.length > 0 || familyPackages.length > 0) return;

    if (formData['optional_benefits.main_family_supporter']) {
      handleFieldChange('optional_benefits.main_family_supporter', false);
      handleFieldChange('optional_benefits.main_family_supporter_amount', null);
      handleFieldChange('optional_benefits.main_family_supporter_period', null);
    }
    if (formData['optional_benefits.main_premium_waiver']) {
      handleFieldChange('optional_benefits.main_premium_waiver', false);
      handleFieldChange('optional_benefits.main_premium_waiver_period', null);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sectionDataMap['dependants'], sectionDataMap['family_packages']]);

  // Function to prefill form fields from agent profile data
  const prefillFromAgentProfile = useCallback(async (schema: any, existingData: Record<string, any>) => {
    if (!schema?.schema?.sections) return;
    
    try {
      logger.info('AGENT_PROFILE_PREFILL', 'Fetching agent profile for prefill');
      const profileResponse = await AgentProfileApi.getPrefill();
      const agentProfileValues = profileResponse.data.values || {};
      
      if (Object.keys(agentProfileValues).length === 0) {
        logger.info('AGENT_PROFILE_PREFILL', 'No agent profile values to prefill');
        return;
      }
      
      logger.info('AGENT_PROFILE_PREFILL', 'Agent profile data fetched', {
        profileFieldCount: Object.keys(agentProfileValues).length,
      });
      
      // Find all fields with prefillFrom property that references agent_profile
      const agentProfilePrefills: Record<string, string | null> = {};
      const appliedProfileFields: string[] = [];
      
      for (const section of schema.schema.sections) {
        const sectionKey = section.key;
        const fields = section.fields || [];
        
        for (const field of fields) {
          const prefillFrom = field.prefillFrom;
          if (prefillFrom && typeof prefillFrom === 'string' && prefillFrom.startsWith('agent_profile.')) {
            const profileKey = prefillFrom.replace('agent_profile.', '');
            const value = agentProfileValues[profileKey];
            const fullFieldKey = `${sectionKey}.${field.key}`;
            
            // Only prefill if:
            // 1. Value exists in agent profile
            // 2. The field doesn't already have a value from client prefill
            if (value !== undefined && value !== null && !existingData[fullFieldKey]) {
              agentProfilePrefills[fullFieldKey] = value;
              appliedProfileFields.push(fullFieldKey);
            }
          }
        }
      }
      
      if (Object.keys(agentProfilePrefills).length > 0) {
        setFormData(prev => ({
          ...prev,
          ...agentProfilePrefills,
        }));
        setPrefilledFields(prev => [...prev, ...appliedProfileFields]);
        
        logger.info('AGENT_PROFILE_PREFILL', 'Applied agent profile prefill', {
          fieldsApplied: appliedProfileFields,
        });
      }
    } catch (error: any) {
      // Don't fail silently - log but don't block flow
      logger.warn('AGENT_PROFILE_PREFILL', 'Failed to prefill from agent profile', {
        error: error?.message || error,
      });
    }
  }, []);

  // Create application draft
  const createDraftMutation = useMutation({
    mutationFn: async ({ clientId }: { clientId: number }) => {
      logger.info(isAgentMode ? 'AGENT_WIZARD' : 'USER_FORM', 'Creating application draft', { 
        clientId, 
        productKey, 
        productId,
        mode: isAgentMode ? 'agent' : 'user'
      });
      
      // Use correct API based on mode
      const response = isAgentMode
        ? await AgentApi.createApplication(String(clientId), { productKey, productId })
        : await ApplicationsApi.create(productKey);
      
      return response.data;
    },
    onSuccess: async (data) => {
      const appId = data.id;
      setApplicationId(appId);
      
      logger.info('AGENT_WIZARD', 'Application draft created, attempting prefill', { 
        applicationId: appId,
        clientId: selectedClient?.id,
        productKey
      });
      
      // Declare prefilledData outside the if block so it's accessible for agent profile prefill
      let prefilledData: Record<string, any> = {};
      
      // Attempt to prefill client data
      if (selectedClient?.id && productKey) {
        setIsPrefilling(true);
        setPrefillError(null);
        
        try {
          logger.info('AGENT_PREFILL', 'Fetching client prefill data', { 
            clientId: selectedClient.id, 
            productKey 
          });
          
          const prefillResponse = await FormsApi.getPrefill(productKey, selectedClient.id);
          prefilledData = prefillResponse.data.prefilled || {};
          const appliedFields = prefillResponse.data.applied || [];
          
          logger.info('AGENT_PREFILL', 'Client prefill data fetched successfully', { 
            fieldsCount: Object.keys(prefilledData).length,
            appliedFields,
            prefilledData // Log the actual data to see values
          });
          
          // Set prefilled data to local state - don't save to backend yet
          // The form will save visible fields as the user progresses through sections
          // This avoids the "forbidden_fields" error from trying to save fields
          // that aren't visible in DRAFT state
          if (Object.keys(prefilledData).length > 0) {
            // Update local form data with prefilled values — merge so agent_number
            // set by the concurrent agent-profile prefill effect is not wiped out
            setFormData(prev => ({ ...prev, ...prefilledData }));
            setPrefilledFields(appliedFields);
            
            logger.info('AGENT_PREFILL', 'Prefilled data loaded into form (local state)', { 
              applicationId: appId,
              fieldsCount: Object.keys(prefilledData).length 
            });
            
            showSuccess('Data Pre-filled', `${appliedFields.length} field(s) populated from client's verified data`);
          } else {
            logger.info('AGENT_PREFILL', 'No prefill data available for client');
          }
        } catch (prefillError: any) {
          // Handle prefill errors gracefully - don't let 403 cause logout
          // The global 403 handler should NOT trigger for prefill errors
          const prefillStatus = prefillError?.response?.status;
          const prefillErrorMsg = prefillError?.response?.data?.message || prefillError?.message;
          const prefillErrorCode = prefillError?.response?.data?.error;
          
          // Log with specific context for debugging
          if (prefillStatus === 403) {
            logger.warn('AGENT_PREFILL', 'Permission denied for client prefill - check agent roles and onboarding relationship', { 
              clientId: selectedClient.id,
              productKey,
              status: prefillStatus,
              errorCode: prefillErrorCode,
              error: prefillErrorMsg 
            });
            setPrefillError('Client data prefill not available. You may not have permission to access this client\'s data.');
          } else if (prefillStatus === 404) {
            logger.warn('AGENT_PREFILL', 'Client prefill data not found', { 
              clientId: selectedClient.id,
              productKey,
              status: prefillStatus,
              error: prefillErrorMsg 
            });
            setPrefillError('No prefill data available for this client. Please fill the form manually.');
          } else {
            logger.warn('AGENT_PREFILL', 'Prefill failed, continuing with empty form', { 
              clientId: selectedClient.id,
              productKey,
              status: prefillStatus,
              error: prefillErrorMsg 
            });
            setPrefillError('Could not load client data automatically. Please fill manually.');
          }
          
          // Continue with application - prefill failure should not block the flow
        } finally {
          setIsPrefilling(false);
        }
      }
      
      // Note: Agent profile prefill happens in useEffect when formSchema loads
      // (formSchema is not loaded yet at this point in the flow)
      
      // Advance to the form step now that draft is created
      logger.info('AGENT_WIZARD', 'Draft created successfully, advancing to form step', { applicationId: appId });
      setActiveStep(2);
    },
    onError: (error: any) => {
      logger.error('AGENT_WIZARD', 'Failed to create application draft', { error });
      
      // Handle draft exists error - redirect to existing draft
      if (error?.response?.status === 409 && error?.response?.data?.error === 'draft_exists_for_product') {
        const existingAppId = error.response.data.details.applicationId;
        const productName = selectedProduct?.name || 'this product';
        
        setDuplicateDraftConfirm({
          open: true,
          productName,
          existingAppId,
          status: 'DRAFT',
        });
        return;
      }
      
      // Handle active application exists error (SUBMITTED, APPROVED, etc.)
      if (error?.response?.status === 409 && error?.response?.data?.error === 'active_application_exists') {
        const existingAppId = error.response.data.details.applicationId;
        const productName = selectedProduct?.name || 'this product';
        const status = error.response.data.details.status || 'SUBMITTED';
        
        logger.info('AGENT_WIZARD', 'Active application found', { existingAppId, productName, status });
        
        setDuplicateDraftConfirm({
          open: true,
          productName,
          existingAppId,
          status,
        });
        return;
      }
      
      showError('Draft Creation Failed', error?.response?.data?.message || error.message);
    },
  });

  // Core save logic extracted so it can be called silently (e.g. before quote
  // generation) without triggering the user-visible toasts from saveDraftMutation.
  // Optional sectionKeys scopes the payload to those sections only — used by
  // "Next Section" so incomplete / invalid later pages do not block navigation.
  const performDraftSave = async (opts?: { sectionKeys?: string[] }) => {
    if (!applicationId) throw new Error('No application ID');

    const scopedSections =
      opts?.sectionKeys && opts.sectionKeys.length > 0
        ? new Set(opts.sectionKeys)
        : null;
    const isInScope = (fieldPathOrSectionKey: string) => {
      if (!scopedSections) return true;
      const sectionKey = fieldPathOrSectionKey.includes('.')
        ? fieldPathOrSectionKey.split('.')[0]!
        : fieldPathOrSectionKey;
      return scopedSections.has(sectionKey);
    };

    // 1. Save scalar answers - only valid scalar paths (not repeater/info fields)
    const scalarFieldMap = flattenScalarFieldMap(formSchema);
    const processedAnswers: Record<string, any> = {};
    for (const [key, value] of Object.entries(formData)) {
      if (!scalarFieldMap.has(key)) continue;
      if (!isInScope(key)) continue;
      // Skip fields that are not visible (e.g., agent-only fields for users)
      if (fieldVisibility.get(key) === false) continue;

      // Convert empty / whitespace-only strings to null (intentional field deletion)
      if (value === null || value === undefined) {
        processedAnswers[key] = null;
      } else if (typeof value === 'string') {
        const trimmed = value.trim();
        processedAnswers[key] = trimmed === '' ? null : trimmed;
      } else {
        processedAnswers[key] = value;
      }
    }

    // Coerce boolean fields: a switch that was never clicked is semantically false.
    // Only for visible scalar booleans — not repeater or agent-only fields.
    for (const [path, field] of scalarFieldMap.entries()) {
      if (field.type !== 'boolean') continue;
      if (!isInScope(path)) continue;
      if (fieldVisibility.get(path) === false) continue;
      if (!(path in processedAnswers)) {
        processedAnswers[path] = false;
      }
    }

    // Use correct API based on mode (skip when scoped save has no scalars)
    if (Object.keys(processedAnswers).length > 0) {
      if (isAgentMode) {
        await AgentApi.updateApplication(String(applicationId), { answers: processedAnswers });
      } else {
        await ApplicationsApi.patchAnswers(applicationId, processedAnswers);
      }
    }

    // 2. Save visible repeater sections only — hidden sections were already cleaned
    // up by the backend cleanup on the scalar-answer PUT above. Sending them here
    // would re-insert orphaned data for sections that are currently hidden.
    const visibleSectionKeys = new Set(visibleSections.map((s) => s.key));
    const sectionSavePromises = Object.entries(sectionDataMap)
      .filter(
        ([sectionKey, data]) =>
          Array.isArray(data) &&
          visibleSectionKeys.has(sectionKey) &&
          isInScope(sectionKey)
      )
      .map(([sectionKey, data]) =>
        ApplicationsApi.updateSection(applicationId, sectionKey, data)
      );

    if (sectionSavePromises.length > 0) {
      await Promise.all(sectionSavePromises);
      logger.info('AGENT_WIZARD', 'Saved repeater sections', {
        sectionKeys: Object.keys(sectionDataMap).filter(k => Array.isArray(sectionDataMap[k]) && isInScope(k)),
        sectionCounts: Object.fromEntries(
          Object.entries(sectionDataMap)
            .filter(([k, data]) => Array.isArray(data) && isInScope(k))
            .map(([k, v]) => [k, Array.isArray(v) ? v.length : 0])
        )
      });
    }
  };

  // Save draft
  const saveDraftMutation = useMutation({
    mutationFn: (opts?: { sectionKeys?: string[] }) => performDraftSave(opts),
    onSuccess: () => {
      const sectionCount = Object.keys(sectionDataMap).filter(k => Array.isArray(sectionDataMap[k]) && sectionDataMap[k].length > 0).length;
      const message = sectionCount > 0
        ? `Draft saved with ${sectionCount} section(s)`
        : 'Draft saved';
      
      logger.info('AGENT_WIZARD', 'Draft and sections saved successfully', { 
        applicationId,
        sectionCount,
        sections: Object.keys(sectionDataMap).filter(k => Array.isArray(sectionDataMap[k]) && sectionDataMap[k].length > 0)
      });
      
      showSuccess('Draft Saved', message);
      setJustSaved(true);
      if (justSavedTimerRef.current) clearTimeout(justSavedTimerRef.current);
      justSavedTimerRef.current = setTimeout(() => setJustSaved(false), 2500);
    },
    onError: (error: any) => {
      logger.error('AGENT_WIZARD', 'Failed to save draft', { error });
      const data = error?.response?.data;
      const parsed = parseValidationError(error);

      if (parsed?.hasErrors && parsed.fieldErrors.size > 0) {
        const nextErrors: Record<string, string> = {};
        const bullets: string[] = [];
        parsed.fieldErrors.forEach((messages, path) => {
          const friendly = humanizeDraftFieldError(path, messages);
          nextErrors[path] = friendly;
          bullets.push(`• ${friendly}`);
        });
        setSectionFieldErrors((prev) => ({ ...prev, ...nextErrors }));
        const firstPath = Object.keys(nextErrors)[0];
        showError('Check this section', bullets.join('\n'));
        if (firstPath) setTimeout(() => scrollToFirstError(firstPath), 0);
        return;
      }

      let message = data?.message || error.message;
      if (data?.error === 'validation_failed' && data?.details) {
        const fields = Object.keys(data.details);
        message = fields.length
          ? `Validation failed for: ${fields.slice(0, 3).join(', ')}${fields.length > 3 ? ` (+${fields.length - 3} more)` : ''}`
          : 'Some fields have invalid values';
      }
      showError('Draft Save Failed', message);
    },
  });

  // Submit application
  const submitMutation = useMutation({
    mutationFn: async () => {
      if (!applicationId) throw new Error('No application ID');
      
      logger.info(isAgentMode ? 'AGENT_WIZARD' : 'USER_FORM', 'Submitting application', { 
        applicationId,
        mode: isAgentMode ? 'agent' : 'user'
      });
      
      // Use correct API based on mode
      if (isAgentMode) {
        // Prefer selectedClient, fall back to clientId on existingApp in case the clients
        // list query hasn't resolved yet (race condition on slow networks).
        const clientId = selectedClient?.id ?? existingApp?.clientId ?? existingApp?.userId;
        if (!clientId) throw new Error('No client selected');
        await AgentApi.submitApplication(String(clientId), String(applicationId), {});
      } else {
        await ApplicationsApi.submit(applicationId);
      }
    },
    onSuccess: () => {
      logger.info(isAgentMode ? 'AGENT_WIZARD' : 'USER_FORM', 'Application submitted successfully', { applicationId });
      
      // Invalidate relevant queries and navigate based on mode
      if (isAgentMode) {
        queryClient.invalidateQueries({ queryKey: ['agentApplications'] });
        navigate('/agent');
      } else {
        queryClient.invalidateQueries({ queryKey: ['applications'] });
        navigate('/dashboard');
      }
    },
    onError: (error: any) => {
      logger.error('AGENT_WIZARD', 'Failed to submit application', { error });

      const responseData = error?.response?.data;
      const status = error?.response?.status;

      // Profile incomplete — redirect user to complete their profile
      if (responseData?.error === 'profile_incomplete') {
        const steps: string[] = responseData.requiredSteps || [];
        const stepLabels: Record<string, string> = {
          contact_details: 'Contact Details (mobile number)',
          identity_extended: 'Identity Details',
          residential_address: 'Residential Address',
          employment_details: 'Employment Details',
        };
        const stepsText = steps.map((s: string) => stepLabels[s] || s).join(', ');
        logger.warn('AGENT_WIZARD', 'Profile incomplete before submission', { requiredSteps: steps });
        showError(
          'Profile Incomplete',
          `Please complete your profile before submitting. Missing: ${stepsText || 'required information'}.`
        );
        navigate('/complete-profile');
        return;
      }

      // Corrections limit reached — open dedicated modal with role-aware copy.
      // Backend returns 422 with error: 'corrections_limit_exceeded' from both
      // POST /applications/:id/submit and PUT /applications/:id (agent path).
      if (status === 422 && responseData?.error === 'corrections_limit_exceeded') {
        const correctionCount = Number(responseData?.correctionCount ?? 0);
        const limit = Number(responseData?.limit ?? 0);
        logger.warn('AGENT_WIZARD', 'Corrections limit reached on submit', {
          applicationId,
          correctionCount,
          limit,
          mode: isAgentMode ? 'agent' : 'user',
        });
        setCorrectionsLimitDialog({ open: true, correctionCount, limit });
        return;
      }

      // Form / business-rules validation failures
      if (status === 422) {
        const failures = responseData?.failures || [];
        logger.warn('AGENT_WIZARD', 'Application validation failures', { applicationId, failures });
        const errorMessage = failures.length > 0
          ? `Please fill in all required fields:\n${failures.map((f: any) => `- ${f.path}: ${f.message}`).join('\n')}`
          : 'Please fill in all required fields';
        showError('Validation Failed', errorMessage);
        console.error('[AGENT_WIZARD] Validation failures:', failures);
        return;
      }

      showError('Submission Failed', responseData?.message || error.message);
    },
  });

  // Preview signature document query (for agent review step)
  const signaturePreviewQuery = useQuery({
    queryKey: ['signaturePreview', applicationId],
    queryFn: async () => {
      if (!applicationId) return null;
      const { data } = await ApplicationsApi.previewSignatureDocument(String(applicationId));
      return data;
    },
    enabled: Boolean(applicationId) && activeStep === (editMode ? 3 : 3) && isAgentMode,
    staleTime: 30000, // Cache for 30 seconds
    retry: false, // Don't retry if preview fails
  });

  const handleNext = async () => {
    // Prevent multiple clicks during save operations
    if (isDraftSaving || saveDraftMutation.isPending || submitMutation.isPending || isPolicyIssuing || createDraftMutation.isPending) {
      logger.warn('FORM_NAVIGATION', 'Ignoring Next click - save operation in progress');
      return;
    }
    
    // In edit mode, skip validation for client/product steps
    if (!editMode) {
      if (activeStep === 0 && !selectedClient) {
        showWarning('Client Required', 'Please select a client');
        return;
      }
      if (activeStep === 1 && !selectedProduct) {
        showWarning('Product Required', 'Please select a product');
        return;
      }
      if (activeStep === 1 && selectedClient && selectedProduct) {
        const isFixedProduct = selectedProduct.key === 'funeral_fixed';

        if (selectedProduct.key === 'life_cover' && lifeCoverBlocked) {
          setPreCreationError(lifeCoverBlockReason);
          showWarning('MyCover Life Unavailable', lifeCoverBlockReason);
          return;
        }

        if (isFixedProduct) {
          // ── Pre-creation eligibility gate (funeral_fixed) ─────────────────
          // Run age check, CIS check, then section check sequentially.
          // Only create the application if all three pass.
          setPreCreationError(null);
          setPreCreationChecking(true);
          try {
            await FuneralApi.ageCheck({ clientId: selectedClient.id, productKey: 'funeral_fixed' });
          } catch (err: any) {
            setPreCreationChecking(false);
            const msg = err?.response?.data?.message || 'This client does not meet the age requirement (18–55 years) for this product.';
            setPreCreationError(msg);
            return;
          }
          try {
            await FuneralApi.cisCheck({ clientId: selectedClient.id });
          } catch {
            setPreCreationChecking(false);
            setPreCreationError(
              'The client could not be verified as a Nedbank client. This product is only available to existing Nedbank clients.'
            );
            return;
          }

          let sectionResult: FixedSectionEligibility;
          try {
            const { data } = await FuneralApi.fixedSectionCheck({ clientId: selectedClient.id });
            sectionResult = data;
          } catch {
            setPreCreationChecking(false);
            setPreCreationError('Could not verify policy eligibility. Please try again.');
            return;
          }

          if (!sectionResult.individual30k.allowed && !sectionResult.familyCover.allowed) {
            setPreCreationChecking(false);
            setPreCreationError(
              'This client already holds the maximum number of funeral fixed policies and is not eligible for a new application.'
            );
            return;
          }

          // Both checks passed — seed results so useFuneralApi skips the re-calls
          setPreFetchedCisCheck({ passed: true });
          setPreFetchedSectionEligibility(sectionResult);
          setPreCreationChecking(false);
        }

        // Create draft when moving to form step
        createDraftMutation.mutate({
          clientId: selectedClient.id
        });
        // Navigation will happen after draft is created
        return;
      }
    }
    
    // Auto-save current draft before moving to next step (if we have data)
    if (applicationId && (Object.keys(formData).length > 0 || Object.keys(sectionDataMap).filter(k => Array.isArray(sectionDataMap[k]) && sectionDataMap[k].length > 0).length > 0)) {
      setIsDraftSaving(true);
      try {
        await saveDraftMutation.mutateAsync();
        logger.info('AGENT_WIZARD', 'Auto-saved on step navigation', { 
          fromStep: activeStep, 
          toStep: activeStep + 1 
        });
      } catch (error) {
        logger.warn('AGENT_WIZARD', 'Failed to auto-save on step change', { error });
        // Continue anyway - don't block navigation
      } finally {
        setIsDraftSaving(false);
      }
    }
    
    setActiveStep((prevStep) => prevStep + 1);
  };

  const handleBack = async () => {
    // Prevent multiple clicks during save operations
    if (isDraftSaving || saveDraftMutation.isPending || submitMutation.isPending || isPolicyIssuing || createDraftMutation.isPending) {
      logger.warn('FORM_NAVIGATION', 'Ignoring Back click - save operation in progress');
      return;
    }
    
    // In edit mode, don't allow going back past the form step
    if (editMode && activeStep <= 2) {
      return;
    }
    
    // Auto-save current draft before going back (if we have data)
    if (applicationId && (Object.keys(formData).length > 0 || Object.keys(sectionDataMap).filter(k => Array.isArray(sectionDataMap[k]) && sectionDataMap[k].length > 0).length > 0)) {
      setIsDraftSaving(true);
      try {
        await saveDraftMutation.mutateAsync();
        logger.info('AGENT_WIZARD', 'Auto-saved on step navigation', { 
          fromStep: activeStep, 
          toStep: activeStep - 1 
        });
      } catch (error) {
        logger.warn('AGENT_WIZARD', 'Failed to auto-save on step change', { error });
        // Continue anyway - don't block navigation
      } finally {
        setIsDraftSaving(false);
      }
    }
    
    setActiveStep((prevStep) => prevStep - 1);
  };

  /**
   * Pre-flight check before navigating to the review_quote section for BYO (funeral_cover_tcs).
   * Returns true if navigation should proceed, false if it should be blocked.
   */
  const validateBeforeReviewQuote = (): boolean => {
    if (productKey !== 'funeral_cover_tcs') return true;

    const coverPlan = formData?.['setup_plan.cover_plan'] as string | undefined;
    const selfCoverAmount = Number(formData?.['setup_plan.self_cover_amount'] ?? 0);

    const dependantsCount = sectionDataMap?.['dependants']?.length ?? 0;
    const familyPackageMembersCount = (sectionDataMap?.['family_packages'] ?? [])
      .flatMap((p: any) => p?.members ?? []).length;
    const hasDependants = dependantsCount > 0 || familyPackageMembersCount > 0;

    if (coverPlan === 'dependants_only' || coverPlan === 'myself_and_dependants') {
      if (!hasDependants) {
        showWarning(
          'No Dependants Added',
          coverPlan === 'dependants_only'
            ? 'Please add at least one dependant before generating a quote.'
            : 'Please add at least one dependant or family package member before generating a quote.',
        );
        return false;
      }
    }

    if (coverPlan === 'myself' || coverPlan === 'myself_and_dependants') {
      if (!selfCoverAmount) {
        showWarning(
          'Main Member Cover Required',
          'Please enter a cover amount for the main member before generating a quote.',
        );
        return false;
      }
    }

    if (dependantsCoverStale) {
      showWarning(
        'Dependants Outdated',
        'The main cover amount changed after dependants were added. Please go to the Dependants section and re-validate before generating a quote.',
      );
      return false;
    }

    return true;
  };

  const handleSaveDraft = async () => {
    if (!applicationId) {
      showWarning('Cannot Save', 'Please complete the first two steps before saving');
      return;
    }
    
    // Validate field keys before saving
    if (formSchema) {
      const validation = validateAnswerKeys(formData, formSchema);
      if (!validation.valid) {
        logger.error('AGENT_WIZARD', 'Invalid field keys detected', {
          invalidKeys: validation.invalidKeys,
          exampleValidKeys: validation.validKeys
        });
        showError(
          'Form Error',
          `Invalid field keys detected: ${validation.invalidKeys.join(', ')}. All keys must use 'section.field' format.`
        );
        return;
      }

      if (validation.staleKeys.length > 0) {
        logger.warn('AGENT_WIZARD', 'Dropping answers from retired form sections before save', {
          staleKeys: validation.staleKeys,
        });
        setFormData(prev => pruneStaleAnswerKeys(prev, formSchema).answers);
      }
      
      // Log key format for debugging
      logger.info('AGENT_WIZARD_SAVE', 'Saving form data', {
        applicationId,
        totalKeys: Object.keys(formData).length,
        sampleKeys: Object.keys(formData).slice(0, 5),
        keysWithoutDot: Object.keys(formData).filter(k => !k.includes('.')),
        keysWithDot: Object.keys(formData).filter(k => k.includes('.')).slice(0, 5)
      });
    }
    
    // Prevent multiple saves
    if (isDraftSaving || saveDraftMutation.isPending) {
      logger.warn('SAVE_DRAFT', 'Ignoring Save Draft click - save already in progress');
      return;
    }
    
    setIsDraftSaving(true);
    try {
      await saveDraftMutation.mutateAsync();
      showSuccess('Draft Saved', 'Your progress has been saved successfully');
    } catch (error) {
      // Error already handled in mutation
    } finally {
      setIsDraftSaving(false);
    }
  };

  const validateCurrentSection = (): boolean => {
    if (!formSchema) return true;
    const currentSection = visibleSections[currentSectionIndex];
    if (!currentSection) return true;

    const combinedFormData = { ...formData, ...sectionDataMap };
    const errors = validateFormSection(
      formSchema,
      currentSection.key,
      combinedFormData,
      user?.roles || []
    );

    const nextErrors = Object.fromEntries(errors.map((error) => [error.path, error.message]));
    setSectionFieldErrors(nextErrors);

    if (errors.length === 0) return true;

    logger.warn('AGENT_WIZARD', 'Current section validation failed', {
      applicationId,
      sectionKey: currentSection.key,
      errors,
    });
    showError(
      `Check ${currentSection.title}`,
      errors.map((error) => `• ${error.message}`).join('\n')
    );
    setTimeout(() => scrollToFirstError(errors[0]!.path), 0);
    return false;
  };

  const handleSectionForward = async () => {
    if (!validateCurrentSection()) return;

    const currentSection = visibleSections[currentSectionIndex];
    const nextIndex = Math.min(visibleSections.length - 1, currentSectionIndex + 1);
    const nextSectionKey = visibleSections[nextIndex]?.key;
    if (nextSectionKey === 'review_quote' && !validateBeforeReviewQuote()) return;
    if (applicationId && currentSection?.key) {
      try {
        // Persist only this page — full-form draft save would re-validate later
        // sections (mins, dropdowns, stale values) and block Next incorrectly.
        await saveDraftMutation.mutateAsync({ sectionKeys: [currentSection.key] });
      } catch {
        // The mutation displays the server validation error. Do not advance
        // while the current section failed to persist.
        return;
      }
    }
    setSectionFieldErrors({});
    setCurrentSectionIndex(nextIndex);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = () => {
    // Prevent opening dialog during save operations
    if (isDraftSaving || saveDraftMutation.isPending || submitMutation.isPending || isPolicyIssuing || createDraftMutation.isPending) {
      logger.warn('FORM_SUBMIT', 'Ignoring Submit click - operation in progress');
      return;
    }
    setSubmitDialogOpen(true);
  };

  const confirmSubmit = async () => {
    // Validate field keys before submitting
    if (formSchema) {
      const validation = validateAnswerKeys(formData, formSchema);
      if (!validation.valid) {
        logger.error('AGENT_WIZARD', 'Invalid field keys detected at submission', {
          invalidKeys: validation.invalidKeys,
          exampleValidKeys: validation.validKeys
        });
        showError(
          'Form Error',
          `Cannot submit: Invalid field keys detected: ${validation.invalidKeys.join(', ')}. All keys must use 'section.field' format.`
        );
        setSubmitDialogOpen(false);
        return;
      }

      if (validation.staleKeys.length > 0) {
        logger.warn('AGENT_WIZARD', 'Dropping answers from retired form sections before submit', {
          staleKeys: validation.staleKeys,
        });
        setFormData(prev => pruneStaleAnswerKeys(prev, formSchema).answers);
      }
      
      // Log key format for debugging
      logger.info('AGENT_WIZARD_SUBMIT', 'Submitting application with validated keys', {
        applicationId,
        totalKeys: Object.keys(formData).length,
        sampleKeys: Object.keys(formData).slice(0, 5),
        allKeysValid: validation.valid
      });
    }
    
    // Validate required fields before submission
    if (formSchema) {
      // Combine formData with sectionDataMap (repeater sections)
      const combinedFormData = { ...formData, ...sectionDataMap };
      
      // Fetch uploaded documents for validation
      let uploadedDocuments: any[] = [];
      try {
        const { data } = await ApplicationsApi.listDocuments(String(applicationId));
        uploadedDocuments = Array.isArray(data?.items) ? data.items : [];
      } catch (err) {
        logger.warn('AGENT_WIZARD', 'Could not fetch documents for validation', { error: err });
      }
      
      const validationErrors = validateFormSubmission(
        formSchema,
        combinedFormData,
        user?.roles || [], // Use actual user roles
        uploadedDocuments
      );

      // Beneficiary must be 18+ — check from ID number
      const beneficiaryIdNumber = combinedFormData['beneficiary.id_number'];
      if (beneficiaryIdNumber && String(beneficiaryIdNumber).length === 11) {
        const beneficiaryDOB = extractDOBFromNamibianID(String(beneficiaryIdNumber));
        if (beneficiaryDOB) {
          const ageYears = (Date.now() - new Date(beneficiaryDOB).getTime()) / (365.25 * 24 * 60 * 60 * 1000);
          if (ageYears < 18) {
            validationErrors.push({
              path: 'beneficiary.id_number',
              label: 'Beneficiary ID Number',
              message: 'Beneficiary must be 18 years or older',
              sectionTitle: 'Beneficiary Details',
              sectionKey: 'beneficiary',
            });
          }
        }
      }
      
      if (validationErrors.length > 0) {
        logger.warn('AGENT_WIZARD', 'Form validation failed', { 
          applicationId, 
          errorCount: validationErrors.length, 
          errors: validationErrors 
        });
        
        const errorMessage = formatValidationErrors(validationErrors);
        showError('Please Complete Required Fields', errorMessage);
        
        // Return to the first invalid section and show the same inline red
        // errors used by per-section navigation.
        const firstError = validationErrors[0];
        if (firstError) {
          const firstErrorSectionIndex = visibleSections.findIndex(
            (section: any) => section.key === firstError.sectionKey
          );
          const visibleSectionErrors = validationErrors.filter(
            (error) => error.sectionKey === firstError.sectionKey
          );
          setSectionFieldErrors(
            Object.fromEntries(visibleSectionErrors.map((error) => [error.path, error.message]))
          );
          if (firstErrorSectionIndex >= 0) {
            setCurrentSectionIndex(firstErrorSectionIndex);
          }
          setTimeout(() => scrollToFirstError(firstError.path), 0);
        }
        
        setSubmitDialogOpen(false);
        return; // Block submission
      }
    }
    
    setSubmitDialogOpen(false);
    
    // Save draft first to ensure all data is persisted before submission
    if (applicationId && Object.keys(formData).length > 0) {
      setIsDraftSaving(true);
      try {
        await saveDraftMutation.mutateAsync();
        logger.info(isAgentMode ? 'AGENT_WIZARD' : 'USER_FORM', 'Draft saved before submission', { applicationId });
      } catch (error) {
        logger.error(isAgentMode ? 'AGENT_WIZARD' : 'USER_FORM', 'Failed to save draft before submission', { error });
        showError('Save Failed', 'Failed to save your data before submission. Please try again.');
        setIsDraftSaving(false);
        return;
      } finally {
        setIsDraftSaving(false);
      }
    }
    
    // Funeral Cover (TCS/Fixed): Issue policy via Nedbank API before final submission
    const proceedFuneral = await issueFuneralPolicy();
    if (!proceedFuneral) return;
    const proceedLife = await issueLifePolicy();
    if (!proceedLife) return;

    try {
      await submitMutation.mutateAsync();
    } catch (error) {
      // Error already handled in mutation
    }
  };

  const handleFieldChange = (fieldKey: string, value: any) => {
    setSectionFieldErrors(prev => {
      if (!prev[fieldKey]) return prev;
      const next = { ...prev };
      delete next[fieldKey];
      return next;
    });

    setFormData(prev => {
      // First, update the changed field
      const updated = {
        ...prev,
        [fieldKey]: value
      };
      
      // Auto-populate signature date when signature is captured
      if ((fieldKey.endsWith('.signature') || fieldKey.endsWith('_signature')) && value) {
        const dateFieldKey = resolveSignatureDateFieldKey(fieldKey);
        const currentDate = getTodayDateString();

        if (dateFieldKey && fieldExistsInSchema(formSchema, dateFieldKey)) {
          logger.info('AGENT_WIZARD', 'Auto-populating signature date', {
            signatureField: fieldKey,
            dateField: dateFieldKey,
            date: currentDate
          });
          console.log(`[SIGNATURE_DATE] Auto-populating ${dateFieldKey} with ${currentDate}`);
          updated[dateFieldKey] = currentDate;
        }

        // Auto-confirm declaration when applicant signature is captured
        const sectionKey = fieldKey.split('.').slice(0, -1).join('.');
        const section = getFormSections(formSchema).find((s: any) => s.key === sectionKey);
        const hasConfirmField = section?.fields?.some((f: any) => f.key === 'confirm');
        if (hasConfirmField) {
          updated[`${sectionKey}.confirm`] = true;
        }

        // Funeral Cover (TCS/Fixed): Track consent with Nedbank when declaration is signed
        const idNum = prev?.['personal_details.id_number'] || prev?.['id_number'] || '';
        if (idNum) trackFuneralConsent(idNum);
      }
      
      // Auto-populate date_of_birth when id_number changes
      if (fieldKey.endsWith('.id_number') && value) {
        const extractedDOB = extractDOBFromNamibianID(value);
        
        if (extractedDOB) {
          // Determine the DOB field key in the same section/repeater
          const dobFieldKey = fieldKey.replace('.id_number', '.date_of_birth');
          
          // Check if the DOB field actually exists in the form schema
          const dobFieldExists = formSchema?.sections?.some((section: any) => 
            section.fields?.some((field: any) => {
              const fullFieldKey = `${section.key}.${field.key}`;
              return fullFieldKey === dobFieldKey;
            }) || 
            // Check in repeater fields
            section.fields?.some((field: any) => 
              field.type === 'repeater' && 
              field.fields?.some((subField: any) => {
                const parts = dobFieldKey.split('.');
                if (parts.length >= 3 && parts[0] === section.key && parts[1] === field.key) {
                  return subField.key === parts[parts.length - 1];
                }
                return false;
              })
            )
          );
          
          // Only populate if DOB field exists in schema, is empty, and hasn't been manually edited
          if (dobFieldExists && (!updated[dobFieldKey] || !manuallyEditedFields.has(dobFieldKey))) {
            updated[dobFieldKey] = extractedDOB;
            
            logger.info('FORM_AUTO_FILL', 'Auto-populated DOB from ID', {
              idField: fieldKey,
              dobField: dobFieldKey,
              extractedDOB
            });
            console.log(`[DOB_AUTO_FILL] Auto-populating ${dobFieldKey} with ${extractedDOB} from ID number`);
          } else if (!dobFieldExists) {
            console.log(`[DOB_AUTO_FILL] Skipping DOB auto-fill for ${dobFieldKey} - field not in form schema`);
          }
        }
      }

      // Handle parents_details fields: father_id_number, mother_id_number, etc. (suffix _id_number)
      if (fieldKey.endsWith('_id_number') && value) {
        const dobFieldKey = fieldKey.replace('_id_number', '_date_of_birth');
        const extractedDOB = extractDOBFromNamibianID(value);
        if (extractedDOB && (!updated[dobFieldKey] || !manuallyEditedFields.has(dobFieldKey))) {
          updated[dobFieldKey] = extractedDOB;
          logger.info('FORM_AUTO_FILL', 'Auto-populated DOB from ID (parents/extended)', {
            idField: fieldKey,
            dobField: dobFieldKey,
            extractedDOB
          });
        }

        // Auto-calculate parent age band when a parent ID number is fully entered
        const parentAgeBandMap: Record<string, string> = {
          'parents_details.father_id_number': 'parents_details.father_age_band',
          'parents_details.mother_id_number': 'parents_details.mother_age_band',
          'parents_details.father_in_law_id_number': 'parents_details.father_in_law_age_band',
          'parents_details.mother_in_law_id_number': 'parents_details.mother_in_law_age_band',
        };
        const ageBandFieldKey = parentAgeBandMap[fieldKey];
        if (ageBandFieldKey && extractedDOB && value.length === 11) {
          const ageYears = (Date.now() - new Date(extractedDOB).getTime()) / (365.25 * 24 * 60 * 60 * 1000);
          const ageBand = ageYears < 64 ? 'under_64' : ageYears < 76 ? '64_to_75' : null;
          if (ageBand) {
            updated[ageBandFieldKey] = ageBand;
            logger.info('FORM_AUTO_FILL', 'Auto-selected parent age band from ID', {
              idField: fieldKey, ageBandField: ageBandFieldKey, ageYears: Math.floor(ageYears), ageBand
            });
          } else {
            updated[ageBandFieldKey] = '';
          }
        }
      }

      // Validate beneficiary must be 18+ from ID number
      if (fieldKey === 'beneficiary.id_number' && value && value.length === 11) {
        const beneficiaryDOB = extractDOBFromNamibianID(value);
        if (beneficiaryDOB) {
          const ageYears = (Date.now() - new Date(beneficiaryDOB).getTime()) / (365.25 * 24 * 60 * 60 * 1000);
          if (ageYears < 18) {
            showWarning('Beneficiary Too Young', 'The beneficiary must be 18 years or older based on their ID number.');
          }
        }
      }

      // Handle spouse_id_passport -> spouse_date_of_birth
      if (fieldKey === 'family_members.spouse_id_passport' && value) {
        const dobFieldKey = 'family_members.spouse_date_of_birth';
        const extractedDOB = extractDOBFromNamibianID(value);
        if (extractedDOB && (!updated[dobFieldKey] || !manuallyEditedFields.has(dobFieldKey))) {
          updated[dobFieldKey] = extractedDOB;
          logger.info('FORM_AUTO_FILL', 'Auto-populated DOB from spouse ID passport', {
            idField: fieldKey,
            dobField: dobFieldKey,
            extractedDOB
          });
        }
      }
      
      // Track manual edits to DOB fields to prevent overwriting user changes
      if (fieldKey.endsWith('.date_of_birth') && value) {
        // Check if this was manually edited (not auto-populated)
        const idFieldKey = fieldKey.replace('.date_of_birth', '.id_number');
        const idNumber = updated[idFieldKey];
        
        if (idNumber && !validateDOBMatchesID(idNumber, value)) {
          // User manually edited DOB to something different than ID
          setManuallyEditedFields(prev => new Set(prev).add(fieldKey));
          
          logger.warn('FORM_VALIDATION', 'DOB does not match ID number', {
            idField: idFieldKey,
            dobField: fieldKey,
            expectedDOB: extractDOBFromNamibianID(idNumber),
            actualDOB: value
          });
          console.log(`[DOB_VALIDATION] ⚠️ DOB manually edited to ${value}, expected ${extractDOBFromNamibianID(idNumber)} from ID`);
        }
      }
      
      // Track if any fields were cleared
      let clearedFieldsCount = 0;
      const clearedFields: string[] = [];
      
      // Then, clear values for fields that become hidden due to this change
      if (formSchema?.sections) {
        for (const section of formSchema.sections) {
          // Check scalar sections (type is undefined or explicitly 'scalar', but NOT 'repeater' or 'family_packages')
          if (section.type !== 'repeater' && section.type !== 'family_packages' && Array.isArray(section.fields)) {
            for (const field of section.fields) {
              // Skip the field that just changed
              const fieldPath = `${section.key}.${field.key}`;
              if (fieldPath === fieldKey) continue;
              
              // Check if field has visibility condition
              if (field.visibleWhen) {
                // Evaluate visibility with the updated data using actual user roles
                const isVisible = isFieldVisible(field, updated, user?.roles || []);
                
                // If field becomes hidden and has a value, clear it
                if (!isVisible && updated[fieldPath] !== undefined && updated[fieldPath] !== null) {
                  logger.info('AGENT_WIZARD', 'Clearing hidden conditional field', {
                    fieldPath,
                    previousValue: updated[fieldPath],
                    triggerField: fieldKey,
                    triggerValue: value
                  });
                  console.log(`[CONDITIONAL_CLEAR] ✔ Clearing ${fieldPath} (was: "${updated[fieldPath]}") because ${fieldKey} = "${value}"`);
                  updated[fieldPath] = null;
                  clearedFieldsCount++;
                  clearedFields.push(fieldPath);
                }
              }
            }
          }
        }
      }
      
      // If we cleared any fields, trigger auto-save after state update
      if (clearedFieldsCount > 0 && applicationId) {
        logger.info('AGENT_WIZARD', 'Auto-saving after clearing conditional fields', {
          clearedCount: clearedFieldsCount,
          clearedFields
        });
        
        // Only log if fields were actually cleared (useful for debugging)
        if (clearedFieldsCount > 0) {
          console.log(`[CONDITIONAL_CLEAR] Cleared ${clearedFieldsCount} field(s): ${clearedFields.join(', ')}`);
        }
        
        // Trigger save after a short delay to ensure state is updated
        setTimeout(() => {
          if (applicationId) {
            saveDraftMutation.mutate();
          }
        }, 100);
      }
      
      return updated;
    });
  };

  // Keep refs in sync so useFuneralApi can call these without stale closures
  handleFieldChangeRef.current = handleFieldChange;
  saveDraftRef.current = performDraftSave;

  const isStepOptional = (_step: number) => {
    return false;
  };

  // Helper: Parse form data into sections with proper labels
  const parseFormDataForReview = useCallback(() => {
    const empty = { groupedData: [] as Array<{ sectionKey: string; sectionTitle: string; fields: Array<{ fieldKey: string; label: string; value: any; type: string }> }>, repeaterData: [] as Array<{ sectionKey: string; sectionTitle: string; rows: Array<Record<string, any>>; fields: Array<{ key: string; label: string; type: string }> }> };
    if (!formSchema?.sections || !formData) return empty;

    const sections = formSchema.sections;
    const groupedData: typeof empty.groupedData = [];

    // Group formData by section (flat fields only)
    const sectionMap = new Map<string, Array<{ fieldKey: string; label: string; value: any; type: string }>>();

    for (const [key, value] of Object.entries(formData)) {
      // Skip null/undefined/empty values
      if (value === null || value === undefined || value === '') continue;

      // Parse section.field notation
      const parts = key.split('.');
      if (parts.length < 2) continue; // Skip malformed keys and top-level repeater arrays

      const sectionKey = parts[0];
      const fieldKey = parts.slice(1).join('.'); // Support nested keys

      // Find section and field in schema (also check multi_group groups)
      let section = sections.find((s: any) => s.key === sectionKey);
      let field: any = null;

      if (section) {
        if (section.type === 'repeater' || section.type === 'financial_summary' || section.type === 'multi_group' || section.type === 'family_packages') continue;
        field = section.fields?.find((f: any) => f.key === fieldKey);
      } else {
        // Check if sectionKey matches a group inside a multi_group section
        for (const s of sections) {
          if (s.type === 'multi_group' && s.groups) {
            const group = s.groups.find((g: any) => g.key === sectionKey);
            if (group && group.groupType === 'standard') {
              section = { key: sectionKey, title: group.title, fields: group.fields } as any;
              field = group.fields?.find((f: any) => f.key === fieldKey);
              break;
            }
          }
        }
      }
      if (!section || !field) continue;

      if (!sectionMap.has(sectionKey)) {
        sectionMap.set(sectionKey, []);
      }

      const displayLabel =
        isAgentMode && field.agentLabel ? field.agentLabel : field.label || fieldKey;
      sectionMap.get(sectionKey)!.push({
        fieldKey,
        label: displayLabel,
        value,
        type: field.type || 'text'
      });
    }

    // Convert map to array with section titles (preserve form ordering)
    for (const section of sections) {
      if (section.type === 'multi_group' && section.groups) {
        for (const group of section.groups) {
          if (group.groupType === 'standard') {
            const fields = sectionMap.get(group.key);
            if (fields && fields.length > 0) {
              groupedData.push({ sectionKey: group.key, sectionTitle: group.title || group.key, fields });
            }
          }
        }
        continue;
      }
      const fields = sectionMap.get(section.key);
      if (fields && fields.length > 0) {
        groupedData.push({
          sectionKey: section.key,
          sectionTitle: section.title || section.key,
          fields
        });
      }
    }

    // Collect repeater section rows (top-level + multi_group groups)
    const repeaterData: typeof empty.repeaterData = [];
    for (const section of sections) {
      if (section.type === 'repeater') {
        const rows = sectionDataMap[section.key];
        if (Array.isArray(rows) && rows.length > 0) {
          repeaterData.push({
            sectionKey: section.key,
            sectionTitle: section.title || section.key,
            rows,
            fields: (section.fields ?? []).map((f: any) => ({
              key: f.key,
              label: isAgentMode && f.agentLabel ? f.agentLabel : f.label || f.key,
              type: f.type || 'text',
            })),
          });
        }
      } else if (section.type === 'multi_group' && section.groups) {
        for (const group of section.groups) {
          if (group.groupType === 'repeater') {
            const rows = sectionDataMap[group.key];
            if (Array.isArray(rows) && rows.length > 0) {
              repeaterData.push({
                sectionKey: group.key,
                sectionTitle: group.title || group.key,
                rows,
                fields: (group.fields ?? []).map((f: any) => ({
                  key: f.key,
                  label: isAgentMode && f.agentLabel ? f.agentLabel : f.label || f.key,
                  type: f.type || 'text',
                })),
              });
            }
          }
        }
      }
    }

    return { groupedData, repeaterData };
  }, [formSchema, formData, isAgentMode, sectionDataMap]);

  // Helper: Render a field value based on its type
  const renderFieldValue = (value: any, type: string): ReactNode => {
    // Signature fields - render as image
    if (type === 'signature') {
      if (typeof value === 'string' && value.startsWith('data:image')) {
        return (
          <Box
            component="img"
            src={value}
            alt="Signature"
            sx={{
              maxWidth: 300,
              maxHeight: 100,
              border: 1,
              borderColor: 'divider',
              borderRadius: 1,
              p: 1,
              bgcolor: 'background.paper'
            }}
          />
        );
      }
      return <Typography variant="body2" color="text.secondary">[Signature present]</Typography>;
    }

    // Boolean fields
    if (type === 'boolean') {
      return (
        <Chip
          label={value ? 'Yes' : 'No'}
          size="small"
          color={value ? 'success' : 'secondary' }
        />
      );
    }

    // Date fields
    if (type === 'date' && value) {
      return <Typography variant="body2">{formatDateDMY(String(value)) || String(value)}</Typography>;
    }

    // Arrays/Objects (e.g., repeater data shown elsewhere)
    if (typeof value === 'object') {
      return <Typography variant="body2" color="text.secondary">[Complex data]</Typography>;
    }

    // Default: plain text
    return <Typography variant="body2">{String(value)}</Typography>;
  };

  const getStepContent = (step: number) => {
    // User mode: Skip client/product selection steps entirely (steps 0 and 1)
    // Agent mode: Skip client/product selection in edit mode
    if (!isAgentMode && step < 2) {
      return null;
    }
    if (isAgentMode && editMode && step < 2) {
      return null;
    }
    
    switch (step) {
      case 0:
        return (
          <Box sx={{ maxWidth: { xs: '100%', sm: 600 }, mx: 'auto', px: { xs: 0, sm: 0 } }}>
            <Typography 
              variant="h6" 
              sx={{ 
                mb: 3, 
                textAlign: 'center',
                fontSize: { xs: '1.125rem', sm: '1.25rem' }
              }}
            >
              Select Client
            </Typography>
            <Autocomplete
              options={Array.isArray(clients) ? clients : []}
              getOptionLabel={(option) => formatClientLabel(option)}
              value={selectedClient}
              onChange={(_, newValue) => {
                setSelectedClient(newValue);
                setSelectedProduct(null);
                setPreCreationError(null);
              }}
              loading={clientsLoading}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Search and select client"
                  placeholder="Type to search clients..."
                />
              )}
              renderOption={(props, option) => (
                <Box component="li" {...props}>
                  <Box>
                    <Typography variant="subtitle1">{formatClientLabel(option)}</Typography>
                    <Typography variant="body2" color="text.secondary">
                      {[option?.email, option?.cellPhone].filter(Boolean).join(' * ')}
                    </Typography>
                  </Box>
                </Box>
              )}
            />
            {selectedClient && (
              <Card sx={{ mt: 2 }}>
                <CardContent sx={{ p: { xs: 1.5, sm: 2, md: 3 } }}>
                  <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                    Selected Client
                  </Typography>
                  <Typography variant="body2">
                    <strong>Name:</strong> {selectedClient.firstName} {selectedClient.lastName}
                  </Typography>
                  <Typography variant="body2">
                    <strong>Email:</strong> {selectedClient.email}
                  </Typography>
                  <Typography variant="body2">
                    <strong>Phone:</strong> {selectedClient.cellPhone}
                  </Typography>
                </CardContent>
              </Card>
            )}
          </Box>
        );

      case 1:
        return (
          <Box sx={{ maxWidth: { xs: '100%', sm: 800, md: 900 }, mx: 'auto', px: { xs: 0, sm: 0 } }}>

            {/* When the client was pre-selected from the URL (agent skipped Step 0), show a
                read-only summary so the agent knows which client they are creating for.
                The Back button at the bottom of Step 1 is already enabled, so they can
                press it to return to Step 0 and change the selection if needed. */}
            {selectedClient && searchParams.get('clientId') && (
              <Card sx={{ mb: 3 }} variant="outlined">
                <CardContent sx={{ p: { xs: 1.5, sm: 2 }, '&:last-child': { pb: { xs: 1.5, sm: 2 } } }}>
                  <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                    Creating application for
                  </Typography>
                  <Typography variant="subtitle1" fontWeight={600}>
                    {selectedClient.firstName} {selectedClient.lastName}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    {[selectedClient.email, selectedClient.cellPhone].filter(Boolean).join(' · ')}
                  </Typography>
                </CardContent>
              </Card>
            )}

            <Typography 
              variant="h6" 
              sx={{ 
                mb: 3, 
                textAlign: 'center',
                fontSize: { xs: '1.125rem', sm: '1.25rem' }
              }}
            >
              Select Product
            </Typography>

            {productsAccreditationError && (
              <Alert severity="warning" sx={{ mb: 2 }}>
                <strong>Some products are unavailable:</strong> {productsAccreditationError}
              </Alert>
            )}

            {lifeCoverBlocked && (
              <Alert severity="warning" sx={{ mb: 2 }}>
                <strong>MyCover Life unavailable:</strong> {lifeCoverBlockReason}
              </Alert>
            )}
            {!lifeCoverBlocked && lifeHealthIncomplete && (
              <Alert severity="info" sx={{ mb: 2 }}>
                MyCover Life health questions are not on file for this client yet. You can still
                start the application; complete the answers on the client KYC detail page when possible.
              </Alert>
            )}

            {productsLoading && (
              <Box sx={{ textAlign: 'center', py: 3 }}>
                <CircularProgress size={28} sx={{ mb: 1.5 }} />
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  Loading available products...
                </Typography>
                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2 }}>
                  {Array.from({ length: 4 }).map((_, i) => (
                    <Card key={`sk-${i}`} sx={{ p: 2 }}>
                      <Box sx={{ display: 'flex', gap: 2, alignItems: 'flex-start' }}>
                        <Skeleton variant="rounded" width={56} height={56} />
                        <Box sx={{ flex: 1 }}>
                          <Skeleton variant="text" width="60%" height={28} />
                          <Skeleton variant="text" width="90%" />
                          <Skeleton variant="text" width="70%" />
                        </Box>
                      </Box>
                    </Card>
                  ))}
                </Box>
              </Box>
            )}

            {!productsLoading && (
            <Box 
              sx={{ 
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
                gap: 2
              }}
            >
              {products.map((product: any) => {
                const IconComponent = getProductIcon(product.icon);
                const isSelected = selectedProduct?.key === product.key;
                const isLifeBlocked = product.key === 'life_cover' && lifeCoverBlocked;
                
                return (
                  <Card
                    key={product.key}
                    sx={{
                      cursor: isLifeBlocked ? 'not-allowed' : 'pointer',
                      transition: 'all 0.2s ease',
                      border: isSelected ? 2 : 1,
                      borderColor: isSelected ? 'primary.main' : 'divider',
                      bgcolor: isSelected ? 'action.selected' : 'background.paper',
                      opacity: isLifeBlocked ? 0.55 : 1,
                      '&:hover': isLifeBlocked
                        ? {}
                        : {
                            boxShadow: 3,
                            borderColor: 'primary.main',
                            transform: 'translateY(-4px)',
                          },
                    }}
                    onClick={() => {
                      if (isLifeBlocked) {
                        setPreCreationError(lifeCoverBlockReason);
                        setSelectedProduct(null);
                        return;
                      }
                      setSelectedProduct(product);
                      setPreCreationError(null);
                    }}
                  >
                    <CardContent sx={{ p: { xs: 1.5, sm: 2, md: 3 } }}>
                      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 2 }}>
                        {/* Icon */}
                        <Box
                          sx={{
                            p: 1.5,
                            borderRadius: 2,
                            bgcolor: isSelected ? 'primary.main' : 'action.hover',
                            color: isSelected ? 'primary.contrastText' : 'text.primary',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <IconComponent sx={{ fontSize: 32 }} />
                        </Box>
                        
                        {/* Content */}
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                          <Typography 
                            variant="h6" 
                            sx={{ 
                              fontWeight: 600,
                              mb: 0.5,
                              color: isSelected ? 'primary.main' : 'text.primary',
                            }}
                          >
                            {product.name}
                          </Typography>
                          {isLifeBlocked ? (
                            <Typography variant="body2" color="warning.main">
                              {lifeCoverBlockReason}
                            </Typography>
                          ) : (
                          <Typography 
                            variant="body2" 
                            color="text.secondary"
                            sx={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              display: '-webkit-box',
                              WebkitLineClamp: 2,
                              WebkitBoxOrient: 'vertical',
                            }}
                          >
                            {product.description || product.shortDescription}
                          </Typography>
                          )}
                        </Box>
                      </Box>
                    </CardContent>
                  </Card>
                );
              })}
            </Box>
            )}

            {/* Pre-creation eligibility error */}
            {preCreationError && (
              <Alert
                severity="error"
                onClose={() => setPreCreationError(null)}
                sx={{ mt: 2 }}
              >
                {preCreationError}
              </Alert>
            )}
          </Box>
        );

      case 2:
        return (
          <Box sx={{ maxWidth: { xs: '100%', sm: 800 }, mx: 'auto', px: { xs: 0, sm: 0 } }}>
            <Typography 
              variant="h6" 
              sx={{ 
                mb: 3, 
                textAlign: 'center',
                fontSize: { xs: '1.125rem', sm: '1.25rem' }
              }}
            >
              Application Form
            </Typography>

            {/* Prefill Status UI */}
            {!editMode && isPrefilling && (
              <Alert 
                severity="info" 
                sx={{ 
                  mb: 2,
                  display: 'flex', 
                  alignItems: 'center',
                  borderLeft: 4,
                  borderColor: 'info.main'
                }}
              >
                <Stack direction="row" spacing={1} alignItems="center">
                  <CircularProgress size={16} />
                  <Typography variant="body2">Loading client's verified data...</Typography>
                </Stack>
              </Alert>
            )}
            
            {!editMode && prefillError && (
              <Alert 
                severity="warning" 
                sx={{ 
                  mb: 2,
                  borderLeft: 4, 
                  borderColor: 'warning.main' 
                }}
              >
                <Typography variant="body2" fontWeight={600}>
                  [WARNING] Auto-fill Unavailable
                </Typography>
                <Typography variant="body2" sx={{ mt: 0.5 }}>
                  {prefillError}
                </Typography>
                <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5, display: 'block' }}>
                  Please enter the client's information manually.
                </Typography>
              </Alert>
            )}
            
            {!editMode && prefilledFields.length > 0 && !isPrefilling && !prefillError && (
              <Alert severity="success" sx={{ mb: 2, borderLeft: 4, borderColor: 'success.main' }}>
                <Typography variant="body2" fontWeight={600}>
                  {prefilledFields.length} field{prefilledFields.length !== 1 ? 's' : ''} pre-filled from client's verified data
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  Data was populated from the client's KYC profile. You can review and edit if needed.
                </Typography>
              </Alert>
            )}
            
            {editMode && Object.keys(formData).length > 0 && (
              <Alert severity="info" sx={{ mb: 2 }}>
                Editing existing draft application. Form data has been loaded.
              </Alert>
            )}

            {schemaLoading ? (
              <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
                <CircularProgress />
              </Box>
            ) : !selectedProduct?.key ? (
              <Alert severity="warning">
                No product selected. Unable to load form schema.
              </Alert>
            ) : schemaError ? (
              <Alert severity="error">
                Failed to load form schema: {schemaError instanceof Error ? schemaError.message : String(schemaError)}
              </Alert>
            ) : formSchema ? (
              <Box>
                {/* Section Navigation - Mobile: Current section indicator, Desktop: Tabs */}
                <Paper sx={{ mb: 3 }}>
                  {/* Mobile: Show current section prominently */}
                  <Box 
                    sx={{ 
                      display: { xs: 'flex', sm: 'none' },
                      flexDirection: 'column',
                      alignItems: 'center',
                      py: 2,
                      px: 2
                    }}
                  >
                    <Typography 
                      variant="caption" 
                      color="text.secondary"
                      sx={{ mb: 0.5, fontWeight: 500 }}
                    >
                      Section {currentSectionIndex + 1} of {visibleSections.length}
                    </Typography>
                    <Typography 
                      variant="h6" 
                      sx={{ 
                        fontWeight: 600,
                        textAlign: 'center',
                        fontSize: '1.125rem'
                      }}
                    >
                      {visibleSections[currentSectionIndex]?.title}
                    </Typography>
                    
                    {/* Progress bar */}
                    <Box sx={{ width: '100%', mt: 2 }}>
                      <LinearProgress 
                        variant="determinate" 
                        value={((currentSectionIndex + 1) / visibleSections.length) * 100}
                        sx={{ 
                          height: 6, 
                          borderRadius: 3,
                          bgcolor: 'action.hover'
                        }}
                      />
                    </Box>
                  </Box>

                  {/* Tablet/Desktop: Traditional tabs */}
                  <Tabs
                    value={currentSectionIndex}
                    onChange={(_, newValue) => {
                      if (funeralConsentGateActive && newValue > consentGateSectionIndex) return;
                      const reviewQuoteIndex = visibleSections.findIndex((s: any) => s.key === 'review_quote');
                      if (funeralQuoteGateActive && reviewQuoteIndex !== -1 && newValue > reviewQuoteIndex) return;
                      if (dependantsCoverStale && reviewQuoteIndex !== -1 && newValue >= reviewQuoteIndex) return;
                      if (dependantsQuoteStale && reviewQuoteIndex !== -1 && newValue > reviewQuoteIndex) return;
                      if (newValue > currentSectionIndex && !validateCurrentSection()) return;
                      setSectionFieldErrors({});
                      setCurrentSectionIndex(newValue);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    variant="scrollable"
                    scrollButtons="auto"
                    sx={{ 
                      borderBottom: 1, 
                      borderColor: 'divider',
                      display: { xs: 'none', sm: 'flex' }
                    }}
                  >
                    {visibleSections.map((section: any) => (
                      <Tab
                        key={section.key}
                        label={section.title}
                        sx={{ minWidth: 120 }}
                      />
                    ))}
                  </Tabs>
                </Paper>

                {Object.keys(sectionFieldErrors).length > 0 && (
                  <Alert severity="error" sx={{ mb: 2 }}>
                    <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 0.5 }}>
                      Please correct the highlighted fields before continuing:
                    </Typography>
                    <Box component="ul" sx={{ my: 0, pl: 2.5 }}>
                      {[...new Set(Object.values(sectionFieldErrors))].map((message) => (
                        <Typography component="li" variant="body2" key={message}>
                          {message}
                        </Typography>
                      ))}
                    </Box>
                  </Alert>
                )}

                {/* Current Section Content */}
                {(() => {
                  const currentSection = visibleSections[currentSectionIndex];
                  
                  if (!currentSection) return null;

                  // funeral_fixed: CIS gate — hard-block section 0 while checking or if check failed
                  if (productKey === 'funeral_fixed' && currentSectionIndex === 0 && (cisCheckLoading || !cisCheckPassed)) {
                    if (cisCheckLoading) {
                      return (
                        <Card>
                          <CardContent>
                            <Stack direction="row" spacing={2} alignItems="center">
                              <CircularProgress size={20} />
                              <Typography variant="body2">
                                Verifying client Nedbank account...
                              </Typography>
                            </Stack>
                          </CardContent>
                        </Card>
                      );
                    }
                    return (
                      <Card>
                        <CardContent>
                          <Alert severity="error" sx={{ mb: 0 }}>
                            <strong>Client verification failed</strong>
                            <br />
                            {cisCheckError || 'The client could not be verified as a Nedbank client. This product is only available to existing Nedbank clients. Please speak to a consultant.'}
                          </Alert>
                        </CardContent>
                      </Card>
                    );
                  }

                  // funeral_fixed: Fixed section eligibility gate — hard-block while loading or on error
                  if (productKey === 'funeral_fixed' && currentSectionIndex === 0 && (fixedSectionCheckLoading || (fixedSectionCheckError && !fixedSectionEligibility))) {
                    if (fixedSectionCheckLoading) {
                      return (
                        <Card>
                          <CardContent>
                            <Stack direction="row" spacing={2} alignItems="center">
                              <CircularProgress size={20} />
                              <Typography variant="body2">
                                Checking policy eligibility...
                              </Typography>
                            </Stack>
                          </CardContent>
                        </Card>
                      );
                    }
                    return (
                      <Card>
                        <CardContent>
                          <Alert
                            severity="error"
                            action={
                              <Button size="small" color="inherit" onClick={retryFixedSectionCheck}>
                                Retry
                              </Button>
                            }
                          >
                            <strong>Policy eligibility check failed</strong>
                            <br />
                            {fixedSectionCheckError || 'We could not verify your policy eligibility. Please try again.'}
                          </Alert>
                        </CardContent>
                      </Card>
                    );
                  }

                  // Funeral TCS/Fixed: gate the consent-gate section behind EducationContent + consent.
                  if (funeralConsentGateActive) {
                    if (funeralEducationLoading && !funeralEducation) {
                      return (
                        <Card>
                          <CardContent>
                            <Stack direction="row" spacing={2} alignItems="center">
                              <CircularProgress size={20} />
                              <Typography variant="body2">
                                Loading product information from Nedbank...
                              </Typography>
                            </Stack>
                          </CardContent>
                        </Card>
                      );
                    }

                    const edu = funeralEducation as any;
                    const btnLabel = edu?.button?.title || "Let's get started";

                    return (
                      <Card>
                        <CardContent>
                          <Stack spacing={2.5}>
                            {edu?.title && (
                              <Typography variant="h5" sx={{ fontWeight: 700 }}>
                                {edu.title}
                              </Typography>
                            )}
                            {edu?.subtitle && (
                              <Typography variant="h6" color="text.secondary">
                                {edu.subtitle}
                              </Typography>
                            )}
                            {edu?.description && (
                              <Typography variant="body1">
                                {edu.description}
                              </Typography>
                            )}

                            {edu?.feature && (
                              <Box>
                                {edu.feature.title && (
                                  <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1 }}>
                                    {edu.feature.title}
                                  </Typography>
                                )}
                                {Array.isArray(edu.feature.items) && edu.feature.items.length > 0 && (
                                  <Box component="ul" sx={{ pl: 2, m: 0 }}>
                                    {edu.feature.items.map((item: string, idx: number) => (
                                      <Typography component="li" variant="body2" key={idx} sx={{ mb: 0.5 }}>
                                        {item}
                                      </Typography>
                                    ))}
                                  </Box>
                                )}
                              </Box>
                            )}

                            {/* consent block intentionally hidden — covered by signature document */}

                            <Box>
                              <Button
                                variant="contained"
                                size="large"
                                onClick={() => {
                                  handleFieldChange(FUNERAL_EDUCATION_CONSENT_KEY, true);
                                  handleFieldChange(
                                    FUNERAL_EDUCATION_CONSENT_AT_KEY,
                                    new Date().toISOString()
                                  );
                                }}
                              >
                                {btnLabel}
                              </Button>
                            </Box>
                          </Stack>
                        </CardContent>
                      </Card>
                    );
                  }

                  // ── Stale-quote banner (funeral products) ────────────────────────────
                  // Shown on every section once a quote has been generated and dependants
                  // have since changed. Blocks forward navigation and submit until the
                  // agent returns to Review Quote and regenerates.
                  if (dependantsQuoteStale) {
                    const isReviewQuoteSection = currentSection.key === 'review_quote';
                    if (!isReviewQuoteSection) {
                      return (
                        <Box>
                          <Alert
                            severity="warning"
                            sx={{ mb: 2 }}
                            action={
                              <Button
                                size="small"
                                onClick={clearAndReturnToQuote}
                                disabled={clearAndReturnToQuoteLoading}
                                startIcon={clearAndReturnToQuoteLoading ? <CircularProgress size={14} /> : undefined}
                              >
                                {clearAndReturnToQuoteLoading ? 'Clearing…' : 'Return to Review Quote'}
                              </Button>
                            }
                          >
                            <strong>Quote is no longer valid.</strong> Dependants have changed since the last quote was generated. Please return to the Review Quote step and regenerate the quote before submitting.
                          </Alert>
                        </Box>
                      );
                    }
                  }

                  // Handle repeater sections
                  if (currentSection.type === 'family_packages') {
                    const pkgProductKey = formSchema?.productKey;
                    const isFuneralTcsForPkg =
                      pkgProductKey === 'funeral_cover_tcs' || pkgProductKey === 'funeral_fixed';

                    if (isFuneralTcsForPkg && (funeralMaxDependentsLoading || familyPackageCoverRangeLoading)) {
                      return (
                        <Box>
                          <Typography variant="h6" sx={{ mb: 3 }}>{currentSection.title}</Typography>
                          {currentSection.description && (
                            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                              {currentSection.description}
                            </Typography>
                          )}
                          <Card>
                            <CardContent>
                              <Stack direction="row" spacing={2} alignItems="center">
                                <CircularProgress size={20} />
                                <Typography variant="body2">
                                  Loading family package options from Nedbank…
                                </Typography>
                              </Stack>
                            </CardContent>
                          </Card>
                        </Box>
                      );
                    }

                    const existingPackages = (sectionDataMap[currentSection.key] ?? []) as any[];
                    const mainCoverAmount = Number(formData?.['setup_plan.self_cover_amount'] || 0);
                    // Use the hook-provided epcProductId (already package-aware for funeral_fixed)
                    const epcId = epcProductId || '1390';

                    return (
                      <Box>
                        <Typography variant="h6" sx={{ mb: 3 }}>{currentSection.title}</Typography>
                        {currentSection.description && (
                          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                            {currentSection.description}
                          </Typography>
                        )}
                        {dependantsCoverStale && (existingPackages.flatMap((p: any) => p?.members ?? []).length > 0) && (() => {
                          const newCover = Number(formData?.['setup_plan.self_cover_amount'] ?? 0);
                          const oldCover = dependantsCoverSnapshot;
                          const hasErrors = revalidationErrors.length > 0;
                          return (
                            <Alert
                              severity={hasErrors ? 'error' : 'warning'}
                              sx={{ mb: 2 }}
                              action={
                                <Button
                                  size="small"
                                  onClick={revalidateDependants}
                                  disabled={revalidateDependantsLoading}
                                  startIcon={revalidateDependantsLoading ? <CircularProgress size={14} /> : undefined}
                                >
                                  {revalidateDependantsLoading ? 'Checking…' : 'Re-validate'}
                                </Button>
                              }
                            >
                              {hasErrors ? (
                                <>
                                  <strong>{revalidationErrors.length} dependant{revalidationErrors.length !== 1 ? 's' : ''} {revalidationErrors.length !== 1 ? 'have' : 'has'} invalid cover</strong>
                                  {newCover > 0 && <> for the new main cover of <strong>N${newCover.toLocaleString()}</strong></>}.
                                  Edit each dependant listed below to correct their cover amount, then click <strong>Re-validate</strong>.
                                  <Box sx={{ mt: 1 }}>
                                    {revalidationErrors.map((err, i) => (
                                      <Typography key={i} variant="body2" sx={{ fontWeight: 500 }}>• {err}</Typography>
                                    ))}
                                  </Box>
                                </>
                              ) : (
                                <>
                                  Main cover changed{oldCover ? <> from <strong>N${oldCover.toLocaleString()}</strong></> : ''}{newCover > 0 ? <> to <strong>N${newCover.toLocaleString()}</strong></> : ''}.
                                  {' '}Dependant cover limits may have changed — click <strong>Re-validate</strong> to confirm all amounts are still valid.
                                </>
                              )}
                            </Alert>
                          );
                        })()}
                        <FamilyPackageEditor
                          applicationId={applicationId!}
                          sectionKey={currentSection.key}
                          packages={existingPackages}
                          availableSlots={familyPackageAvailableSlots}
                          coverRange={familyPackageCoverRange}
                          mainCoverAmount={mainCoverAmount}
                          onDataChange={handleSectionDataChange}
                          fetchFamilyPackageRelationTypes={fetchFamilyPackageRelationTypes}
                          isLoading={false}
                          epcProductId={epcId}
                          validateMemberCover={pkgProductKey === 'funeral_cover_tcs' ? validateMemberCover : undefined}
                          fixedSinglePackage={pkgProductKey === 'funeral_fixed'}
                        />
                      </Box>
                    );
                  }

                  if (currentSection.type === 'repeater') {
                    // Get section items from sectionDataMap - ensure we get latest data
                    const sectionItems = sectionDataMap[currentSection.key] || [];

                    const sectionProductKey = formSchema?.productKey;
                    const isFuneralTcsProduct =
                      sectionProductKey === 'funeral_cover_tcs' || sectionProductKey === 'funeral_fixed';
                    const isFuneralDepRepeater =
                      isFuneralTcsProduct &&
                      (currentSection.key === 'dependants' || currentSection.key === 'children');

                    // Funeral dependants/children: pause until MaximumDependents resolves
                    // (API value, or Nedbank documented fallback after a failed fetch).
                    if (isFuneralDepRepeater && funeralMaxDependentsLoading) {
                      return (
                        <Box>
                          <Typography variant="h6" sx={{ mb: 3 }}>{currentSection.title}</Typography>
                          {currentSection.description && (
                            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                              {currentSection.description}
                            </Typography>
                          )}
                          <Card>
                            <CardContent>
                              <Stack direction="row" spacing={2} alignItems="center">
                                <CircularProgress size={20} />
                                <Typography variant="body2">
                                  Loading maximum dependants from Nedbank...
                                </Typography>
                              </Stack>
                            </CardContent>
                          </Card>
                        </Box>
                      );
                    }

                    // Compute maxItems respecting the shared dependant pool; schema
                    // maxItems (29) is only the static ceiling when API/fallback unset.
                    const computedMaxItems: number | undefined = isFuneralDepRepeater
                      ? (regularDependantsMaxItems ?? (currentSection as any).maxItems)
                      : (currentSection as any).maxItems;

                    return (
                      <Box>
                        <Typography variant="h6" sx={{ mb: 3 }}>
                          {currentSection.title}
                        </Typography>
                        {currentSection.description && (
                          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                            {currentSection.description}
                          </Typography>
                        )}
                        {isFuneralDepRepeater && dependantsCoverStale && (() => {
                          const newCover = Number(formData?.['setup_plan.self_cover_amount'] ?? 0);
                          const oldCover = dependantsCoverSnapshot;
                          const hasErrors = revalidationErrors.length > 0;
                          return (
                            <Alert
                              severity={hasErrors ? 'error' : 'warning'}
                              sx={{ mb: 2 }}
                              action={
                                <Button
                                  size="small"
                                  onClick={revalidateDependants}
                                  disabled={revalidateDependantsLoading}
                                  startIcon={revalidateDependantsLoading ? <CircularProgress size={14} /> : undefined}
                                >
                                  {revalidateDependantsLoading ? 'Checking…' : 'Re-validate'}
                                </Button>
                              }
                            >
                              {hasErrors ? (
                                <>
                                  <strong>{revalidationErrors.length} dependant{revalidationErrors.length !== 1 ? 's' : ''} {revalidationErrors.length !== 1 ? 'have' : 'has'} invalid cover</strong>
                                  {newCover > 0 && <> for the new main cover of <strong>N${newCover.toLocaleString()}</strong></>}.
                                  Edit each dependant listed below to correct their cover amount, then click <strong>Re-validate</strong>.
                                  <Box sx={{ mt: 1 }}>
                                    {revalidationErrors.map((err, i) => (
                                      <Typography key={i} variant="body2" sx={{ fontWeight: 500 }}>• {err}</Typography>
                                    ))}
                                  </Box>
                                </>
                              ) : (
                                <>
                                  Main cover changed{oldCover ? <> from <strong>N${oldCover.toLocaleString()}</strong></> : ''}{newCover > 0 ? <> to <strong>N${newCover.toLocaleString()}</strong></> : ''}.
                                  {' '}Dependant cover limits may have changed — click <strong>Re-validate</strong> to confirm all amounts are still valid.
                                </>
                              )}
                            </Alert>
                          );
                        })()}
                        <RepeaterEditor
                          key={`${currentSection.key}-${JSON.stringify(sectionItems)}`}
                          applicationId={applicationId!}
                          sectionKey={currentSection.key}
                          itemLabel={currentSection.itemLabel}
                          fields={currentSection.fields || []}
                          initialItems={sectionItems}
                          formData={formData}
                          onDataChange={handleSectionDataChange}
                          maxItems={computedMaxItems}
                          minItems={(currentSection as any).minItems}
                          onValidateDependant={isFuneralDepRepeater ? validateDependantRow : undefined}
                          onFetchRelationTypes={isFuneralDepRepeater ? fetchDependantRelationTypes : undefined}
                          funeralCategoryLimits={isFuneralDepRepeater ? funeralCategoryLimits : undefined}
                          funeralCategoryAgeRangeMin={isFuneralDepRepeater ? funeralCategoryAgeRangeMin : undefined}
                          mainMemberIdNumber={
                            isFuneralDepRepeater
                              ? (formData['personal_details.id_number'] as string | undefined) ||
                                ((existingApp as any)?.identity?.idNumber as string | undefined) ||
                                undefined
                              : undefined
                          }
                        />
                        {(currentSection.key === 'dependants' || currentSection.key === 'children') &&
                          funeralDependentErrors.length > 0 && (
                            <Alert severity="warning" sx={{ mt: 1 }}>
                              {funeralDependentErrors.map((err, i) => (
                                <Typography key={i} variant="body2">{err}</Typography>
                              ))}
                            </Alert>
                          )}
                      </Box>
                    );
                  }

                  if (currentSection.type === 'financial_summary') {
                    return (
                      <FinancialSummaryGrid
                        section={currentSection}
                        formData={formData}
                        sectionDataMap={sectionDataMap}
                        formSchema={formSchema}
                      />
                    );
                  }

                  if (currentSection.type === 'multi_group') {
                    return (
                      <MultiGroupSection
                        section={currentSection}
                        applicationId={applicationId!}
                        formData={formData}
                        sectionDataMap={sectionDataMap}
                        onFieldChange={handleFieldChange}
                        onSectionDataChange={handleSectionDataChange}
                        fieldVisibility={fieldVisibility}
                        isAgentMode={isAgentMode}
                        RepeaterEditor={RepeaterEditor}
                      />
                    );
                  }

                  // ── BYO Setup Plan — consumer cover check banner + constrained fields ──
                  if (currentSection.key === 'setup_plan' && formSchema?.productKey === 'funeral_cover_tcs') {
                    const maxCoverReached =
                      consumerCoverConstraints !== null &&
                      consumerCoverConstraints.allowedAmount <= 0;

                    const fmt = (n: number) =>
                      `N$${n.toLocaleString('en-ZA')}`;

                    return (
                      <Card>
                        <CardContent sx={{ p: { xs: 1.5, sm: 2, md: 3 } }}>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: { xs: 2, sm: 3 } }}>
                            <Typography variant="h6" sx={{ fontSize: { xs: '1.125rem', sm: '1.25rem' } }}>
                              {currentSection.title}
                            </Typography>
                            {consumerCoverCheckLoading && (
                              <CircularProgress size={18} thickness={4} />
                            )}
                          </Box>

                          {/* Loading banner */}
                          {consumerCoverCheckLoading && (
                            <Alert severity="info" sx={{ mb: 2 }}>
                              Checking your existing Nedbank funeral cover...
                            </Alert>
                          )}

                          {/* Error banner — blocks Next */}
                          {!consumerCoverCheckLoading && consumerCoverCheckError && (
                            <Alert
                              severity="error"
                              sx={{ mb: 2 }}
                              action={
                                <Button
                                  color="inherit"
                                  size="small"
                                  onClick={retryConsumerCoverCheck}
                                >
                                  Retry
                                </Button>
                              }
                            >
                              Cover limit check failed: {consumerCoverCheckError}. Please retry to continue.
                            </Alert>
                          )}

                          {/* Max cover reached — main member can't be covered, but
                              dependants still can, so point the way out instead of
                              dead-ending the application. */}
                          {!consumerCoverCheckLoading && maxCoverReached && (
                            <Alert
                              severity="warning"
                              sx={{ mb: 2 }}
                              action={
                                <Button
                                  color="inherit"
                                  size="small"
                                  onClick={() => handleFieldChange('setup_plan.cover_plan', 'dependants_only')}
                                >
                                  Cover dependants only
                                </Button>
                              }
                            >
                              This client already has{' '}
                              <strong>{fmt(consumerCoverConstraints!.existingAmount)}</strong>
                              {' '}of Nedbank funeral cover, which meets or exceeds the maximum allowed.
                              No additional cover can be added for them, but you can still cover their dependants.
                            </Alert>
                          )}

                          {/* Cover info card — show once loaded and cover is available */}
                          {!consumerCoverCheckLoading && !consumerCoverCheckError && consumerCoverConstraints && !maxCoverReached && (
                            <Alert severity="info" sx={{ mb: 2 }}>
                              Existing Nedbank funeral cover:{' '}
                              <strong>{fmt(consumerCoverConstraints.existingAmount)}</strong>
                              {'. '}
                              Additional cover available:{' '}
                              <strong>
                                {fmt(consumerCoverConstraints.minAmount)} – {fmt(consumerCoverConstraints.allowedAmount)}
                              </strong>
                              {' '}in multiples of N$1,000.
                            </Alert>
                          )}

                          {/* Fields — when max cover is reached only cover_plan stays
                              rendered, so the user can switch to dependants_only. */}
                          <Box sx={{ display: 'flex', flexDirection: 'column', gap: { xs: 2, sm: 2.5, md: 3 } }}>
                            {(Array.isArray(currentSection.fields) ? currentSection.fields : []).map((field: any) => {
                                const fieldPath = `${currentSection.key}.${field.key}`;
                                const isVisible = fieldVisibility.get(fieldPath);
                                if (isVisible === false) return null;
                                if (maxCoverReached && field.key !== 'cover_plan') return null;

                                const resolvedField = (isAgentMode && field.agentLabel)
                                  ? { ...field, label: field.agentLabel }
                                  : field;

                                // Override min/max/step/helperText on self_cover_amount when constraints are loaded
                                const finalField =
                                  field.key === 'self_cover_amount' && consumerCoverConstraints
                                    ? {
                                        ...resolvedField,
                                        min: consumerCoverConstraints.minAmount,
                                        max: consumerCoverConstraints.allowedAmount,
                                        step: 1000,
                                        helperText: `${fmt(consumerCoverConstraints.minAmount)} – ${fmt(consumerCoverConstraints.allowedAmount)}, in multiples of N$1,000`,
                                      }
                                    : resolvedField;

                                const isCoverAmountField = field.key === 'self_cover_amount';
                                const fieldDisabled = isCoverAmountField && (consumerCoverCheckLoading || !!consumerCoverCheckError);

                                return (
                                  <Box key={fieldPath}>
                                    {field.type === 'dropdown' && (field as any).dependsOn ? (
                                      <DependentDropdownFieldWrapper
                                        field={finalField}
                                        fieldPath={fieldPath}
                                        formData={formData}
                                        onFieldChange={handleFieldChange}
                                      />
                                    ) : (
                                      <PlainStateFieldRenderer
                                        field={finalField}
                                        fieldPath={fieldPath}
                                        formData={formData}
                                        onFieldChange={handleFieldChange}
                                        errors={sectionFieldErrors}
                                        disabled={fieldDisabled}
                                      />
                                    )}
                                    {field.type === 'dropdown' && (field as any).dependsOn && sectionFieldErrors[fieldPath] && (
                                      <FormHelperText error>{sectionFieldErrors[fieldPath]}</FormHelperText>
                                    )}
                                  </Box>
                                );
                            })}
                          </Box>
                        </CardContent>
                      </Card>
                    );
                  }

                  // ── Review Quote — custom summary component ───────────────
                  if (currentSection.key === 'review_quote') {
                    return (
                      <ReviewQuoteSection
                        formData={formData}
                        sectionDataMap={sectionDataMap}
                        funeralQuoteLoading={quoteLoading}
                        funeralQuoteError={quoteError}
                        funeralQuoteIsTimeout={quoteIsTimeout}
                        onFieldChange={handleFieldChange}
                        onRetryQuote={retryCurrentQuote}
                        productKey={productKey}
                      />
                    );
                  }

                  return (
                    <Card>
                      <CardContent sx={{ p: { xs: 1.5, sm: 2, md: 3 } }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: { xs: 2, sm: 3 } }}>
                          <Typography 
                            variant="h6" 
                            sx={{ fontSize: { xs: '1.125rem', sm: '1.25rem' } }}
                          >
                            {currentSection.title}
                          </Typography>
                          {currentSection.key === 'review_quote' && quoteLoading && (
                            <CircularProgress size={18} thickness={4} />
                          )}
                        </Box>
                        
                        <Box 
                          sx={{ 
                            display: 'flex',
                            flexDirection: 'column',
                            gap: { xs: 2, sm: 2.5, md: 3 }
                          }}
                        >
                          {(Array.isArray(currentSection.fields) ? currentSection.fields : []).map((field: any) => {
                            // Check field visibility
                            const fieldPath = `${currentSection.key}.${field.key}`;
                            const isVisible = fieldVisibility.get(fieldPath);
                            
                            // Skip hidden fields
                            if (isVisible === false) return null;

                            // Resolve agent-specific label when the current user is an agent/admin
                            const resolvedField = (isAgentMode && field.agentLabel)
                              ? { ...field, label: field.agentLabel }
                              : field;

                            // ── Package eligibility overrides (funeral_fixed only) ──
                            let finalField: any = resolvedField;
                            if (
                              formSchema?.productKey === 'funeral_fixed' &&
                              currentSection.key === 'package_selection' &&
                              field.key === 'package_type' &&
                              fixedSectionEligibility
                            ) {
                              const eligibilityMap: Record<string, boolean> = {
                                individual_30k: fixedSectionEligibility.individual30k.allowed,
                                family_package: fixedSectionEligibility.familyCover.allowed,
                              };
                              finalField = {
                                ...resolvedField,
                                options: (resolvedField.options ?? []).map((opt: any) => ({
                                  ...opt,
                                  label: eligibilityMap[opt.value] === false
                                    ? `${opt.label} — You already have this cover`
                                    : opt.label,
                                  disabled: eligibilityMap[opt.value] === false,
                                })),
                              };
                            }

                            // ── Family Supporter cover-cap overrides (funeral_cover_tcs only) ──
                            if (
                              formSchema?.productKey === 'funeral_cover_tcs' &&
                              currentSection.key === 'optional_benefits' &&
                              consumerCoverConstraints &&
                              (field.key === 'main_family_supporter' ||
                               field.key === 'main_family_supporter_amount' ||
                               field.key === 'main_family_supporter_period')
                            ) {
                              const cover    = Number(formData['setup_plan.self_cover_amount'] ?? 0);
                              const allowed  = Number(formData['setup_plan.allowed_cover_amount'] ?? consumerCoverConstraints.allowedAmount);
                              const headroom = allowed - cover;
                              const fsOpts   = computeFamilySupporterOptions(headroom);

                              if (field.key === 'main_family_supporter') {
                                finalField = {
                                  ...resolvedField,
                                  disabled: fsOpts.disabled,
                                  helperText: fsOpts.disabled
                                    ? 'Not available at your selected cover amount'
                                    : resolvedField.helperText,
                                };
                              } else if (field.key === 'main_family_supporter_amount') {
                                finalField = { ...resolvedField, options: fsOpts.amounts };
                              } else if (field.key === 'main_family_supporter_period') {
                                const selectedAmt = String(formData['optional_benefits.main_family_supporter_amount'] ?? '');
                                finalField = { ...resolvedField, options: fsOpts.periodsFor(selectedAmt) };
                              }
                            }

                            // ── No-dependants/family-packages guard (funeral_cover_tcs only) ──
                            // Family Supporter and Waiver of Premium require at least one dependent
                            // or family package — disable them when none have been added.
                            if (
                              formSchema?.productKey === 'funeral_cover_tcs' &&
                              currentSection.key === 'optional_benefits' &&
                              (field.key === 'main_family_supporter' || field.key === 'main_premium_waiver')
                            ) {
                              const hasDependants = (sectionDataMap['dependants'] ?? []).length > 0;
                              const hasFamilyPackages = (sectionDataMap['family_packages'] ?? []).some(
                                (p: any) => Array.isArray(p?.members) && p.members.length > 0,
                              );
                              if (!hasDependants && !hasFamilyPackages) {
                                finalField = {
                                  ...finalField,
                                  disabled: true,
                                  helperText: 'This benefit requires at least one dependent or family package to be added first.',
                                };
                              }
                            }
                            
                            return (
                              <Box key={fieldPath}>
                                {/* Special handling for dependent dropdowns (Phase 3 will consolidate) */}
                                {field.type === 'dropdown' && (field as any).dependsOn ? (
                                  <DependentDropdownFieldWrapper
                                    field={finalField}
                                    fieldPath={fieldPath}
                                    formData={formData}
                                    onFieldChange={handleFieldChange}
                                  />
                                ) : (
                                  <PlainStateFieldRenderer
                                    field={finalField}
                                    fieldPath={fieldPath}
                                    formData={formData}
                                    onFieldChange={handleFieldChange}
                                    errors={sectionFieldErrors}
                                    disabled={(finalField as any).disabled}
                                  />
                                )}
                                {field.type === 'dropdown' && (field as any).dependsOn && sectionFieldErrors[fieldPath] && (
                                  <FormHelperText error>{sectionFieldErrors[fieldPath]}</FormHelperText>
                                )}
                              </Box>
                            );
                          })}
                        </Box>
                      </CardContent>
                    </Card>
                  );
                })()}


                {/* Document Upload Section */}
                {formSchema?.documents && formSchema.documents.length > 0 && (
                  <Card sx={{ mt: 3 }}>
                    <CardContent sx={{ p: { xs: 1.5, sm: 2, md: 3 } }}>
                      <Typography variant="h6" sx={{ mb: 2 }}>
                        Required Documents
                      </Typography>
                      {(() => {
                        const schemaUsesTextract = (formSchema?.documents ?? []).some(
                          (doc: DocumentDefinition) => doc.ocr?.enabled === true
                        );
                        return (
                          <Alert severity="info" sx={{ mb: 2 }}>
                            <Typography variant="body2" sx={{ mb: 1 }}>
                              <strong>Document Processing:</strong> {schemaUsesTextract
                                ? 'Uploaded documents will be processed using AWS Textract OCR (Optical Character Recognition) to extract information automatically. This helps us process your application faster and more accurately.'
                                : 'Documents will be reviewed manually by our team.'}
                            </Typography>
                            {schemaUsesTextract && (
                              <Typography variant="body2">
                                <strong>Data Processing:</strong> Documents are processed securely in AWS cloud infrastructure.
                                Data may be processed in US or EU regions depending on your location.
                                For more information, see our{' '}
                                <a href="/privacy" target="_blank" rel="noopener noreferrer" style={{ color: 'inherit', textDecoration: 'underline' }}>
                                  Privacy Policy
                                </a>.
                              </Typography>
                            )}
                          </Alert>
                        );
                      })()}
                      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                        Please upload the following documents for this application.
                      </Typography>
                      <Stack spacing={2}>
                        {formSchema.documents.map((doc: any) => (
                          <AgentDocumentUpload
                            key={doc.key}
                            applicationId={applicationId!}
                            docDef={doc}
                            formData={formData}
                          />
                        ))}
                      </Stack>
                    </CardContent>
                  </Card>
                )}
              </Box>
            ) : (
              <Alert severity="error">
                <Typography variant="body2" fontWeight={600}>Failed to load form schema</Typography>
                <Typography variant="caption" color="text.secondary">
                  Product: {selectedProduct?.key || 'not selected'} | 
                  Mode: {isAgentMode ? 'agent' : 'user'} | 
                  Schema: {formSchema ? 'loaded' : 'null'}
                </Typography>
              </Alert>
            )}
          </Box>
        );

      case 3: {
        const { groupedData: reviewData, repeaterData } = parseFormDataForReview();
        
        return (
          <Box sx={{ maxWidth: 900, mx: 'auto' }}>
            <Typography 
              variant="h6" 
              sx={{ 
                mb: 3, 
                textAlign: 'center',
                fontSize: { xs: '1.125rem', sm: '1.25rem' }
              }}
            >
              Review & Submit
            </Typography>

            {/* Client & Product Info */}
            <Card sx={{ mb: 3 }}>
              <CardContent sx={{ p: { xs: 1.5, sm: 2, md: 3 } }}>
                <Typography variant="h6" sx={{ mb: 2 }}>
                  Application Details
                </Typography>
                <Box 
                  sx={{ 
                    display: 'grid',
                    gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
                    gap: 2
                  }}
                >
                  <Box>
                    <Typography variant="subtitle2" color="text.secondary">Client</Typography>
                    <Typography variant="body1">
                      {selectedClient?.firstName} {selectedClient?.lastName} ({selectedClient?.email})
                    </Typography>
                  </Box>
                  <Box>
                    <Typography variant="subtitle2" color="text.secondary">Product</Typography>
                    <Typography variant="body1">{selectedProduct?.name}</Typography>
                  </Box>
                </Box>
              </CardContent>
            </Card>

            {/* Form Data by Section */}
            {reviewData.map((section) => (
              <Card key={section.sectionKey} sx={{ mb: 2 }}>
                <CardContent sx={{ p: { xs: 1.5, sm: 2, md: 3 } }}>
                  <Typography variant="h6" sx={{ mb: 2, color: 'primary.main' }}>
                    {section.sectionTitle}
                  </Typography>
                  <Stack spacing={2} divider={<Divider />}>
                    {section.fields.map((field) => (
                      <Box key={field.fieldKey} sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                        <Typography variant="subtitle2" color="text.secondary">
                          {field.label}
                        </Typography>
                        <Box>
                          {renderFieldValue(field.value, field.type)}
                        </Box>
                      </Box>
                    ))}
                  </Stack>
                </CardContent>
              </Card>
            ))}

            {/* Repeater Section Rows */}
            {repeaterData.map((rs) => (
              <Card key={rs.sectionKey} sx={{ mb: 2 }}>
                <CardContent sx={{ p: { xs: 1.5, sm: 2, md: 3 } }}>
                  <Typography variant="h6" sx={{ mb: 2, color: 'primary.main' }}>
                    {rs.sectionTitle}
                  </Typography>
                  <Stack spacing={2}>
                    {rs.rows.map((row, i) => (
                      <Box
                        key={i}
                        sx={{
                          pl: 2,
                          borderLeft: '3px solid',
                          borderColor: 'divider',
                        }}
                      >
                        <Typography variant="subtitle2" sx={{ mb: 1 }}>
                          {rs.sectionTitle} {i + 1}
                        </Typography>
                        <Stack spacing={1} divider={<Divider />}>
                          {rs.fields
                            .filter((f) => row[f.key] !== undefined && row[f.key] !== null && row[f.key] !== '')
                            .map((f) => (
                              <Box key={f.key} sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                                <Typography variant="caption" color="text.secondary">
                                  {f.label}
                                </Typography>
                                <Box>{renderFieldValue(row[f.key], f.type)}</Box>
                              </Box>
                            ))}
                        </Stack>
                      </Box>
                    ))}
                  </Stack>
                </CardContent>
              </Card>
            ))}

            {/* Financial Summary Grids */}
            {formSchema?.sections
              .filter((s: any) => s.type === 'financial_summary')
              .map((s: any) => (
                <Card key={s.key} sx={{ mb: 2 }}>
                  <CardContent sx={{ p: { xs: 1.5, sm: 2, md: 3 } }}>
                    <FinancialSummaryGrid
                      section={s}
                      formData={formData}
                      sectionDataMap={sectionDataMap}
                      formSchema={formSchema}
                    />
                  </CardContent>
                </Card>
              ))}

            {/* Signature Document Preview (Agent Mode Only) */}
            {isAgentMode && (
              <Card sx={{ mb: 3 }}>
                <CardContent sx={{ p: { xs: 1.5, sm: 2, md: 3 } }}>
                  <Typography variant="h6" gutterBottom>
                    Signature Document Preview
                  </Typography>
                  
                  {signaturePreviewQuery.isLoading && (
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, py: 2 }}>
                      <CircularProgress size={24} />
                      <Typography>Generating signature document preview...</Typography>
                    </Box>
                  )}
                  
                  {signaturePreviewQuery.isError && (
                    <Alert severity="warning" sx={{ mb: 2 }}>
                      Unable to generate signature document preview. The document will be generated upon submission.
                    </Alert>
                  )}
                  
                  {signaturePreviewQuery.data && (() => {
                    // The query returns a Blob from the API
                    const blob = signaturePreviewQuery.data;
                    const previewUrl = URL.createObjectURL(blob);
                    
                    return (
                      <Box>
                        <Alert severity="info" sx={{ mb: 2 }}>
                          This is a preview of the signature document that will be generated when you submit the application.
                        </Alert>
                        
                        <DocumentPreview
                          preview={previewUrl}
                          mimeType="application/pdf"
                          alt="Signature Document Preview"
                          maxHeight={600}
                        />
                      </Box>
                    );
                  })()}
                </CardContent>
              </Card>
            )}

            {/* Empty State */}
            {reviewData.length === 0 && (
              <Alert severity="info" sx={{ mb: 3 }}>
                No form data to review. Please go back and fill out the form.
              </Alert>
            )}

            {/* Submission Info */}
            <Alert severity="info">
              Please review all information carefully. Once submitted, the application will be sent for admin review.
            </Alert>
          </Box>
        );
      }

      default:
        return 'Unknown step';
    }
  };

  // Dynamic steps based on mode
  const steps = isAgentMode
    ? (editMode 
        ? ['Fill Application Form', 'Review & Submit']
        : ['Select Client', 'Select Product', 'Fill Application Form', 'Review & Submit'])
    : ['Fill Application Form', 'Review & Submit']; // User mode: Always 2 steps

  return (
    <Box sx={{ maxWidth: { xs: '100%', sm: 900, md: 1000 }, mx: 'auto', pt: 3, pb: 'calc(80px + env(safe-area-inset-bottom, 0px))', px: { xs: 1, sm: 2, md: 3 } }}>
        {/* Critical Data Loading Screen */}
        <NedAccessLoadingScreen
          open={isCriticalDataLoading}
          message={
            existingAppLoading ? 'Loading application details...' :
            schemaLoading ? 'Loading form schema...' :
            'Loading...'
          }
          variant="fullscreen"
          size="medium"
          showBackdrop={true}
        />
        {/* Policy Issuing Screen — shown while Nedbank IssuePolicy call is in flight */}
        <NedAccessLoadingScreen
          open={isPolicyIssuing}
          message="Issuing policy with Nedbank, please wait..."
          variant="fullscreen"
          size="medium"
          showBackdrop={true}
        />

        {/* Header */}
        <Box sx={{ mb: 4 }}>
          <Stack 
            direction={{ xs: 'column', sm: 'row' }}
            alignItems={{ xs: 'flex-start', sm: 'center' }}
            spacing={2}
            sx={{ mb: 2 }}
          >
            <Button
              startIcon={<ArrowBackIcon />}
              onClick={() => navigate('/agent')}
              variant="outlined"
              sx={{ minHeight: { xs: 44, sm: 36 } }}
            >
              Back to Dashboard
            </Button>
            <Typography 
              variant="h4" 
              sx={{ 
                fontWeight: 600,
                fontSize: { xs: '1.5rem', sm: '2rem', md: '2.125rem' }
              }}
            >
              {editMode ? 'Edit Application' : 'Create Application'}
            </Typography>
          </Stack>
          <Typography 
            variant="body1" 
            color="text.secondary"
            sx={{ fontSize: { xs: '0.875rem', sm: '1rem' } }}
          >
            {editMode 
              ? `Continue working on application #${editApplicationId}`
              : isAgentMode
                ? 'Step-by-step application creation wizard for your client'
                : 'Step-by-step application creation wizard'
            }
          </Typography>
        </Box>

        {/* Corrections-cycle banner — shown while resubmitting after PENDING_CORRECTION */}
        {(() => {
          const status = (existingApp as any)?.status;
          const correctionCount = Number((existingApp as any)?.correctionCount ?? 0);
          const correctionsLimit = Number((existingApp as any)?.correctionsLimit ?? 0);
          if (status !== 'PENDING_CORRECTION' || correctionsLimit <= 0 || correctionCount <= 0) {
            return null;
          }
          const limitReached = correctionCount >= correctionsLimit;
          const lastChance = !limitReached && correctionCount === correctionsLimit - 1;
          const severity: 'error' | 'warning' | 'info' = limitReached
            ? 'error'
            : lastChance
              ? 'warning'
              : 'info';
          return (
            <Alert severity={severity} sx={{ mb: 3 }}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                Corrections used {correctionCount} of {correctionsLimit}
              </Typography>
              <Typography variant="body2">
                {limitReached
                  ? isAgentMode
                    ? 'This application has reached the maximum allowed correction cycles. Resubmissions are blocked — please contact the back office (admin) to cancel or override this application.'
                    : 'This application has reached the maximum allowed correction cycles. You cannot resubmit — please contact your agent or our support team.'
                  : lastChance
                    ? 'This is the final allowed correction cycle. If the application is sent back again after this submission, no further resubmissions will be possible.'
                    : 'Please address the items flagged in the previous review before resubmitting.'}
              </Typography>
            </Alert>
          );
        })()}

        {/* Stepper */}
        <Paper sx={{ p: { xs: 1.5, sm: 2, md: 3 }, mb: 3 }}>
          <Stepper 
            activeStep={editMode ? activeStep - 2 : activeStep} 
            alternativeLabel={!isMobile}
            orientation={isMobile ? "vertical" : "horizontal"}
          >
            {steps.map((label, index) => {
              const stepProps: { completed?: boolean } = {};
              const labelProps: {
                optional?: ReactNode;
              } = {};
              if (isStepOptional(index)) {
                labelProps.optional = (
                  <Typography variant="caption">Optional</Typography>
                );
              }
              return (
                <Step key={label} {...stepProps}>
                  <StepLabel {...labelProps}>{label}</StepLabel>
                </Step>
              );
            })}
          </Stepper>
        </Paper>

        {/* Step Content */}
        <Paper sx={{ p: { xs: 1.5, sm: 2, md: 3 }, mb: 3 }}>
          {getStepContent(activeStep)}
        </Paper>

        {/* Sticky Navigation Bar — rendered via portal so it escapes ProtectedLayout stacking context */}
        {createPortal((() => {
          const isOnFormStep = activeStep === 2;
          const isOnReviewStep = activeStep === 3;
          const isLastStep = (editMode ? activeStep - 2 : activeStep) === steps.length - 1;
          const isLastSection = currentSectionIndex >= visibleSections.length - 1;
          const isSavingOrBusy = isDraftSaving || saveDraftMutation.isPending || createDraftMutation.isPending;
          const currentSectionTitle = visibleSections[currentSectionIndex]?.title;

          return (
            <Paper
              elevation={8}
              sx={{
                position: 'fixed',
                bottom: 0,
                left: 0,
                right: 0,
                zIndex: (t) => t.zIndex.modal - 1,
                borderRadius: 0,
                borderTop: '1px solid',
                borderColor: 'divider',
                bgcolor: 'background.paper',
                px: { xs: 2, sm: 3 },
                pt: { xs: 1, sm: 1.25 },
                pb: 'max(env(safe-area-inset-bottom, 0px), 8px)',
              }}
            >
              <Stack
                direction="row"
                alignItems="center"
                justifyContent="space-between"
                spacing={2}
                sx={{ maxWidth: { xs: '100%', sm: 900, md: 1000 }, mx: 'auto' }}
              >
                {/* Back */}
                <Button
                  disabled={
                    ((editMode ? activeStep <= 2 : activeStep === 0) && currentSectionIndex === 0) ||
                    isSavingOrBusy
                  }
                  onClick={() => {
                    if (isOnFormStep && currentSectionIndex > 0) {
                      setSectionFieldErrors({});
                      setCurrentSectionIndex(currentSectionIndex - 1);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    } else {
                      handleBack();
                    }
                  }}
                  variant="outlined"
                  sx={{ minHeight: { xs: 44, sm: 40 }, minWidth: { xs: 72, sm: 80 }, flexShrink: 0 }}
                >
                  Back
                </Button>

                {/* Center: section progress + save status (form step only) */}
                {isOnFormStep && visibleSections.length > 0 && (
                  <Stack
                    alignItems="center"
                    sx={{ flex: 1, overflow: 'hidden', minWidth: 0 }}
                  >
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      noWrap
                      sx={{ fontWeight: 500, lineHeight: 1.3 }}
                    >
                      {currentSectionIndex + 1}/{visibleSections.length}
                      {currentSectionTitle ? ` — ${currentSectionTitle}` : ''}
                    </Typography>
                    <Box sx={{ height: 16, display: 'flex', alignItems: 'center' }}>
                      {(isDraftSaving || saveDraftMutation.isPending) && (
                        <Stack direction="row" alignItems="center" spacing={0.5}>
                          <CircularProgress size={10} />
                          <Typography variant="caption" color="text.secondary">Saving…</Typography>
                        </Stack>
                      )}
                      {justSaved && !isDraftSaving && !saveDraftMutation.isPending && (
                        <Typography variant="caption" color="success.main" sx={{ fontWeight: 500 }}>✓ Saved</Typography>
                      )}
                    </Box>
                  </Stack>
                )}

                {/* Right: Save Draft (review step) + forward action */}
                <Stack direction="row" spacing={{ xs: 1, sm: 1.5 }} sx={{ flexShrink: 0 }}>
                  {isOnReviewStep && (
                    <Button
                      onClick={handleSaveDraft}
                      disabled={isSavingOrBusy}
                      startIcon={<SaveIcon />}
                      variant="outlined"
                      sx={{ minHeight: { xs: 44, sm: 40 } }}
                    >
                      {isDraftSaving ? 'Saving…' : 'Save Draft'}
                    </Button>
                  )}

                  {isLastStep ? (
                    <Button
                      onClick={handleSubmit}
                      disabled={submitMutation.isPending || isPolicyIssuing || isSavingOrBusy || dependantsQuoteStale}
                      variant="contained"
                      startIcon={<SendIcon />}
                      sx={{ minHeight: { xs: 44, sm: 40 } }}
                    >
                      {submitMutation.isPending ? 'Submitting…' : isPolicyIssuing ? 'Issuing Policy…' : 'Submit'}
                    </Button>
                  ) : isOnFormStep && !isLastSection ? (
                    <Button
                      onClick={handleSectionForward}
                      disabled={
                        funeralConsentGateActive ||
                        funeralQuoteGateActive ||
                        funeralCoverCheckGateActive ||
                        dependantsQuoteStale ||
                        (dependantsCoverStale && (() => {
                          const secKey = visibleSections[currentSectionIndex]?.key ?? '';
                          if (secKey === 'dependants' || secKey === 'children') {
                            return (sectionDataMap['dependants'] ?? sectionDataMap['children'] ?? []).length > 0;
                          }
                          if (secKey === 'family_packages') {
                            return (sectionDataMap['family_packages'] ?? []).flatMap((p: any) => p?.members ?? []).length > 0;
                          }
                          return false;
                        })()) ||
                        isSavingOrBusy
                      }
                      variant="contained"
                      sx={{ minHeight: { xs: 44, sm: 40 } }}
                    >
                      {isSavingOrBusy ? 'Saving…' : 'Next Section'}
                    </Button>
                  ) : (
                    <Button
                      onClick={handleNext}
                      variant="contained"
                      disabled={
                        (activeStep === 0 && !selectedClient) ||
                        (activeStep === 1 && !selectedProduct) ||
                        !isCurrentSectionComplete ||
                        createDraftMutation.isPending ||
                        preCreationChecking ||
                        isSavingOrBusy
                      }
                      sx={{ minHeight: { xs: 44, sm: 40 } }}
                    >
                      {preCreationChecking ? 'Checking…' : createDraftMutation.isPending ? 'Creating…' : isSavingOrBusy ? 'Saving…' : 'Next'}
                    </Button>
                  )}
                </Stack>
              </Stack>
            </Paper>
          );
        })(), document.body)}

        {/* Corrections-limit blocking dialog */}
        <Dialog
          open={correctionsLimitDialog.open}
          onClose={() => setCorrectionsLimitDialog((d) => ({ ...d, open: false }))}
          maxWidth="sm"
          fullWidth
        >
          <DialogTitle>Application correction limit reached</DialogTitle>
          <DialogContent>
            <Alert severity="error" sx={{ mb: 2 }}>
              This application has been sent back for corrections{' '}
              <strong>{correctionsLimitDialog.correctionCount}</strong> times — the maximum allowed
              ({correctionsLimitDialog.limit}).
            </Alert>
            <Typography variant="body2" sx={{ mb: 1 }}>
              {isAgentMode
                ? 'Further resubmissions are blocked for this application. Please contact the back office (admin/ops team) — they can either cancel the application so a fresh one can be created, or override the limit on your behalf.'
                : 'You cannot resubmit this application. Please contact your agent or our support team — they will either help cancel this application so you can start a new one, or escalate it for an override.'}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              Application #{applicationId}
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button
              onClick={() => setCorrectionsLimitDialog((d) => ({ ...d, open: false }))}
              variant="contained"
            >
              Close
            </Button>
          </DialogActions>
        </Dialog>

        {/* Submit Confirmation Dialog */}
        <Dialog open={submitDialogOpen} onClose={() => setSubmitDialogOpen(false)}>
          <DialogTitle>Confirm Submission</DialogTitle>
          <DialogContent>
            <Typography>
              Are you sure you want to submit this application? Once submitted, it will be sent for admin review and cannot be edited.
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button 
              onClick={() => setSubmitDialogOpen(false)}
              disabled={submitMutation.isPending || isPolicyIssuing || isDraftSaving || saveDraftMutation.isPending}
            >
              Cancel
            </Button>
            <Button 
              onClick={confirmSubmit} 
              variant="contained"
              disabled={submitMutation.isPending || isPolicyIssuing || isDraftSaving || saveDraftMutation.isPending || dependantsQuoteStale}
            >
              {submitMutation.isPending ? 'Submitting...' : isPolicyIssuing ? 'Issuing Policy...' : 'Submit'}
            </Button>
          </DialogActions>
        </Dialog>
        {/* Duplicate Draft / Active Application Dialog */}
        <Dialog
          open={duplicateDraftConfirm.open}
          onClose={() => setDuplicateDraftConfirm({ open: false })}
          maxWidth="sm"
          fullWidth
        >
          <DialogTitle>
            {['DRAFT', 'APPLICATION'].includes(duplicateDraftConfirm.status || '') ? 'Draft Already Exists' : 'Active Application Exists'}
          </DialogTitle>
          <DialogContent>
            {['DRAFT', 'APPLICATION'].includes(duplicateDraftConfirm.status || '') ? (
              <Typography variant="body2">
                A draft application for <strong>{duplicateDraftConfirm.productName || 'this product'}</strong> already exists for this client.
                Would you like to continue editing the existing draft?
              </Typography>
            ) : (
              <Box>
                <Typography variant="body2" sx={{ mb: 2 }}>
                  An active application for <strong>{duplicateDraftConfirm.productName || 'this product'}</strong> already exists for this client with status:
                  <Box component="span" sx={{ 
                    ml: 1, 
                    px: 1.5, 
                    py: 0.5, 
                    borderRadius: 1, 
                    bgcolor: duplicateDraftConfirm.status === 'SUBMITTED' ? 'info.light' : 
                             duplicateDraftConfirm.status === 'APPROVED' ? 'success.light' : 
                             duplicateDraftConfirm.status === 'CREDIT_DECLINED' ? 'error.light' : 'warning.light',
                    color: duplicateDraftConfirm.status === 'SUBMITTED' ? 'info.dark' : 
                           duplicateDraftConfirm.status === 'APPROVED' ? 'success.dark' : 
                           duplicateDraftConfirm.status === 'CREDIT_DECLINED' ? 'error.dark' : 'warning.dark',
                    fontWeight: 600,
                    fontSize: '0.875rem'
                  }}>
                    {duplicateDraftConfirm.status}
                  </Box>
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {duplicateDraftConfirm.status === 'SUBMITTED' 
                    ? 'Please wait for this application to be reviewed before starting a new one for the same product.'
                    : duplicateDraftConfirm.status === 'APPROVED'
                    ? 'This application has been approved. Contact support if you need to create another application.'
                    : 'You cannot create a new application for this product while there is an active one.'}
                </Typography>
              </Box>
            )}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDuplicateDraftConfirm({ open: false })}>
              {['DRAFT', 'APPLICATION'].includes(duplicateDraftConfirm.status || '') ? 'Cancel' : 'Close'}
            </Button>
            {['DRAFT', 'APPLICATION'].includes(duplicateDraftConfirm.status || '') && (
              <Button
                variant="contained"
                onClick={() => {
                  if (duplicateDraftConfirm.existingAppId) {
                    setApplicationId(duplicateDraftConfirm.existingAppId);
                    setActiveStep(2);
                    const logContext = isAgentMode ? 'AGENT_WIZARD' : 'USER_FORM';
                    logger.info(logContext, 'Redirected to existing draft', { applicationId: duplicateDraftConfirm.existingAppId });
                    
                    // Use correct API based on mode
                    const apiCall = isAgentMode
                      ? AgentApi.getApplication(String(duplicateDraftConfirm.existingAppId))
                      : ApplicationsApi.getDetails(duplicateDraftConfirm.existingAppId);
                    
                    apiCall
                      .then((resp: any) => {
                        const answers = resp?.data?.application?.answers ?? resp?.data?.answers ?? {};
                        if (answers && typeof answers === 'object') {
                          setFormData(answers);
                          logger.info(logContext, 'Prefilled formData from existing draft', { keys: Object.keys(answers || {}) });
                        }
                      })
                      .catch((e: any) => {
                        logger.error(logContext, 'Failed to load existing draft answers', { e });
                      });
                  }
                  setDuplicateDraftConfirm({ open: false });
                }}
              >
                Continue Draft
              </Button>
            )}
            {duplicateDraftConfirm.status === 'SUBMITTED' && duplicateDraftConfirm.existingAppId && (
              <Button
                variant="contained"
                onClick={() => {
                  setDuplicateDraftConfirm({ open: false });
                  // Navigate to correct page based on mode
                  const path = isAgentMode
                    ? `/agent/applications/${duplicateDraftConfirm.existingAppId}`
                    : `/applications`;
                  navigate(path);
                }}
              >
                View Application
              </Button>
            )}
          </DialogActions>
        </Dialog>

        {/* Loading Backdrop for Save/Submit Operations */}
        <Backdrop
          sx={{
            color: '#fff',
            zIndex: (theme) => theme.zIndex.drawer + 2000,
            backdropFilter: 'blur(4px)',
            backgroundColor: 'rgba(0, 0, 0, 0.7)',
          }}
          open={
            isDraftSaving ||
            saveDraftMutation.isPending ||
            submitMutation.isPending ||
            createDraftMutation.isPending
          }
        >
          <Box
            sx={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 2,
            }}
          >
            <CircularProgress color="inherit" size={60} />
            <Typography variant="h6" sx={{ fontWeight: 600 }}>
              {submitMutation.isPending
                ? 'Submitting Application...'
                : createDraftMutation.isPending
                ? 'Creating Draft...'
                : 'Saving Draft...'}
            </Typography>
            <Typography variant="body2" sx={{ color: 'rgba(255, 255, 255, 0.8)' }}>
              Please wait, do not close this window
            </Typography>
          </Box>
        </Backdrop>
    </Box>
  );
}

export default UnifiedApplicationFormPage;
