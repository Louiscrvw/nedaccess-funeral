import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Box,
  Typography,
  Paper,
  TextField,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  FormHelperText,
  Button,
  CircularProgress,
  Alert,
  Stack,
  Divider,
  Chip,
  Switch,
  FormControlLabel,
} from '@mui/material';
import SaveIcon from '@mui/icons-material/Save';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import WarningIcon from '@mui/icons-material/Warning';
import { AgentProfileApi, LookupsApi, type AgentProfileFieldDefinition } from '../lib/api';
import { useNotificationHelpers } from '../contexts/NotificationContext';
import logger from '../lib/logger';

export function AgentProfilePage() {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useNotificationHelpers();
  
  const [formValues, setFormValues] = useState<Record<string, string | null>>({});
  const [hasChanges, setHasChanges] = useState(false);

  // Fetch profile data
  const { data: profileData, isLoading, error, isError } = useQuery({
    queryKey: ['agent-profile'],
    queryFn: async () => {
      const res = await AgentProfileApi.getProfile();
      return res.data;
    },
  });

  // Initialize form values when data loads
  useEffect(() => {
    if (profileData?.values) {
      setFormValues(profileData.values);
      setHasChanges(false);
    }
  }, [profileData?.values]);

  // Update profile mutation
  const updateMutation = useMutation({
    mutationFn: async (values: Record<string, string | null>) => {
      const res = await AgentProfileApi.updateProfile(values);
      return res.data;
    },
    onSuccess: () => {
      showSuccess('Success', 'Profile updated successfully');
      setHasChanges(false);
      queryClient.invalidateQueries({ queryKey: ['agent-profile'] });
    },
    onError: (err: any) => {
      logger.error('AGENT_PROFILE', 'Failed to update profile', { error: err });
      const message = err.response?.data?.message || err.response?.data?.error || 'Failed to update profile';
      showError('Error', message);
    },
  });

  const handleFieldChange = (fieldKey: string, value: string | null) => {
    setFormValues(prev => ({
      ...prev,
      [fieldKey]: value,
    }));
    setHasChanges(true);
  };

  const handleSubmit = () => {
    updateMutation.mutate(formValues);
  };

  // Calculate profile completion
  const calculateCompletion = () => {
    if (!profileData?.definitions) return { total: 0, filled: 0, percentage: 0, missingRequired: [] as string[] };
    
    const total = profileData.definitions.length;
    const filled = profileData.definitions.filter(d => {
      const val = formValues[d.field_key];
      return val !== null && val !== '' && val !== undefined;
    }).length;
    const missingRequired = profileData.definitions
      .filter(d => d.required && (!formValues[d.field_key] || formValues[d.field_key] === ''))
      .map(d => d.field_label);
    
    return {
      total,
      filled,
      percentage: total > 0 ? Math.round((filled / total) * 100) : 0,
      missingRequired,
    };
  };

  const completion = calculateCompletion();

  if (isLoading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '400px' }}>
        <CircularProgress />
      </Box>
    );
  }

  if (isError) {
    return (
      <Box sx={{ p: 3 }}>
        <Alert severity="error">
          {(error as any)?.response?.data?.message || 'Failed to load profile'}
        </Alert>
      </Box>
    );
  }

  return (
    <Box sx={{ p: { xs: 2, sm: 3 }, maxWidth: 800, mx: 'auto' }}>
      <Paper elevation={0} sx={{ p: 3, mb: 3, border: '1px solid', borderColor: 'divider' }}>
        <Typography variant="h5" gutterBottom fontWeight={600}>
          Agent Profile
        </Typography>
        <Typography variant="body2" color="text.secondary" gutterBottom>
          Manage your profile information. This data will be used to prefill application forms.
        </Typography>
        
        {/* Completion Status */}
        <Box sx={{ mt: 2, display: 'flex', alignItems: 'center', gap: 2 }}>
          <Chip
            icon={completion.percentage === 100 ? <CheckCircleIcon /> : <WarningIcon />}
            label={`${completion.percentage}% Complete (${completion.filled}/${completion.total} fields)`}
            color={completion.percentage === 100 ? 'success' : completion.percentage >= 50 ? 'warning' : 'error'}
            variant="outlined"
          />
          {completion.missingRequired.length > 0 && (
            <Typography variant="caption" color="error">
              Missing required: {completion.missingRequired.join(', ')}
            </Typography>
          )}
        </Box>
      </Paper>

      <Paper elevation={0} sx={{ p: 3, border: '1px solid', borderColor: 'divider' }}>
        <Stack spacing={3}>
          {profileData?.definitions
            ?.sort((a, b) => a.display_order - b.display_order)
            .map((field) => (
              <ProfileField
                key={field.field_key}
                definition={field}
                value={formValues[field.field_key] ?? null}
                onChange={(value) => handleFieldChange(field.field_key, value)}
              />
            ))}
        </Stack>

        <Divider sx={{ my: 3 }} />

        <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 2 }}>
          <Button
            variant="contained"
            startIcon={updateMutation.isPending ? <CircularProgress size={20} /> : <SaveIcon />}
            onClick={handleSubmit}
            disabled={updateMutation.isPending || !hasChanges}
          >
            {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
          </Button>
        </Box>

        {hasChanges && (
          <Alert severity="info" sx={{ mt: 2 }}>
            You have unsaved changes.
          </Alert>
        )}
      </Paper>
    </Box>
  );
}

