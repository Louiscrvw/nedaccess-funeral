import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Box,
  Typography,
  Paper,
  Stack,
  Button,
  Chip,
  Alert,
  CircularProgress,
  Card,
  CardContent,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  FormControlLabel,
  Switch,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
} from '@mui/material';
import {
  ArrowBack,
  Assignment,
  VerifiedUser,
  CheckCircle,
  Error as ErrorIcon,
  HourglassEmpty,
  Email,
  Phone,
  Edit,
  RestartAlt,
} from '@mui/icons-material';
import { AgentApi } from '../lib/api';
import logger from '../lib/logger';
import { getStatusColor, getStatusLabel } from '../lib/statusHelpers';
import { formatDateDMY, formatDateTimeDMY } from '../lib/date';

interface ClientDetail {
  id: string;
  email: string;
  cell_phone?: string;
  first_name?: string;
  last_name?: string;
  kyc_status: 'NONE' | 'PENDING' | 'PASSED' | 'FAILED' | 'PENDING_REVIEW' | 'ATTACHED' | 'IN_PROGRESS';
  kyc_passed_at?: string;
  kyc_valid_until?: string;
  created_at: string;
  updated_at: string;
}

interface ClientApplication {
  id: string;
  status: string;
  submitted_at?: string;
  created_at: string;
  updated_at: string;
  client_email?: string;
  client_phone?: string;
  product_name?: string;
  product_key?: string;
  // Computed/mapped fields
  productName?: string;
  createdAt?: string;
  submittedAt?: string;
}

