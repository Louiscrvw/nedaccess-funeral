import { useState, useEffect } from 'react';
import {
  Box,
  TextField,
  Stack,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Autocomplete,
  CircularProgress,
} from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { LookupsApi } from '../../lib/api';

export interface PostalAddressData {
  postalType?: 'PO_BOX' | 'PRIVATE_BAG';
  postalIdentifier?: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  region: string;
  country: string;
  postalCode?: string;
}

interface PostalAddressEntryStepProps {
  data: PostalAddressData;
  onChange: (data: PostalAddressData) => void;
}

export default function PostalAddressEntryStep({ data, onChange }: PostalAddressEntryStepProps) {
  const [localData, setLocalData] = useState<PostalAddressData>(data);

  useEffect(() => {
    setLocalData(data);
  }, [data]);

  const { data: countries = [], isLoading: loadingCountries } = useQuery({
    queryKey: ['lookups', 'country'],
    queryFn: async () => {
      const res = await LookupsApi.list('country');
      return res.data as Array<{ value: string; label: string }>;
    },
    staleTime: 10 * 60 * 1000,
  });

  const { data: regions = [], isLoading: loadingRegions } = useQuery({
    queryKey: ['lookups', 'region'],
    queryFn: async () => {
      const res = await LookupsApi.list('region');
      return res.data as Array<{ value: string; label: string }>;
    },
    staleTime: 10 * 60 * 1000,
  });

  const updateLocal = (field: keyof PostalAddressData, value: any) => {
    setLocalData(prev => {
      const updated = { ...prev, [field]: value };

      if (field === 'postalType' || field === 'postalIdentifier') {
        const type = field === 'postalType' ? value : prev.postalType;
        const identifier = field === 'postalIdentifier' ? value : prev.postalIdentifier;
        if (type && identifier) {
          const prefix = type === 'PO_BOX' ? 'PO Box' : 'Private Bag';
          updated.addressLine1 = `${prefix} ${identifier}`;
        } else {
          updated.addressLine1 = '';
        }
      }

      return updated;
    });
  };

  const syncToParent = () => {
    onChange(localData);
  };

  const updateAndSync = (field: keyof PostalAddressData, value: any) => {
    setLocalData(prev => {
      const updated = { ...prev, [field]: value };

      if (field === 'postalType') {
        const identifier = prev.postalIdentifier;
        if (value && identifier) {
          const prefix = value === 'PO_BOX' ? 'PO Box' : 'Private Bag';
          updated.addressLine1 = `${prefix} ${identifier}`;
        } else {
          updated.addressLine1 = '';
        }
      }

      onChange(updated);
      return updated;
    });
  };

  return (
    <Box sx={{ width: '100%', maxWidth: 600, mx: 'auto' }}>
      <Stack spacing={3}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <FormControl fullWidth size="small" required>
            <InputLabel>Postal Type</InputLabel>
            <Select
              value={localData.postalType || ''}
              onChange={(e) => updateAndSync('postalType', e.target.value)}
              label="Postal Type"
            >
              <MenuItem value="PO_BOX">PO Box</MenuItem>
              <MenuItem value="PRIVATE_BAG">Private Bag</MenuItem>
            </Select>
          </FormControl>

          {localData.postalType && (
            <TextField
              fullWidth
              required
              size="small"
              label={localData.postalType === 'PO_BOX' ? 'PO Box Number' : 'Private Bag Number'}
              value={localData.postalIdentifier || ''}
              onChange={(e) => {
                const raw = e.target.value;
                const filtered = localData.postalType === 'PO_BOX'
                  ? raw.replace(/[^0-9]/g, '')
                  : raw.replace(/[^a-zA-Z0-9]/g, '');
                updateLocal('postalIdentifier', filtered);
              }}
              onBlur={syncToParent}
              placeholder={localData.postalType === 'PO_BOX' ? 'e.g., 12345' : 'e.g., X123'}
              helperText={localData.postalType === 'PO_BOX' ? 'Numbers only' : 'Letters and numbers only'}
              inputProps={{
                pattern: localData.postalType === 'PO_BOX' ? '[0-9]*' : '[a-zA-Z0-9]*',
                inputMode: localData.postalType === 'PO_BOX' ? 'numeric' : 'text',
              }}
            />
          )}
        </Stack>

        <TextField
          fullWidth
          size="small"
          label="Additional Address Information (Optional)"
          value={localData.addressLine2 || ''}
          onChange={(e) => updateLocal('addressLine2', e.target.value)}
          onBlur={syncToParent}
          placeholder="e.g., Street name, Building name"
        />

        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            fullWidth
            required
            size="small"
            label="City"
            value={localData.city}
            onChange={(e) => updateLocal('city', e.target.value)}
            onBlur={syncToParent}
            placeholder="e.g., Windhoek"
          />

          <TextField
            fullWidth
            size="small"
            label="Postal Code"
            value={localData.postalCode || ''}
            onChange={(e) => updateLocal('postalCode', e.target.value)}
            onBlur={syncToParent}
            placeholder="e.g., 9000"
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
      </Stack>
    </Box>
  );
}
