import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { 
  Box, 
  Typography, 
  Alert,
  Button,
  Stack,
  Card,
  CardContent,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  Chip,
  IconButton,
  Tooltip,
  Tabs,
  Tab,
  TextField,
  FormControl,
  InputLabel,
  Select,
  MenuItem
} from '@mui/material';
import { 
  PersonAdd, 
  Assignment, 
  Visibility
} from '@mui/icons-material';
import { useAuthStore, isAgent } from '../app/auth';
import { AgentApi, ProductsApi } from '../lib/api';
import logger from '../lib/logger';
import { getStatusColor, getStatusLabel } from '../lib/statusHelpers';

interface Client {
  id: string;
  email: string;
  cellPhone?: string;
  onboardedByAgentId?: string;
  kycStatus: 'NONE' | 'PENDING' | 'PASSED' | 'FAILED' | 'PENDING_REVIEW' | 'ATTACHED' | 'IN_PROGRESS';
  kycPassedAt?: string;
  kycValidUntil?: string;
  lastKycSessionId?: string;
  createdAt: string;
  updatedAt: string;
  // Note: firstName and lastName are not provided by the API - would need separate call to get user details
  firstName?: string;
  lastName?: string;
}

interface AgentApplication {
  id: string;
  clientId: string;
  productId: number;
  productName?: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  clientEmail?: string;
  clientPhone?: string;
  clientFirstName?: string;
  clientLastName?: string;
}

