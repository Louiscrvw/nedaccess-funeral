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
  Autocomplete
} from '@mui/material';
import { LookupsApi } from '../../lib/api';

interface LookupOption {
  value: string;
  label: string;
}

interface EmploymentData {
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
  const [employmentStatusOptions, setEmploymentStatusOptions] = useState<LookupOption[]>([]);
  const [incomeFrequencyOptions, setIncomeFrequencyOptions] = useState<LookupOption[]>([]);

  useEffect(() => {
    LookupsApi.list('designation').then(res => setDesignationOptions(res.data)).catch(() => {});
    LookupsApi.list('employment_status').then(res => setEmploymentStatusOptions(res.data)).catch(() => {});
    LookupsApi.list('income_frequency').then(res => setIncomeFrequencyOptions(res.data)).catch(() => {});
  }, []);

  const handleOccupationBlur = () => {
    if (data.occupation && !data.designation && designationOptions.length > 0) {
      const matched = matchDesignation(data.occupation, designationOptions);
      if (matched) onChange({ ...data, designation: matched });
    }
  };

  const handleChange = (field: keyof EmploymentData, value: any) => {
    onChange({
      ...data,
      [field]: value
    });
  };

  const isEmployed = data.employmentStatus === 'EMPLOYED' || data.employmentStatus === 'SELF_EMPLOYED';

  const anySourceOfFunds = data.srcfundsSalary || data.srcfundsBusiness || data.srcfundsInvestment || data.srcfundsPension || data.srcfundsOther;

  return (
    <Box sx={{ width: '100%', maxWidth: 600, mx: 'auto' }}>
      <Stack spacing={3}>
        <FormControl fullWidth size="small" required>
          <InputLabel>Employment Status *</InputLabel>
          <Select
            value={data.employmentStatus || ''}
            onChange={(e) => handleChange('employmentStatus', e.target.value)}
            label="Employment Status *"
          >
            {employmentStatusOptions.map(opt => (
              <MenuItem key={opt.value} value={opt.value}>{opt.label}</MenuItem>
            ))}
          </Select>
        </FormControl>

        {isEmployed && (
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
                <TextField {...params} required label="Designation" helperText="Select the one that best matches your occupation" size="small" />
              )}
            />

            <TextField
              fullWidth
              required
              label="Employer Name"
              value={data.employerName || ''}
              onChange={(e) => handleChange('employerName', e.target.value)}
              size="small"
            />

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

            <TextField
              fullWidth
              required
              label="Total Monthly Income"
              type="number"
              value={data.totalMonthlyIncome || ''}
              onChange={(e) => handleChange('totalMonthlyIncome', e.target.value ? Number(e.target.value) : undefined)}
              size="small"
              InputProps={{
                startAdornment: <Typography sx={{ mr: 1 }}>N$</Typography>
              }}
            />
          </>
        )}

        {/* Source of Funds */}
        <Box>
          <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
            Source of Funds *
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            Select all that apply (at least one required)
          </Typography>
          {!anySourceOfFunds && data.employmentStatus && (
            <Alert severity="warning" sx={{ mb: 1, py: 0.5 }}>
              Please select at least one source of funds.
            </Alert>
          )}

          <Stack spacing={1}>
            <FormControlLabel
              control={
                <Checkbox
                  checked={data.srcfundsSalary || false}
                  onChange={(e) => handleChange('srcfundsSalary', e.target.checked)}
                />
              }
              label="Salary / Employment Income"
            />
            <FormControlLabel
              control={
                <Checkbox
                  checked={data.srcfundsBusiness || false}
                  onChange={(e) => handleChange('srcfundsBusiness', e.target.checked)}
                />
              }
              label="Business Income"
            />
            <FormControlLabel
              control={
                <Checkbox
                  checked={data.srcfundsInvestment || false}
                  onChange={(e) => handleChange('srcfundsInvestment', e.target.checked)}
                />
              }
              label="Investment Income"
            />
            <FormControlLabel
              control={
                <Checkbox
                  checked={data.srcfundsPension || false}
                  onChange={(e) => handleChange('srcfundsPension', e.target.checked)}
                />
              }
              label="Pension / Retirement"
            />
            <FormControlLabel
              control={
                <Checkbox
                  checked={data.srcfundsOther || false}
                  onChange={(e) => handleChange('srcfundsOther', e.target.checked)}
                />
              }
              label="Other"
            />

            {data.srcfundsOther && (
              <TextField
                fullWidth
                required
                label="Please describe other source"
                value={data.srcfundsOtherDescription || ''}
                onChange={(e) => handleChange('srcfundsOtherDescription', e.target.value)}
                size="small"
                sx={{ ml: 4, mt: 1 }}
              />
            )}
          </Stack>
        </Box>
      </Stack>
    </Box>
  );
}

