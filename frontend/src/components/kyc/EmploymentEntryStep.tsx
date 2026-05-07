import { useState, useEffect } from 'react';
import {
  Box,
  Typography,
  TextField,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Stack,
  FormControlLabel,
  Checkbox,
  Alert,
  Autocomplete,
  Grid,
  Paper,
} from '@mui/material';
import { LookupsApi } from '../../lib/api';

interface LookupOption {
  value: string;
  label: string;
}

// Shared income source config – mirrors backend INCOME_SOURCE_LABELS
export const INCOME_SOURCE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'PERMANENT_EMPLOYEE', label: 'Permanent Employee' },
  { value: 'SELF_EMPLOYED',      label: 'Self Employed' },
  { value: 'COMMISSION_EARNER',  label: 'Commission Earner' },
  { value: 'DIRECTOR_OWN',       label: 'Director Of Own Small Business Or Unlisted Company' },
  { value: 'DIRECTOR_LISTED',    label: 'Director Of A Listed Company' },
  { value: 'MEMBER_CC',          label: 'Member Of Close Corporation' },
  { value: 'PENSIONER',          label: 'Pensioner' },
  { value: 'MAINTENANCE',        label: 'Maintenance' },
  { value: 'COURT_ORDER',        label: 'Court Order' },
  { value: 'OTHER',              label: 'Other' },
];

// Keys that require employer / occupation fields
const EMPLOYER_REQUIRED_KEYS = ['PERMANENT_EMPLOYEE', 'COMMISSION_EARNER', 'DIRECTOR_LISTED'];
// Keys that require at least a business/employer name
const BUSINESS_KEYS = ['SELF_EMPLOYED', 'DIRECTOR_OWN', 'MEMBER_CC'];

export interface EmploymentData {
  incomeSources?: string[];
  // Legacy fields (kept to allow form pre-population from old data)
  employmentStatus?: string;
  occupation?: string;
  designation?: string;
  employerName?: string;
  incomeFrequency?: string;
  totalMonthlyIncome?: number;
  marriedInCommunityOfProperty?: boolean;
  srcfundsSalary?: boolean;
  srcfundsBusiness?: boolean;
  srcfundsInvestment?: boolean;
  srcfundsPension?: boolean;
  srcfundsOther?: boolean;
  srcfundsOtherDescription?: string;
}

interface EmploymentEntryStepProps {
  data: EmploymentData;
  onChange: (data: EmploymentData) => void;
}

/**
 * Derive initial income source keys from legacy employment_status / srcfunds_* fields
 * when income_sources hasn't been set yet.
 */
function deriveInitialSources(data: EmploymentData): string[] {
  if (data.incomeSources && data.incomeSources.length > 0) return data.incomeSources;
  const sources: string[] = [];
  if (data.employmentStatus === 'EMPLOYED')      sources.push('PERMANENT_EMPLOYEE');
  if (data.employmentStatus === 'SELF_EMPLOYED') sources.push('SELF_EMPLOYED');
  if (data.employmentStatus === 'RETIRED')       sources.push('PENSIONER');
  if (data.srcfundsSalary   && !sources.includes('PERMANENT_EMPLOYEE')) sources.push('PERMANENT_EMPLOYEE');
  if (data.srcfundsBusiness && !sources.includes('SELF_EMPLOYED'))      sources.push('SELF_EMPLOYED');
  if (data.srcfundsPension  && !sources.includes('PENSIONER'))          sources.push('PENSIONER');
  if (data.srcfundsOther)                                               sources.push('OTHER');
  return [...new Set(sources)];
}

const matchDesignation = (text: string, options: LookupOption[]): string => {
  if (!text || options.length === 0) return '';
  const input = text.toUpperCase().trim();
  const inputWords = input.split(/[\s\-\/,()]+/).filter(w => w.length > 1);

  const scored = options.map(o => {
    const label = o.label.toUpperCase();
    const labelWords = label.split(/[\s\-\/,()]+/).filter(w => w.length > 1);
    let score = 0;

    if (label === input) return { value: o.value, score: 1000 };
    if (label.startsWith(input)) score += 200;
    if (label.includes(input)) score += 120;

    for (const iw of inputWords) {
      for (const lw of labelWords) {
        if (lw === iw) score += 80;
        else if (lw.startsWith(iw) && iw.length >= 4) score += iw.length * 4;
        else if (iw.startsWith(lw) && lw.length >= 4) score += lw.length * 2;
      }
    }

    if (score > 0) score -= (label.length - input.length) * 0.1;
    return { value: o.value, score };
  });

  const best = scored.reduce((a, b) => (b.score > a.score ? b : a), { value: '', score: 0 });
  return best.score > 0 ? best.value : '';
};

