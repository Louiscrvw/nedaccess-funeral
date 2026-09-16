import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  FormGroup,
  Paper,
  Stack,
  TextField,
  Typography,
  Alert,
  Snackbar,
  CircularProgress,
} from '@mui/material';
import {
  ArrowBack as BackIcon,
  Block as RevokeIcon,
  PauseCircle as DeactivateIcon,
  PlayCircle as ActivateIcon,
  CheckCircle as ActiveIcon,
  Cancel as RevokedIcon,
  Schedule as ExpiredIcon,
  RemoveCircleOutline as InactiveIcon,
  Edit as EditIcon,
} from '@mui/icons-material';
import { AdminApi } from '../../lib/api';
import { formatDistanceToNow } from 'date-fns';
import { formatDateTimeDMY, parseDisplayDate } from '../../lib/date';
import AdminLayout from '../../components/AdminLayout';
import { AVAILABLE_SCOPES } from './ApiKeysPage';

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

type KeyStatus = 'active' | 'revoked' | 'expired' | 'inactive';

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
  return formatDateTimeDMY(date) || 'Invalid date';
}

export default function ApiKeyDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  
  const [key, setKey] = useState<ApiKey | null>(null);
  const [loading, setLoading] = useState(true);
  
  // Modals
  const [revokeModalOpen, setRevokeModalOpen] = useState(false);
  const [deactivateModalOpen, setDeactivateModalOpen] = useState(false);
  const [activateModalOpen, setActivateModalOpen] = useState(false);
  const [editScopesModalOpen, setEditScopesModalOpen] = useState(false);
  
  const [revokeReason, setRevokeReason] = useState('');
  const [editedScopes, setEditedScopes] = useState<string[]>([]);
  const [savingScopes, setSavingScopes] = useState(false);
  
  // Toast
  const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({
    open: false,
    message: '',
    severity: 'success',
  });

  useEffect(() => {
    loadKey();
  }, [id]);

  const loadKey = async () => {
    if (!id) return;
    
    try {
      setLoading(true);
      const { data } = await AdminApi.getApiKey(id);
      setKey(data);
    } catch (error: any) {
      showToast('Failed to load API key', 'error');
      console.error('Failed to load API key:', error);
    } finally {
      setLoading(false);
    }
  };

  const showToast = (message: string, severity: 'success' | 'error' = 'success') => {
    setToast({ open: true, message, severity });
  };

  const handleCloseToast = () => {
    setToast({ ...toast, open: false });
  };

  const handleRevoke = async () => {
    if (!key) return;

    try {
      await AdminApi.revokeApiKey(key.id, revokeReason ? { reason: revokeReason } : undefined);
      showToast('API key revoked successfully');
      setRevokeModalOpen(false);
      setRevokeReason('');
      loadKey();
    } catch (error: any) {
      showToast('Failed to revoke API key', 'error');
      console.error('Failed to revoke API key:', error);
    }
  };

  const handleDeactivate = async () => {
    if (!key) return;

    try {
      await AdminApi.deactivateApiKey(key.id);
      showToast('API key deactivated');
      setDeactivateModalOpen(false);
      loadKey();
    } catch (error: any) {
      showToast('Failed to deactivate API key', 'error');
      console.error('Failed to deactivate API key:', error);
    }
  };

  const handleActivate = async () => {
    if (!key) return;

    try {
      await AdminApi.activateApiKey(key.id);
      showToast('API key activated');
      setActivateModalOpen(false);
      loadKey();
    } catch (error: any) {
      showToast('Failed to activate API key', 'error');
      console.error('Failed to activate API key:', error);
    }
  };

  const openEditScopesModal = () => {
    if (!key) return;
    setEditedScopes(key.scopes);
    setEditScopesModalOpen(true);
  };

  const handleSaveScopes = async () => {
    if (!key || editedScopes.length === 0) return;

    try {
      setSavingScopes(true);
      await AdminApi.updateApiKeyScopes(key.id, { scopes: editedScopes });
      showToast('Scopes updated successfully');
      setEditScopesModalOpen(false);
      loadKey();
    } catch (error: any) {
      showToast('Failed to update scopes', 'error');
      console.error('Failed to update scopes:', error);
    } finally {
      setSavingScopes(false);
    }
  };

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 400 }}>
        <CircularProgress />
      </Box>
    );
  }

  if (!key) {
    return (
      <Box>
        <Alert severity="error">API key not found</Alert>
        <Button startIcon={<BackIcon />} onClick={() => navigate('/admin/api-keys')} sx={{ mt: 2 }}>
          Back to List
        </Button>
      </Box>
    );
  }

  const status = getKeyStatus(key);
  const badge = getStatusBadge(status);

  return (
    <AdminLayout>
      <Box>
        <Box sx={{ mb: 3 }}>
          <Button startIcon={<BackIcon />} onClick={() => navigate('/admin/api-keys')}>
            Back to List
          </Button>
      </Box>

      <Typography variant="h4" sx={{ fontWeight: 700, mb: 3 }}>
        API Key Details
      </Typography>

      <Stack spacing={3}>
        {/* Key Information Card */}
        <Card>
          <CardContent>
            <Typography variant="h6" sx={{ mb: 2 }}>
              Key Information
            </Typography>
            <Stack spacing={2}>
              <Box>
                <Typography variant="caption" color="text.secondary">
                  Name
                </Typography>
                <Typography variant="body1" sx={{ fontWeight: 600 }}>
                  {key.name}
                </Typography>
              </Box>

              <Box>
                <Typography variant="caption" color="text.secondary">
                  Key Prefix
                </Typography>
                <Typography variant="body1" sx={{ fontFamily: 'monospace' }}>
                  {key.keyPrefix}...
                </Typography>
              </Box>

              <Box>
                <Typography variant="caption" color="text.secondary">
                  Status
                </Typography>
                <Box sx={{ mt: 0.5 }}>
                  <Chip icon={badge.icon} label={badge.label} color={badge.color} />
                </Box>
              </Box>

              <Box>
                <Stack direction="row" alignItems="center" justifyContent="space-between">
                  <Typography variant="caption" color="text.secondary">
                    Scopes
                  </Typography>
                  {!key.isRevoked && (
                    <Button
                      size="small"
                      startIcon={<EditIcon fontSize="small" />}
                      onClick={openEditScopesModal}
                    >
                      Edit
                    </Button>
                  )}
                </Stack>
                <Stack direction="row" spacing={0.5} flexWrap="wrap" gap={0.5} sx={{ mt: 0.5 }}>
                  {key.scopes.map((scope) => (
                    <Chip key={scope} label={scope} size="small" variant="outlined" />
                  ))}
                </Stack>
              </Box>

              <Box>
                <Typography variant="caption" color="text.secondary">
                  Created By
                </Typography>
                <Typography variant="body2">{key.createdBy}</Typography>
              </Box>

              <Box>
                <Typography variant="caption" color="text.secondary">
                  Created Date
                </Typography>
                <Typography variant="body2">{formatDate(key.createdAt)}</Typography>
              </Box>

              <Box>
                <Typography variant="caption" color="text.secondary">
                  Expires
                </Typography>
                <Typography variant="body2">
                  {key.expiresAt ? formatDate(key.expiresAt) : 'Never'}
                </Typography>
              </Box>

              <Box>
                <Typography variant="caption" color="text.secondary">
                  Last Used
                </Typography>
                <Typography variant="body2">{formatLastUsed(key.lastUsedAt)}</Typography>
              </Box>
            </Stack>
          </CardContent>
        </Card>

        {/* Revocation Info Card (if revoked) */}
        {key.isRevoked && (
          <Card>
            <CardContent>
              <Typography variant="h6" sx={{ mb: 2, color: 'error.main' }}>
                Revocation Information
              </Typography>
              <Stack spacing={2}>
                <Box>
                  <Typography variant="caption" color="text.secondary">
                    Revoked At
                  </Typography>
                  <Typography variant="body2">{formatDate(key.revokedAt)}</Typography>
                </Box>

                <Box>
                  <Typography variant="caption" color="text.secondary">
                    Revoked By
                  </Typography>
                  <Typography variant="body2">{key.revokedBy || 'N/A'}</Typography>
                </Box>

                {key.revokedReason && (
                  <Box>
                    <Typography variant="caption" color="text.secondary">
                      Reason
                    </Typography>
                    <Typography variant="body2">{key.revokedReason}</Typography>
                  </Box>
                )}
              </Stack>
            </CardContent>
          </Card>
        )}

        {/* Actions */}
        <Card>
          <CardContent>
            <Typography variant="h6" sx={{ mb: 2 }}>
              Actions
            </Typography>
            <Stack direction="row" spacing={2}>
              {!key.isRevoked && (
                <>
                  {key.isActive ? (
                    <Button
                      variant="outlined"
                      color="warning"
                      startIcon={<DeactivateIcon />}
                      onClick={() => setDeactivateModalOpen(true)}
                    >
                      Deactivate Key
                    </Button>
                  ) : (
                    <Button
                      variant="outlined"
                      color="success"
                      startIcon={<ActivateIcon />}
                      onClick={() => setActivateModalOpen(true)}
                    >
                      Activate Key
                    </Button>
                  )}
                  <Button
                    variant="outlined"
                    color="error"
                    startIcon={<RevokeIcon />}
                    onClick={() => setRevokeModalOpen(true)}
                  >
                    Revoke Key
                  </Button>
                </>
              )}
            </Stack>
          </CardContent>
        </Card>
      </Stack>

      {/* Edit Scopes Modal */}
      <Dialog open={editScopesModalOpen} onClose={() => setEditScopesModalOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Edit Scopes</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <Typography variant="body2" color="text.secondary">
              Changes take effect immediately. The key value itself does not change, so the partner does
              not need to update anything on their end.
            </Typography>
            <FormControl component="fieldset">
              <FormGroup>
                {AVAILABLE_SCOPES.map((scope) => (
                  <FormControlLabel
                    key={scope.value}
                    control={
                      <Checkbox
                        checked={editedScopes.includes(scope.value)}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setEditedScopes([...editedScopes, scope.value]);
                          } else {
                            setEditedScopes(editedScopes.filter((s) => s !== scope.value));
                          }
                        }}
                      />
                    }
                    label={scope.label}
                  />
                ))}
              </FormGroup>
            </FormControl>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditScopesModalOpen(false)}>Cancel</Button>
          <Button
            onClick={handleSaveScopes}
            variant="contained"
            disabled={editedScopes.length === 0 || savingScopes}
          >
            {savingScopes ? 'Saving...' : 'Save Scopes'}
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
            <Paper variant="outlined" sx={{ p: 2, backgroundColor: 'grey.50' }}>
              <Stack spacing={1}>
                <Box>
                  <Typography variant="caption" color="text.secondary">
                    Partner
                  </Typography>
                  <Typography variant="body2">{key.name}</Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary">
                    Key
                  </Typography>
                  <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: 12 }}>
                    {key.keyPrefix}...
                  </Typography>
                </Box>
              </Stack>
            </Paper>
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
            <Paper variant="outlined" sx={{ p: 2, backgroundColor: 'grey.50' }}>
              <Stack spacing={1}>
                <Box>
                  <Typography variant="caption" color="text.secondary">
                    Partner
                  </Typography>
                  <Typography variant="body2">{key.name}</Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary">
                    Key
                  </Typography>
                  <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: 12 }}>
                    {key.keyPrefix}...
                  </Typography>
                </Box>
              </Stack>
            </Paper>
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
            <Paper variant="outlined" sx={{ p: 2, backgroundColor: 'grey.50' }}>
              <Stack spacing={1}>
                <Box>
                  <Typography variant="caption" color="text.secondary">
                    Partner
                  </Typography>
                  <Typography variant="body2">{key.name}</Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary">
                    Key
                  </Typography>
                  <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: 12 }}>
                    {key.keyPrefix}...
                  </Typography>
                </Box>
              </Stack>
            </Paper>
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

