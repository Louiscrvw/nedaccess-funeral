import { useState, useEffect } from 'react';
import {
  Box,
  TextField,
  Typography,
  Stack,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Autocomplete
} from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { LookupsApi } from '../../lib/api';

interface PostalAddressData {
  postalType?: 'PO_BOX' | 'PRIVATE_BAG';
  postalIdentifier?: string; // The number/identifier for the PO Box or Private Bag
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
  // Local state for immediate feedback without triggering parent re-renders
  const [localData, setLocalData] = useState<PostalAddressData>(data);

  // Sync local state when parent data changes
  useEffect(() => {
    setLocalData(data);
  }, [data]);

  // Fetch countries from backend
  const { data: countries = [] } = useQuery({
    queryKey: ['lookups', 'country'],
    queryFn: async () => {
      const res = await LookupsApi.list('country');
      return res.data as Array<{ value: string; label: string }>;
    },
    staleTime: 10 * 60 * 1000
  });

  // Fetch regions from backend
  const { data: regions = [] } = useQuery({
    queryKey: ['lookups', 'region'],
    queryFn: async () => {
      const res = await LookupsApi.list('region');
      return res.data as Array<{ value: string; label: string }>;
    },
    staleTime: 10 * 60 * 1000
  });

  // Update local state immediately for responsive UI
  const updateLocal = (field: keyof PostalAddressData, value: any) => {
    setLocalData(prev => {
      const updated = { ...prev, [field]: value };
      
      // Auto-generate addressLine1 when postalType or postalIdentifier changes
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

  // Sync to parent (only called on blur or dropdown selection)
  const syncToParent = () => {
    onChange(localData);
  };

  // For dropdowns/select - sync immediately (no typing involved)
  const updateAndSync = (field: keyof PostalAddressData, value: any) => {
    setLocalData(prev => {
      const updated = { ...prev, [field]: value };
      
      // Auto-generate addressLine1 when postalType changes
      if (field === 'postalType') {
        const type = value;
        const identifier = prev.postalIdentifier;
        
        if (type && identifier) {
          const prefix = type === 'PO_BOX' ? 'PO Box' : 'Private Bag';
          updated.addressLine1 = `${prefix} ${identifier}`;
        } else {
          updated.addressLine1 = '';
        }
      }
      
      // Sync immediately for dropdowns
      onChange(updated);
      return updated;
    });
  };

  return (
    <Box sx={{ width: '100%' }}>
      <Stack spacing={3}>
        <Typography variant="body2" color="text.secondary">
          Provide your postal address for correspondence
        </Typography>

        {/* Postal Type */}
        <FormControl fullWidth required>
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

        {/* Postal Identifier (PO Box number or Private Bag number) */}
        {localData.postalType && (
          <TextField
            fullWidth
            required
            label={localData.postalType === 'PO_BOX' ? 'PO Box Number' : 'Private Bag Number'}
            value={localData.postalIdentifier || ''}
            onChange={(e) => updateLocal('postalIdentifier', e.target.value)}
            onBlur={syncToParent}
            placeholder={localData.postalType === 'PO_BOX' ? 'e.g., 12345' : 'e.g., X123'}
            helperText={localData.addressLine1 ? `Will be saved as: ${localData.addressLine1}` : ''}
          />
        )}

        {/* Address Line 2 - Optional additional info */}
        <TextField
          fullWidth
          label="Additional Address Information (Optional)"
          value={localData.addressLine2 || ''}
          onChange={(e) => updateLocal('addressLine2', e.target.value)}
          onBlur={syncToParent}
          placeholder="e.g., Street name, Building name"
        />

        {/* City */}
        <TextField
          fullWidth
          required
          label="City"
          value={localData.city}
          onChange={(e) => updateLocal('city', e.target.value)}
          onBlur={syncToParent}
          placeholder="e.g., Windhoek"
        />

        {/* Region */}
        <Autocomplete
          options={regions}
          getOptionLabel={(option) => option.label}
          value={regions.find((r) => r.value === localData.region) || null}
          onChange={(_, newValue) => {
            updateAndSync('region', newValue?.value || '');
          }}
          renderInput={(params) => (
            <TextField
              {...params}
              label="Region"
              required
              placeholder="Select region"
            />
          )}
          isOptionEqualToValue={(option, value) => option.value === value.value}
        />

        {/* Country */}
        <FormControl fullWidth required>
          <InputLabel>Country</InputLabel>
          <Select
            value={localData.country}
            onChange={(e) => updateAndSync('country', e.target.value)}
            label="Country"
          >
            {countries.map((country) => (
              <MenuItem key={country.value} value={country.value}>
                {country.label}
              </MenuItem>
            ))}
          </Select>
        </FormControl>

        {/* Postal Code */}
        <TextField
          fullWidth
          label="Postal Code (Optional)"
          value={localData.postalCode || ''}
          onChange={(e) => updateLocal('postalCode', e.target.value)}
          onBlur={syncToParent}
          placeholder="e.g., 9000"
        />
      </Stack>
    </Box>
  );
}

