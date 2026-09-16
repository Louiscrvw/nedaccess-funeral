import { useState, useEffect } from 'react';
import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TablePagination,
  TextField,
  Typography,
  Alert,
  MenuItem,
  Select,
  FormControl,
  InputLabel,
  Checkbox,
  FormControlLabel,
  FormGroup,
  Tooltip,
  InputAdornment,
  Snackbar,
} from '@mui/material';
import {
  Add as AddIcon,
  ContentCopy as CopyIcon,
  Visibility as ViewIcon,
  Block as RevokeIcon,
  PauseCircle as DeactivateIcon,
  PlayCircle as ActivateIcon,
  Close as CloseIcon,
  Search as SearchIcon,
  Key as KeyIcon,
  CheckCircle as ActiveIcon,
  Cancel as RevokedIcon,
  Schedule as ExpiredIcon,
  RemoveCircleOutline as InactiveIcon,
} from '@mui/icons-material';
import { AdminApi } from '../../lib/api';
import { formatDistanceToNow } from 'date-fns';
import { formatDateDMY, parseDisplayDate } from '../../lib/date';
import AdminLayout from '../../components/AdminLayout';
import { useNavigate } from 'react-router-dom';

interface ApiKey {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  isActive: boolean;
  isExpired: boolean;
  isRevoked: boolean;
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdBy: string;
  createdAt: string;
  revokedAt: string | null;
  revokedBy: string | null;
  revokedReason: string | null;
}

interface GeneratedKey {
  id: string;
  name: string;
  key: string;
  keyPrefix: string;
  scopes: string[];
  expiresAt: string | null;
  createdAt: string;
}

type KeyStatus = 'active' | 'revoked' | 'expired' | 'inactive';

export const AVAILABLE_SCOPES = [
  { value: 'applications:read', label: 'View Applications' },
  { value: 'applications:write', label: 'Create/Update Applications' },
  { value: 'applications:approve', label: 'Approve/Decline Credit Applications' },
  { value: 'applications:edit', label: 'Edit Application Data' },
  { value: 'users:read', label: 'View User/KYC Data' },
  { value: 'users:write', label: 'Create/Update User Data' },
  { value: 'documents:read', label: 'List Documents' },
  { value: 'documents:write', label: 'Upload/Modify Documents' },
];

const EXPIRATION_OPTIONS = [
  { value: 0, label: 'Never' },
  { value: 30, label: '30 days' },
  { value: 90, label: '90 days' },
  { value: 180, label: '180 days' },
  { value: 365, label: '365 days' },
];

function getKeyStatus(key: ApiKey): KeyStatus {
  if (key.isRevoked) return 'revoked';
  if (key.isExpired) return 'expired';
  if (!key.isActive) return 'inactive';
  return 'active';
}

function getStatusBadge(status: KeyStatus) {
  switch (status) {
    case 'active':
      return { color: 'success' as const, label: 'Active', icon: <ActiveIcon fontSize="small" /> };
    case 'revoked':
      return { color: 'error' as const, label: 'Revoked', icon: <RevokedIcon fontSize="small" /> };
    case 'expired':
      return { color: 'warning' as const, label: 'Expired', icon: <ExpiredIcon fontSize="small" /> };
    case 'inactive':
      return { color: 'default' as const, label: 'Inactive', icon: <InactiveIcon fontSize="small" /> };
  }
}

function formatLastUsed(date: string | null): string {
  if (!date) return 'Never';
  try {
    const parsed = parseDisplayDate(date);
    if (!parsed) return 'Invalid date';
    return formatDistanceToNow(parsed, { addSuffix: true });
  } catch {
    return 'Invalid date';
  }
}

function formatDate(date: string | null): string {
  if (!date) return 'Never';
  return formatDateDMY(date) || 'Invalid date';
}

