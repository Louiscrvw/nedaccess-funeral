/**
 * FamilyPackageEditor
 *
 * Renders the family_packages section for the funeral_cover_tcs product.
 * Each package has its own cover amount and a list of up to 1 spouse + 5 children.
 * All members across all packages count against the shared Nedbank dependant slot limit.
 */

import { useState, useCallback, useEffect, useRef, useImperativeHandle, forwardRef } from 'react';
import {
  Box,
  Stack,
  Typography,
  Button,
  Card,
  CardContent,
  IconButton,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  MenuItem,
  Select,
  FormControl,
  InputLabel,
  FormHelperText,
  Chip,
  Alert,
  CircularProgress,
  Divider,
  InputAdornment,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import PersonAddIcon from '@mui/icons-material/PersonAdd';
import FamilyRestroomIcon from '@mui/icons-material/FamilyRestroom';
import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';
import { FuneralApi } from '../lib/api';
import { extractDOBFromNamibianID, isValidNamibianID } from '../lib/idNumberUtils';

// ── Constants ─────────────────────────────────────────────────────────────────

const FAMILY_PACKAGE_CATEGORY_LIMITS: Record<string, number> = {
  Spouse: 1,
  Child: 5,
};

const RELATIONSHIP_CATEGORIES = [
  { value: 'spouse', label: 'Spouse' },
  { value: 'child', label: 'Child' },
];

const TITLE_OPTIONS = ['Mr', 'Mrs', 'Ms', 'Miss', 'Dr', 'Prof', 'Rev'];

const GENDER_OPTIONS = [
  { value: 'Male', label: 'Male' },
  { value: 'Female', label: 'Female' },
];

// ── Types ─────────────────────────────────────────────────────────────────────

export interface FamilyPackageMember {
  id_number: string;
  no_id_available: boolean;
  title: string;
  initials: string;
  first_name: string;
  surname: string;
  date_of_birth: string;
  gender: string;
  relationship_to_you: string;
  relationship_code: string;
  relationship_description: string;
}

export interface FamilyPackage {
  cover_amount: number;
  members: FamilyPackageMember[];
}

export interface FamilyPackageEditorProps {
  applicationId: string | number;
  sectionKey?: string;
  packages: FamilyPackage[];
  availableSlots: number | null;
  coverRange: { min: number; max: number } | null;
  mainCoverAmount: number;
  onDataChange: (sectionKey: string, data: FamilyPackage[]) => void;
  fetchFamilyPackageRelationTypes: (params: {
    category: string;
    dob: string;
    gender: string;
  }) => Promise<Array<{ code: string; description: string }> | { error: string } | null>;
  isLoading?: boolean;
  epcProductId: string;
  /**
   * Checks a member's remaining Nedbank funeral cover against the package cover
   * amount. Returns an error string to block, or null to allow. Omitted for
   * products where the check doesn't apply.
   */
  validateMemberCover?: (
    idNumber: string,
    coverAmount: number,
    label?: string,
  ) => Promise<string | null>;
  /**
   * When true, the component is in "fixed single package" mode (funeral_fixed):
   * - auto-initialises to one package with cover_amount = 30 000 if empty
   * - hides add-package / remove-package / cover-amount controls
   */
  fixedSinglePackage?: boolean;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatCurrency(amount: number): string {
  return `N$ ${amount.toLocaleString('en-NA')}`;
}

function getMemberSummary(members: FamilyPackageMember[]): string {
  const spouseCount = members.filter((m) => m.relationship_to_you?.toLowerCase() === 'spouse').length;
  const childCount = members.filter((m) => m.relationship_to_you?.toLowerCase() === 'child').length;
  const parts: string[] = [];
  if (spouseCount > 0) parts.push(`${spouseCount} Spouse`);
  if (childCount > 0) parts.push(`${childCount} Child${childCount !== 1 ? 'ren' : ''}`);
  return parts.length > 0 ? parts.join(', ') : 'No members';
}

function ageFromDob(dob: string): number | null {
  if (!dob) return null;
  const birth = new Date(dob);
  if (isNaN(birth.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const m = today.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--;
  return age;
}

const emptyMember = (): FamilyPackageMember => ({
  id_number: '',
  no_id_available: false,
  title: '',
  initials: '',
  first_name: '',
  surname: '',
  date_of_birth: '',
  gender: '',
  relationship_to_you: '',
  relationship_code: '',
  relationship_description: '',
});

// ── Member Form ───────────────────────────────────────────────────────────────

interface MemberFormProps {
  member: FamilyPackageMember;
  onChange: (updated: FamilyPackageMember) => void;
  existingMembers: FamilyPackageMember[];
  editIndex: number | null;
  fetchFamilyPackageRelationTypes: FamilyPackageEditorProps['fetchFamilyPackageRelationTypes'];
  epcProductId: string;
  availableSlots: number | null;
  onError: (msg: string) => void;
  onSave: (member: FamilyPackageMember) => void;
  validating: boolean;
  setValidating: (v: boolean) => void;
  validateMemberCover?: FamilyPackageEditorProps['validateMemberCover'];
  /** Package cover amount every member in this package is covered for. */
  packageCoverAmount: number;
}

interface MemberFormHandle {
  save: () => Promise<void>;
}

const MemberForm = forwardRef<MemberFormHandle, MemberFormProps>(function MemberForm({
  member,
  onChange,
  existingMembers,
  editIndex,
  fetchFamilyPackageRelationTypes,
  epcProductId,
  availableSlots,
  onError,
  onSave,
  validating,
  setValidating,
  validateMemberCover,
  packageCoverAmount,
}: MemberFormProps, ref) {
  const [relationTypes, setRelationTypes] = useState<Array<{ code: string; description: string }>>([]);
  const [relationTypesLoading, setRelationTypesLoading] = useState(false);
  const [relationTypesError, setRelationTypesError] = useState<string | null>(null);

  // When editing an existing member, category and gender are already set — pre-load the options on mount.
  useEffect(() => {
    if (member.relationship_to_you && member.gender) {
      loadRelationTypes(member.relationship_to_you, member.gender);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // intentionally mount-only

  useImperativeHandle(ref, () => ({ save: handleSave }));

  const update = (field: keyof FamilyPackageMember, value: string) => {
    const updated: FamilyPackageMember = { ...member, [field]: value };
    // Reset relation fields when category or gender changes
    if (field === 'relationship_to_you' || field === 'gender') {
      updated.relationship_code = '';
      updated.relationship_description = '';
    }
    // When a valid Namibian ID is entered, always derive DOB from it and lock the field.
    // For alphanumeric IDs (passport / birth certificate) DOB remains freely editable.
    if (field === 'id_number' && isValidNamibianID(value)) {
      const extracted = extractDOBFromNamibianID(value);
      if (extracted) updated.date_of_birth = extracted;
    }
    onChange(updated);
    // Auto-fetch relation types when category + gender are both set
    if (field === 'relationship_to_you' || field === 'gender') {
      const cat = field === 'relationship_to_you' ? value : member.relationship_to_you;
      const gen = field === 'gender' ? value : member.gender;
      if (cat && gen) {
        loadRelationTypes(cat, gen);
      }
    }
  };

  const loadRelationTypes = useCallback(async (category: string, gender: string) => {
    setRelationTypesLoading(true);
    setRelationTypesError(null);
    setRelationTypes([]);
    try {
      const result = await fetchFamilyPackageRelationTypes({ category, dob: member.date_of_birth, gender });
      if (!result) return;
      if ('error' in result) {
        setRelationTypesError(result.error);
      } else {
        setRelationTypes(result);
      }
    } finally {
      setRelationTypesLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchFamilyPackageRelationTypes]);

  const handleSave = async () => {
    // Basic required field check — id_number skipped when no_id_available
    const requiredFields: (keyof FamilyPackageMember)[] = member.no_id_available
      ? ['title', 'initials', 'first_name', 'surname', 'date_of_birth', 'gender', 'relationship_to_you', 'relationship_code']
      : ['id_number', 'title', 'initials', 'first_name', 'surname', 'date_of_birth', 'gender', 'relationship_to_you', 'relationship_code'];
    for (const f of requiredFields) {
      if (!member[f]) {
        onError(`Please fill in all required fields (missing: ${f.replace(/_/g, ' ')})`);
        return;
      }
    }

    if (!member.no_id_available) {
      // ID number minimum length
      if (member.id_number.trim().length < 5) {
        onError('ID / Passport / Birth Certificate number must be at least 5 characters');
        return;
      }

      // When a Namibian ID is entered the DOB is derived from it — guard against tampering
      if (isValidNamibianID(member.id_number)) {
        const expectedDob = extractDOBFromNamibianID(member.id_number);
        if (expectedDob && member.date_of_birth !== expectedDob) {
          onError('Date of birth does not match the Namibian ID number');
          return;
        }
      }

      // Duplicate ID check — only when an ID is provided
      const idTrimmed = member.id_number.trim();
      if (idTrimmed) {
        const isDuplicate = existingMembers.some((m, i) => {
          if (editIndex !== null && i === editIndex) return false;
          return m.id_number.trim() === idTrimmed;
        });
        if (isDuplicate) {
          onError('This ID number is already added as a member in this package');
          return;
        }
      }
    }

    // Per-package category limit check
    const category = member.relationship_to_you.toLowerCase() === 'spouse' ? 'Spouse' : 'Child';
    const limit = FAMILY_PACKAGE_CATEGORY_LIMITS[category] ?? Infinity;
    const existingCategoryCount = existingMembers.filter((m, i) => {
      if (editIndex !== null && i === editIndex) return false;
      return m.relationship_to_you?.toLowerCase() === member.relationship_to_you?.toLowerCase();
    }).length;
    if (existingCategoryCount >= limit) {
      onError(`Maximum ${limit} ${category}(s) allowed per package`);
      return;
    }

    // Validate age via Nedbank dependentList
    const age = ageFromDob(member.date_of_birth);
    if (age === null) {
      onError('Invalid date of birth');
      return;
    }

    setValidating(true);
    try {
      const genderCode = member.gender?.toLowerCase().startsWith('m') ? '1' : '2';
      const resp = await FuneralApi.dependentList({
        productId: epcProductId,
        age: Math.max(1, age),
        gender: genderCode,
        category,
        isMainMemberCovered: true,
      });
      const resultCode = resp.data?.resultSet?.resultCode ?? 'R00';
      if (resultCode !== 'R00') {
        onError(resp.data?.resultSet?.resultDescription || `${category} is not valid for this age`);
        return;
      }
      const items: any[] = resp.data?.data ?? [];
      const entry = items[0];
      if (entry) {
        if (age < entry.ageRangeMin || age > entry.ageRangeMax) {
          onError(`${category} age must be between ${entry.ageRangeMin} and ${entry.ageRangeMax} years (calculated age: ${age})`);
          return;
        }
      }

      // Family package children are capped at 18 regardless of what the API returns
      if (category === 'Child' && age > 18) {
        onError(`Child age must be 18 years or younger for family package cover (calculated age: ${age})`);
        return;
      }
    } catch {
      // Non-blocking — proceed if API call fails
    } finally {
      setValidating(false);
    }

    // Every member of a package is covered for the package's shared cover amount,
    // so that amount is what gets checked against this member's own allowance.
    if (validateMemberCover && !member.no_id_available) {
      setValidating(true);
      try {
        const coverError = await validateMemberCover(
          member.id_number,
          packageCoverAmount,
          `${member.first_name} ${member.surname}`.trim() || 'This member',
        );
        if (coverError) {
          onError(coverError);
          return;
        }
      } finally {
        setValidating(false);
      }
    }

    onSave(member);
  };

  const catLowercase = member.relationship_to_you?.toLowerCase();
  const isChild = catLowercase === 'child';
  const dobLockedByID = !member.no_id_available && isValidNamibianID(member.id_number);

  const spouseCount = existingMembers.filter((m, i) => {
    if (editIndex !== null && i === editIndex) return false;
    return m.relationship_to_you?.toLowerCase() === 'spouse';
  }).length;
  const childCount = existingMembers.filter((m, i) => {
    if (editIndex !== null && i === editIndex) return false;
    return m.relationship_to_you?.toLowerCase() === 'child';
  }).length;

  // When no_id_available is ON, only Child is allowed — lock the options list to Child only.
  const categoryDisabledOptions = RELATIONSHIP_CATEGORIES.map((opt) => {
    if (member.no_id_available && opt.value !== 'child') {
      return { ...opt, disabled: true };
    }
    const nedbank = opt.value === 'spouse' ? 'Spouse' : 'Child';
    const limit = FAMILY_PACKAGE_CATEGORY_LIMITS[nedbank] ?? Infinity;
    const count = opt.value === 'spouse' ? spouseCount : childCount;
    return { ...opt, disabled: count >= limit && member.relationship_to_you !== opt.value };
  });

  return (
    <Stack spacing={2} sx={{ pt: 1 }}>
      {/* ── Category — always first ── */}
      <FormControl size="small" required>
        <InputLabel>Category</InputLabel>
        <Select
          value={member.relationship_to_you}
          label="Category"
          onChange={(e) => update('relationship_to_you', e.target.value)}
        >
          {categoryDisabledOptions.map((opt) => (
            <MenuItem key={opt.value} value={opt.value} disabled={opt.disabled}>
              {opt.label}
              {!member.no_id_available && opt.disabled && ` (max ${FAMILY_PACKAGE_CATEGORY_LIMITS[opt.value === 'spouse' ? 'Spouse' : 'Child']} reached)`}
            </MenuItem>
          ))}
        </Select>
        <FormHelperText>Max 1 Spouse and 5 Children per package</FormHelperText>
      </FormControl>

      {/* ── No ID toggle — only for Child ── */}
      {isChild && (
        <FormControlLabel
          control={
            <Switch
              checked={member.no_id_available}
              onChange={(e) => {
                const next = { ...member, no_id_available: e.target.checked };
                if (e.target.checked) {
                  // Switching ON: lock to child, clear ID
                  next.id_number = '';
                  next.relationship_to_you = 'child';
                }
                onChange(next);
              }}
              size="small"
            />
          }
          label="No ID available (child without ID)"
        />
      )}

      {/* ── ID field — hidden when no_id_available ── */}
      {!member.no_id_available && (
        <TextField
          label="ID / Passport / Birth Certificate number"
          value={member.id_number}
          onChange={(e) => update('id_number', e.target.value)}
          required
          size="small"
          helperText={isValidNamibianID(member.id_number) ? 'Namibian ID — date of birth auto-filled' : 'Namibian ID, passport or birth certificate'}
          inputProps={{ maxLength: 11 }}
        />
      )}

      {/* ── Title / Initials ── */}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
        <FormControl size="small" sx={{ flex: 1 }} required>
          <InputLabel>Title</InputLabel>
          <Select value={member.title} label="Title" onChange={(e) => update('title', e.target.value)}>
            {TITLE_OPTIONS.map((t) => <MenuItem key={t} value={t}>{t}</MenuItem>)}
          </Select>
        </FormControl>
        <TextField
          label="Initials"
          value={member.initials}
          onChange={(e) => update('initials', e.target.value.toUpperCase())}
          required
          size="small"
          inputProps={{ maxLength: 5 }}
          sx={{ flex: 1 }}
        />
      </Stack>

      {/* ── First Name / Surname ── */}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
        <TextField
          label="First Name"
          value={member.first_name}
          onChange={(e) => update('first_name', e.target.value)}
          required
          size="small"
          sx={{ flex: 1 }}
        />
        <TextField
          label="Surname"
          value={member.surname}
          onChange={(e) => update('surname', e.target.value)}
          required
          size="small"
          sx={{ flex: 1 }}
        />
      </Stack>

      {/* ── DOB / Gender ── */}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
        <TextField
          label="Date of birth"
          type="date"
          value={member.date_of_birth}
          onChange={(e) => update('date_of_birth', e.target.value)}
          required
          size="small"
          InputLabelProps={{ shrink: true }}
          helperText={
            dobLockedByID
              ? 'Locked — derived from Namibian ID'
              : member.no_id_available
              ? 'Date of birth required when no ID is available'
              : 'Spouse: 18–75 years. Child: 0–18 years.'
          }
          disabled={dobLockedByID}
          sx={{
            flex: 1,
            ...(dobLockedByID ? {
              bgcolor: 'grey.100',
              '& .MuiInputBase-input': { cursor: 'not-allowed' },
            } : {}),
          }}
        />
        <FormControl size="small" sx={{ flex: 1 }} required>
          <InputLabel>Gender</InputLabel>
          <Select value={member.gender} label="Gender" onChange={(e) => update('gender', e.target.value)}>
            {GENDER_OPTIONS.map((g) => <MenuItem key={g.value} value={g.value}>{g.label}</MenuItem>)}
          </Select>
        </FormControl>
      </Stack>

      {/* ── Relationship type — shown once category + gender are set ── */}
      {catLowercase && member.gender && (
        <FormControl size="small" required>
          <InputLabel>Relationship type</InputLabel>
          <Select
            value={member.relationship_code}
            label="Relationship type"
            disabled={relationTypesLoading}
            onChange={(e) => {
              const code = e.target.value;
              const desc = relationTypes.find((r) => r.code === code)?.description ?? '';
              onChange({ ...member, relationship_code: code, relationship_description: desc });
            }}
            startAdornment={
              relationTypesLoading ? (
                <InputAdornment position="start"><CircularProgress size={14} /></InputAdornment>
              ) : undefined
            }
          >
            {relationTypes.map((r) => (
              <MenuItem key={r.code} value={r.code}>{r.description}</MenuItem>
            ))}
          </Select>
          {relationTypesError && <FormHelperText error>{relationTypesError}</FormHelperText>}
        </FormControl>
      )}
    </Stack>
  );
});

// ── Package Dialog ────────────────────────────────────────────────────────────

interface PackageDialogProps {
  open: boolean;
  pkg: FamilyPackage;
  packageIndex: number | null; // null = new package
  coverRange: { min: number; max: number } | null;
  availableSlots: number | null;
  fetchFamilyPackageRelationTypes: FamilyPackageEditorProps['fetchFamilyPackageRelationTypes'];
  epcProductId: string;
  validateMemberCover?: FamilyPackageEditorProps['validateMemberCover'];
  onSave: (pkg: FamilyPackage) => void;
  onClose: () => void;
  hideCoverAmount?: boolean;
}

function PackageDialog({
  open,
  pkg,
  packageIndex,
  coverRange,
  availableSlots,
  fetchFamilyPackageRelationTypes,
  epcProductId,
  validateMemberCover,
  onSave,
  onClose,
  hideCoverAmount = false,
}: PackageDialogProps) {
  const [coverAmount, setCoverAmount] = useState<string>(pkg.cover_amount > 0 ? String(pkg.cover_amount) : '');
  const [members, setMembers] = useState<FamilyPackageMember[]>(pkg.members);
  const [coverAmountError, setCoverAmountError] = useState<string | null>(null);
  const [memberError, setMemberError] = useState<string | null>(null);
  const [showMemberForm, setShowMemberForm] = useState(false);
  const [editingMember, setEditingMember] = useState<FamilyPackageMember>(emptyMember());
  const [editingMemberIndex, setEditingMemberIndex] = useState<number | null>(null);
  const [validating, setValidating] = useState(false);
  const [savingPackage, setSavingPackage] = useState(false);
  const memberFormRef = useRef<MemberFormHandle>(null);

  const isNewPackage = packageIndex === null;

  const handleCoverAmountChange = (val: string) => {
    setCoverAmount(val);
    setCoverAmountError(null);
  };

  const handleSavePackage = async () => {
    let amount = Number(coverAmount);
    if (!hideCoverAmount) {
      if (!amount || isNaN(amount)) {
        setCoverAmountError('Cover amount is required');
        return;
      }
      if (amount % 1000 !== 0) {
        setCoverAmountError('Cover amount must be in multiples of N$ 1,000');
        return;
      }
      if (coverRange) {
        if (amount < coverRange.min) {
          setCoverAmountError(`Minimum cover amount is ${formatCurrency(coverRange.min)}`);
          return;
        }
        if (amount > coverRange.max) {
          setCoverAmountError(`Maximum cover amount is ${formatCurrency(coverRange.max)}`);
          return;
        }
      }
    } else {
      // Fixed single package — cover amount is hardcoded
      amount = pkg.cover_amount || 30000;
    }
    if (members.length === 0) {
      setMemberError('At least one family member is required');
      return;
    }

    // The cover amount may have changed since members were added, and it applies
    // to all of them, so re-check every member against the final amount. Done on
    // save rather than as the amount is typed to avoid a call per keystroke.
    if (validateMemberCover) {
      setSavingPackage(true);
      try {
        for (const m of members) {
          if (m.no_id_available) continue;
          const coverError = await validateMemberCover(
            m.id_number,
            amount,
            `${m.first_name} ${m.surname}`.trim() || 'A member of this package',
          );
          if (coverError) {
            setMemberError(coverError);
            return;
          }
        }
      } finally {
        setSavingPackage(false);
      }
    }

    onSave({ cover_amount: amount, members });
  };

  const handleAddMember = () => {
    setEditingMember(emptyMember());
    setEditingMemberIndex(null);
    setMemberError(null);
    setShowMemberForm(true);
  };

  const handleEditMember = (index: number) => {
    setEditingMember({ ...members[index] });
    setEditingMemberIndex(index);
    setMemberError(null);
    setShowMemberForm(true);
  };

  const handleDeleteMember = (index: number) => {
    setMembers((prev) => prev.filter((_, i) => i !== index));
  };

  const handleMemberSaved = (member: FamilyPackageMember) => {
    if (editingMemberIndex !== null) {
      setMembers((prev) => prev.map((m, i) => i === editingMemberIndex ? member : m));
    } else {
      setMembers((prev) => [...prev, member]);
    }
    setShowMemberForm(false);
    setMemberError(null);
  };

  const totalMembersInPackage = members.length;
  const slotsUsedByThisPackage = isNewPackage ? totalMembersInPackage : totalMembersInPackage;
  const remainingForNewMembers = availableSlots != null
    ? availableSlots - (isNewPackage ? totalMembersInPackage : 0)
    : null;
  const canAddMoreMembers =
    totalMembersInPackage < 6 &&
    (remainingForNewMembers == null || remainingForNewMembers > 0 || editingMemberIndex !== null);

  void slotsUsedByThisPackage;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>
        {isNewPackage ? 'Add Family Package' : `Edit Package ${(packageIndex ?? 0) + 1}`}
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={3}>
          {/* Cover amount — hidden in fixedSinglePackage mode */}
          {!hideCoverAmount && (
            <Box>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>Package Cover Amount</Typography>
              <TextField
                label="Cover amount (N$)"
                value={coverAmount}
                onChange={(e) => handleCoverAmountChange(e.target.value)}
                type="number"
                inputProps={{
                  min: coverRange?.min ?? 1000,
                  max: coverRange?.max,
                  step: 1000,
                }}
                error={!!coverAmountError}
                helperText={
                  coverAmountError ||
                  (coverRange
                    ? `${formatCurrency(coverRange.min)} – ${formatCurrency(coverRange.max)}, multiples of N$ 1,000`
                    : 'Multiples of N$ 1,000')
                }
                fullWidth
                size="small"
                required
              />
            </Box>
          )}

          <Divider />

          {/* Members */}
          <Box>
            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
              <Typography variant="subtitle2">Members</Typography>
              <Stack direction="row" spacing={1}>
                <Chip size="small" label={`Spouse: ${members.filter(m => m.relationship_to_you?.toLowerCase() === 'spouse').length} / 1`} />
                <Chip size="small" label={`Children: ${members.filter(m => m.relationship_to_you?.toLowerCase() === 'child').length} / 5`} />
              </Stack>
            </Stack>

            {memberError && <Alert severity="error" sx={{ mb: 1 }}>{memberError}</Alert>}

            {members.length > 0 && (
              <Stack spacing={1} sx={{ mb: 2 }}>
                {members.map((m, i) => (
                  <Card key={i} variant="outlined">
                    <CardContent sx={{ py: 1, '&:last-child': { pb: 1 } }}>
                      <Stack direction="row" alignItems="center" justifyContent="space-between">
                        <Box>
                          <Typography variant="body2" fontWeight={500}>
                            {m.first_name} {m.surname}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {m.relationship_to_you ? `${m.relationship_to_you.charAt(0).toUpperCase() + m.relationship_to_you.slice(1)}` : ''}
                            {m.relationship_description ? ` · ${m.relationship_description}` : ''}
                            {m.date_of_birth ? ` · Age ${ageFromDob(m.date_of_birth) ?? '?'}` : ''}
                          </Typography>
                        </Box>
                        <Stack direction="row">
                          <IconButton size="small" onClick={() => handleEditMember(i)}><EditIcon fontSize="small" /></IconButton>
                          <IconButton size="small" onClick={() => handleDeleteMember(i)}><DeleteIcon fontSize="small" /></IconButton>
                        </Stack>
                      </Stack>
                    </CardContent>
                  </Card>
                ))}
              </Stack>
            )}

            {showMemberForm ? (
              <Box sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1, p: 2 }}>
                <Typography variant="subtitle2" sx={{ mb: 2 }}>
                  {editingMemberIndex !== null ? 'Edit Member' : 'New Member'}
                </Typography>
                <MemberForm
                  ref={memberFormRef}
                  member={editingMember}
                  onChange={setEditingMember}
                  existingMembers={members}
                  editIndex={editingMemberIndex}
                  fetchFamilyPackageRelationTypes={fetchFamilyPackageRelationTypes}
                  epcProductId={epcProductId}
                  availableSlots={availableSlots}
                  onError={setMemberError}
                  onSave={handleMemberSaved}
                  validating={validating}
                  setValidating={setValidating}
                  validateMemberCover={validateMemberCover}
                  packageCoverAmount={Number(coverAmount) || pkg.cover_amount || 0}
                />
              </Box>
            ) : (
              <Button
                startIcon={<PersonAddIcon />}
                onClick={handleAddMember}
                disabled={!canAddMoreMembers}
                variant="outlined"
                size="small"
                fullWidth
              >
                {!canAddMoreMembers && availableSlots === 0
                  ? 'No available dependant slots'
                  : 'Add Member'}
              </Button>
            )}
          </Box>
        </Stack>
      </DialogContent>
      <DialogActions>
        {showMemberForm ? (
          <>
            <Button onClick={() => setShowMemberForm(false)} disabled={validating}>Cancel</Button>
            <Button variant="contained" onClick={() => memberFormRef.current?.save()} disabled={validating}>
              {validating ? <><CircularProgress size={16} sx={{ mr: 1 }} />Validating…</> : editingMemberIndex !== null ? 'Update Member' : 'Add Member'}
            </Button>
          </>
        ) : (
          <>
            <Button onClick={onClose} disabled={savingPackage}>Cancel</Button>
            <Button variant="contained" onClick={handleSavePackage} disabled={savingPackage}>
              {savingPackage
                ? <><CircularProgress size={16} sx={{ mr: 1 }} />Validating…</>
                : isNewPackage ? 'Add Package' : 'Save Package'}
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
}

// ── Main Component ────────────────────────────────────────────────────────────

export function FamilyPackageEditor({
  sectionKey = 'family_packages',
  packages,
  availableSlots,
  coverRange,
  mainCoverAmount: _mainCoverAmount,
  onDataChange,
  fetchFamilyPackageRelationTypes,
  isLoading = false,
  epcProductId,
  validateMemberCover,
  fixedSinglePackage = false,
}: FamilyPackageEditorProps) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingPackage, setEditingPackage] = useState<FamilyPackage>({ cover_amount: 0, members: [] });
  const [editingPackageIndex, setEditingPackageIndex] = useState<number | null>(null);

  // Auto-initialise a single fixed package (cover_amount = 30 000) when in fixed mode
  useEffect(() => {
    if (!fixedSinglePackage) return;
    if (packages.length === 0) {
      onDataChange(sectionKey, [{ cover_amount: 30000, members: [] }]);
    }
  }, [fixedSinglePackage, packages.length, sectionKey, onDataChange]);

  const handleAddPackage = () => {
    if (fixedSinglePackage) {
      // Fixed mode: directly open the single package for editing
      const existing = packages[0] ?? { cover_amount: 30000, members: [] };
      setEditingPackage({ ...existing, members: [...existing.members] });
      setEditingPackageIndex(0);
    } else {
      setEditingPackage({ cover_amount: 0, members: [] });
      setEditingPackageIndex(null);
    }
    setDialogOpen(true);
  };

  const handleEditPackage = (index: number) => {
    setEditingPackage({ ...packages[index], members: [...packages[index].members] });
    setEditingPackageIndex(index);
    setDialogOpen(true);
  };

  const handleDeletePackage = (index: number) => {
    const updated = packages.filter((_, i) => i !== index);
    onDataChange(sectionKey, updated);
  };

  const handlePackageSaved = (pkg: FamilyPackage) => {
    let updated: FamilyPackage[];
    if (editingPackageIndex !== null) {
      updated = packages.map((p, i) => i === editingPackageIndex ? pkg : p);
    } else {
      updated = [...packages, pkg];
    }
    onDataChange(sectionKey, updated);
    setDialogOpen(false);
  };

  // When dialog is open for a new package, available slots must account for its own members
  const availableSlotsForDialog = availableSlots != null && editingPackageIndex !== null
    ? availableSlots + packages[editingPackageIndex].members.length
    : availableSlots;

  if (isLoading) {
    return (
      <Card>
        <CardContent>
          <Stack direction="row" spacing={2} alignItems="center">
            <CircularProgress size={20} />
            <Typography variant="body2">Loading family package options from Nedbank…</Typography>
          </Stack>
        </CardContent>
      </Card>
    );
  }

  const totalMembersAllPackages = packages.flatMap((p) => p.members).length;

  return (
    <Box>
      {packages.length === 0 ? (
        <Card variant="outlined" sx={{ mb: 2 }}>
          <CardContent>
            <Stack alignItems="center" spacing={1} sx={{ py: 2 }}>
              <FamilyRestroomIcon color="action" sx={{ fontSize: 40 }} />
              <Typography variant="body2" color="text.secondary" textAlign="center">
                {fixedSinglePackage
                  ? 'Add the family members to be covered under this package.'
                  : 'No family packages added yet. Add a package to cover your spouse and/or children under a shared benefit amount.'}
              </Typography>
            </Stack>
          </CardContent>
        </Card>
      ) : (
        <Stack spacing={2} sx={{ mb: 2 }}>
          {packages.map((pkg, i) => (
            <Card key={i} variant="outlined">
              <CardContent>
                <Stack direction="row" alignItems="center" justifyContent="space-between">
                  <Box>
                    {fixedSinglePackage ? (
                      <Typography variant="subtitle2">
                        Family Package · N$30 000 cover
                      </Typography>
                    ) : (
                      <Typography variant="subtitle2">
                        Package {i + 1} · {formatCurrency(pkg.cover_amount)}
                      </Typography>
                    )}
                    <Typography variant="body2" color="text.secondary">
                      {getMemberSummary(pkg.members)}
                    </Typography>
                  </Box>
                  <Stack direction="row">
                    <IconButton size="small" onClick={() => handleEditPackage(i)} title="Edit package">
                      <EditIcon fontSize="small" />
                    </IconButton>
                    {!fixedSinglePackage && (
                      <IconButton size="small" onClick={() => handleDeletePackage(i)} title="Remove package">
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    )}
                  </Stack>
                </Stack>
              </CardContent>
            </Card>
          ))}
        </Stack>
      )}

      {availableSlots != null && totalMembersAllPackages > 0 && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
          {totalMembersAllPackages} family package member{totalMembersAllPackages !== 1 ? 's' : ''} added · {availableSlots} dependant slot{availableSlots !== 1 ? 's' : ''} remaining
        </Typography>
      )}

      {!fixedSinglePackage && (
        <Button
          startIcon={<AddIcon />}
          onClick={handleAddPackage}
          disabled={availableSlots === 0}
          variant="outlined"
          fullWidth
        >
          {availableSlots === 0 ? 'No available dependant slots' : 'Add Package'}
        </Button>
      )}

      {dialogOpen && (
        <PackageDialog
          open={dialogOpen}
          pkg={editingPackage}
          packageIndex={editingPackageIndex}
          coverRange={coverRange}
          availableSlots={availableSlotsForDialog}
          fetchFamilyPackageRelationTypes={fetchFamilyPackageRelationTypes}
          epcProductId={epcProductId}
          validateMemberCover={validateMemberCover}
          onSave={handlePackageSaved}
          onClose={() => setDialogOpen(false)}
          hideCoverAmount={fixedSinglePackage}
        />
      )}
    </Box>
  );
}

export default FamilyPackageEditor;
