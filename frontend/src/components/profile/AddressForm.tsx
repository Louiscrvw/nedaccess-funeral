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
} from '@mui/material';
import type { Address, AddressFormData } from '../../types/profile';

interface AddressFormProps {
  address?: Address | null;
  onSubmit: (data: AddressFormData) => Promise<void>;
  onCancel?: () => void;
}

export const AddressForm: FC<AddressFormProps> = ({ address, onSubmit, onCancel }) => {
  const [formData, setFormData] = useState<AddressFormData>({
    address_type: address?.address_type || 'RESIDENTIAL',
    unit_number: address?.unit_number || '',
    building_name: address?.building_name || '',
    street_number: address?.street_number || '',
    street_name: address?.street_name || '',
    address_line1: address?.address_line1 || '',
    address_line2: address?.address_line2 || '',
    suburb: address?.suburb || '',
    city: address?.city || '',
    region: address?.region || '',
    postal_code: address?.postal_code || '',
    country: address?.country || 'Namibia',
    is_primary: address?.is_primary ?? true,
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
      // Validate required fields
      if (!formData.city || !formData.region) {
        throw new Error('City and Region are required');
      }
      
      await onSubmit(formData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update address');
    } finally {
      setLoading(false);
    }
  };
  
  return (
    <Box component="form" onSubmit={handleSubmit} sx={{ width: '100%' }}>
      <Typography variant="h6" sx={{ mb: 3, fontWeight: 600 }}>
        Address Information
      </Typography>
      
      {error && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {error}
        </Alert>
      )}
      
      <Stack spacing={2} sx={{ mb: 3 }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ xs: 'stretch', sm: 'center' }}>
          <FormControl fullWidth size="small" required sx={{ flex: 1 }}>
            <InputLabel>Address Type</InputLabel>
            <Select
              name="address_type"
              value={formData.address_type}
              onChange={handleChange as any}
              label="Address Type"
            >
              <MenuItem value="RESIDENTIAL">Residential</MenuItem>
              <MenuItem value="POSTAL">Postal</MenuItem>
            </Select>
          </FormControl>
          
          <FormControlLabel
            control={
              <Checkbox
                name="is_primary"
                checked={formData.is_primary}
                onChange={handleChange}
              />
            }
            label="Set as primary address"
            sx={{ flex: { xs: 1, sm: '0 0 auto' } }}
          />
        </Stack>
        
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            fullWidth
            size="small"
            label="Unit Number"
            name="unit_number"
            value={formData.unit_number || ''}
            onChange={handleChange}
            placeholder="Apt 4B"
            inputProps={{ maxLength: 50 }}
            sx={{ flex: 1 }}
          />
          
          <TextField
            fullWidth
            size="small"
            label="Building Name"
            name="building_name"
            value={formData.building_name || ''}
            onChange={handleChange}
            placeholder="Maerua Mall"
            inputProps={{ maxLength: 200 }}
            sx={{ flex: 1 }}
          />
        </Stack>
        
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            fullWidth
            size="small"
            label="Street Number"
            name="street_number"
            value={formData.street_number || ''}
            onChange={handleChange}
            placeholder="123"
            inputProps={{ maxLength: 50 }}
            sx={{ flex: { xs: 1, sm: '0 0 30%' } }}
          />
          
          <TextField
            fullWidth
            size="small"
            label="Street Name"
            name="street_name"
            value={formData.street_name || ''}
            onChange={handleChange}
            placeholder="Independence Avenue"
            inputProps={{ maxLength: 200 }}
            sx={{ flex: 1 }}
          />
        </Stack>
        
        <TextField
          fullWidth
          size="small"
          label="Address Line 1"
          name="address_line1"
          value={formData.address_line1 || ''}
          onChange={handleChange}
          inputProps={{ maxLength: 500 }}
        />
        
        <TextField
          fullWidth
          size="small"
          label="Address Line 2"
          name="address_line2"
          value={formData.address_line2 || ''}
          onChange={handleChange}
          inputProps={{ maxLength: 500 }}
        />
        
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            fullWidth
            size="small"
            label="Suburb"
            name="suburb"
            value={formData.suburb || ''}
            onChange={handleChange}
            placeholder="Ludwigsdorf"
            inputProps={{ maxLength: 200 }}
            sx={{ flex: 1 }}
          />
          
          <TextField
            fullWidth
            size="small"
            label="City"
            name="city"
            value={formData.city || ''}
            onChange={handleChange}
            placeholder="Windhoek"
            required
            inputProps={{ maxLength: 200 }}
            sx={{ flex: 1 }}
          />
        </Stack>
        
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            fullWidth
            size="small"
            label="Region"
            name="region"
            value={formData.region || ''}
            onChange={handleChange}
            placeholder="Khomas"
            required
            inputProps={{ maxLength: 200 }}
            sx={{ flex: 1 }}
          />
          
          <TextField
            fullWidth
            size="small"
            label="Postal Code"
            name="postal_code"
            value={formData.postal_code || ''}
            onChange={handleChange}
            placeholder="9000"
            inputProps={{ maxLength: 20 }}
            sx={{ flex: 1 }}
          />
        </Stack>
        
        <TextField
          fullWidth
          size="small"
          label="Country"
          name="country"
          value={formData.country || ''}
          onChange={handleChange}
          required
          inputProps={{ maxLength: 100 }}
        />
      </Stack>
      
      {/* Form Actions */}
      <Stack direction="row" spacing={2} sx={{ mt: 4, justifyContent: 'flex-end' }}>
        {onCancel && (
          <Button onClick={onCancel} variant="outlined" disabled={loading}>
            Cancel
          </Button>
        )}
        <Button type="submit" variant="contained" disabled={loading}>
          {loading ? 'Saving...' : 'Save Address'}
        </Button>
      </Stack>
    </Box>
  );
};


