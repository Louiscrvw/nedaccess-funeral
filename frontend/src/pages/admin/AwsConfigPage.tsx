import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AdminApi, type AwsConfig } from '../../lib/api';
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
  Refresh as RefreshIcon,
  Settings as SettingsIcon,
  Visibility as VisibilityIcon,
  VisibilityOff as VisibilityOffIcon,
} from '@mui/icons-material';
import { formatDateTimeDMY } from '../../lib/date';

export function AwsConfigPage() {
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [editOpen, setEditOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<{ open: boolean; key: string | null }>({ open: false, key: null });
  const [editingConfig, setEditingConfig] = useState<AwsConfig | null>(null);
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

  const configsQuery = useQuery({
    queryKey: ['awsConfig', categoryFilter],
    queryFn: async () => {
      const { data } = await AdminApi.listAwsConfig(categoryFilter || undefined);
      return data.configs || [];
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ key, value }: { key: string; value: any }) => AdminApi.updateAwsConfig(key, value),
    onSuccess: () => {
      setSuccess('Configuration updated successfully');
      setError(null);
      setEditOpen(false);
      setEditingConfig(null);
      queryClient.invalidateQueries({ queryKey: ['awsConfig'] });
    },
    onError: (error: any) => {
      setError(error.response?.data?.message || 'Failed to update configuration');
      setSuccess(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (key: string) => AdminApi.deleteAwsConfig(key),
    onSuccess: () => {
      setSuccess('Configuration deleted successfully');
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['awsConfig'] });
    },
    onError: (error: any) => {
      setError(error.response?.data?.message || 'Failed to delete configuration');
      setSuccess(null);
    },
  });

  const refreshMutation = useMutation({
    mutationFn: () => AdminApi.refreshAwsConfig(),
    onSuccess: () => {
      setSuccess('Configuration cache refreshed successfully');
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['awsConfig'] });
    },
    onError: (error: any) => {
      setError(error.response?.data?.message || 'Failed to refresh configuration cache');
      setSuccess(null);
    },
  });

  const handleEdit = (config: AwsConfig) => {
    setEditingConfig(config);
    setFormData({
      key: config.key,
      value: config.valueType === 'json' ? JSON.stringify(config.value, null, 2) : config.value,
      valueType: config.valueType,
    });
    setEditOpen(true);
  };

  const handleSubmit = () => {
    if (!formData.key) {
      setError('Please provide a config key');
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

  const handleRefresh = () => {
    refreshMutation.mutate();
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

  const configs: AwsConfig[] = configsQuery.data || [];

  return (
    <AdminLayout>
      <Box>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
          <Typography variant="h5" sx={{ fontWeight: 600 }}>
            AWS Configuration Management
          </Typography>
          <Button
            variant="contained"
            startIcon={<RefreshIcon />}
            onClick={handleRefresh}
            disabled={refreshMutation.isPending}
            sx={{ background: (t) => t.palette.gradients.primary }}
          >
            {refreshMutation.isPending ? 'Refreshing...' : 'Refresh Cache'}
          </Button>
        </Stack>

        <Stack direction="row" spacing={2} sx={{ mb: 2 }}>
          <FormControl sx={{ minWidth: 200 }}>
            <InputLabel>Category</InputLabel>
            <Select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              label="Category"
            >
              <MenuItem value="">All Categories</MenuItem>
              <MenuItem value="liveness">Liveness</MenuItem>
              <MenuItem value="textract">Textract</MenuItem>
              <MenuItem value="s3">S3</MenuItem>
              <MenuItem value="rekognition">Rekognition</MenuItem>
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
                  <TableCell>Key</TableCell>
                  <TableCell>Value</TableCell>
                  <TableCell>Type</TableCell>
                  <TableCell>Category</TableCell>
                  <TableCell>Updated</TableCell>
                  <TableCell>Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {configsQuery.isLoading ? (
                  <TableRow>
                    <TableCell colSpan={6} align="center">
                      <CircularProgress />
                    </TableCell>
                  </TableRow>
                ) : configs.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} align="center">
                      <Typography variant="body2" color="text.secondary">
                        No AWS configuration found
                      </Typography>
                    </TableCell>
                  </TableRow>
                ) : (
                  configs.map((config: AwsConfig) => (
                    <TableRow key={config.key}>
                      <TableCell>
                        <Stack direction="row" alignItems="center" spacing={1}>
                          <SettingsIcon color="primary" fontSize="small" />
                          <Typography variant="body2" fontFamily="monospace" sx={{ fontWeight: 500 }}>
                            {config.key}
                          </Typography>
                          {config.isSensitive && (
                            <Chip label="Sensitive" color="warning" size="small" />
                          )}
                        </Stack>
                      </TableCell>
                      <TableCell>
                        <Stack direction="row" alignItems="center" spacing={1}>
                          {config.isSensitive && !showSensitiveValues.has(config.key) ? (
                            <>
                              <Typography variant="body2" fontFamily="monospace">
                                ********
                              </Typography>
                              <IconButton
                                size="small"
                                onClick={() => toggleSensitiveVisibility(config.key)}
                              >
                                <VisibilityIcon fontSize="small" />
                              </IconButton>
                            </>
                          ) : (
                            <>
                              <Typography
                                variant="body2"
                                fontFamily="monospace"
                                sx={{ maxWidth: 300, overflow: 'hidden', textOverflow: 'ellipsis' }}
                              >
                                {config.valueType === 'json'
                                  ? JSON.stringify(config.value)
                                  : String(config.value || '-')}
                              </Typography>
                              {config.isSensitive && (
                                <IconButton
                                  size="small"
                                  onClick={() => toggleSensitiveVisibility(config.key)}
                                >
                                  <VisibilityOffIcon fontSize="small" />
                                </IconButton>
                              )}
                            </>
                          )}
                        </Stack>
                      </TableCell>
                      <TableCell>
                        <Chip label={config.valueType} size="small" variant="outlined" />
                      </TableCell>
                      <TableCell>
                        {config.category ? (
                          <Chip label={config.category} size="small" color="primary" variant="outlined" />
                        ) : (
                          <Typography variant="body2" color="text.secondary">
                            -
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" color="text.secondary">
                          {formatDateTimeDMY(config.updatedAt)}
                        </Typography>
                        {config.updatedBy && (
                          <Typography variant="caption" color="text.secondary" display="block">
                            by {config.updatedBy}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell>
                        <Stack direction="row" spacing={1}>
                          <Tooltip title="Edit">
                            <IconButton
                              size="small"
                              onClick={() => handleEdit(config)}
                              color="primary"
                            >
                              <EditIcon />
                            </IconButton>
                          </Tooltip>
                          <Tooltip title="Delete">
                            <IconButton
                              size="small"
                              onClick={() => handleDelete(config.key)}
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
        <Dialog open={editOpen} onClose={() => { setEditOpen(false); setEditingConfig(null); }} maxWidth="md" fullWidth>
          <DialogTitle>
            <Stack direction="row" alignItems="center" spacing={1}>
              <SettingsIcon color="primary" />
              <Typography variant="h6">
                Edit Configuration: {editingConfig?.key}
              </Typography>
            </Stack>
          </DialogTitle>
          <DialogContent>
            <Stack spacing={3} sx={{ mt: 1 }}>
              <TextField
                label="Config Key"
                value={formData.key}
                fullWidth
                disabled
                helperText="Configuration key cannot be changed"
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
                  fullWidth
                  required
                  multiline
                  rows={10}
                  helperText="Enter valid JSON"
                  inputProps={{ style: { fontFamily: 'monospace' } }}
                />
              ) : (
                <TextField
                  label="Value"
                  type={formData.valueType === 'number' ? 'number' : 'text'}
                  value={formData.value}
                  onChange={(e) => setFormData({ ...formData, value: e.target.value })}
                  fullWidth
                  required
                  helperText={editingConfig?.description || ''}
                />
              )}
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => { setEditOpen(false); setEditingConfig(null); }}>
              Cancel
            </Button>
            <Button
              variant="contained"
              onClick={handleSubmit}
              disabled={updateMutation.isPending}
              sx={{ background: (t) => t.palette.gradients.primary }}
            >
              {updateMutation.isPending ? 'Saving...' : 'Save'}
            </Button>
          </DialogActions>
        </Dialog>

        {/* Delete Confirmation Dialog */}
        <Dialog
          open={deleteConfirm.open}
          onClose={() => setDeleteConfirm({ open: false, key: null })}
          maxWidth="xs"
          fullWidth
        >
          <DialogTitle>Delete Configuration?</DialogTitle>
          <DialogContent>
            <Typography variant="body2">
              Are you sure you want to delete the configuration key
              {deleteConfirm.key ? ` "${deleteConfirm.key}"` : ''}? This action cannot be undone.
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDeleteConfirm({ open: false, key: null })}>Cancel</Button>
            <Button
              color="error"
              variant="contained"
              disabled={deleteMutation.isPending || !deleteConfirm.key}
              onClick={() => {
                if (deleteConfirm.key) {
                  deleteMutation.mutate(deleteConfirm.key);
                }
                setDeleteConfirm({ open: false, key: null });
              }}
            >
              Delete
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    </AdminLayout>
  );
}

export default AwsConfigPage;

