import { useState, type FC, type ReactNode, type ChangeEvent, type FormEvent, type MouseEvent, type KeyboardEvent, type ChangeEventHandler } from 'react';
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
  FormGroup,
} from '@mui/material';
import type { EmploymentDetail, EmploymentFormData } from '../../types/profile';

interface EmploymentFormProps {
  employment: EmploymentDetail | null;
  onSubmit: (data: EmploymentFormData) => Promise<void>;
  onCancel?: () => void;
}

export const EmploymentForm: FC<EmploymentFormProps> = ({ employment, onSubmit, onCancel }) => {
  const [formData, setFormData] = useState<EmploymentFormData>({
    employment_status: employment?.employment_status || 'EMPLOYED',
    occupation: employment?.occupation || '',
    employer_name: employment?.employer_name || '',
    income_frequency: employment?.income_frequency || 'MONTHLY',
    total_monthly_income: employment?.total_monthly_income || null,
    married_in_community_of_property: employment?.married_in_community_of_property ?? false,
    srcfunds_salary: employment?.srcfunds_salary ?? true,
    srcfunds_business: employment?.srcfunds_business ?? false,
    srcfunds_investment: employment?.srcfunds_investment ?? false,
    srcfunds_pension: employment?.srcfunds_pension ?? false,
    srcfunds_other: employment?.srcfunds_other ?? false,
    srcfunds_other_description: employment?.srcfunds_other_description || '',
  });
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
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
  
  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    
    try {
      await onSubmit(formData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update employment details');
    } finally {
      setLoading(false);
    }
  };
  
  const showEmploymentDetails = formData.employment_status === 'EMPLOYED' || 
                                 formData.employment_status === 'SELF_EMPLOYED';
  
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
      
      {/* Employment Status */}
      <Typography variant="subtitle2" sx={{ mb: 2, color: 'text.secondary', fontWeight: 600 }}>
        Employment Status
      </Typography>
      
      <Stack spacing={2} sx={{ mb: 3 }}>
        <FormControl fullWidth size="small" required>
          <InputLabel>Employment Status</InputLabel>
          <Select
            name="employment_status"
            value={formData.employment_status || ''}
            onChange={handleChange as any}
            label="Employment Status"
          >
            <MenuItem value="EMPLOYED">Employed</MenuItem>
            <MenuItem value="SELF_EMPLOYED">Self-Employed</MenuItem>
            <MenuItem value="UNEMPLOYED">Unemployed</MenuItem>
            <MenuItem value="RETIRED">Retired</MenuItem>
            <MenuItem value="STUDENT">Student</MenuItem>
          </Select>
        </FormControl>
        
        {showEmploymentDetails && (
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              fullWidth
              size="small"
              label="Occupation"
              name="occupation"
              value={formData.occupation || ''}
              onChange={handleChange}
              placeholder="Software Engineer"
              inputProps={{ maxLength: 200 }}
              sx={{ flex: 1 }}
            />
            
            <TextField
              fullWidth
              size="small"
              label="Employer Name"
              name="employer_name"
              value={formData.employer_name || ''}
              onChange={handleChange}
              placeholder="Acme Corporation"
              inputProps={{ maxLength: 200 }}
              sx={{ flex: 1 }}
            />
          </Stack>
        )}
      </Stack>
      
      {/* Income Information */}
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
            inputProps={{ step: "0.01", min: "0" }}
            sx={{ flex: 1 }}
          />
          
          <FormControl fullWidth size="small" sx={{ flex: 1 }}>
            <InputLabel>Income Frequency</InputLabel>
            <Select
              name="income_frequency"
              value={formData.income_frequency || ''}
              onChange={handleChange as any}
              label="Income Frequency"
            >
              <MenuItem value="MONTHLY">Monthly</MenuItem>
              <MenuItem value="WEEKLY">Weekly</MenuItem>
              <MenuItem value="ANNUALLY">Annually</MenuItem>
            </Select>
          </FormControl>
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
      
      {/* Source of Funds */}
      <Typography variant="subtitle2" sx={{ mb: 2, color: 'text.secondary', fontWeight: 600 }}>
        Source of Funds
      </Typography>
      
      <Typography variant="body2" sx={{ mb: 2, color: 'text.secondary' }}>
        Select all that apply
      </Typography>
      
      <FormGroup sx={{ mb: 3 }}>
        <FormControlLabel
          control={
            <Checkbox
              name="srcfunds_salary"
              checked={formData.srcfunds_salary}
              onChange={handleChange}
            />
          }
          label="Salary/Wages"
        />
        
        <FormControlLabel
          control={
            <Checkbox
              name="srcfunds_business"
              checked={formData.srcfunds_business}
              onChange={handleChange}
            />
          }
          label="Business Income"
        />
        
        <FormControlLabel
          control={
            <Checkbox
              name="srcfunds_investment"
              checked={formData.srcfunds_investment}
              onChange={handleChange}
            />
          }
          label="Investments"
        />
        
        <FormControlLabel
          control={
            <Checkbox
              name="srcfunds_pension"
              checked={formData.srcfunds_pension}
              onChange={handleChange}
            />
          }
          label="Pension/Retirement"
        />
        
        <FormControlLabel
          control={
            <Checkbox
              name="srcfunds_other"
              checked={formData.srcfunds_other}
              onChange={handleChange}
            />
          }
          label="Other"
        />
      </FormGroup>
      
      {formData.srcfunds_other && (
        <TextField
          fullWidth
          size="small"
          label="Please specify other source"
          name="srcfunds_other_description"
          value={formData.srcfunds_other_description || ''}
          onChange={handleChange}
          multiline
          rows={3}
          inputProps={{ maxLength: 500 }}
          sx={{ mb: 3 }}
        />
      )}
      
      {/* Form Actions */}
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