export default function EmploymentEntryStep({ data, onChange }: EmploymentEntryStepProps) {
  const [designationOptions, setDesignationOptions] = useState<LookupOption[]>([]);
  const [incomeFrequencyOptions, setIncomeFrequencyOptions] = useState<LookupOption[]>([]);

  // Resolved income sources – initialised from new field or legacy fields
  const [selectedSources, setSelectedSources] = useState<string[]>(
    () => deriveInitialSources(data)
  );

  useEffect(() => {
    LookupsApi.list('designation').then(res => setDesignationOptions(res.data)).catch(() => {});
    LookupsApi.list('income_frequency').then(res => setIncomeFrequencyOptions(res.data)).catch(() => {});
  }, []);

  // Auto-match designation when occupation is pre-populated (e.g. from ICON prefill) and
  // designation hasn't been set yet. Runs whenever occupation text or options list changes.
  useEffect(() => {
    if (data.occupation && !data.designation && designationOptions.length > 0) {
      const matched = matchDesignation(data.occupation, designationOptions);
      if (matched) onChange({ ...data, designation: matched, incomeSources: selectedSources });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.occupation, designationOptions]);

  const toggleSource = (value: string) => {
    const next = selectedSources.includes(value)
      ? selectedSources.filter(s => s !== value)
      : [...selectedSources, value];
    setSelectedSources(next);
    onChange({ ...data, incomeSources: next });
  };

  const handleChange = (field: keyof EmploymentData, value: any) => {
    onChange({ ...data, [field]: value, incomeSources: selectedSources });
  };

  const handleOccupationBlur = () => {
    if (data.occupation && !data.designation && designationOptions.length > 0) {
      const matched = matchDesignation(data.occupation, designationOptions);
      if (matched) onChange({ ...data, designation: matched, incomeSources: selectedSources });
    }
  };

  const needsEmployer  = selectedSources.some(s => EMPLOYER_REQUIRED_KEYS.includes(s));
  const needsBusiness  = selectedSources.some(s => BUSINESS_KEYS.includes(s));
  const showOtherDesc  = selectedSources.includes('OTHER');
  const showDetailFields = needsEmployer || needsBusiness;

  return (
    <Box sx={{ width: '100%', maxWidth: 600, mx: 'auto' }}>
      <Stack spacing={3}>

        {/* ── Income Sources ── */}
        <Box>
          <Typography variant="subtitle2" sx={{ mb: 0.5, fontWeight: 600 }}>
            Sources of Income *
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
            Select all that apply (at least one required)
          </Typography>

          {selectedSources.length === 0 && (
            <Alert severity="warning" sx={{ mb: 1.5, py: 0.5 }}>
              Please select at least one source of income.
            </Alert>
          )}

          <Paper variant="outlined" sx={{ p: 1.5 }}>
            <Grid container spacing={0.5}>
              {INCOME_SOURCE_OPTIONS.map(opt => (
                <Grid key={opt.value} size={{ xs: 12, sm: 6 }}>
                  <FormControlLabel
                    control={
                      <Checkbox
                        size="small"
                        checked={selectedSources.includes(opt.value)}
                        onChange={() => toggleSource(opt.value)}
                      />
                    }
                    label={<Typography variant="body2">{opt.label}</Typography>}
                    sx={{ mr: 0, width: '100%' }}
                  />
                </Grid>
              ))}
            </Grid>
          </Paper>

          {showOtherDesc && (
            <TextField
              fullWidth
              required
              label="Please describe other source"
              value={data.srcfundsOtherDescription || ''}
              onChange={(e) => handleChange('srcfundsOtherDescription', e.target.value)}
              size="small"
              sx={{ mt: 1.5 }}
            />
          )}
        </Box>

        {/* ── Conditional employer / occupation fields ── */}
        {showDetailFields && (
          <>
            {needsEmployer && (
              <>
                <TextField
                  fullWidth
                  required
                  label="Occupation"
                  value={data.occupation || ''}
                  onChange={(e) => handleChange('occupation', e.target.value)}
                  onBlur={handleOccupationBlur}
                  size="small"
                />

                <Autocomplete
                  options={designationOptions}
                  getOptionLabel={(o) => o.label}
                  value={designationOptions.find(o => o.value === data.designation) || null}
                  onChange={(_, selected) => handleChange('designation', selected?.value || '')}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      required
                      label="Designation"
                      helperText="Select the one that best matches your occupation"
                      size="small"
                    />
                  )}
                />
              </>
            )}

            <TextField
              fullWidth
              required
              label={needsEmployer ? 'Employer Name' : 'Business / Employer Name'}
              value={data.employerName || ''}
              onChange={(e) => handleChange('employerName', e.target.value)}
              size="small"
            />

            {needsEmployer && (
              <FormControl fullWidth size="small" required>
                <InputLabel>Income Frequency *</InputLabel>
                <Select
                  value={data.incomeFrequency || ''}
                  onChange={(e) => handleChange('incomeFrequency', e.target.value)}
                  label="Income Frequency *"
                >
                  {incomeFrequencyOptions.map(opt => (
                    <MenuItem key={opt.value} value={opt.value}>{opt.label}</MenuItem>
                  ))}
                </Select>
              </FormControl>
            )}
          </>
        )}

        {/* ── Total monthly income – always shown ── */}
        <TextField
          fullWidth
          required
          label="Total Monthly Income"
          type="number"
          value={data.totalMonthlyIncome || ''}
          onChange={(e) => handleChange('totalMonthlyIncome', e.target.value ? Number(e.target.value) : undefined)}
          size="small"
          InputProps={{
            startAdornment: <Typography sx={{ mr: 1 }}>N$</Typography>,
          }}
        />

      </Stack>
    </Box>
  );
}
