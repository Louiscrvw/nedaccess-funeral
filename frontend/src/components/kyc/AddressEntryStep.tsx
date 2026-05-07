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
  CircularProgress,
  Autocomplete
} from '@mui/material';
import { api } from '../../lib/api';
import { useQuery } from '@tanstack/react-query';
import { LookupsApi } from '../../lib/api';

export interface AddressData {
  unitNumber?: string;
  buildingName?: string;
  streetNumber?: string;
  streetName?: string;
  addressLine1: string;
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
  /** When true, omit the step title and intro (e.g. agent KYC detail embedded in a card that already has a heading). */
  hideIntro?: boolean;
}

interface CountryOption {
  value: string;
  label: string;
}

export default function AddressEntryStep({ data, onChange, hideIntro = false }: AddressEntryStepProps) {
  const [error, setError] = useState<string | null>(null);
  
  // Local state for immediate feedback without triggering parent re-renders
  const [localData, setLocalData] = useState<AddressData>(data);

  // Sync local state when parent data changes
  useEffect(() => {
    setLocalData(data);
  }, [data]);

  // Fetch countries using react-query
  const { data: countries = [], isLoading: loadingCountries } = useQuery({
    queryKey: ['lookups', 'country'],
    queryFn: async () => {
      const res = await LookupsApi.list('country');
      return res.data as Array<{ value: string; label: string }>;
    },
    staleTime: 10 * 60 * 1000 // 10 minutes
  });

  // Fetch regions using react-query
  const { data: regions = [], isLoading: loadingRegions } = useQuery({
    queryKey: ['lookups', 'region'],
    queryFn: async () => {
      const res = await LookupsApi.list('region');
      return res.data as Array<{ value: string; label: string }>;
    },
    staleTime: 10 * 60 * 1000 // 10 minutes
  });

  // Update local state immediately for responsive UI
  const updateLocal = (field: keyof AddressData, value: any) => {
    setLocalData(prev => ({ ...prev, [field]: value }));
  };

  // Sync to parent (only called on blur or dropdown selection)
  const syncToParent = () => {
    onChange(localData);
  };

  // For dropdowns/select - sync immediately (no typing involved)
  const updateAndSync = (field: keyof AddressData, value: any) => {
    const updated = { ...localData, [field]: value };
    setLocalData(updated);
    onChange(updated);
  };

  return (
    <Box sx={{ width: '100%', maxWidth: 600, mx: 'auto' }}>
      {!hideIntro && (
        <>
          <Typography variant="h5" sx={{ mb: 1, fontWeight: 600 }}>
            Your Address
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
            Please provide your current residential address
          </Typography>
        </>
      )}

      {error && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {error}
        </Alert>
      )}

      <Stack spacing={3}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            fullWidth
            label="Unit Number"
            value={localData.unitNumber || ''}
            onChange={(e) => updateLocal('unitNumber', e.target.value)}
            onBlur={syncToParent}
            size="small"
            placeholder="Apt 5"
          />

          <TextField
            fullWidth
            label="Building Name"
            value={localData.buildingName || ''}
            onChange={(e) => updateLocal('buildingName', e.target.value)}
            onBlur={syncToParent}
            size="small"
            placeholder="Tower A"
          />
        </Stack>

        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            fullWidth
            label="Street Number"
            value={localData.streetNumber || ''}
            onChange={(e) => updateLocal('streetNumber', e.target.value)}
            onBlur={syncToParent}
            size="small"
            placeholder="123"
          />

          <TextField
            fullWidth
            label="Street Name"
            value={localData.streetName || ''}
            onChange={(e) => updateLocal('streetName', e.target.value)}
            onBlur={syncToParent}
            size="small"
            placeholder="Main Street"
          />
        </Stack>

        <TextField
          fullWidth
          required
          label="Address Line 1"
          value={localData.addressLine1}
          onChange={(e) => updateLocal('addressLine1', e.target.value)}
          onBlur={syncToParent}
          size="small"
          placeholder="123 Main Street"
        />

        <TextField
          fullWidth
          label="Address Line 2"
          value={localData.addressLine2 || ''}
          onChange={(e) => updateLocal('addressLine2', e.target.value)}
          onBlur={syncToParent}
          size="small"
          placeholder="Apartment, suite, unit, etc."
        />

        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            fullWidth
            label="Suburb"
            value={localData.suburb || ''}
            onChange={(e) => updateLocal('suburb', e.target.value)}
            onBlur={syncToParent}
            size="small"
          />

          <TextField
            fullWidth
            required
            label="City"
            value={localData.city}
            onChange={(e) => updateLocal('city', e.target.value)}
            onBlur={syncToParent}
            size="small"
          />
        </Stack>

        <Autocomplete
          options={regions}
          getOptionLabel={(option) => option.label}
          value={regions.find(r => {
            const regionUpper = localData.region?.toUpperCase();
            return r.value === regionUpper || r.label?.toUpperCase() === regionUpper;
          }) || null}
          onChange={(_, newValue) => updateAndSync('region', newValue ? newValue.label : '')}
          isOptionEqualToValue={(option, value) => option.value === value.value}
          loading={loadingRegions}
          renderInput={(params) => (
            <TextField
              {...params}
              label="Region / State / Province"
              required
              size="small"
              InputProps={{
                ...params.InputProps,
                endAdornment: (
                  <>
                    {loadingRegions ? <CircularProgress color="inherit" size={20} /> : null}
                    {params.InputProps.endAdornment}
                  </>
                ),
              }}
            />
          )}
        />

        <FormControl fullWidth size="small" required>
          <InputLabel>Country</InputLabel>
          <Select
            value={localData.country}
            onChange={(e) => updateAndSync('country', e.target.value)}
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
          value={localData.postalCode || ''}
          onChange={(e) => updateLocal('postalCode', e.target.value)}
          onBlur={syncToParent}
          size="small"
        />
      </Stack>
    </Box>
  );
}