export default function ApiKeysPage() {
  const navigate = useNavigate();
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [filteredKeys, setFilteredKeys] = useState<ApiKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<KeyStatus | 'all'>('all');
  
  // Pagination
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  
  // Modals
  const [generateModalOpen, setGenerateModalOpen] = useState(false);
  const [oneTimeDisplayOpen, setOneTimeDisplayOpen] = useState(false);
  const [revokeModalOpen, setRevokeModalOpen] = useState(false);
  const [deactivateModalOpen, setDeactivateModalOpen] = useState(false);
  const [activateModalOpen, setActivateModalOpen] = useState(false);
  
  // Form state
  const [generateForm, setGenerateForm] = useState({
    name: '',
    scopes: [] as string[],
    expiresInDays: 0,
  });
  const [generatedKey, setGeneratedKey] = useState<GeneratedKey | null>(null);
  const [selectedKey, setSelectedKey] = useState<ApiKey | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  
  // Toast
  const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({
    open: false,
    message: '',
    severity: 'success',
  });

  useEffect(() => {
    loadKeys();
  }, []);

  useEffect(() => {
    filterKeys();
  }, [keys, searchTerm, statusFilter]);

  const loadKeys = async () => {
    try {
      setLoading(true);
      const { data } = await AdminApi.listApiKeys();
      setKeys(data.keys || []);
    } catch (error: any) {
      showToast('Failed to load API keys', 'error');
      console.error('Failed to load API keys:', error);
    } finally {
      setLoading(false);
    }
  };

  const filterKeys = () => {
    let filtered = keys;

    // Search filter
    if (searchTerm) {
      filtered = filtered.filter((key) =>
        key.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        key.keyPrefix.toLowerCase().includes(searchTerm.toLowerCase())
      );
    }

    // Status filter
    if (statusFilter !== 'all') {
      filtered = filtered.filter((key) => getKeyStatus(key) === statusFilter);
    }

    setFilteredKeys(filtered);
    // Reset to first page when filters change
    setPage(0);
  };

  const showToast = (message: string, severity: 'success' | 'error' = 'success') => {
    setToast({ open: true, message, severity });
  };

  const handleCloseToast = () => {
    setToast({ ...toast, open: false });
  };

  const handleGenerate = async () => {
    if (!generateForm.name || generateForm.scopes.length === 0) {
      showToast('Please fill in all required fields', 'error');
      return;
    }

    try {
      const body: any = {
        name: generateForm.name,
        scopes: generateForm.scopes,
      };
      if (generateForm.expiresInDays > 0) {
        body.expiresInDays = generateForm.expiresInDays;
      }

      const { data } = await AdminApi.generateApiKey(body);
      setGeneratedKey(data);
      setGenerateModalOpen(false);
      setOneTimeDisplayOpen(true);
      setGenerateForm({ name: '', scopes: [], expiresInDays: 0 });
    } catch (error: any) {
      showToast('Failed to generate API key', 'error');
      console.error('Failed to generate API key:', error);
    }
  };

  const handleCopyKey = () => {
    if (generatedKey) {
      navigator.clipboard.writeText(generatedKey.key);
      showToast('API key copied to clipboard');
    }
  };

  const handleCloseOneTimeDisplay = () => {
    setOneTimeDisplayOpen(false);
    setGeneratedKey(null);
    loadKeys();
  };

  const handleRevoke = async () => {
    if (!selectedKey) return;

    try {
      await AdminApi.revokeApiKey(selectedKey.id, revokeReason ? { reason: revokeReason } : undefined);
      showToast('API key revoked successfully');
      setRevokeModalOpen(false);
      setSelectedKey(null);
      setRevokeReason('');
      loadKeys();
    } catch (error: any) {
      showToast('Failed to revoke API key', 'error');
      console.error('Failed to revoke API key:', error);
    }
  };

  const handleDeactivate = async () => {
    if (!selectedKey) return;

    try {
      await AdminApi.deactivateApiKey(selectedKey.id);
      showToast('API key deactivated');
      setDeactivateModalOpen(false);
      setSelectedKey(null);
      loadKeys();
    } catch (error: any) {
      showToast('Failed to deactivate API key', 'error');
      console.error('Failed to deactivate API key:', error);
    }
  };

  const handleActivate = async () => {
    if (!selectedKey) return;

    try {
      await AdminApi.activateApiKey(selectedKey.id);
      showToast('API key activated');
      setActivateModalOpen(false);
      setSelectedKey(null);
      loadKeys();
    } catch (error: any) {
      showToast('Failed to activate API key', 'error');
      console.error('Failed to activate API key:', error);
    }
  };

  const openRevokeModal = (key: ApiKey) => {
    setSelectedKey(key);
    setRevokeModalOpen(true);
  };

  const openDeactivateModal = (key: ApiKey) => {
    setSelectedKey(key);
    setDeactivateModalOpen(true);
  };

  const openActivateModal = (key: ApiKey) => {
    setSelectedKey(key);
    setActivateModalOpen(true);
  };

  const handleChangePage = (_event: unknown, newPage: number) => {
    setPage(newPage);
  };

  const handleChangeRowsPerPage = (event: React.ChangeEvent<HTMLInputElement>) => {
    setRowsPerPage(parseInt(event.target.value, 10));
    setPage(0);
  };

  // Calculate paginated data
  const paginatedKeys = filteredKeys.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage);

  return (
    <AdminLayout>
      <Box>
        <Box sx={{ mb: 3, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <KeyIcon sx={{ fontSize: 32 }} />
            <Typography variant="h4" sx={{ fontWeight: 700 }}>
              API Keys
            </Typography>
          </Box>
          <Button
            variant="contained"
            startIcon={<AddIcon />}
            onClick={() => setGenerateModalOpen(true)}
            sx={{ background: (t) => t.palette.gradients.primary }}
          >
            Generate New Key
          </Button>
        </Box>

      <Card>
        <CardContent>
          <Stack spacing={2}>
            {/* Filters */}
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                placeholder="Search by name or key prefix"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                fullWidth
                InputProps={{
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchIcon />
                    </InputAdornment>
                  ),
                }}
              />
              <FormControl sx={{ minWidth: 200 }}>
                <InputLabel>Status</InputLabel>
                <Select
                  value={statusFilter}
                  label="Status"
                  onChange={(e) => setStatusFilter(e.target.value as KeyStatus | 'all')}
                >
                  <MenuItem value="all">All</MenuItem>
                  <MenuItem value="active">Active</MenuItem>
                  <MenuItem value="revoked">Revoked</MenuItem>
                  <MenuItem value="expired">Expired</MenuItem>
                  <MenuItem value="inactive">Inactive</MenuItem>
                </Select>
              </FormControl>
            </Stack>

            {/* Table */}
            <TableContainer 
              component={Paper} 
              variant="outlined"
              sx={{ overflowX: 'auto', maxWidth: '100%' }}
            >
              <Table sx={{ minWidth: { xs: 700, md: 800 } }}>
                <TableHead>
                  <TableRow>
                    <TableCell>Name</TableCell>
                    <TableCell>Key Prefix</TableCell>
                    <TableCell>Scopes</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Last Used</TableCell>
                    <TableCell>Created</TableCell>
                    <TableCell align="right">Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {loading ? (
                    <TableRow>
                      <TableCell colSpan={7} align="center">
                        Loading...
                      </TableCell>
                    </TableRow>
                  ) : filteredKeys.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} align="center">
                        {keys.length === 0 ? 'No API keys yet. Generate your first key!' : 'No keys match your filters'}
                      </TableCell>
                    </TableRow>
                  ) : (
                    paginatedKeys.map((key) => {
                      const status = getKeyStatus(key);
                      const badge = getStatusBadge(status);
                      return (
                        <TableRow key={key.id}>
                          <TableCell>
                            <Typography variant="body2" sx={{ fontWeight: 600 }}>
                              {key.name}
                            </Typography>
                          </TableCell>
                          <TableCell>
                            <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: 12 }}>
                              {key.keyPrefix}...
                            </Typography>
                          </TableCell>
                          <TableCell>
                            <Stack direction="row" spacing={0.5} flexWrap="wrap" gap={0.5}>
                              {key.scopes.map((scope) => (
                                <Chip key={scope} label={scope} size="small" variant="outlined" />
                              ))}
                            </Stack>
                          </TableCell>
                          <TableCell>
                            <Chip
                              icon={badge.icon}
                              label={badge.label}
                              color={badge.color}
                              size="small"
                            />
                          </TableCell>
                          <TableCell>
                            <Typography variant="body2" sx={{ fontSize: 12 }}>
                              {formatLastUsed(key.lastUsedAt)}
                            </Typography>
                          </TableCell>
                          <TableCell>
                            <Typography variant="body2" sx={{ fontSize: 12 }}>
                              {formatDate(key.createdAt)}
                            </Typography>
                          </TableCell>
                          <TableCell align="right">
                            <Stack direction="row" spacing={1} justifyContent="flex-end">
                              <Tooltip title="View Details">
                                <IconButton 
                                  size="small" 
                                  onClick={() => navigate(`/admin/api-keys/${key.id}`)}
                                >
                                  <ViewIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                              {!key.isRevoked && (
                                <>
                                  {key.isActive ? (
                                    <Tooltip title="Deactivate">
                                      <IconButton
                                        size="small"
                                        onClick={() => openDeactivateModal(key)}
                                        color="warning"
                                      >
                                        <DeactivateIcon fontSize="small" />
                                      </IconButton>
                                    </Tooltip>
                                  ) : (
                                    <Tooltip title="Activate">
                                      <IconButton
                                        size="small"
                                        onClick={() => openActivateModal(key)}
                                        color="success"
                                      >
                                        <ActivateIcon fontSize="small" />
                                      </IconButton>
                                    </Tooltip>
                                  )}
                                  <Tooltip title="Revoke">
                                    <IconButton
                                      size="small"
                                      onClick={() => openRevokeModal(key)}
                                      color="error"
                                    >
                                      <RevokeIcon fontSize="small" />
                                    </IconButton>
                                  </Tooltip>
                                </>
                              )}
                            </Stack>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </TableContainer>

            {/* Pagination */}
            {filteredKeys.length > 0 && (
              <TablePagination
                rowsPerPageOptions={[5, 10, 25, 50, 100]}
                component="div"
                count={filteredKeys.length}
                rowsPerPage={rowsPerPage}
                page={page}
                onPageChange={handleChangePage}
                onRowsPerPageChange={handleChangeRowsPerPage}
                sx={{
                  borderTop: 1,
                  borderColor: 'divider',
                  '.MuiTablePagination-toolbar': {
                    paddingLeft: 2,
                    paddingRight: 2,
                  },
                }}
              />
            )}
          </Stack>
        </CardContent>
      </Card>

      {/* Generate API Key Modal */}
      <Dialog open={generateModalOpen} onClose={() => setGenerateModalOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Generate New API Key</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField
              label="Partner Name"
              value={generateForm.name}
              onChange={(e) => setGenerateForm({ ...generateForm, name: e.target.value })}
              placeholder="Partner ABC Inc."
              required
              fullWidth
            />

            <FormControl component="fieldset">
              <Typography variant="subtitle2" sx={{ mb: 1 }}>
                Scopes *
              </Typography>
              <FormGroup>
                {AVAILABLE_SCOPES.map((scope) => (
                  <FormControlLabel
                    key={scope.value}
                    control={
                      <Checkbox
                        checked={generateForm.scopes.includes(scope.value)}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setGenerateForm({
                              ...generateForm,
                              scopes: [...generateForm.scopes, scope.value],
                            });
                          } else {
                            setGenerateForm({
                              ...generateForm,
                              scopes: generateForm.scopes.filter((s) => s !== scope.value),
                            });
                          }
                        }}
                      />
                    }
                    label={scope.label}
                  />
                ))}
              </FormGroup>
            </FormControl>

            <FormControl fullWidth>
              <InputLabel>Expiration</InputLabel>
              <Select
                value={generateForm.expiresInDays}
                label="Expiration"
                onChange={(e) =>
                  setGenerateForm({ ...generateForm, expiresInDays: Number(e.target.value) })
                }
              >
                {EXPIRATION_OPTIONS.map((option) => (
                  <MenuItem key={option.value} value={option.value}>
                    {option.label}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setGenerateModalOpen(false)}>Cancel</Button>
          <Button
            onClick={handleGenerate}
            variant="contained"
            disabled={!generateForm.name || generateForm.scopes.length === 0}
          >
            Generate Key
          </Button>
        </DialogActions>
      </Dialog>

      {/* One-Time Key Display Modal */}
      <Dialog
        open={oneTimeDisplayOpen}
        onClose={handleCloseOneTimeDisplay}
        maxWidth="md"
        fullWidth
        disableEscapeKeyDown
      >
        <DialogTitle>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <Typography variant="h6">API Key Generated Successfully</Typography>
            <IconButton onClick={handleCloseOneTimeDisplay}>
              <CloseIcon />
            </IconButton>
          </Box>
        </DialogTitle>
        <DialogContent>
          <Stack spacing={3}>
            <Alert severity="warning" icon="[WARNING]">
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                Save this key now! You won't be able to see it again.
              </Typography>
            </Alert>

            <Box>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>
                API Key
              </Typography>
              <Paper
                variant="outlined"
                sx={{
                  p: 2,
                  backgroundColor: 'grey.50',
                  fontFamily: 'monospace',
                  fontSize: 14,
                  wordBreak: 'break-all',
                  position: 'relative',
                }}
              >
                {generatedKey?.key}
                <IconButton
                  size="small"
                  onClick={handleCopyKey}
                  sx={{ position: 'absolute', top: 8, right: 8 }}
                >
                  <CopyIcon fontSize="small" />
                </IconButton>
              </Paper>
              <Button
                startIcon={<CopyIcon />}
                onClick={handleCopyKey}
                fullWidth
                sx={{ mt: 1 }}
              >
                Copy to Clipboard
              </Button>
            </Box>

            {generatedKey && (
              <Box>
                <Typography variant="subtitle2" sx={{ mb: 1 }}>
                  Key Details
                </Typography>
                <Paper variant="outlined" sx={{ p: 2 }}>
                  <Stack spacing={1}>
                    <Box>
                      <Typography variant="caption" color="text.secondary">
                        Name
                      </Typography>
                      <Typography variant="body2">{generatedKey.name}</Typography>
                    </Box>
                    <Box>
                      <Typography variant="caption" color="text.secondary">
                        Scopes
                      </Typography>
                      <Stack direction="row" spacing={0.5} flexWrap="wrap" gap={0.5} sx={{ mt: 0.5 }}>
                        {generatedKey.scopes.map((scope) => (
                          <Chip key={scope} label={scope} size="small" />
                        ))}
                      </Stack>
                    </Box>
                    <Box>
                      <Typography variant="caption" color="text.secondary">
                        Expires
                      </Typography>
                      <Typography variant="body2">
                        {generatedKey.expiresAt ? formatDate(generatedKey.expiresAt) : 'Never'}
                      </Typography>
                    </Box>
                    <Box>
                      <Typography variant="caption" color="text.secondary">
                        Created
                      </Typography>
                      <Typography variant="body2">{formatDate(generatedKey.createdAt)}</Typography>
                    </Box>
                  </Stack>
                </Paper>
              </Box>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={handleCloseOneTimeDisplay} variant="contained">
            I've Saved the Key
          </Button>
        </DialogActions>
      </Dialog>

      {/* Revoke Confirmation Modal */}
      <Dialog open={revokeModalOpen} onClose={() => setRevokeModalOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>[WARNING] Revoke API Key?</DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            <Typography variant="body2">
              This action cannot be undone. The key will be permanently invalidated and the partner will
              immediately lose access.
            </Typography>
            {selectedKey && (
              <Paper variant="outlined" sx={{ p: 2, backgroundColor: 'grey.50' }}>
                <Stack spacing={1}>
                  <Box>
                    <Typography variant="caption" color="text.secondary">
                      Partner
                    </Typography>
                    <Typography variant="body2">{selectedKey.name}</Typography>
                  </Box>
                  <Box>
                    <Typography variant="caption" color="text.secondary">
                      Key
                    </Typography>
                    <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: 12 }}>
                      {selectedKey.keyPrefix}...
                    </Typography>
                  </Box>
                </Stack>
              </Paper>
            )}
            <TextField
              label="Reason (optional)"
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              placeholder="Contract terminated, security breach, etc."
              multiline
              rows={3}
              fullWidth
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRevokeModalOpen(false)}>Cancel</Button>
          <Button onClick={handleRevoke} color="error" variant="contained">
            Revoke Key
          </Button>
        </DialogActions>
      </Dialog>

      {/* Deactivate Confirmation Modal */}
      <Dialog open={deactivateModalOpen} onClose={() => setDeactivateModalOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Temporarily Deactivate API Key?</DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            <Typography variant="body2">
              The key will be temporarily disabled but can be reactivated later. This is useful for temporary
              suspensions.
            </Typography>
            {selectedKey && (
              <Paper variant="outlined" sx={{ p: 2, backgroundColor: 'grey.50' }}>
                <Stack spacing={1}>
                  <Box>
                    <Typography variant="caption" color="text.secondary">
                      Partner
                    </Typography>
                    <Typography variant="body2">{selectedKey.name}</Typography>
                  </Box>
                  <Box>
                    <Typography variant="caption" color="text.secondary">
                      Key
                    </Typography>
                    <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: 12 }}>
                      {selectedKey.keyPrefix}...
                    </Typography>
                  </Box>
                </Stack>
              </Paper>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeactivateModalOpen(false)}>Cancel</Button>
          <Button onClick={handleDeactivate} color="warning" variant="contained">
            Deactivate
          </Button>
        </DialogActions>
      </Dialog>

      {/* Activate Confirmation Modal */}
      <Dialog open={activateModalOpen} onClose={() => setActivateModalOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Reactivate API Key?</DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            {selectedKey && (
              <Paper variant="outlined" sx={{ p: 2, backgroundColor: 'grey.50' }}>
                <Stack spacing={1}>
                  <Box>
                    <Typography variant="caption" color="text.secondary">
                      Partner
                    </Typography>
                    <Typography variant="body2">{selectedKey.name}</Typography>
                  </Box>
                  <Box>
                    <Typography variant="caption" color="text.secondary">
                      Key
                    </Typography>
                    <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: 12 }}>
                      {selectedKey.keyPrefix}...
                    </Typography>
                  </Box>
                </Stack>
              </Paper>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setActivateModalOpen(false)}>Cancel</Button>
          <Button onClick={handleActivate} color="success" variant="contained">
            Activate
          </Button>
        </DialogActions>
      </Dialog>

      {/* Toast */}
      <Snackbar
        open={toast.open}
        autoHideDuration={6000}
        onClose={handleCloseToast}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert onClose={handleCloseToast} severity={toast.severity} sx={{ width: '100%' }}>
          {toast.message}
        </Alert>
      </Snackbar>
      </Box>
    </AdminLayout>
  );
}

