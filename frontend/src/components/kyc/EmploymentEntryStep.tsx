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
  Alert
} from '@mui/material';

interface EmploymentData {
  employmentStatus?: string;
  occupation?: string;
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

export default function EmploymentEntryStep({ data, onChange }: EmploymentEntryStepProps) {
  const handleChange = (field: keyof EmploymentData, value: any) => {
    onChange({
      ...data,
      [field]: value
    });
  };

  const isEmployed = data.employmentStatus === 'EMPLOYED' || data.employmentStatus === 'SELF_EMPLOYED';

  return (
    <Box sx={{ width: '100%', maxWidth: 600, mx: 'auto' }}>
      <Typography variant="h5" sx={{ mb: 1, fontWeight: 600 }}>
        Employment Information
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
        This information is optional but helps us process your applications faster
      </Typography>

      <Alert severity="info" sx={{ mb: 3 }}>
        You can skip this step if you prefer. Employment details can be provided later when applying for financial products.
      </Alert>

      <Stack spacing={3}>
        <FormControl fullWidth size="small">
          <InputLabel>Employment Status</InputLabel>
          <Select
            value={data.employmentStatus || ''}
            onChange={(e) => handleChange('employmentStatus', e.target.value)}
            label="Employment Status"
          >
            <MenuItem value="">Select status</MenuItem>
            <MenuItem value="EMPLOYED">Employed</MenuItem>
            <MenuItem value="SELF_EMPLOYED">Self-Employed</MenuItem>
            <MenuItem value="UNEMPLOYED">Unemployed</MenuItem>
            <MenuItem value="RETIRED">Retired</MenuItem>
            <MenuItem value="STUDENT">Student</MenuItem>
          </Select>
        </FormControl>

        {isEmployed && (
          <>
            <TextField
              fullWidth
              label="Occupation"
              value={data.occupation || ''}
              onChange={(e) => handleChange('occupation', e.target.value)}
              size="small"
            />

            <TextField
              fullWidth
              label="Employer Name"
              value={data.employerName || ''}
              onChange={(e) => handleChange('employerName', e.target.value)}
              size="small"
            />

            <FormControl fullWidth size="small">
              <InputLabel>Income Frequency</InputLabel>
              <Select
                value={data.incomeFrequency || ''}
                onChange={(e) => handleChange('incomeFrequency', e.target.value)}
                label="Income Frequency"
              >
                <MenuItem value="">Select frequency</MenuItem>
                <MenuItem value="MONTHLY">Monthly</MenuItem>
                <MenuItem value="WEEKLY">Weekly</MenuItem>
                <MenuItem value="ANNUALLY">Annually</MenuItem>
              </Select>
            </FormControl>

            <TextField
              fullWidth
              label="Total Monthly Income"
              type="number"
              value={data.totalMonthlyIncome || ''}
              onChange={(e) => handleChange('totalMonthlyIncome', e.target.value ? Number(e.target.value) : undefined)}
              size="small"
              InputProps={{
                startAdornment: <Typography sx={{ mr: 1 }}>N$</Typography>
              }}
            />

            <FormControlLabel
              control={
                <Checkbox
                  checked={data.marriedInCommunityOfProperty || false}
                  onChange={(e) => handleChange('marriedInCommunityOfProperty', e.target.checked)}
                />
              }
              label="Married in community of property"
            />
          </>
        )}

        {/* Source of Funds */}
        <Box>
          <Typography variant="subtitle2" sx={{ mb: 1 }}>
            Source of Funds
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Select all that apply
          </Typography>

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

