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
} from '@mui/material';
import type { Identity, IdentityFormData } from '../../types/profile';

interface IdentityFormProps {
  identity: Identity | null;
  onSubmit: (data: IdentityFormData) => Promise<void>;
  onCancel?: () => void;
}

export const IdentityForm: FC<IdentityFormProps> = ({ identity, onSubmit, onCancel }) => {
  const [formData, setFormData] = useState<Partial<IdentityFormData>>({
    title: identity?.title || '',
    first_name: identity?.first_name || '',
    middle_name: identity?.middle_name || '',
    last_name: identity?.last_name || '',
    date_of_birth: identity?.date_of_birth || '',
    sex: identity?.sex || 'M',
    marital_status: identity?.marital_status || '',
    nationality: identity?.nationality || 'Namibian',
    place_of_birth: identity?.place_of_birth || '',
    country_of_birth: identity?.country_of_birth || 'Namibia',
    residence_status: identity?.residence_status || 'CITIZEN',
    id_type: identity?.id_type || 'NATIONAL_ID',
    id_number: identity?.id_number || '',
    passport_issue_date: identity?.passport_issue_date || '',
    passport_expiry_date: identity?.passport_expiry_date || '',
    passport_issue_place: identity?.passport_issue_place || '',
    passport_issue_country: identity?.passport_issue_country || '',
  });
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  const handleChange = (e: ChangeEvent<HTMLInputElement | { name?: string; value: unknown }>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name as string]: value || null }));
  };
  
  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    
    try {
      // Validate required fields
      if (!formData.first_name || !formData.last_name || !formData.date_of_birth || !formData.id_number) {
        throw new Error('Please fill in all required fields');
      }
      
      await onSubmit(formData as IdentityFormData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update identity');
    } finally {
      setLoading(false);
    }
  };
  
  const isPassport = formData.id_type === 'PASSPORT';
  
  return (
    <Box component="form" onSubmit={handleSubmit} sx={{ width: '100%' }}>
      <Typography variant="h6" sx={{ mb: 3, fontWeight: 600 }}>
        Personal Identity Information
      </Typography>
      
      {error && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {error}
        </Alert>
      )}
      
      {/* Basic Information */}
      <Typography variant="subtitle2" sx={{ mb: 2, color: 'text.secondary', fontWeight: 600 }}>
        Basic Information
      </Typography>
      
      <Stack spacing={2} sx={{ mb: 3 }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <FormControl fullWidth size="small" sx={{ flex: { xs: 1, sm: '0 0 25%' } }}>
            <InputLabel>Title</InputLabel>
            <Select
              name="title"
              value={formData.title || ''}
              onChange={handleChange as any}
              label="Title"
            >
              <MenuItem value="">Select title</MenuItem>
              <MenuItem value="Mr">Mr</MenuItem>
              <MenuItem value="Mrs">Mrs</MenuItem>
              <MenuItem value="Ms">Ms</MenuItem>
              <MenuItem value="Miss">Miss</MenuItem>
              <MenuItem value="Dr">Dr</MenuItem>
              <MenuItem value="Prof">Prof</MenuItem>
            </Select>
          </FormControl>
          
          <TextField
            fullWidth
            size="small"
            label="First Name"
            name="first_name"
            value={formData.first_name || ''}
            onChange={handleChange}
            required
            inputProps={{ maxLength: 160 }}
            sx={{ flex: 1 }}
          />
          
          <TextField
            fullWidth
            size="small"
            label="Middle Name"
            name="middle_name"
            value={formData.middle_name || ''}
            onChange={handleChange}
            inputProps={{ maxLength: 160 }}
            sx={{ flex: 1 }}
          />
          
          <TextField
            fullWidth
            size="small"
            label="Last Name"
            name="last_name"
            value={formData.last_name || ''}
            onChange={handleChange}
            required
            inputProps={{ maxLength: 160 }}
            sx={{ flex: 1 }}
          />
        </Stack>
        
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            fullWidth
            size="small"
            label="Date of Birth"
            name="date_of_birth"
            type="date"
            value={formData.date_of_birth || ''}
            onChange={handleChange}
            required
            InputLabelProps={{ shrink: true }}
            sx={{ flex: 1 }}
          />
          
          <FormControl fullWidth size="small" required sx={{ flex: 1 }}>
            <InputLabel>Sex</InputLabel>
            <Select
              name="sex"
              value={formData.sex || 'M'}
              onChange={handleChange as any}
              label="Sex"
            >
              <MenuItem value="M">Male</MenuItem>
              <MenuItem value="F">Female</MenuItem>
              <MenuItem value="Other">Other</MenuItem>
            </Select>
          </FormControl>
        </Stack>
        
        <FormControl fullWidth size="small">
          <InputLabel>Marital Status</InputLabel>
          <Select
            name="marital_status"
            value={formData.marital_status || ''}
            onChange={handleChange as any}
            label="Marital Status"
          >
            <MenuItem value="">Select marital status</MenuItem>
            <MenuItem value="SINGLE">Single</MenuItem>
            <MenuItem value="MARRIED">Married</MenuItem>
            <MenuItem value="DIVORCED">Divorced</MenuItem>
            <MenuItem value="WIDOWED">Widowed</MenuItem>
            <MenuItem value="SEPARATED">Separated</MenuItem>
          </Select>
        </FormControl>
      </Stack>
      
      {/* Nationality & Residence */}
      <Typography variant="subtitle2" sx={{ mb: 2, color: 'text.secondary', fontWeight: 600 }}>
        Nationality & Residence
      </Typography>
      
      <Stack spacing={2} sx={{ mb: 3 }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            fullWidth
            size="small"
            label="Nationality"
            name="nationality"
            value={formData.nationality || ''}
            onChange={handleChange}
            inputProps={{ maxLength: 100 }}
            sx={{ flex: 1 }}
          />
          
          <FormControl fullWidth size="small" sx={{ flex: 1 }}>
            <InputLabel>Residence Status</InputLabel>
            <Select
              name="residence_status"
              value={formData.residence_status || ''}
              onChange={handleChange as any}
              label="Residence Status"
            >
              <MenuItem value="">Select status</MenuItem>
              <MenuItem value="CITIZEN">Citizen</MenuItem>
              <MenuItem value="PERMANENT_RESIDENT">Permanent Resident</MenuItem>
              <MenuItem value="TEMPORARY_RESIDENT">Temporary Resident</MenuItem>
              <MenuItem value="WORK_PERMIT">Work Permit Holder</MenuItem>
            </Select>
          </FormControl>
        </Stack>
        
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            fullWidth
            size="small"
            label="Place of Birth"
            name="place_of_birth"
            value={formData.place_of_birth || ''}
            onChange={handleChange}
            inputProps={{ maxLength: 200 }}
            sx={{ flex: 1 }}
          />
          
          <TextField
            fullWidth
            size="small"
            label="Country of Birth"
            name="country_of_birth"
            value={formData.country_of_birth || ''}
            onChange={handleChange}
            inputProps={{ maxLength: 100 }}
            sx={{ flex: 1 }}
          />
        </Stack>
      </Stack>
      
      {/* Identification Document */}
      <Typography variant="subtitle2" sx={{ mb: 2, color: 'text.secondary', fontWeight: 600 }}>
        Identification Document
      </Typography>
      
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 3 }}>
        <FormControl fullWidth size="small" required sx={{ flex: 1 }}>
          <InputLabel>ID Type</InputLabel>
          <Select
            name="id_type"
            value={formData.id_type || ''}
            onChange={handleChange as any}
            label="ID Type"
          >
            <MenuItem value="NATIONAL_ID">National ID</MenuItem>
            <MenuItem value="PASSPORT">Passport</MenuItem>
            <MenuItem value="DRIVERS_LICENSE">Driver's License</MenuItem>
          </Select>
        </FormControl>
        
        <TextField
          fullWidth
          size="small"
          label={isPassport ? 'Passport Number' : 'ID Number'}
          name="id_number"
          value={formData.id_number || ''}
          onChange={handleChange}
          required
          inputProps={{ maxLength: 64 }}
          sx={{ flex: 1 }}
        />
      </Stack>
      
      {/* Passport-specific fields */}
      {isPassport && (
        <Box sx={{ mb: 3 }}>
          <Typography variant="subtitle2" sx={{ mb: 2, color: 'text.secondary', fontWeight: 600 }}>
            Passport Details
          </Typography>
          
          <Stack spacing={2}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                fullWidth
                size="small"
                label="Issue Date"
                name="passport_issue_date"
                type="date"
                value={formData.passport_issue_date || ''}
                onChange={handleChange}
                InputLabelProps={{ shrink: true }}
                sx={{ flex: 1 }}
              />
              
              <TextField
                fullWidth
                size="small"
                label="Expiry Date"
                name="passport_expiry_date"
                type="date"
                value={formData.passport_expiry_date || ''}
                onChange={handleChange}
                InputLabelProps={{ shrink: true }}
                sx={{ flex: 1 }}
              />
            </Stack>
            
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                fullWidth
                size="small"
                label="Place of Issue"
                name="passport_issue_place"
                value={formData.passport_issue_place || ''}
                onChange={handleChange}
                inputProps={{ maxLength: 200 }}
                sx={{ flex: 1 }}
              />
              
              <TextField
                fullWidth
                size="small"
                label="Country of Issue"
                name="passport_issue_country"
                value={formData.passport_issue_country || ''}
                onChange={handleChange}
                inputProps={{ maxLength: 100 }}
                sx={{ flex: 1 }}
              />
            </Stack>
          </Stack>
        </Box>
      )}
      
      {/* Form Actions */}
      <Stack direction="row" spacing={2} sx={{ mt: 4, justifyContent: 'flex-end' }}>
        {onCancel && (
          <Button onClick={onCancel} variant="outlined" disabled={loading}>
            Cancel
          </Button>
        )}
        <Button type="submit" variant="contained" disabled={loading}>
          {loading ? 'Saving...' : 'Save Identity Information'}
        </Button>
      </Stack>
    </Box>
  );
};


