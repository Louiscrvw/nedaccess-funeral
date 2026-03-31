import { useState, useEffect, type FC, type FormEvent, type ChangeEvent } from 'react';
import {
  Box,
  TextField,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  Button,
  Stack,
  Alert,
  Typography,
  FormControlLabel,
  Checkbox,
  Autocomplete,
  Grid,
  Paper,
} from '@mui/material';
import type { EmploymentDetail, EmploymentFormData } from '../../types/profile';
import { LookupsApi } from '../../lib/api';

interface LookupOption {
  value: string;
  label: string;
}

// Shared income source config
const INCOME_SOURCE_OPTIONS: Array<{ value: string; label: string }> = [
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

const EMPLOYER_REQUIRED_KEYS = ['PERMANENT_EMPLOYEE', 'COMMISSION_EARNER', 'DIRECTOR_LISTED'];
const BUSINESS_KEYS          = ['SELF_EMPLOYED', 'DIRECTOR_OWN', 'MEMBER_CC'];

/**
 * Derive initial income source keys from legacy employment_status / srcfunds_* fields
 * when income_sources hasn't been set yet.
 */
function deriveInitialSources(employment: EmploymentDetail | null): string[] {
  if (!employment) return [];
  // If the record already has income_sources, parse it
  if (employment.income_sources) {
    return employment.income_sources.split(',').map(s => s.trim()).filter(Boolean);
  }
  // Legacy fallback
  const sources: string[] = [];
  if (employment.employment_status === 'EMPLOYED')      sources.push('PERMANENT_EMPLOYEE');
  if (employment.employment_status === 'SELF_EMPLOYED') sources.push('SELF_EMPLOYED');
  if (employment.employment_status === 'RETIRED')       sources.push('PENSIONER');
  if (employment.srcfunds_business && !sources.includes('SELF_EMPLOYED')) sources.push('SELF_EMPLOYED');
  if (employment.srcfunds_pension  && !sources.includes('PENSIONER'))     sources.push('PENSIONER');
  if (employment.srcfunds_other)                                          sources.push('OTHER');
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

interface EmploymentFormProps {
  employment: EmploymentDetail | null;
  onSubmit: (data: EmploymentFormData) => Promise<void>;
  onCancel?: () => void;
}

export const EmploymentForm: FC<EmploymentFormProps> = ({ employment, onSubmit, onCancel }) => {
  const [designationOptions, setDesignationOptions] = useState<LookupOption[]>([]);
  const [incomeFrequencyOptions, setIncomeFrequencyOptions] = useState<LookupOption[]>([]);

  useEffect(() => {
    LookupsApi.list('designation').then(res => setDesignationOptions(res.data)).catch(() => {});
    LookupsApi.list('income_frequency').then(res => setIncomeFrequencyOptions(res.data)).catch(() => {});
  }, []);

  const [selectedSources, setSelectedSources] = useState<string[]>(
    () => deriveInitialSources(employment)
  );

  const [formData, setFormData] = useState<EmploymentFormData>({
    income_sources: employment?.income_sources || null,
    employment_status: employment?.employment_status || null,
    occupation: employment?.occupation || '',
    designation: employment?.designation || '',
    employer_name: employment?.employer_name || '',
    income_frequency: employment?.income_frequency || 'MONTHLY',
    total_monthly_income: employment?.total_monthly_income || null,
    married_in_community_of_property: employment?.married_in_community_of_property ?? false,
    srcfunds_salary: employment?.srcfunds_salary ?? false,
    srcfunds_business: employment?.srcfunds_business ?? false,
    srcfunds_investment: employment?.srcfunds_investment ?? false,
    srcfunds_pension: employment?.srcfunds_pension ?? false,
    srcfunds_other: employment?.srcfunds_other ?? false,
    srcfunds_other_description: employment?.srcfunds_other_description || '',
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleSource = (value: string) => {
    const next = selectedSources.includes(value)
      ? selectedSources.filter(s => s !== value)
      : [...selectedSources, value];
    setSelectedSources(next);
    setFormData(prev => ({ ...prev, income_sources: next.join(',') }));
  };

  const handleChange = (e: ChangeEvent<HTMLInputElement | { name?: string; value: unknown }>) => {
    const { name, value, type } = e.target as HTMLInputElement;
    const checked = (e.target as HTMLInputElement).checked;

    if (type === 'checkbox') {
      setFormData(prev => ({ ...prev, [name as string]: checked }));
    } else if (name === 'total_monthly_income') {
      setFormData(prev => ({ ...prev, [name]: value ? parseFloat(value as string) : null }));
    } else {
      setFormData(prev => ({ ...prev, [name as string]: value || null }));
    }
  };

  const handleOccupationBlur = () => {
    if (formData.occupation && !formData.designation && designationOptions.length > 0) {
      const matched = matchDesignation(formData.occupation, designationOptions);
      if (matched) setFormData(prev => ({ ...prev, designation: matched }));
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (selectedSources.length === 0) {
      setError('Please select at least one source of income.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await onSubmit({ ...formData, income_sources: selectedSources.join(',') });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update employment details');
    } finally {
      setLoading(false);
    }
  };

  const needsEmployer   = selectedSources.some(s => EMPLOYER_REQUIRED_KEYS.includes(s));
  const needsBusiness   = selectedSources.some(s => BUSINESS_KEYS.includes(s));
  const showOtherDesc   = selectedSources.includes('OTHER');
  const showDetailFields = needsEmployer || needsBusiness;

  return (
    <Box component="form" onSubmit={handleSubmit} sx={{ width: '100%' }}>
      <Typography variant="h6" sx={{ mb: 3, fontWeight: 600 }}>
        Employment & Income Details
      </Typography>

      {error && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {error}
        </Alert>
      )}

      {/* ── Sources of Income ── */}
      <Typography variant="subtitle2" sx={{ mb: 1, color: 'text.secondary', fontWeight: 600 }}>
        Sources of Income *
      </Typography>
      <Typography variant="body2" sx={{ mb: 1.5, color: 'text.secondary' }}>
        Select all that apply
      </Typography>

      <Paper variant="outlined" sx={{ p: 1.5, mb: selectedSources.length === 0 ? 1 : 3 }}>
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

      {selectedSources.length === 0 && (
        <Alert severity="warning" sx={{ mb: 3, py: 0.5 }}>
          Please select at least one source of income.
        </Alert>
      )}

      {showOtherDesc && (
        <TextField
          fullWidth
          size="small"
          label="Please specify other source"
          name="srcfunds_other_description"
          value={formData.srcfunds_other_description || ''}
          onChange={handleChange}
          multiline
          rows={2}
          inputProps={{ maxLength: 500 }}
          sx={{ mb: 3 }}
        />
      )}

      {/* ── Conditional employer / occupation fields ── */}
      {showDetailFields && (
        <>
          <Typography variant="subtitle2" sx={{ mb: 2, color: 'text.secondary', fontWeight: 600 }}>
            Employment Details
          </Typography>

          <Stack spacing={2} sx={{ mb: 3 }}>
            {needsEmployer && (
              <>
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                  <TextField
                    fullWidth
                    size="small"
                    label="Occupation"
                    name="occupation"
                    value={formData.occupation || ''}
                    onChange={handleChange}
                    onBlur={handleOccupationBlur}
                    placeholder="Software Engineer"
                    inputProps={{ maxLength: 200 }}
                  />
                </Stack>

                <Autocomplete
                  options={designationOptions}
                  getOptionLabel={(o) => o.label}
                  value={designationOptions.find(o => o.value === formData.designation) || null}
                  onChange={(_, selected) => setFormData(prev => ({ ...prev, designation: selected?.value || '' }))}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      size="small"
                      label="Designation (select one that best matches your occupation)"
                    />
                  )}
                />
              </>
            )}

            <TextField
              fullWidth
              size="small"
              label={needsEmployer ? 'Employer Name' : 'Business / Employer Name'}
              name="employer_name"
              value={formData.employer_name || ''}
              onChange={handleChange}
              placeholder="Acme Corporation"
              inputProps={{ maxLength: 200 }}
            />
          </Stack>
        </>
      )}

      {/* ── Income Information ── */}
      <Typography variant="subtitle2" sx={{ mb: 2, color: 'text.secondary', fontWeight: 600 }}>
        Income Information
      </Typography>

      <Stack spacing={2} sx={{ mb: 3 }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            fullWidth
            size="small"
            label="Total Monthly Income (N$)"
            name="total_monthly_income"
            type="number"
            value={formData.total_monthly_income || ''}
            onChange={handleChange}
            placeholder="15000"
            inputProps={{ step: '0.01', min: '0' }}
          />

          {showDetailFields && (
            <FormControl fullWidth size="small">
              <InputLabel>Income Frequency</InputLabel>
              <Select
                name="income_frequency"
                value={formData.income_frequency || ''}
                onChange={handleChange as any}
                label="Income Frequency"
              >
                {incomeFrequencyOptions.map(opt => (
                  <MenuItem key={opt.value} value={opt.value}>{opt.label}</MenuItem>
                ))}
              </Select>
            </FormControl>
          )}
        </Stack>

        <FormControlLabel
          control={
            <Checkbox
              name="married_in_community_of_property"
              checked={formData.married_in_community_of_property}
              onChange={handleChange}
            />
          }
          label="Married in Community of Property"
        />
      </Stack>

      {/* ── Form Actions ── */}
      <Stack direction="row" spacing={2} sx={{ mt: 4, justifyContent: 'flex-end' }}>
        {onCancel && (
          <Button onClick={onCancel} variant="outlined" disabled={loading}>
            Cancel
          </Button>
        )}
        <Button type="submit" variant="contained" disabled={loading}>
          {loading ? 'Saving...' : 'Save Employment Details'}
        </Button>
      </Stack>
    </Box>
  );
};
