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
  Alert,
  CircularProgress
} from '@mui/material';
import { api } from '../../lib/api';

interface AddressData {
  address: string;
  addressLine2?: string;
  suburb?: string;
  city: string;
  region: string;
  country: string;
  postalCode?: string;
}

interface AddressEntryStepProps {
  data: AddressData;
  onChange: (data: AddressData) => void;
}

interface CountryOption {
  value: string;
  label: string;
}

export default function AddressEntryStep({ data, onChange }: AddressEntryStepProps) {
  const [countries, setCountries] = useState<CountryOption[]>([]);
  const [loadingCountries, setLoadingCountries] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchCountries = async () => {
      try {
        setLoadingCountries(true);
        const response = await api.get('/lookups/country');
        setCountries(response.data || []);
      } catch (err) {
        console.error('Failed to load countries:', err);
        setError('Failed to load country list. Please refresh the page.');
      } finally {
        setLoadingCountries(false);
      }
    };

    fetchCountries();
  }, []);

  const handleChange = (field: keyof AddressData, value: any) => {
    onChange({
      ...data,
      [field]: value
    });
  };

  return (
    <Box sx={{ width: '100%', maxWidth: 600, mx: 'auto' }}>
      <Typography variant="h5" sx={{ mb: 1, fontWeight: 600 }}>
        Your Address
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
        Please provide your current residential address
      </Typography>

      {error && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {error}
        </Alert>
      )}

      <Stack spacing={3}>
        <TextField
          fullWidth
          required
          label="Street Address"
          value={data.address}
          onChange={(e) => handleChange('address', e.target.value)}
          size="small"
          placeholder="123 Main Street"
        />

        <TextField
          fullWidth
          label="Address Line 2"
          value={data.addressLine2 || ''}
          onChange={(e) => handleChange('addressLine2', e.target.value)}
          size="small"
          placeholder="Apartment, suite, unit, etc."
        />

        <TextField
          fullWidth
          label="Suburb"
          value={data.suburb || ''}
          onChange={(e) => handleChange('suburb', e.target.value)}
          size="small"
        />

        <TextField
          fullWidth
          required
          label="City"
          value={data.city}
          onChange={(e) => handleChange('city', e.target.value)}
          size="small"
        />

        <TextField
          fullWidth
          required
          label="Region / State / Province"
          value={data.region}
          onChange={(e) => handleChange('region', e.target.value)}
          size="small"
        />

        <FormControl fullWidth size="small" required>
          <InputLabel>Country</InputLabel>
          <Select
            value={data.country}
            onChange={(e) => handleChange('country', e.target.value)}
            label="Country"
            disabled={loadingCountries}
          >
            {loadingCountries ? (
              <MenuItem disabled>
                <CircularProgress size={20} />
              </MenuItem>
            ) : (
              countries.map((country) => (
                <MenuItem key={country.value} value={country.value}>
                  {country.label}
                </MenuItem>
              ))
            )}
          </Select>
        </FormControl>

        <TextField
          fullWidth
          label="Postal Code"
          value={data.postalCode || ''}
          onChange={(e) => handleChange('postalCode', e.target.value)}
          size="small"
        />
      </Stack>
    </Box>
  );
}