export function AgentDashboardPage() {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const [clients, setClients] = useState<Client[]>([]);
  const [applications, setApplications] = useState<AgentApplication[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState(0);

  // Filter state
  const [clientFilters, setClientFilters] = useState({
    search: '',
    kycStatus: '',
  });

  const [appFilters, setAppFilters] = useState({
    productKey: '',
    status: '',
    fromDate: '',
    toDate: '',
    clientName: '',
  });

  // Load products for filtering
  const { data: products = [] } = useQuery({
    queryKey: ['products'],
    queryFn: async () => {
      const result = await ProductsApi.list();
      return result || [];
    },
  });

  // Check if user is an agent
  if (!user || !isAgent(user)) {
    return (
      <Box sx={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Alert severity="error">Access denied. Agent privileges required.</Alert>
      </Box>
    );
  }

  useEffect(() => {
    loadClients();
  }, [clientFilters]);

  useEffect(() => {
    loadApplications();
  }, [appFilters]);

  const loadClients = async () => {
    setError(null);
    
    try {
      const response = await AgentApi.listClients(clientFilters);
      setClients(response.data.clients || []);
      logger.agent('Clients loaded', { count: response.data.clients?.length || 0 });
    } catch (err: any) {
      logger.error('AGENT', 'Failed to load clients', { error: err });
      setError('Failed to load clients');
    }
  };

  const loadApplications = async () => {
    try {
      const response = await AgentApi.listApplications(appFilters);
      const apps = Array.isArray(response.data) ? response.data : (response.data?.applications || []);
      
      // Map snake_case to camelCase for compatibility with table
      const mappedApps = apps.map((app: any) => ({
        ...app,
        productName: app.product_name || app.productName,
        productId: app.product_id || app.productId,
        clientId: app.client_id || app.clientId || app.clientUserId || app.user_id,
        clientEmail: app.client_email || app.clientEmail,
        clientPhone: app.client_phone || app.clientPhone,
        clientFirstName: app.client_first_name || app.clientFirstName,
        clientLastName: app.client_last_name || app.clientLastName,
        createdAt: app.created_at || app.createdAt,
        updatedAt: app.updated_at || app.updatedAt,
        submittedAt: app.submitted_at || app.submittedAt,
      }));
      
      setApplications(mappedApps);
      logger.agent('Applications loaded', { count: mappedApps.length });
    } catch (err: any) {
      logger.error('AGENT', 'Failed to load applications', { error: err });
      setApplications([]); // Ensure it's always an array on error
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

  const isKycValid = (client: Client) => {
    if (client.kycStatus !== 'PASSED') return false;
    if (!client.kycValidUntil) return false;
    return new Date(client.kycValidUntil) > new Date();
  };


  const stats = {
    totalClients: clients?.length || 0,
    kycCompleted: clients?.filter(c => c.kycStatus === 'PASSED').length || 0,
    applications: applications?.length || 0,
    pendingKyc: clients?.filter(c => c.kycStatus === 'PENDING' || c.kycStatus === 'NONE').length || 0,
  };

  return (
    <Box sx={{ p: { xs: 2, sm: 3 } }}>
      {/* Header */}
      <Box sx={{ mb: 4 }}>
        <Stack 
          direction={{ xs: 'column', sm: 'row' }} 
          justifyContent="space-between" 
          alignItems={{ xs: 'stretch', sm: 'flex-start' }} 
          spacing={{ xs: 2, sm: 0 }}
          sx={{ mb: 2 }}
        >
          <Box>
        <Typography variant="h4" sx={{ fontWeight: 700, mb: 1 }}>
          Agent Portal
        </Typography>
            <Typography variant="body1" sx={{ color: 'text.secondary' }}>
              Welcome back, {user.email}
            </Typography>
          </Box>
          <Button
            variant="contained"
            size="large"
            startIcon={<PersonAdd />}
            onClick={() => navigate('/agent/kyc-wizard')}
            sx={{ 
              minWidth: { xs: 'auto', sm: 200 },
              width: { xs: '100%', sm: 'auto' },
              maxWidth: '100%',
              whiteSpace: { xs: 'normal', sm: 'nowrap' },
              background: (t) => t.palette.gradients.primary,
              '&:hover': { background: (t) => t.palette.gradients.primary }
            }}
          >
            Onboard New Client
          </Button>
        </Stack>

        {/* Quick Stats */}
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <Card sx={{ flex: 1 }}>
            <CardContent>
              <Typography variant="h4" sx={{ fontWeight: 700, mb: 0.5 }}>
                {stats.totalClients}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Total Clients
              </Typography>
            </CardContent>
          </Card>
          <Card sx={{ flex: 1 }}>
            <CardContent>
              <Typography variant="h4" sx={{ fontWeight: 700, mb: 0.5, color: 'primary.main' }}>
                {stats.applications}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Applications
              </Typography>
            </CardContent>
          </Card>
        </Stack>
      </Box>

      {/* Error Display */}
      {error && (
        <Alert severity="error" sx={{ mb: 3 }} onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      {/* Tabs */}
      <Card>
        <Box sx={{ borderBottom: 1, borderColor: 'divider' }}>
          <Tabs value={activeTab} onChange={(_, v) => setActiveTab(v)}>
            <Tab label={`Clients (${clients.length})`} />
            <Tab label={`Applications (${applications.length})`} />
          </Tabs>
        </Box>

        <CardContent sx={{ p: 3 }}>
          {/* Clients Tab */}
          {activeTab === 0 && (
            <Box>
              {/* Client Filters */}
              <Card sx={{ mb: 2, p: 2 }}>
                <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                  <TextField
                    label="Search Clients"
                    placeholder="Search by name or email"
                    value={clientFilters.search}
                    onChange={(e) => setClientFilters({ ...clientFilters, search: e.target.value })}
                    size="small"
                    fullWidth
                    sx={{ flex: 1 }}
                  />
                  <FormControl size="small" sx={{ minWidth: { xs: 120, sm: 200 } }}>
                    <InputLabel>KYC Status</InputLabel>
                    <Select
                      value={clientFilters.kycStatus}
                      onChange={(e) => setClientFilters({ ...clientFilters, kycStatus: e.target.value })}
                      label="KYC Status"
                    >
                      <MenuItem value="">All Statuses</MenuItem>
                      <MenuItem value="PASSED">Passed</MenuItem>
                      <MenuItem value="PENDING">Pending</MenuItem>
                      <MenuItem value="FAILED">Failed</MenuItem>
                      <MenuItem value="NONE">None</MenuItem>
                    </Select>
                  </FormControl>
                  <Button
                    variant="outlined"
                    onClick={() => setClientFilters({ search: '', kycStatus: '' })}
                  >
                    Clear
                  </Button>
                </Stack>
              </Card>

              {clients.length === 0 ? (
                <Box sx={{ textAlign: 'center', py: 6 }}>
                  <PersonAdd sx={{ fontSize: 64, color: 'text.secondary', mb: 2 }} />
                  <Typography variant="h6" color="text.secondary" sx={{ mb: 1 }}>
                    No clients yet
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 3, maxWidth: 400, mx: 'auto' }}>
                    Start onboarding your first client by clicking the "Onboard New Client" button above. 
                    The wizard will guide you through KYC verification and application creation.
                  </Typography>
                  <Button
                    variant="contained"
                    startIcon={<PersonAdd />}
                    onClick={() => navigate('/agent/kyc-wizard')}
                  >
                    Onboard First Client
                  </Button>
                </Box>
              ) : (
                <TableContainer 
                  component={Paper} 
                  variant="outlined"
                  sx={{ overflowX: 'auto', maxWidth: '100%' }}
                >
                  <Table sx={{ minWidth: { xs: 300, sm: 600, md: 750 } }}>
                    <TableHead>
                      <TableRow>
                        <TableCell>Client</TableCell>
                        <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>Contact</TableCell>
                        <TableCell>KYC Status</TableCell>
                        <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>Created</TableCell>
                        <TableCell align="center">Actions</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {clients.map((client) => (
                        <TableRow 
                          key={client.id} 
                          hover
                          sx={{ '& td': { py: { xs: 1.5, sm: 2 } } }}
                        >
                          <TableCell>
                            <Box>
                              <Typography variant="subtitle2" sx={{ fontWeight: 600, fontSize: { xs: 14, sm: 16 } }}>
                                {client.firstName || client.lastName 
                                  ? `${client.firstName || ''} ${client.lastName || ''}`.trim()
                                  : client.email}
                              </Typography>
                              <Typography variant="body2" color="text.secondary" sx={{ fontSize: { xs: 12, sm: 14 } }}>
                                {client.email}
                              </Typography>
                            </Box>
                          </TableCell>
                          <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>
                            <Typography variant="body2">
                              {client.cellPhone || '-'}
                            </Typography>
                          </TableCell>
                          <TableCell>
                            <Stack direction="row" alignItems="center" spacing={1}>
                              <Chip 
                                label={client.kycStatus} 
                                color={getKycStatusColor(client.kycStatus) as any}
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
                          </TableCell>
                          <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>
                            <Typography variant="body2">
                              {new Date(client.createdAt).toLocaleDateString()}
                            </Typography>
                          </TableCell>
                          <TableCell align="center">
                            <Stack direction="row" spacing={1} justifyContent="center">
                              <Tooltip title="View Client Details">
                                <IconButton 
                                  size="small"
                                  onClick={() => navigate(`/agent/clients/${client.id}`)}
                                >
                                  <Visibility />
                                </IconButton>
                              </Tooltip>
                              <Tooltip title={
                                client.kycStatus === 'PASSED' 
                                  ? 'Create Application' 
                                  : 'Complete KYC First'
                              }>
                                <span>
                                  <IconButton 
                                    size="small"
                                    color="primary"
                                    disabled={client.kycStatus !== 'PASSED'}
                                    onClick={() => navigate(`/agent/applications/new?clientId=${client.id}`)}
                                  >
                                    <Assignment />
                                  </IconButton>
                                </span>
                              </Tooltip>
                            </Stack>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </Box>
          )}

          {/* Applications Tab */}
          {activeTab === 1 && (
            <Box>
              {/* Application Filters */}
              <Card sx={{ mb: 2, p: 2 }}>
                <Stack spacing={2}>
                  <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                    <TextField
                      label="Client Name"
                      placeholder="Search by client name"
                      value={appFilters.clientName}
                      onChange={(e) => setAppFilters({ ...appFilters, clientName: e.target.value })}
                      size="small"
                      fullWidth
                      sx={{ flex: 1 }}
                    />
                    <FormControl size="small" sx={{ minWidth: { xs: 120, sm: 200 } }}>
                      <InputLabel>Product</InputLabel>
                      <Select
                        value={appFilters.productKey}
                        onChange={(e) => setAppFilters({ ...appFilters, productKey: e.target.value })}
                        label="Product"
                      >
                        <MenuItem value="">All Products</MenuItem>
                        {products.map((product) => (
                          <MenuItem key={product.key} value={product.key}>
                            {product.name}
                          </MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                    <FormControl size="small" sx={{ minWidth: { xs: 120, sm: 200 } }}>
                      <InputLabel>Status</InputLabel>
                      <Select
                        value={appFilters.status}
                        onChange={(e) => setAppFilters({ ...appFilters, status: e.target.value })}
                        label="Status"
                      >
                        <MenuItem value="">All Statuses</MenuItem>
                        <MenuItem value="DRAFT">Draft</MenuItem>
                        <MenuItem value="SUBMITTED">Submitted</MenuItem>
                        <MenuItem value="PENDING_CORRECTION">Corrections Required</MenuItem>
                        <MenuItem value="UNDER_REVIEW">Under Review</MenuItem>
                        <MenuItem value="APPROVED">Approved</MenuItem>
                        <MenuItem value="OFFERED">Offer Made</MenuItem>
                        <MenuItem value="ACCEPTED">Accepted</MenuItem>
                        <MenuItem value="REJECTED">Rejected</MenuItem>
                        <MenuItem value="DECLINED">Declined</MenuItem>
                        <MenuItem value="PROCESSING">Processing</MenuItem>
                        <MenuItem value="FULFILLMENT">Fulfillment</MenuItem>
                        <MenuItem value="DISBURSEMENT">Disbursed</MenuItem>
                      </Select>
                    </FormControl>
                  </Stack>
                  <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                    <TextField
                      label="From Date"
                      type="date"
                      value={appFilters.fromDate}
                      onChange={(e) => setAppFilters({ ...appFilters, fromDate: e.target.value })}
                      InputLabelProps={{ shrink: true }}
                      size="small"
                      fullWidth
                      sx={{ flex: 1 }}
                    />
                    <TextField
                      label="To Date"
                      type="date"
                      value={appFilters.toDate}
                      onChange={(e) => setAppFilters({ ...appFilters, toDate: e.target.value })}
                      InputLabelProps={{ shrink: true }}
                      size="small"
                      fullWidth
                      sx={{ flex: 1 }}
                    />
                    <Button
                      variant="outlined"
                      onClick={() => setAppFilters({ productKey: '', status: '', fromDate: '', toDate: '', clientName: '' })}
                      sx={{ minWidth: { xs: 100, sm: 150 } }}
                    >
                      Clear Filters
                    </Button>
                  </Stack>
                </Stack>
              </Card>

              {applications.length === 0 ? (
                <Box sx={{ textAlign: 'center', py: 6 }}>
                  <Assignment sx={{ fontSize: 64, color: 'text.secondary', mb: 2 }} />
                  <Typography variant="h6" color="text.secondary" sx={{ mb: 1 }}>
                    No applications yet
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 3, maxWidth: 400, mx: 'auto' }}>
                    Applications will appear here after you complete the client onboarding process.
                  </Typography>
                </Box>
              ) : (
                <TableContainer 
                  component={Paper} 
                  variant="outlined"
                  sx={{ overflowX: 'auto', maxWidth: '100%' }}
                >
                  <Table sx={{ minWidth: { xs: 400, sm: 650, md: 800 } }}>
                    <TableHead>
                      <TableRow>
                        <TableCell>Application ID</TableCell>
                        <TableCell>Product</TableCell>
                        <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>Client</TableCell>
                        <TableCell>Status</TableCell>
                        <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>Created</TableCell>
                        <TableCell align="center">Actions</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {(Array.isArray(applications) ? applications : []).map((app) => (
                        <TableRow 
                          key={app.id} 
                          hover
                          sx={{ '& td': { py: { xs: 1.5, sm: 2 } } }}
                        >
                          <TableCell>
                            <Typography variant="subtitle2" sx={{ fontWeight: 600, fontSize: { xs: 14, sm: 16 } }}>
                              #{app.id}
                            </Typography>
                          </TableCell>
                          <TableCell>
                            <Typography variant="body2" sx={{ fontSize: { xs: 13, sm: 14 } }}>
                              {app.productName || `Product ${app.productId}`}
                            </Typography>
                          </TableCell>
                          <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>
                            <Box>
                              <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                                {app.clientFirstName || app.clientLastName
                                  ? `${app.clientFirstName || ''} ${app.clientLastName || ''}`.trim()
                                  : app.clientEmail || '-'}
                              </Typography>
                              {(app.clientFirstName || app.clientLastName) && app.clientEmail && (
                                <Typography variant="body2" color="text.secondary">
                                  {app.clientEmail}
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
                          <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>
                            <Typography variant="body2">
                              {new Date(app.createdAt).toLocaleDateString()}
                            </Typography>
                          </TableCell>
                          <TableCell align="center">
                            <Tooltip title="View Application">
                              <IconButton 
                                size="small"
                                onClick={() => navigate(`/agent/applications/${app.id}`)}
                              >
                                <Visibility />
                              </IconButton>
                            </Tooltip>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </Box>
          )}
        </CardContent>
      </Card>

      {/* Help Text */}
      <Alert severity="info" sx={{ mt: 3 }}>
        <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 0.5 }}>
          Quick Start Guide
        </Typography>
        <Typography variant="body2">
          <strong>1.</strong> Click "Onboard New Client" to start the complete client onboarding process<br/>
          <strong>2.</strong> The wizard guides you through: Client creation → KYC verification → KYC form → Application creation → Submit<br/>
          <strong>3.</strong> After onboarding, you can create additional applications for verified clients from the Clients tab
        </Typography>
      </Alert>
    </Box>
  );
}
