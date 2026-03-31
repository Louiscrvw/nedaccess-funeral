import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AdminApi } from '../../lib/api';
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
} from '@mui/material';
import {
  Add as AddIcon,
  Delete as DeleteIcon,
  CheckCircle as CheckCircleIcon,
  RadioButtonUnchecked as RadioButtonUncheckedIcon,
  Visibility as VisibilityIcon,
  VisibilityOff as VisibilityOffIcon,
  WifiTethering as TestIcon,
} from '@mui/icons-material';
import { formatDateTimeDMY } from '../../lib/date';

interface NotificationsConfigEntry {
  name: string;
  baseUrl: string;
  isActive: boolean;
  testedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

const emptyForm = { name: '', baseUrl: '', apiKey: '', active: false };

export default function NotificationsConfigPage() {
  const queryClient = useQueryClient();
  const [addOpen, setAddOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<{ open: boolean; name: string | null }>({ open: false, name: null });
  const [formData, setFormData] = useState(emptyForm);
  const [showKey, setShowKey] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [pageSuccess, setPageSuccess] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ ok: boolean; testedAt?: string; error?: string; templates?: string[] } | null>(null);

  const configQuery = useQuery({
    queryKey: ['notificationsConfig'],
    queryFn: async () => {
      const { data } = await AdminApi.listNotificationsConfig();
      return (data.items || []) as NotificationsConfigEntry[];
    },
  });

  const upsertMutation = useMutation({
    mutationFn: (data: typeof emptyForm) =>
      AdminApi.upsertNotificationsConfig({ name: data.name, baseUrl: data.baseUrl, apiKey: data.apiKey, active: data.active }),
    onSuccess: () => {
      setPageSuccess('Notifications service configuration saved.');
      setAddOpen(false);
      setFormData(emptyForm);
      setFormError(null);
      queryClient.invalidateQueries({ queryKey: ['notificationsConfig'] });
    },
    onError: (err: any) => {
      setFormError(err?.response?.data?.message || 'Save failed. Check fields and try again.');
    },
  });

  const activateMutation = useMutation({
    mutationFn: (name: string) => AdminApi.activateNotificationsConfig(name),
    onSuccess: () => {
      setPageSuccess('Provider activated.');
      queryClient.invalidateQueries({ queryKey: ['notificationsConfig'] });
    },
    onError: () => setPageError('Failed to activate provider.'),
  });

  const deleteMutation = useMutation({
    mutationFn: (name: string) => AdminApi.deleteNotificationsConfig(name),
    onSuccess: () => {
      setPageSuccess('Provider deleted.');
      queryClient.invalidateQueries({ queryKey: ['notificationsConfig'] });
    },
    onError: () => setPageError('Failed to delete provider.'),
  });

  const testMutation = useMutation({
    mutationFn: () => AdminApi.testNotificationsConnection(),
    onSuccess: (response) => {
      const data = response.data;
      setTestResult({ ok: data.ok, testedAt: data.testedAt, error: data.error, templates: data.templates });
      if (data.ok) {
        queryClient.invalidateQueries({ queryKey: ['notificationsConfig'] });
      }
    },
    onError: (err: any) => {
      setTestResult({ ok: false, error: err?.response?.data?.message || 'Connection test failed' });
    },
  });

  const handleSave = () => {
    if (!formData.name.trim()) { setFormError('Name is required.'); return; }
    if (!formData.baseUrl.trim()) { setFormError('Base URL is required.'); return; }
    if (!formData.apiKey.trim() || formData.apiKey.length < 8) { setFormError('API Key must be at least 8 characters.'); return; }
    setFormError(null);
    upsertMutation.mutate(formData);
  };

  const items: NotificationsConfigEntry[] = configQuery.data ?? [];

  return (
    <AdminLayout>
      <Box>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
          <Box>
            <Typography variant="h5" sx={{ fontWeight: 600 }}>Notifications Service Config</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
              Configure the external email notifications API. The API key is encrypted at rest.
            </Typography>
          </Box>
          <Stack direction="row" spacing={1}>
            <Button
              variant="outlined"
              startIcon={testMutation.isPending ? <CircularProgress size={16} /> : <TestIcon />}
              onClick={() => { setTestResult(null); testMutation.mutate(); }}
              disabled={testMutation.isPending || items.filter(i => i.isActive).length === 0}
            >
              Test Connection
            </Button>
            <Button
              variant="contained"
              startIcon={<AddIcon />}
              onClick={() => { setFormData(emptyForm); setFormError(null); setAddOpen(true); }}
              sx={{ background: (t) => t.palette.gradients.primary }}
            >
              Add Config
            </Button>
          </Stack>
        </Stack>

        {pageError && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setPageError(null)}>{pageError}</Alert>}
        {pageSuccess && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setPageSuccess(null)}>{pageSuccess}</Alert>}

