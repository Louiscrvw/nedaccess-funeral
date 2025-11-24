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
import type { ContactDetail, ContactFormData } from '../../types/profile';

interface ContactFormProps {
  contact: ContactDetail | null;
  onSubmit: (data: ContactFormData) => Promise<void>;
  onCancel?: () => void;
}

export const ContactForm: FC<ContactFormProps> = ({ contact, onSubmit, onCancel }) => {
  const [formData, setFormData] = useState<ContactFormData>({
    mobile_country_code: contact?.mobile_country_code || '+264',
    mobile_number: contact?.mobile_number || '',
    email: contact?.email || '',
    allow_email: contact?.allow_email ?? true,
    allow_sms: contact?.allow_sms ?? true,
    allow_phone: contact?.allow_phone ?? false,
    allow_direct_mail: contact?.allow_direct_mail ?? false,
  });
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  const handleChange = (e: ChangeEvent<HTMLInputElement | { name?: string; value: unknown }>) => {
    const { name, value, type } = e.target as HTMLInputElement;
    const checked = (e.target as HTMLInputElement).checked;
    
    setFormData(prev => ({
      ...prev,
      [name as string]: type === 'checkbox' ? checked : value || null
    }));
  };
  
  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    
    try {
      await onSubmit(formData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update contact details');
    } finally {
      setLoading(false);
    }
  };
  
  return (
    <Box component="form" onSubmit={handleSubmit} sx={{ width: '100%' }}>
      <Typography variant="h6" sx={{ mb: 3, fontWeight: 600 }}>
        Contact Details
      </Typography>
      
      {error && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {error}
        </Alert>
      )}
      
      {/* Contact Information */}
      <Typography variant="subtitle2" sx={{ mb: 2, color: 'text.secondary', fontWeight: 600 }}>
        Contact Information
      </Typography>
      
      <Stack spacing={2} sx={{ mb: 3 }}>
        <TextField
          fullWidth
          size="small"
          label="Email Address"
          name="email"
          type="email"
          value={formData.email || ''}
          onChange={handleChange}
          inputProps={{ maxLength: 255 }}
        />
        
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <FormControl fullWidth size="small" sx={{ flex: { xs: 1, sm: '0 0 30%' } }}>
            <InputLabel>Country Code</InputLabel>
            <Select
              name="mobile_country_code"
              value={formData.mobile_country_code || '+264'}
              onChange={handleChange as any}
              label="Country Code"
            >
              <MenuItem value="+264">+264 (NA)</MenuItem>
              <MenuItem value="+27">+27 (ZA)</MenuItem>
              <MenuItem value="+267">+267 (BW)</MenuItem>
              <MenuItem value="+260">+260 (ZM)</MenuItem>
              <MenuItem value="+263">+263 (ZW)</MenuItem>
              <MenuItem value="+1">+1 (US/CA)</MenuItem>
              <MenuItem value="+44">+44 (UK)</MenuItem>
            </Select>
          </FormControl>
          
          <TextField
            fullWidth
            size="small"
            label="Mobile Number"
            name="mobile_number"
            type="tel"
            value={formData.mobile_number || ''}
            onChange={handleChange}
            placeholder="81 234 5678"
            inputProps={{ maxLength: 40 }}
            sx={{ flex: 1 }}
          />
        </Stack>
      </Stack>
      
      {/* Communication Preferences */}
      <Typography variant="subtitle2" sx={{ mb: 2, color: 'text.secondary', fontWeight: 600 }}>
        Communication Preferences
      </Typography>
      
      <Typography variant="body2" sx={{ mb: 2, color: 'text.secondary' }}>
        Select how you'd like us to contact you
      </Typography>
      
      <FormGroup sx={{ mb: 3 }}>
        <FormControlLabel
          control={
            <Checkbox
              name="allow_email"
              checked={formData.allow_email}
              onChange={handleChange}
            />
          }
          label="Email"
        />
        
        <FormControlLabel
          control={
            <Checkbox
              name="allow_sms"
              checked={formData.allow_sms}
              onChange={handleChange}
            />
          }
          label="SMS"
        />
        
        <FormControlLabel
          control={
            <Checkbox
              name="allow_phone"
              checked={formData.allow_phone}
              onChange={handleChange}
            />
          }
          label="Phone Call"
        />
        
        <FormControlLabel
          control={
            <Checkbox
              name="allow_direct_mail"
              checked={formData.allow_direct_mail}
              onChange={handleChange}
            />
          }
          label="Direct Mail"
        />
      </FormGroup>
      
      {/* Form Actions */}
      <Stack direction="row" spacing={2} sx={{ mt: 4, justifyContent: 'flex-end' }}>
        {onCancel && (
          <Button onClick={onCancel} variant="outlined" disabled={loading}>
            Cancel
          </Button>
        )}
        <Button type="submit" variant="contained" disabled={loading}>
          {loading ? 'Saving...' : 'Save Contact Details'}
        </Button>
      </Stack>
    </Box>
  );
};


