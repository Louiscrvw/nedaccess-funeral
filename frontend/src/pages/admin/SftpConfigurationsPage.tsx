import { Fragment, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AdminApi,
  type SftpConfiguration,
  type SftpConfigurationFormData,
  type SftpTestUploadStep,
} from '../../lib/api';
import AdminLayout from '../../components/AdminLayout';
import {
  Box,
  Typography,
  Paper,
  Stack,
  Tab,
  Tabs,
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
  Add as AddIcon,
  Edit as EditIcon,
  Delete as DeleteIcon,
  CheckCircle as CheckCircleIcon,
  CloudQueue as CloudQueueIcon,
  Security as SecurityIcon,
  CloudUpload as CloudUploadIcon,
  Cancel as CancelIcon,
  Schedule as ScheduleIcon,
} from '@mui/icons-material';
import { formatDateTimeDMY } from '../../lib/date';
import SftpSchedulesTab from './SftpSchedulesTab';
import SftpRunLogsTab from './SftpRunLogsTab';
import { History as HistoryIcon } from '@mui/icons-material';

export function SftpConfigurationsPage() {
  const [tabValue, setTabValue] = useState<0 | 1 | 2>(0);
  const [createOpen, setCreateOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<{ open: boolean; id: string | null; name: string | null }>({
    open: false,
    id: null,
    name: null,
  });
  const [testResult, setTestResult] = useState<{
    configId: string;
    kind: 'connection' | 'upload';
    success: boolean;
    message: string;
    steps?: SftpTestUploadStep[];
  } | null>(null);
  const [formData, setFormData] = useState<SftpConfigurationFormData>({
    name: '',
    productKey: null,
    host: '',
    port: 22,
    username: '',
    password: '',
    privateKey: '',
    rootPath: '/',
    enabled: true,
    usePasswordAuth: true,
    retryIntervalMinutes: 10,
    maxRetryAttempts: 6,
    failureNotificationEmail: '',
    successNotificationEmail: '',
  });
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const queryClient = useQueryClient();

  const configurationsQuery = useQuery({
    queryKey: ['sftpConfigurations'],
    queryFn: async () => {
      const { data } = await AdminApi.listSftpConfigurations();
      return data.items || [];
    },
  });

  const productsQuery = useQuery({
    queryKey: ['adminProducts'],
    queryFn: async () => {
      const { data } = await AdminApi.listProducts();
      return (data.products || []) as Array<{ key_slug: string; name: string; is_active: boolean }>;
    },
  });

  const productOptions = (productsQuery.data ?? []).filter((p) => p.is_active);
  const productNameByKey = new Map<string, string>(
    (productsQuery.data ?? []).map((p) => [p.key_slug, p.name])
  );

  // Map known backend error codes to friendly text so admins immediately see
  // when a save failed because of an infra/env problem, not bad input.
  const formatMutationError = (error: any, fallback: string): string => {
    const code = error?.response?.data?.error;
    if (code === 'sftp_encryption_not_configured') {
      return 'SFTP credential storage is not configured on the server. Ask the platform team to set SECRETS_ENC_KEY in the backend environment, then redeploy.';
    }
    return error?.response?.data?.message || fallback;
  };

  const createMutation = useMutation({
    mutationFn: (data: SftpConfigurationFormData) => AdminApi.createSftpConfiguration(data),
    onSuccess: () => {
      setSuccess('SFTP configuration created successfully');
      setError(null);
      setCreateOpen(false);
      resetForm();
      queryClient.invalidateQueries({ queryKey: ['sftpConfigurations'] });
    },
    onError: (error: any) => {
      setError(formatMutationError(error, 'Failed to create SFTP configuration'));
      setSuccess(null);
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: SftpConfigurationFormData }) =>
      AdminApi.updateSftpConfiguration(id, data),
    onSuccess: () => {
      setSuccess('SFTP configuration updated successfully');
      setError(null);
      setEditOpen(false);
      resetForm();
      queryClient.invalidateQueries({ queryKey: ['sftpConfigurations'] });
    },
    onError: (error: any) => {
      setError(formatMutationError(error, 'Failed to update SFTP configuration'));
      setSuccess(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => AdminApi.deleteSftpConfiguration(id),
    onSuccess: () => {
      setSuccess('SFTP configuration deleted successfully');
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['sftpConfigurations'] });
    },
    onError: (error: any) => {
      setError(error.response?.data?.message || 'Failed to delete SFTP configuration');
      setSuccess(null);
    },
  });

  const testMutation = useMutation({
    mutationFn: (id: string) => AdminApi.testSftpConnection(id),
    onSuccess: (response, configId) => {
      setTestResult({
        configId,
        kind: 'connection',
        success: response.data.success,
        message: response.data.message || 'Connection successful',
      });
    },
    onError: (error: any, configId) => {
      setTestResult({
        configId,
        kind: 'connection',
        success: false,
        message: error.response?.data?.error || error.response?.data?.message || 'Connection test failed',
      });
    },
  });

  const testUploadMutation = useMutation({
    mutationFn: (id: string) => AdminApi.testSftpUpload(id),
    onSuccess: (response, configId) => {
      setTestResult({
        configId,
        kind: 'upload',
        success: response.data.success,
        message: response.data.message || 'Upload test completed',
        steps: response.data.steps,
      });
    },
    onError: (error: any, configId) => {
      setTestResult({
        configId,
        kind: 'upload',
        success: false,
        message: error.response?.data?.error || error.response?.data?.message || 'Upload test failed',
        steps: error.response?.data?.steps,
      });
    },
  });

  const resetForm = () => {
    setFormData({
      name: '',
      productKey: null,
      host: '',
      port: 22,
      username: '',
      password: '',
      privateKey: '',
      rootPath: '/',
      enabled: true,
      usePasswordAuth: true,
      retryIntervalMinutes: 10,
      maxRetryAttempts: 6,
      failureNotificationEmail: '',
      successNotificationEmail: '',
    });
  };

  const handleCreate = () => {
    setError(null);
    setSuccess(null);
    resetForm();
    setCreateOpen(true);
  };

  const handleEdit = (config: SftpConfiguration) => {
    setFormData({
      id: config.id,
      name: config.name,
      productKey: config.productKey,
      host: config.host,
      port: config.port,
      username: config.username,
      password: '',
      privateKey: '',
      rootPath: config.rootPath,
      enabled: config.enabled,
      usePasswordAuth: config.usePasswordAuth,
      retryIntervalMinutes: config.retryIntervalMinutes,
      maxRetryAttempts: config.maxRetryAttempts,
      failureNotificationEmail: config.failureNotificationEmail || '',
      successNotificationEmail: config.successNotificationEmail || '',
    });
    setEditOpen(true);
  };

  const handleSubmit = () => {
    if (!formData.name || !formData.host || !formData.username) {
      setError('Please fill in all required fields');
      return;
    }

    if (formData.usePasswordAuth && !formData.password && !formData.id) {
      setError('Password is required for password authentication');
      return;
    }

    if (!formData.usePasswordAuth && !formData.privateKey && !formData.id) {
      setError('Private key is required for key-based authentication');
      return;
    }

    const submitData: SftpConfigurationFormData = {
      ...formData,
      productKey: formData.productKey || null,
      failureNotificationEmail: formData.failureNotificationEmail || null,
      successNotificationEmail: formData.successNotificationEmail || null,
    };

    // Don't send empty password/privateKey for updates
    if (formData.id) {
      if (!submitData.password) delete submitData.password;
      if (!submitData.privateKey) delete submitData.privateKey;
    }

    if (formData.id) {
      updateMutation.mutate({ id: formData.id, data: submitData });
    } else {
      createMutation.mutate(submitData);
    }
  };

  const handleTest = (configId: string) => {
    setTestResult(null);
    testMutation.mutate(configId);
  };

  const handleTestUpload = (configId: string) => {
    setTestResult(null);
    testUploadMutation.mutate(configId);
  };

  const handleDelete = (id: string, name: string) => {
    setDeleteConfirm({ open: true, id, name });
  };

  const configurations: SftpConfiguration[] = configurationsQuery.data || [];

  return (
    <AdminLayout>
      <Box>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
          <Typography variant="h5" sx={{ fontWeight: 600 }}>
            SFTP
          </Typography>
          {tabValue === 0 && (
            <Button
              variant="contained"
              startIcon={<AddIcon />}
              onClick={handleCreate}
              sx={{ background: (t) => t.palette.gradients.primary }}
            >
              Add Configuration
            </Button>
          )}
        </Stack>

        <Paper sx={{ mb: 2 }}>
          <Tabs
            value={tabValue}
            onChange={(_e, v) => setTabValue(v as 0 | 1 | 2)}
            indicatorColor="primary"
            textColor="primary"
          >
            <Tab icon={<CloudQueueIcon />} iconPosition="start" label="Configurations" />
            <Tab icon={<ScheduleIcon />} iconPosition="start" label="Schedules" />
            <Tab icon={<HistoryIcon />} iconPosition="start" label="Run Logs" />
          </Tabs>
        </Paper>

        {tabValue === 0 && error && (
          <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
            {error}
          </Alert>
        )}

        {tabValue === 0 && success && (
          <Alert severity="success" sx={{ mb: 2 }} onClose={() => setSuccess(null)}>
            {success}
          </Alert>
        )}

        {tabValue === 1 && (
          <SftpSchedulesTab
            productOptions={productOptions}
            productNameByKey={productNameByKey}
            configurations={configurations}
          />
        )}

        {tabValue === 2 && <SftpRunLogsTab />}

        {tabValue === 0 && (
        <Paper>
          <TableContainer>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>Name</TableCell>
                  <TableCell>Product</TableCell>
                  <TableCell>Host</TableCell>
                  <TableCell>Username</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>Created</TableCell>
                  <TableCell>Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {configurationsQuery.isLoading ? (
                  <TableRow>
                    <TableCell colSpan={7} align="center">
                      <CircularProgress />
                    </TableCell>
                  </TableRow>
                ) : configurations.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} align="center">
                      <Typography variant="body2" color="text.secondary">
                        No SFTP configurations found
                      </Typography>
                    </TableCell>
                  </TableRow>
                ) : (
                  configurations.map((config: SftpConfiguration) => (
                    <Fragment key={config.id}>
                    <TableRow>
                      <TableCell>
                        <Stack direction="row" alignItems="center" spacing={1}>
                          <CloudQueueIcon color="primary" />
                          <Typography variant="body2" sx={{ fontWeight: 500 }}>
                            {config.name}
                          </Typography>
                        </Stack>
                      </TableCell>
                      <TableCell>
                        {config.productKey ? (
                          <Typography variant="body2">
                            {productNameByKey.get(config.productKey) || config.productKey}
                          </Typography>
                        ) : (
                          <Typography variant="body2" color="text.secondary">
                            All Products
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" fontFamily="monospace">
                          {config.host}:{config.port}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2">{config.username}</Typography>
                      </TableCell>
                      <TableCell>
                        <Chip
                          icon={config.enabled ? <CheckCircleIcon /> : undefined}
                          label={config.enabled ? 'Enabled' : 'Disabled'}
                          color={config.enabled ? 'success' : 'secondary' }
                          size="small"
                        />
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" color="text.secondary">
                          {formatDateTimeDMY(config.createdAt)}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Stack direction="row" spacing={1}>
                          <Tooltip title="Test Connection (handshake only)">
                            <IconButton
                              size="small"
                              onClick={() => handleTest(config.id)}
                              disabled={testMutation.isPending || testUploadMutation.isPending}
                              color="info"
                            >
                              <SecurityIcon />
                            </IconButton>
                          </Tooltip>
                          <Tooltip title="Test Upload (write/verify/delete probe file)">
                            <IconButton
                              size="small"
                              onClick={() => handleTestUpload(config.id)}
                              disabled={testMutation.isPending || testUploadMutation.isPending}
                              color="info"
                            >
                              <CloudUploadIcon />
                            </IconButton>
                          </Tooltip>
                          <Tooltip title="Edit">
                            <IconButton size="small" onClick={() => handleEdit(config)} color="primary">
                              <EditIcon />
                            </IconButton>
                          </Tooltip>
                          <Tooltip title="Delete">
                            <IconButton
                              size="small"
                              onClick={() => handleDelete(config.id, config.name)}
                              disabled={deleteMutation.isPending}
                              color="error"
                            >
                              <DeleteIcon />
                            </IconButton>
                          </Tooltip>
                        </Stack>
                      </TableCell>
                    </TableRow>
                    {testResult && testResult.configId === config.id && (
                      <TableRow>
                        <TableCell colSpan={7} sx={{ py: 1, borderBottom: 0 }}>
                          <Alert
                            severity={testResult.success ? 'success' : 'error'}
                            sx={{ width: '100%' }}
                            onClose={() => setTestResult(null)}
                          >
                            <Typography variant="body2" sx={{ fontWeight: 600, mb: testResult.steps?.length ? 1 : 0 }}>
                              {testResult.kind === 'upload' ? 'Upload test' : 'Connection test'}
                              {testResult.success ? ' succeeded' : ' failed'}: {testResult.message}
                            </Typography>
                            {testResult.steps && testResult.steps.length > 0 && (
                              <Box
                                sx={{
                                  display: 'grid',
                                  gridTemplateColumns: 'auto auto auto 1fr',
                                  columnGap: 2,
                                  rowGap: 0.5,
                                  alignItems: 'center',
                                  mt: 0.5,
                                }}
                              >
                                {testResult.steps.map((s, idx) => (
                                  <Fragment key={`${s.step}-${idx}`}>
                                    {s.ok ? (
                                      <CheckCircleIcon fontSize="small" color="success" />
                                    ) : (
                                      <CancelIcon fontSize="small" color="error" />
                                    )}
                                    <Typography variant="body2" sx={{ fontWeight: 500 }}>
                                      {s.step}
                                    </Typography>
                                    <Typography variant="body2" sx={{ color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
                                      {s.ms} ms
                                    </Typography>
                                    <Typography
                                      variant="body2"
                                      sx={{
                                        color: 'text.secondary',
                                        fontFamily: 'monospace',
                                        fontSize: '0.8rem',
                                        wordBreak: 'break-all',
                                      }}
                                    >
                                      {s.detail || ''}
                                    </Typography>
                                  </Fragment>
                                ))}
                              </Box>
                            )}
                          </Alert>
                        </TableCell>
                      </TableRow>
                    )}
                    </Fragment>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>
        )}

        {/* Create/Edit Dialog */}
        <Dialog
          open={createOpen || editOpen}
          onClose={() => {
            setCreateOpen(false);
            setEditOpen(false);
            resetForm();
          }}
          maxWidth="md"
          fullWidth
        >
          <DialogTitle>
            <Stack direction="row" alignItems="center" spacing={1}>
              <CloudQueueIcon color="primary" />
              <Typography variant="h6">{createOpen ? 'Add SFTP Configuration' : 'Edit SFTP Configuration'}</Typography>
            </Stack>
          </DialogTitle>
          <DialogContent>
            <Stack spacing={3} sx={{ mt: 1 }}>
              <TextField
                label="Configuration Name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                fullWidth
                required
                helperText="A unique name to identify this configuration"
              />

              <FormControl fullWidth>
                <InputLabel>Product (Optional)</InputLabel>
                <Select
                  value={formData.productKey || ''}
                  onChange={(e) => setFormData({ ...formData, productKey: e.target.value || null })}
                  label="Product (Optional)"
                  disabled={productsQuery.isLoading}
                >
                  <MenuItem value="">All Products</MenuItem>
                  {productOptions.map((p) => (
                    <MenuItem key={p.key_slug} value={p.key_slug}>
                      {p.name}
                    </MenuItem>
                  ))}
                  {/* Preserve legacy/inactive selections so editing an old config still shows its value */}
                  {formData.productKey &&
                    !productOptions.some((p) => p.key_slug === formData.productKey) && (
                      <MenuItem value={formData.productKey}>
                        {productNameByKey.get(formData.productKey) || formData.productKey}
                      </MenuItem>
                    )}
                </Select>
              </FormControl>

              <TextField
                label="Host"
                value={formData.host}
                onChange={(e) => setFormData({ ...formData, host: e.target.value })}
                fullWidth
                required
                helperText="SFTP server hostname or IP address"
              />

              <TextField
                label="Port"
                type="number"
                value={formData.port}
                onChange={(e) => setFormData({ ...formData, port: parseInt(e.target.value) || 22 })}
                fullWidth
                required
              />

              <TextField
                label="Username"
                value={formData.username}
                onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                fullWidth
                required
              />

              <FormControlLabel
                control={
                  <Switch
                    checked={formData.usePasswordAuth}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        usePasswordAuth: e.target.checked,
                        password: e.target.checked ? formData.password : '',
                        privateKey: e.target.checked ? '' : formData.privateKey,
                      })
                    }
                  />
                }
                label="Use Password Authentication"
              />

              {formData.usePasswordAuth ? (
                <TextField
                  label="Password"
                  type="password"
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  fullWidth
                  required={!formData.id}
                  helperText={formData.id ? 'Leave blank to keep current password' : 'Required for password authentication'}
                />
              ) : (
                <TextField
                  label="Private Key"
                  value={formData.privateKey}
                  onChange={(e) => setFormData({ ...formData, privateKey: e.target.value })}
                  fullWidth
                  required={!formData.id}
                  multiline
                  rows={10}
                  helperText={
                    formData.id
                      ? 'Leave blank to keep current private key'
                      : 'Paste SSH private key (including BEGIN/END markers)'
                  }
                  inputProps={{ style: { fontFamily: 'monospace', fontSize: '0.85rem' } }}
                />
              )}

              <TextField
                label="Root Path"
                value={formData.rootPath}
                onChange={(e) => setFormData({ ...formData, rootPath: e.target.value })}
                fullWidth
                required
                helperText="Remote directory path for uploads (default: /)"
              />

              <TextField
                label="Retry Interval (minutes)"
                type="number"
                value={formData.retryIntervalMinutes}
                onChange={(e) => setFormData({ ...formData, retryIntervalMinutes: parseInt(e.target.value) || 10 })}
                fullWidth
                required
                helperText="Time to wait between retry attempts"
              />

              <TextField
                label="Max Retry Attempts"
                type="number"
                value={formData.maxRetryAttempts}
                onChange={(e) => setFormData({ ...formData, maxRetryAttempts: parseInt(e.target.value) || 6 })}
                fullWidth
                required
                helperText="Maximum number of retry attempts for failed uploads"
              />

              <TextField
                label="Failure Notification Email"
                type="email"
                value={formData.failureNotificationEmail}
                onChange={(e) => setFormData({ ...formData, failureNotificationEmail: e.target.value })}
                fullWidth
                helperText="Optional: Email address to notify on upload failures"
              />

              <TextField
                label="Success Notification Email"
                type="email"
                value={formData.successNotificationEmail}
                onChange={(e) => setFormData({ ...formData, successNotificationEmail: e.target.value })}
                fullWidth
                helperText="Optional: Email address to notify on successful batch uploads"
              />

              <FormControlLabel
                control={
                  <Switch
                    checked={formData.enabled}
                    onChange={(e) => setFormData({ ...formData, enabled: e.target.checked })}
                  />
                }
                label="Enabled"
              />
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button
              onClick={() => {
                setCreateOpen(false);
                setEditOpen(false);
                resetForm();
              }}
            >
              Cancel
            </Button>
            <Button
              variant="contained"
              onClick={handleSubmit}
              disabled={createMutation.isPending || updateMutation.isPending}
              sx={{ background: (t) => t.palette.gradients.primary }}
            >
              {createMutation.isPending || updateMutation.isPending ? 'Saving...' : createOpen ? 'Create' : 'Update'}
            </Button>
          </DialogActions>
        </Dialog>

        {/* Delete Confirmation Dialog */}
        <Dialog
          open={deleteConfirm.open}
          onClose={() => setDeleteConfirm({ open: false, id: null, name: null })}
          maxWidth="xs"
          fullWidth
        >
          <DialogTitle>Delete SFTP Configuration?</DialogTitle>
          <DialogContent>
            <Typography variant="body2">
              Are you sure you want to delete the SFTP configuration
              {deleteConfirm.name ? ` "${deleteConfirm.name}"` : ''}? This action cannot be undone.
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDeleteConfirm({ open: false, id: null, name: null })}>Cancel</Button>
            <Button
              color="error"
              variant="contained"
              disabled={deleteMutation.isPending || !deleteConfirm.id}
              onClick={() => {
                if (deleteConfirm.id) {
                  deleteMutation.mutate(deleteConfirm.id);
                }
                setDeleteConfirm({ open: false, id: null, name: null });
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

export default SftpConfigurationsPage;

