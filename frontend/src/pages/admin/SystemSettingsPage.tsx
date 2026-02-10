import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AdminApi, type SystemSetting } from '../../lib/api';
import AdminLayout from '../../components/AdminLayout';
import {
  Box,
  Typography,
  Paper,
  Stack,
  TextField,
  Button,
  Table,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
  TableContainer,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Alert,
  Chip,
  IconButton,
  Tooltip,
  CircularProgress,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Switch,
  FormControlLabel,
} from '@mui/material';
import {
  Edit as EditIcon,
  Delete as DeleteIcon,
  Settings as SettingsIcon,
  Visibility as VisibilityIcon,
  VisibilityOff as VisibilityOffIcon,
  Flag as FlagIcon,
} from '@mui/icons-material';
import { formatDateTimeDMY } from '../../lib/date';

export function SystemSettingsPage() {
  const [categoryFilter, setCategoryFilter] = useState<string>('feature_flags');
  const [editOpen, setEditOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<{ open: boolean; key: string | null }>({ open: false, key: null });
  const [editingSetting, setEditingSetting] = useState<SystemSetting | null>(null);
  const [formData, setFormData] = useState<{
    key: string;
    value: any;
    valueType: 'string' | 'number' | 'boolean' | 'json';
  }>({
    key: '',
    value: '',
    valueType: 'string',
  });
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [showSensitiveValues, setShowSensitiveValues] = useState<Set<string>>(new Set());

  const queryClient = useQueryClient();

  const settingsQuery = useQuery({
    queryKey: ['systemSettings', categoryFilter],
    queryFn: async () => {
      const { data } = await AdminApi.listSystemSettings(categoryFilter || undefined);
      return data.settings || [];
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ key, value }: { key: string; value: any }) => AdminApi.updateSystemSetting(key, value),
    onSuccess: () => {
      setSuccess('Setting updated successfully');
      setError(null);
      setEditOpen(false);
      setEditingSetting(null);
      queryClient.invalidateQueries({ queryKey: ['systemSettings'] });
      queryClient.invalidateQueries({ queryKey: ['featureFlags'] });
    },
    onError: (error: any) => {
      setError(error.response?.data?.message || 'Failed to update setting');
      setSuccess(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (key: string) => AdminApi.deleteSystemSetting(key),
    onSuccess: () => {
      setSuccess('Setting deleted successfully');
      setError(null);
      setDeleteConfirm({ open: false, key: null });
      queryClient.invalidateQueries({ queryKey: ['systemSettings'] });
    },
    onError: (error: any) => {
      setError(error.response?.data?.message || 'Failed to delete setting');
      setSuccess(null);
    },
  });

  const handleEdit = (setting: SystemSetting) => {
    setEditingSetting(setting);
    setFormData({
      key: setting.key,
      value: setting.valueType === 'json' ? JSON.stringify(setting.value, null, 2) : setting.value,
      valueType: setting.valueType,
    });
    setEditOpen(true);
  };

  const handleSubmit = () => {
    if (!formData.key) {
      setError('Please provide a setting key');
      return;
    }

    let parsedValue: any = formData.value;

    try {
      if (formData.valueType === 'number') {
        parsedValue = parseFloat(formData.value);
        if (isNaN(parsedValue)) {
          setError('Invalid number value');
          return;
        }
      } else if (formData.valueType === 'boolean') {
        parsedValue = formData.value === true || formData.value === 'true';
      } else if (formData.valueType === 'json') {
        parsedValue = JSON.parse(formData.value);
      }
    } catch (err) {
      setError('Invalid JSON format');
      return;
    }

    updateMutation.mutate({ key: formData.key, value: parsedValue });
  };

  const handleDelete = (key: string) => {
    setDeleteConfirm({ open: true, key });
  };

  const toggleSensitiveVisibility = (key: string) => {
    setShowSensitiveValues((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(key)) {
        newSet.delete(key);
      } else {
        newSet.add(key);
      }
      return newSet;
    });
  };

  const settings: SystemSetting[] = settingsQuery.data || [];

  // Get unique categories
  const categories = Array.from(new Set(settings.map(s => s.category).filter(Boolean)));

  return (
    <AdminLayout>
      <Box>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
          <Stack direction="row" spacing={2} alignItems="center">
            <FlagIcon sx={{ fontSize: 32, color: 'primary.main' }} />
            <Typography variant="h5" sx={{ fontWeight: 600 }}>
              System Settings & Feature Flags
            </Typography>
          </Stack>
        </Stack>

        <Alert severity="info" sx={{ mb: 2 }}>
          Manage application-level settings and feature flags. Changes to feature flags may take up to 5 minutes to propagate to clients.
        </Alert>

        <Stack direction="row" spacing={2} sx={{ mb: 2 }}>
          <FormControl sx={{ minWidth: 200 }}>
            <InputLabel>Category</InputLabel>
            <Select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              label="Category"
            >
              <MenuItem value="">All Categories</MenuItem>
              <MenuItem value="feature_flags">Feature Flags</MenuItem>
              <MenuItem value="kyc_settings">KYC Settings</MenuItem>
              <MenuItem value="application_settings">Application Settings</MenuItem>
              {categories.map((cat) => (
                <MenuItem key={cat} value={cat || ''}>
                  {cat}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        </Stack>

        {error && (
          <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
            {error}
          </Alert>
        )}

        {success && (
          <Alert severity="success" sx={{ mb: 2 }} onClose={() => setSuccess(null)}>
            {success}
          </Alert>
        )}

        <Paper>
          <TableContainer>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell sx={{ fontWeight: 600 }}>Key</TableCell>
                  <TableCell sx={{ fontWeight: 600 }}>Value</TableCell>
                  <TableCell sx={{ fontWeight: 600 }}>Type</TableCell>
                  <TableCell sx={{ fontWeight: 600 }}>Category</TableCell>
                  <TableCell sx={{ fontWeight: 600 }}>Description</TableCell>
                  <TableCell sx={{ fontWeight: 600 }}>Updated</TableCell>
                  <TableCell sx={{ fontWeight: 600 }}>Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {settingsQuery.isLoading ? (
                  <TableRow>
                    <TableCell colSpan={7} align="center" sx={{ py: 4 }}>
                      <CircularProgress />
                    </TableCell>
                  </TableRow>
                ) : settings.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} align="center" sx={{ py: 4 }}>
                      <Typography variant="body2" color="text.secondary">
                        No settings found
                      </Typography>
                    </TableCell>
                  </TableRow>
                ) : (
                  settings.map((setting) => (
                    <TableRow key={setting.key}>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontWeight: 500 }}>
                          {setting.key}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        {setting.isSensitive && !showSensitiveValues.has(setting.key) ? (
                          <Stack direction="row" spacing={1} alignItems="center">
                            <Typography variant="body2" color="text.secondary">
                              ••••••••
                            </Typography>
                            <IconButton
                              size="small"
                              onClick={() => toggleSensitiveVisibility(setting.key)}
                            >
                              <VisibilityIcon fontSize="small" />
                            </IconButton>
                          </Stack>
                        ) : setting.valueType === 'boolean' ? (
                          <Chip
                            label={setting.value ? 'Enabled' : 'Disabled'}
                            color={setting.value ? 'success' : 'default'}
                            size="small"
                          />
                        ) : (
                          <Stack direction="row" spacing={1} alignItems="center">
                            <Typography
                              variant="body2"
                              sx={{
                                maxWidth: 300,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {String(setting.value || '-')}
                            </Typography>
                            {setting.isSensitive && (
                              <IconButton
                                size="small"
                                onClick={() => toggleSensitiveVisibility(setting.key)}
                              >
                                <VisibilityOffIcon fontSize="small" />
                              </IconButton>
                            )}
                          </Stack>
                        )}
                      </TableCell>
                      <TableCell>
                        <Chip label={setting.valueType} size="small" variant="outlined" />
                      </TableCell>
                      <TableCell>
                        {setting.category ? (
                          <Chip label={setting.category} size="small" color="primary" variant="outlined" />
                        ) : (
                          <Typography variant="body2" color="text.secondary">
                            -
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell>
                        <Typography
                          variant="body2"
                          color="text.secondary"
                          sx={{
                            maxWidth: 250,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {setting.description || '-'}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" color="text.secondary">
                          {formatDateTimeDMY(setting.updatedAt)}
                        </Typography>
                        {setting.updatedBy && (
                          <Typography variant="caption" color="text.secondary" display="block">
                            by {setting.updatedBy}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell>
                        <Stack direction="row" spacing={1}>
                          <Tooltip title="Edit">
                            <IconButton
                              size="small"
                              onClick={() => handleEdit(setting)}
                              color="primary"
                            >
                              <EditIcon />
                            </IconButton>
                          </Tooltip>
                          <Tooltip title="Delete">
                            <IconButton
                              size="small"
                              onClick={() => handleDelete(setting.key)}
                              disabled={deleteMutation.isPending}
                              color="error"
                            >
                              <DeleteIcon />
                            </IconButton>
                          </Tooltip>
                        </Stack>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>

        {/* Edit Dialog */}
        <Dialog open={editOpen} onClose={() => { setEditOpen(false); setEditingSetting(null); }} maxWidth="md" fullWidth>
          <DialogTitle>
            <Stack direction="row" alignItems="center" spacing={1}>
              <SettingsIcon color="primary" />
              <Typography variant="h6">
                Edit Setting: {editingSetting?.key}
              </Typography>
            </Stack>
          </DialogTitle>
          <DialogContent>
            <Stack spacing={3} sx={{ mt: 1 }}>
              {editingSetting?.description && (
                <Alert severity="info">
                  {editingSetting.description}
                </Alert>
              )}

              <TextField
                label="Setting Key"
                value={formData.key}
                fullWidth
                disabled
                helperText="Setting key cannot be changed"
              />

              <FormControl fullWidth>
                <InputLabel>Value Type</InputLabel>
                <Select
                  value={formData.valueType}
                  onChange={(e) => setFormData({ ...formData, valueType: e.target.value as any })}
                  label="Value Type"
                  disabled
                >
                  <MenuItem value="string">String</MenuItem>
                  <MenuItem value="number">Number</MenuItem>
                  <MenuItem value="boolean">Boolean</MenuItem>
                  <MenuItem value="json">JSON</MenuItem>
                </Select>
              </FormControl>

              {formData.valueType === 'boolean' ? (
                <FormControlLabel
                  control={
                    <Switch
                      checked={formData.value === true || formData.value === 'true'}
                      onChange={(e) => setFormData({ ...formData, value: e.target.checked })}
                    />
                  }
                  label="Enabled"
                />
              ) : formData.valueType === 'json' ? (
                <TextField
                  label="Value (JSON)"
                  value={formData.value}
                  onChange={(e) => setFormData({ ...formData, value: e.target.value })}
                  multiline
                  rows={10}
                  fullWidth
                  helperText="Enter valid JSON"
                />
              ) : (
                <TextField
                  label="Value"
                  value={formData.value}
                  onChange={(e) => setFormData({ ...formData, value: e.target.value })}
                  fullWidth
                  type={formData.valueType === 'number' ? 'number' : 'text'}
                />
              )}
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => { setEditOpen(false); setEditingSetting(null); }}>
              Cancel
            </Button>
            <Button
              variant="contained"
              onClick={handleSubmit}
              disabled={updateMutation.isPending}
              sx={{ background: (t) => t.palette.gradients.primary }}
            >
              {updateMutation.isPending ? 'Updating...' : 'Update'}
            </Button>
          </DialogActions>
        </Dialog>

        {/* Delete Confirmation Dialog */}
        <Dialog
          open={deleteConfirm.open}
          onClose={() => setDeleteConfirm({ open: false, key: null })}
        >
          <DialogTitle>Confirm Delete</DialogTitle>
          <DialogContent>
            <Typography>
              Are you sure you want to delete the setting <strong>{deleteConfirm.key}</strong>?
              This action cannot be undone.
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDeleteConfirm({ open: false, key: null })}>
              Cancel
            </Button>
            <Button
              variant="contained"
              color="error"
              onClick={() => {
                if (deleteConfirm.key) {
                  deleteMutation.mutate(deleteConfirm.key);
                }
              }}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? 'Deleting...' : 'Delete'}
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    </AdminLayout>
  );
}

export default SystemSettingsPage;