        {testResult !== null && (
          <Alert severity={testResult.ok ? 'success' : 'error'} sx={{ mb: 2 }} onClose={() => setTestResult(null)}>
            {testResult.ok
              ? `Connection successful at ${testResult.testedAt ? formatDateTimeDMY(testResult.testedAt) : '—'}. Templates available: ${(testResult.templates ?? []).length}`
              : `Connection failed: ${testResult.error}`}
          </Alert>
        )}

        <Paper>
          <TableContainer>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>Name</TableCell>
                  <TableCell>Base URL</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>Last Tested</TableCell>
                  <TableCell>Updated</TableCell>
                  <TableCell>Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {configQuery.isLoading ? (
                  <TableRow>
                    <TableCell colSpan={6} align="center"><CircularProgress /></TableCell>
                  </TableRow>
                ) : items.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} align="center">
                      <Typography variant="body2" color="text.secondary">
                        No notifications service configured yet.
                      </Typography>
                    </TableCell>
                  </TableRow>
                ) : (
                  items.map((item) => (
                    <TableRow key={item.name}>
                      <TableCell>
                        <Typography variant="body2" fontWeight={500}>{item.name}</Typography>
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" fontFamily="monospace" sx={{ wordBreak: 'break-all' }}>
                          {item.baseUrl}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        {item.isActive
                          ? <Chip label="Active" color="success" size="small" icon={<CheckCircleIcon />} />
                          : <Chip label="Inactive" size="small" variant="outlined" icon={<RadioButtonUncheckedIcon />} />}
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" color="text.secondary">
                          {item.testedAt ? formatDateTimeDMY(item.testedAt) : '—'}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" color="text.secondary">
                          {formatDateTimeDMY(item.updatedAt)}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Stack direction="row" spacing={0.5}>
                          {!item.isActive && (
                            <Tooltip title="Set as active">
                              <IconButton
                                size="small"
                                color="success"
                                onClick={() => activateMutation.mutate(item.name)}
                                disabled={activateMutation.isPending}
                              >
                                <CheckCircleIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          )}
                          {!item.isActive && (
                            <Tooltip title="Delete">
                              <IconButton
                                size="small"
                                color="error"
                                onClick={() => setDeleteConfirm({ open: true, name: item.name })}
                              >
                                <DeleteIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          )}
                        </Stack>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>

        {/* Add Dialog */}
        <Dialog open={addOpen} onClose={() => setAddOpen(false)} maxWidth="sm" fullWidth>
          <DialogTitle>Add Notifications Service Config</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ mt: 1 }}>
              {formError && <Alert severity="error">{formError}</Alert>}
              <TextField
                label="Name / Label"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                fullWidth
                required
                helperText='e.g. "production" or "staging"'
              />
              <TextField
                label="Base URL"
                value={formData.baseUrl}
                onChange={(e) => setFormData({ ...formData, baseUrl: e.target.value })}
                fullWidth
                required
                placeholder="https://notifications.yourdomain.com/api/v1"
                helperText="The root URL of the notifications API (no trailing slash)"
              />
              <TextField
                label="API Key"
                value={formData.apiKey}
                onChange={(e) => setFormData({ ...formData, apiKey: e.target.value })}
                fullWidth
                required
                type={showKey ? 'text' : 'password'}
                helperText="Encrypted before storage. Paste the full key."
                InputProps={{
                  endAdornment: (
                    <IconButton size="small" onClick={() => setShowKey(v => !v)}>
                      {showKey ? <VisibilityOffIcon fontSize="small" /> : <VisibilityIcon fontSize="small" />}
                    </IconButton>
                  ),
                }}
              />
              <Stack direction="row" alignItems="center" spacing={1}>
                <input
                  type="checkbox"
                  id="set-active"
                  checked={formData.active}
                  onChange={(e) => setFormData({ ...formData, active: e.target.checked })}
                />
                <label htmlFor="set-active" style={{ fontSize: 14, cursor: 'pointer' }}>
                  Set as active provider immediately
                </label>
              </Stack>
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button
              variant="contained"
              onClick={handleSave}
              disabled={upsertMutation.isPending}
              sx={{ background: (t) => t.palette.gradients.primary }}
            >
              {upsertMutation.isPending ? 'Saving...' : 'Save'}
            </Button>
          </DialogActions>
        </Dialog>

        {/* Delete Confirm */}
        <Dialog open={deleteConfirm.open} onClose={() => setDeleteConfirm({ open: false, name: null })} maxWidth="xs" fullWidth>
          <DialogTitle>Delete Config?</DialogTitle>
          <DialogContent>
            <Typography variant="body2">
              Delete <strong>{deleteConfirm.name}</strong>? This cannot be undone. Only inactive entries can be deleted.
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDeleteConfirm({ open: false, name: null })}>Cancel</Button>
            <Button
              color="error"
              variant="contained"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (deleteConfirm.name) deleteMutation.mutate(deleteConfirm.name);
                setDeleteConfirm({ open: false, name: null });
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