export function AgentClientDetailPage() {
  const { clientId } = useParams<{ clientId: string }>();
  const navigate = useNavigate();
  const [client, setClient] = useState<ClientDetail | null>(null);
  const [applications, setApplications] = useState<ClientApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCancelled, setShowCancelled] = useState(false);
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  useEffect(() => {
    if (clientId) {
      loadClientDetails(showCancelled);
    }
  }, [clientId, showCancelled]);

  const loadClientDetails = async (includeCancelled: boolean) => {
    if (!clientId) return;

    setLoading(true);
    setError(null);

    try {
      // Load client details
      const clientResponse = await AgentApi.getClient(clientId);
      const clientData = clientResponse.data.client || clientResponse.data;
      setClient(clientData);

      // Load client's applications using the new client-specific endpoint
      const appsResponse = await AgentApi.getClientApplications(clientId, includeCancelled);
      const clientApps = Array.isArray(appsResponse.data) 
        ? appsResponse.data 
        : (appsResponse.data?.applications || []);
      
      // Map snake_case to camelCase for compatibility
      const mappedApps = clientApps.map((app: any) => ({
        ...app,
        productName: app.product_name || app.productName,
        createdAt: app.created_at || app.createdAt,
        submittedAt: app.submitted_at || app.submittedAt,
      }));
      
      setApplications(mappedApps);

      logger.agent('Client details loaded', { clientId, appCount: clientApps.length, includeCancelled });
    } catch (err: any) {
      logger.error('AGENT', 'Failed to load client details', { error: err, clientId });
      setError(err.response?.data?.message || 'Failed to load client details');
    } finally {
      setLoading(false);
    }
  };

  const handleResetKyc = async () => {
    if (!clientId) return;
    setResetLoading(true);
    setResetError(null);
    try {
      await AgentApi.resetClientKyc(clientId);
      setResetDialogOpen(false);
      await loadClientDetails(showCancelled);
    } catch (err: any) {
      const code = err.response?.data?.error;
      if (code === 'client_has_active_applications') {
        setResetError('Cannot reset KYC — client has active applications that must be cancelled first.');
      } else {
        setResetError(err.response?.data?.message || 'Failed to reset KYC. Please try again.');
      }
    } finally {
      setResetLoading(false);
    }
  };

  const getKycStatusColor = (status: string) => {
    switch (status) {
      case 'PASSED': return 'success';
      case 'FAILED': return 'error';
      case 'PENDING':
      case 'PENDING_REVIEW':
      case 'ATTACHED':
      case 'IN_PROGRESS':
        return 'warning';
      case 'NONE':
      default: 
        return 'secondary';
    }
  };

  const getKycStatusIcon = (status: string) => {
    switch (status) {
      case 'PASSED': return <CheckCircle fontSize="small" />;
      case 'FAILED': return <ErrorIcon fontSize="small" />;
      case 'PENDING':
      case 'PENDING_REVIEW':
      case 'ATTACHED':
      case 'IN_PROGRESS':
        return <HourglassEmpty fontSize="small" />;
      case 'NONE':
      default: 
        return <VerifiedUser fontSize="small" />;
    }
  };

  const isKycValid = (client: ClientDetail) => {
    if (client.kyc_status !== 'PASSED') return false;
    if (!client.kyc_valid_until) return false;
    return new Date(client.kyc_valid_until) > new Date();
  };

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '60vh' }}>
        <CircularProgress />
      </Box>
    );
  }

  if (error || !client) {
    return (
      <Box sx={{ maxWidth: 800, mx: 'auto', py: 4 }}>
        <Alert severity="error" sx={{ mb: 3 }}>
          {error || 'Client not found'}
        </Alert>
        <Button startIcon={<ArrowBack />} onClick={() => navigate('/agent')}>
          Back to Dashboard
        </Button>
      </Box>
    );
  }

  return (
    <Box sx={{ maxWidth: 1200, mx: 'auto', py: 4, px: { xs: 2, md: 0 }, width: '100%' }}>
      {/* Header */}
      <Box sx={{ mb: 4 }}>
        <Button
          startIcon={<ArrowBack />}
          onClick={() => navigate('/agent')}
          sx={{ mb: 2 }}
        >
          Back to Dashboard
        </Button>

        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          justifyContent="space-between"
          alignItems={{ xs: 'flex-start', sm: 'flex-start' }}
          gap={2}
        >
          <Box>
            <Typography variant="h4" sx={{ fontWeight: 700, mb: 1, fontSize: { xs: '1.5rem', sm: '2rem' } }}>
              {client.first_name || client.last_name
                ? `${client.first_name || ''} ${client.last_name || ''}`.trim()
                : client.email}
            </Typography>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
              {getKycStatusIcon(client.kyc_status)}
              <Chip
                label={client.kyc_status}
                color={getKycStatusColor(client.kyc_status) as any}
                size="small"
              />
              {isKycValid(client) && (
                <Chip
                  label="Valid"
                  color="success"
                  size="small"
                  variant="outlined"
                />
              )}
            </Stack>
          </Box>

          {client.kyc_status === 'PASSED' ? (
            <Button
              variant="contained"
              startIcon={<Assignment />}
              onClick={() => navigate(`/agent/applications/new?clientId=${client.id}`)}
              sx={{ width: { xs: '100%', sm: 'auto' }, flexShrink: 0 }}
            >
              Create Application
            </Button>
          ) : (
            <Button
              variant="outlined"
              startIcon={<Assignment />}
              disabled
              sx={{ width: { xs: '100%', sm: 'auto' }, flexShrink: 0 }}
            >
              Complete KYC to Create Application
            </Button>
          )}
        </Stack>
      </Box>

      {/* Client Information */}
      <Stack spacing={3} sx={{ mb: 4 }}>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={3}>
          <Box sx={{ flex: 1 }}>
            <Card>
              <CardContent>
                <Typography variant="h6" sx={{ mb: 2, fontWeight: 600 }}>
                  Contact Information
                </Typography>
                <Stack spacing={2}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Email color="action" />
                    <Box>
                      <Typography variant="body2" color="text.secondary">
                        Email
                      </Typography>
                      <Typography variant="body1">{client.email}</Typography>
                    </Box>
                  </Box>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Phone color="action" />
                    <Box>
                      <Typography variant="body2" color="text.secondary">
                        Phone
                      </Typography>
                      <Typography variant="body1">{client.cell_phone || '-'}</Typography>
                    </Box>
                  </Box>
                </Stack>
              </CardContent>
            </Card>
          </Box>

          <Box sx={{ flex: 1 }}>
            <Card>
              <CardContent>
                <Typography variant="h6" sx={{ mb: 2, fontWeight: 600 }}>
                  KYC Information
                </Typography>
                <Stack spacing={2}>
                  <Box>
                    <Typography variant="body2" color="text.secondary">
                      Status
                    </Typography>
                    <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 0.5 }}>
                      {getKycStatusIcon(client.kyc_status)}
                      <Typography variant="body1">{client.kyc_status}</Typography>
                    </Stack>
                  </Box>
                  {client.kyc_passed_at && (
                    <Box>
                      <Typography variant="body2" color="text.secondary">
                        Verified On
                      </Typography>
                      <Typography variant="body1">
                        {formatDateTimeDMY(client.kyc_passed_at)}
                      </Typography>
                    </Box>
                  )}
                  {client.kyc_valid_until && (
                    <Box>
                      <Typography variant="body2" color="text.secondary">
                        Valid Until
                      </Typography>
                      <Typography variant="body1">
                        {formatDateTimeDMY(client.kyc_valid_until)}
                      </Typography>
                    </Box>
                  )}
                  
                  {/* KYC Action Buttons */}
                  <Box sx={{ mt: 2, display: 'flex', flexDirection: 'column', gap: 1 }}>
                    {client.kyc_status === 'PASSED' ? (
                      <Button
                        variant="outlined"
                        color="primary"
                        startIcon={<VerifiedUser />}
                        onClick={() => navigate(`/agent/clients/${client.id}/kyc`)}
                        sx={{ width: '100%' }}
                      >
                        View KYC Details
                      </Button>
                    ) : (
                      <Button
                        variant="contained"
                        color="primary"
                        onClick={() => navigate(`/agent/kyc-wizard?clientId=${client.id}`)}
                        sx={{ width: '100%' }}
                      >
                        {client.kyc_status === 'NONE' ? 'Start KYC Process' : 'Continue KYC Process'}
                      </Button>
                    )}
                    {client.kyc_status !== 'NONE' && (
                      <Button
                        variant="outlined"
                        color="error"
                        startIcon={<RestartAlt />}
                        onClick={() => { setResetError(null); setResetDialogOpen(true); }}
                        sx={{ width: '100%' }}
                      >
                        Reset KYC
                      </Button>
                    )}
                  </Box>
                  
                  {/* KYC Status Messages */}
                  {client.kyc_status === 'NONE' && (
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                      Client needs to complete KYC verification
                    </Typography>
                  )}
                  {client.kyc_status === 'ATTACHED' && (
                    <Typography variant="body2" color="warning.main" sx={{ mt: 1 }}>
                      Documents uploaded - KYC form completion needed
                    </Typography>
                  )}
                  {client.kyc_status === 'IN_PROGRESS' && (
                    <Typography variant="body2" color="warning.main" sx={{ mt: 1 }}>
                      KYC process in progress - continue form completion
                    </Typography>
                  )}
                  {client.kyc_status === 'FAILED' && (
                    <Typography variant="body2" color="error.main" sx={{ mt: 1 }}>
                      KYC verification failed - restart process needed
                    </Typography>
                  )}
                  {client.kyc_status === 'PASSED' && (
                    <Typography variant="body2" color="success.main" sx={{ mt: 1 }}>
                      KYC verification completed successfully
                    </Typography>
                  )}
                </Stack>
              </CardContent>
            </Card>
          </Box>
        </Stack>

        <Card>
          <CardContent>
            <Typography variant="h6" sx={{ mb: 2, fontWeight: 600 }}>
              Account Details
            </Typography>
            <Stack spacing={2}>
              <Box>
                <Typography variant="body2" color="text.secondary">
                  Client ID
                </Typography>
                <Typography variant="body1" sx={{ fontFamily: 'monospace' }}>
                  {client.id}
                </Typography>
              </Box>
              <Box>
                <Typography variant="body2" color="text.secondary">
                  Created
                </Typography>
                <Typography variant="body1">
                  {formatDateTimeDMY(client.created_at)}
                </Typography>
              </Box>
              <Box>
                <Typography variant="body2" color="text.secondary">
                  Last Updated
                </Typography>
                <Typography variant="body1">
                  {formatDateTimeDMY(client.updated_at)}
                </Typography>
              </Box>
            </Stack>
          </CardContent>
        </Card>
      </Stack>

      {/* Reset KYC error alert */}
      {resetError && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setResetError(null)}>
          {resetError}
        </Alert>
      )}

      {/* Reset KYC confirmation dialog */}
      <Dialog open={resetDialogOpen} onClose={() => !resetLoading && setResetDialogOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Reset KYC for {client.first_name || client.email}?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            This will permanently delete all KYC documents, identity data, and the KYC certificate for this client.
            The client will need to restart the KYC process from scratch.
          </DialogContentText>
          <DialogContentText sx={{ mt: 1, fontWeight: 600 }}>
            This action cannot be undone.
          </DialogContentText>
          {resetError && (
            <Alert severity="error" sx={{ mt: 2 }}>
              {resetError}
            </Alert>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setResetDialogOpen(false)} disabled={resetLoading}>
            Cancel
          </Button>
          <Button
            onClick={handleResetKyc}
            color="error"
            variant="contained"
            disabled={resetLoading}
            startIcon={resetLoading ? <CircularProgress size={16} color="inherit" /> : <RestartAlt />}
          >
            {resetLoading ? 'Resetting…' : 'Reset KYC'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Applications */}
      <Paper sx={{ p: 3 }}>
        <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 2 }}>
          <Typography variant="h6" sx={{ fontWeight: 600 }}>
            Applications ({applications.length})
          </Typography>
          <FormControlLabel
            control={
              <Switch
                checked={showCancelled}
                onChange={(e) => setShowCancelled(e.target.checked)}
                size="small"
              />
            }
            label="Show cancelled"
            labelPlacement="start"
          />
        </Stack>

        {applications.length === 0 ? (
          <Box sx={{ textAlign: 'center', py: 4 }}>
            <Assignment sx={{ fontSize: 64, color: 'text.secondary', mb: 2 }} />
            <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
              No applications yet
            </Typography>
            {client.kyc_status === 'PASSED' && (
              <Stack direction="row" spacing={2} justifyContent="center">
                <Button
                  variant="contained"
                  startIcon={<Assignment />}
                  onClick={() => navigate(`/agent/applications/new?clientId=${client.id}`)}
                >
                  Create New Application
                </Button>
                {applications.some(app => ['DRAFT', 'APPLICATION'].includes(app.status)) && (
                  <Button
                    variant="outlined"
                    startIcon={<Edit />}
                    onClick={() => {
                      const draftApp = applications.find(app => ['DRAFT', 'APPLICATION'].includes(app.status));
                      if (draftApp) {
                        navigate(`/agent/applications/${draftApp.id}/edit`);
                      }
                    }}
                  >
                    Continue Draft
                  </Button>
                )}
              </Stack>
            )}
            {client.kyc_status !== 'PASSED' && (
              <Typography variant="body2" color="text.secondary">
                Complete KYC verification to create applications
              </Typography>
            )}
          </Box>
        ) : (
          <>
            {/* Mobile card list — shown only on xs */}
            <Stack sx={{ display: { xs: 'flex', sm: 'none' }, flexDirection: 'column', gap: 1 }}>
              {applications.map((app) => (
                <Card key={app.id} variant="outlined">
                  <CardContent sx={{ pb: '12px !important', pt: 1.5, px: 2 }}>
                    <Stack direction="row" justifyContent="space-between" alignItems="flex-start" mb={0.5}>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {app.productName || app.product_name || '-'}
                      </Typography>
                      <Chip
                        label={getStatusLabel(app.status)}
                        color={getStatusColor(app.status) as any}
                        size="small"
                        variant="outlined"
                      />
                    </Stack>
                    {app.product_key && (
                      <Typography variant="caption" color="text.secondary" display="block" mb={0.5}>
                        {app.product_key}
                      </Typography>
                    )}
                    <Typography variant="caption" color="text.secondary" display="block" mb={1}>
                      Created: {formatDateDMY(app.createdAt || app.created_at)}
                    </Typography>
                    <Stack direction="row" spacing={1}>
                      {['DRAFT', 'APPLICATION', 'RETURNED', 'PENDING_CORRECTION'].includes(app.status) && (
                        <Button
                          size="small"
                          variant="contained"
                          color="primary"
                          onClick={() => navigate(`/agent/applications/${app.id}/edit`)}
                          fullWidth
                        >
                          Continue
                        </Button>
                      )}
                      <Button
                        size="small"
                        variant="outlined"
                        onClick={() => navigate(`/agent/applications/${app.id}`)}
                        fullWidth
                      >
                        View
                      </Button>
                    </Stack>
                  </CardContent>
                </Card>
              ))}
            </Stack>

            {/* Desktop table — hidden on xs */}
            <TableContainer sx={{ display: { xs: 'none', sm: 'block' } }}>
              <Table>
                <TableHead>
                  <TableRow>
                    <TableCell>ID</TableCell>
                    <TableCell>Product</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Created</TableCell>
                    <TableCell>Submitted</TableCell>
                    <TableCell>Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {applications.map((app) => (
                    <TableRow key={app.id} hover>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontFamily: 'monospace' }}>
                          #{app.id}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Box>
                          <Typography variant="body2" sx={{ fontWeight: 500 }}>
                            {app.productName || app.product_name || '-'}
                          </Typography>
                          {app.product_key && (
                            <Typography variant="caption" color="text.secondary">
                              {app.product_key}
                            </Typography>
                          )}
                        </Box>
                      </TableCell>
                      <TableCell>
                        <Chip
                          label={getStatusLabel(app.status)}
                          color={getStatusColor(app.status) as any}
                          size="small"
                          variant="outlined"
                        />
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2">
                          {formatDateDMY(app.createdAt || app.created_at)}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {(formatDateTimeDMY(app.createdAt || app.created_at) || '').split(' ')[1] || ''}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        {(app.submittedAt || app.submitted_at) ? (
                          <>
                            <Typography variant="body2">
                              {formatDateDMY(app.submittedAt || app.submitted_at!)}
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                              {(formatDateTimeDMY(app.submittedAt || app.submitted_at!) || '').split(' ')[1] || ''}
                            </Typography>
                          </>
                        ) : (
                          <Typography variant="body2" color="text.secondary">-</Typography>
                        )}
                      </TableCell>
                      <TableCell>
                        <Stack direction="row" spacing={1}>
                          {['DRAFT', 'APPLICATION', 'RETURNED', 'PENDING_CORRECTION'].includes(app.status) && (
                            <Button
                              size="small"
                              variant="contained"
                              color="primary"
                              onClick={() => navigate(`/agent/applications/${app.id}/edit`)}
                            >
                              Continue
                            </Button>
                          )}
                          <Button
                            size="small"
                            variant="outlined"
                            onClick={() => navigate(`/agent/applications/${app.id}`)}
                          >
                            View
                          </Button>
                        </Stack>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </>
        )}
      </Paper>
    </Box>
  );
}