// Individual field component
interface ProfileFieldProps {
  definition: AgentProfileFieldDefinition;
  value: string | null;
  onChange: (value: string | null) => void;
}

function ProfileField({ definition, value, onChange }: ProfileFieldProps) {
  // Fetch lookup options if this is a dropdown with options_category
  const { data: lookupOptions } = useQuery({
    queryKey: ['lookups', definition.options_category],
    queryFn: async () => {
      if (!definition.options_category) return [];
      const res = await LookupsApi.list(definition.options_category);
      return res.data;
    },
    enabled: definition.field_type === 'dropdown' && !!definition.options_category,
  });

  const renderField = () => {
    switch (definition.field_type) {
      case 'dropdown':
        return (
          <FormControl fullWidth required={definition.required}>
            <InputLabel>{definition.field_label}</InputLabel>
            <Select
              value={value || ''}
              label={definition.field_label}
              onChange={(e) => onChange(e.target.value || null)}
            >
              <MenuItem value="">
                <em>Select...</em>
              </MenuItem>
              {lookupOptions?.map((opt: any) => (
                <MenuItem key={opt.value} value={opt.value}>
                  {opt.label}
                </MenuItem>
              ))}
            </Select>
            {definition.helper_text && (
              <FormHelperText>{definition.helper_text}</FormHelperText>
            )}
          </FormControl>
        );
      
      case 'boolean':
        return (
          <FormControlLabel
            control={
              <Switch
                checked={value === 'true' || value === '1'}
                onChange={(e) => onChange(e.target.checked ? 'true' : 'false')}
              />
            }
            label={
              <Box>
                <Typography>{definition.field_label}</Typography>
                {definition.helper_text && (
                  <Typography variant="caption" color="text.secondary">
                    {definition.helper_text}
                  </Typography>
                )}
              </Box>
            }
          />
        );
      
      case 'date':
        return (
          <TextField
            fullWidth
            type="date"
            label={definition.field_label}
            value={value || ''}
            onChange={(e) => onChange(e.target.value || null)}
            required={definition.required}
            helperText={definition.helper_text}
            slotProps={{ inputLabel: { shrink: true } }}
          />
        );
      
      case 'numeric':
        return (
          <TextField
            fullWidth
            type="number"
            label={definition.field_label}
            value={value || ''}
            onChange={(e) => onChange(e.target.value || null)}
            required={definition.required}
            helperText={definition.helper_text}
          />
        );
      
      case 'text':
      default:
        return (
          <TextField
            fullWidth
            label={definition.field_label}
            value={value || ''}
            onChange={(e) => onChange(e.target.value || null)}
            required={definition.required}
            helperText={definition.helper_text}
          />
        );
    }
  };

  return (
    <Box>
      {renderField()}
      {definition.required && !value && (
        <Typography variant="caption" color="error" sx={{ mt: 0.5, display: 'block' }}>
          * This field is required
        </Typography>
      )}
    </Box>
  );
}

export default AgentProfilePage;

