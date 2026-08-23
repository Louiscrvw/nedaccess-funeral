import { useState, useEffect, useRef, useCallback } from 'react';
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
  TablePagination,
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
  MenuItem,
  Grid,
  Skeleton,
  LinearProgress,
  ToggleButton,
  ToggleButtonGroup
} from '@mui/material';
import { 
  PersonAdd, 
  Assignment, 
  Visibility,
  BarChart as BarChartIcon,
  People as PeopleIcon,
  Description as DescriptionIcon,
  HourglassEmpty as PendingIcon,
  AccountCircle as AccountCircleIcon,
} from '@mui/icons-material';
import { BarChart, LineChart, PieChart } from '@mui/x-charts';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import dayjs from 'dayjs';
import { useAuthStore, isAgent } from '../app/auth';
import { AgentApi, ProductsApi, WorkflowApi, AgentProfileApi } from '../lib/api';
import logger from '../lib/logger';
import { getStatusColor, getStatusLabel } from '../lib/statusHelpers';
import { formatDateDMY } from '../lib/date';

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

// ─────────────────────────────────────────────────────────────────────────────
// Agent My Stats Component
// ─────────────────────────────────────────────────────────────────────────────

const fmt = new Intl.NumberFormat('en-NA');
function formatNAD(n: number) {
  if (n >= 1_000_000) return `N$${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `N$${(n / 1_000).toFixed(0)}k`;
  return `N$${fmt.format(n)}`;
}

function AgentMyStats() {
  const [trendPeriod, setTrendPeriod] = useState<'30' | '60' | '90'>('30');

  const from = dayjs().subtract(Number(trendPeriod), 'day').toISOString();
  const to = dayjs().toISOString();

  const statsQ = useQuery({
    queryKey: ['agent', 'dashboard-stats', trendPeriod],
    queryFn: () => AgentApi.getDashboardStats({ from, to }).then(r => r.data),
  });

  const data = statsQ.data;

  if (statsQ.isLoading) {
    return (
      <Stack spacing={2}>
        <Skeleton variant="rectangular" height={80} />
        <Skeleton variant="rectangular" height={240} />
        <Skeleton variant="rectangular" height={200} />
      </Stack>
    );
  }

  if (statsQ.isError) {
    return (
      <Alert
        severity="error"
        action={<Button size="small" onClick={() => statsQ.refetch()}>Retry</Button>}
      >
        Failed to load your stats.
      </Alert>
    );
  }

  if (!data) return null;

  const STATUS_COLOURS: Record<string, string> = {
    APPLICATION: '#9e9e9e', SUBMITTED: '#1976d2', UNDER_REVIEW: '#f57c00',
    APPROVED: '#2e7d32', OFFERED: '#00bcd4', ACCEPTED: '#3f51b5',
    COMPLETED: '#2e7d32', CREDIT_DECLINED: '#c62828', OFFER_REJECTED: '#ad1457', OFFER_EXPIRED: '#ad1457',
    CANCELLED: '#546e7a',
  };

  return (
    <LocalizationProvider dateAdapter={AdapterDayjs}>
      <Stack spacing={3}>
        {/* Period selector */}
        <Stack direction="row" justifyContent="flex-end">
          <ToggleButtonGroup
            size="small"
            value={trendPeriod}
            exclusive
            onChange={(_, v) => v && setTrendPeriod(v)}
          >
            <ToggleButton value="30">Last 30 days</ToggleButton>
            <ToggleButton value="60">Last 60 days</ToggleButton>
            <ToggleButton value="90">Last 90 days</ToggleButton>
          </ToggleButtonGroup>
        </Stack>

        {/* KPI Row */}
        <Grid container spacing={2}>
          {[
            { label: 'Total Applications', value: fmt.format(data.totals.total) },
            { label: 'Submitted', value: fmt.format(data.totals.submitted) },
            { label: 'Approved', value: fmt.format(data.totals.approved), color: 'success.main' },
            { label: 'Approval Rate', value: `${data.totals.approval_rate}%`, color: data.totals.approval_rate >= 50 ? 'success.main' : 'error.main' },
            { label: 'Requested Value', value: formatNAD(data.requestedLoanValue) },
            { label: 'Approved Value', value: formatNAD(data.approvedLoanValue), color: 'success.main' },
          ].map((kpi) => (
            <Grid key={kpi.label} size={{ xs: 12, sm: 6, md: 4 }}>
              <Paper variant="outlined" sx={{ p: 2, height: '100%' }}>
                <Typography variant="caption" color="text.secondary" textTransform="uppercase" fontWeight={600} letterSpacing={0.5}>
                  {kpi.label}
                </Typography>
                <Typography variant="h5" fontWeight={700} color={kpi.color ?? 'text.primary'} mt={0.5}>
                  {kpi.value}
                </Typography>
              </Paper>
            </Grid>
          ))}
        </Grid>

        {/* My Submissions Over Time */}
        <Card variant="outlined">
          <CardContent>
            <Typography variant="subtitle1" fontWeight={600} mb={1}>My Submissions Over Time</Typography>
            {data.trend.length === 0 ? (
              <Typography color="text.secondary" textAlign="center" py={4}>No data for this period.</Typography>
            ) : (
              <LineChart
                height={240}
                series={[{ data: data.trend.map((d: any) => d.count), label: 'Applications', color: '#1976d2', curve: 'natural', area: true }]}
                xAxis={[{ data: data.trend.map((d: any) => d.day), scaleType: 'point', tickLabelStyle: { fontSize: 11 } }]}
              />
            )}
          </CardContent>
        </Card>

        <Grid container spacing={2}>
          {/* By Status */}
          <Grid size={{ xs: 12, md: 6 }}>
            <Card variant="outlined">
              <CardContent>
                <Typography variant="subtitle1" fontWeight={600} mb={1}>My Applications by Status</Typography>
                {data.byStatus.length === 0 ? (
                  <Typography color="text.secondary" textAlign="center" py={4}>No data.</Typography>
                ) : (
                  <BarChart
                    height={220}
                    series={[{ data: data.byStatus.map((s: any) => s.count), label: 'Count', color: '#1976d2' }]}
                    xAxis={[{
                      data: data.byStatus.map((s: any) => s.status),
                      scaleType: 'band',
                      tickLabelStyle: { fontSize: 10 },
                      colorMap: {
                        type: 'ordinal',
                        values: data.byStatus.map((s: any) => s.status),
                        colors: data.byStatus.map((s: any) => STATUS_COLOURS[s.status] ?? '#757575'),
                      },
                    }]}
                    sx={{ '& .MuiBarElement-root': { rx: 4 } }}
                  />
                )}
              </CardContent>
            </Card>
          </Grid>

          {/* By Product */}
          <Grid size={{ xs: 12, md: 6 }}>
            <Card variant="outlined">
              <CardContent>
                <Typography variant="subtitle1" fontWeight={600} mb={1}>My Applications by Product</Typography>
                {data.byProduct.length === 0 ? (
                  <Typography color="text.secondary" textAlign="center" py={4}>No data.</Typography>
                ) : (
                  <PieChart
                    height={220}
                    series={[{
                      data: data.byProduct.map((p: any, i: number) => ({
                        id: i, value: p.count, label: p.product_name,
                        color: ['#1976d2', '#2e7d32', '#ad1457', '#f57c00'][i % 4],
                      })),
                      innerRadius: 50,
                      paddingAngle: 2,
                      cornerRadius: 4,
                    }]}
                  />
                )}
              </CardContent>
            </Card>
          </Grid>

          {/* Loan Purpose */}
          {data.byPurpose.length > 0 && (
            <Grid size={{ xs: 12 }}>
              <Card variant="outlined">
                <CardContent>
                  <Typography variant="subtitle1" fontWeight={600} mb={1}>My Loan Purpose Distribution</Typography>
                  <BarChart
                    height={200}
                    series={[{ data: data.byPurpose.map((p: any) => p.count), label: 'Applications', color: '#1976d2' }]}
                    xAxis={[{ data: data.byPurpose.map((p: any) => p.value), scaleType: 'band', tickLabelStyle: { fontSize: 10, angle: -20 } }]}
                    sx={{ '& .MuiBarElement-root': { rx: 4 } }}
                  />
                </CardContent>
              </Card>
            </Grid>
          )}
        </Grid>
      </Stack>
    </LocalizationProvider>
  );
}

export function AgentDashboardPage() {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState(0);

  // ── Client state ──
  const [clientFilters, setClientFilters] = useState({ search: '', kycStatus: '' });
  const [debouncedClientSearch, setDebouncedClientSearch] = useState('');
  const [clientPage, setClientPage] = useState(0);
  const [clientRowsPerPage, setClientRowsPerPage] = useState(25);
  const clientSearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Application state ──
  const [appFilters, setAppFilters] = useState({ productKey: '', status: '', fromDate: '', toDate: '', clientName: '' });
  const [debouncedAppSearch, setDebouncedAppSearch] = useState('');
  const [appPage, setAppPage] = useState(0);
  const [appRowsPerPage, setAppRowsPerPage] = useState(25);
  const appSearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Debounce: client search ──
  useEffect(() => {
    if (clientSearchTimer.current) clearTimeout(clientSearchTimer.current);
    clientSearchTimer.current = setTimeout(() => {
      setDebouncedClientSearch(clientFilters.search);
      setClientPage(0);
    }, 400);
    return () => { if (clientSearchTimer.current) clearTimeout(clientSearchTimer.current); };
  }, [clientFilters.search]);

  // Reset client page when filter (non-search) changes
  useEffect(() => { setClientPage(0); }, [clientFilters.kycStatus]);

  // ── Debounce: app client name search ──
  useEffect(() => {
    if (appSearchTimer.current) clearTimeout(appSearchTimer.current);
    appSearchTimer.current = setTimeout(() => {
      setDebouncedAppSearch(appFilters.clientName);
      setAppPage(0);
    }, 400);
    return () => { if (appSearchTimer.current) clearTimeout(appSearchTimer.current); };
  }, [appFilters.clientName]);

  // Reset app page when any filter (non-search) changes
  useEffect(() => { setAppPage(0); }, [appFilters.productKey, appFilters.status, appFilters.fromDate, appFilters.toDate]);

  // ── Products for filter dropdown ──
  const { data: products = [] } = useQuery({
    queryKey: ['products'],
    queryFn: () => ProductsApi.list(),
    select: (data) => data.products ?? [],
  });

  // ── Workflow states for status filter dropdown ──
  const { data: workflowStates = [] } = useQuery({
    queryKey: ['workflow', 'states'],
    queryFn: async () => (await WorkflowApi.getStates()).data,
    staleTime: 5 * 60 * 1000,
  });

  // ── Agent profile completeness ──
  const { data: profileData } = useQuery({
    queryKey: ['agent-profile'],
    queryFn: async () => (await AgentProfileApi.getProfile()).data,
    staleTime: 2 * 60 * 1000,
  });

  const missingRequiredFields = (profileData?.definitions ?? [])
    .filter(d => d.required && !profileData?.values?.[d.field_key])
    .map(d => d.field_label);

  // ── Auth gate ──
  if (!user || !isAgent(user)) {
    return (
      <Box sx={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Alert severity="error">Access denied. Agent privileges required.</Alert>
      </Box>
    );
  }

  // ── Clients query ──
  const clientQueryParams = {
    search: debouncedClientSearch || undefined,
    kycStatus: clientFilters.kycStatus || undefined,
    page: clientPage + 1,
    size: clientRowsPerPage,
  };
  const clientsQuery = useQuery({
    queryKey: ['agentClients', clientQueryParams],
    queryFn: async () => {
      const response = await AgentApi.listClients(clientQueryParams);
      return response.data as { clients: Client[]; total: number; page: number; size: number };
    },
    placeholderData: (prev) => prev,
  });
  const clients = clientsQuery.data?.clients ?? [];
  const clientTotal = clientsQuery.data?.total ?? 0;

  // ── Applications query ──
  const appQueryParams = {
    clientName: debouncedAppSearch || undefined,
    productKey: appFilters.productKey || undefined,
    status: appFilters.status || undefined,
    fromDate: appFilters.fromDate || undefined,
    toDate: appFilters.toDate || undefined,
    page: appPage + 1,
    size: appRowsPerPage,
  };
  const appsQuery = useQuery({
    queryKey: ['agentApplications', appQueryParams],
    queryFn: async () => {
      const response = await AgentApi.listApplications(appQueryParams);
      const data = response.data;
      const apps = Array.isArray(data) ? data : (data?.applications || []);
      const mapped: AgentApplication[] = apps.map((app: any) => ({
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
      return { applications: mapped, total: data?.total ?? mapped.length };
    },
    placeholderData: (prev) => prev,
  });
  const applications = appsQuery.data?.applications ?? [];
  const appTotal = appsQuery.data?.total ?? 0;

  // ── Pending corrections count (separate query so it's not affected by active filters) ──
  const pendingCorrectionQuery = useQuery({
    queryKey: ['agentPendingCorrections'],
    queryFn: async () => {
      const response = await AgentApi.listApplications({ status: 'PENDING_CORRECTION', page: 1, size: 1 });
      const data = response.data;
      return data?.total ?? 0;
    },
    refetchInterval: 60_000,
  });
  const pendingCorrectionCount: number = pendingCorrectionQuery.data ?? 0;

  // ── Helpers ──
  const getKycStatusColor = (status: string) => {
    switch (status) {
      case 'PASSED': return 'success';
      case 'FAILED': return 'error';
      case 'PENDING':
      case 'PENDING_REVIEW':
      case 'ATTACHED':
      case 'IN_PROGRESS':
        return 'warning';
      default: return 'secondary';
    }
  };

  const isKycValid = (client: Client) => {
    if (client.kycStatus !== 'PASSED' || !client.kycValidUntil) return false;
    return new Date(client.kycValidUntil) > new Date();
  };

  // ── Stat card component ──
  const StatCard = ({ icon, value, label, color }: { icon: React.ReactNode; value: number | string; label: string; color: string }) => (
    <Card sx={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
      <CardContent sx={{ display: 'flex', alignItems: 'center', gap: 2, py: 2.5 }}>
        <Box sx={{
          width: 48, height: 48, borderRadius: 2, display: 'flex', alignItems: 'center', justifyContent: 'center',
          bgcolor: `${color}.50`, color: `${color}.main`,
        }}>
          {icon}
        </Box>
        <Box>
          <Typography variant="h4" sx={{ fontWeight: 700, lineHeight: 1.2 }}>{value}</Typography>
          <Typography variant="body2" color="text.secondary">{label}</Typography>
        </Box>
      </CardContent>
    </Card>
  );

  return (
    <Box sx={{ p: { xs: 2, sm: 3 } }}>
      {/* Header */}
      <Box sx={{ mb: 3 }}>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          justifyContent="space-between"
          alignItems={{ xs: 'stretch', sm: 'center' }}
          spacing={{ xs: 2, sm: 0 }}
          sx={{ mb: 3 }}
        >
          <Box>
            <Typography variant="h4" sx={{ fontWeight: 700, mb: 0.5 }}>Agent Portal</Typography>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>Welcome back, {user.email}</Typography>
          </Box>
          <Button
            variant="contained"
            size="large"
            startIcon={<PersonAdd />}
            onClick={() => navigate('/agent/kyc-wizard')}
            sx={{
              minWidth: { xs: 'auto', sm: 200 },
              width: { xs: '100%', sm: 'auto' },
              whiteSpace: 'nowrap',
              background: (t) => t.palette.gradients.primary,
              '&:hover': { background: (t) => t.palette.gradients.primary },
            }}
          >
            Onboard New Client
          </Button>
        </Stack>

        {/* Quick Stats */}
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <StatCard icon={<PeopleIcon />} value={clientTotal} label="Total Clients" color="primary" />
          <StatCard icon={<DescriptionIcon />} value={appTotal} label="Applications" color="info" />
          <StatCard icon={<PendingIcon />} value={applications.filter(a => !['COMPLETED', 'OFFER_REJECTED', 'OFFER_EXPIRED', 'CREDIT_DECLINED', 'CANCELLED', 'DISBURSEMENT'].includes(a.status)).length} label="In Progress" color="warning" />
        </Stack>
      </Box>

      {/* Incomplete profile banner */}
      {missingRequiredFields.length > 0 && (
        <Alert
          severity="warning"
          icon={<AccountCircleIcon />}
          sx={{ mb: 3 }}
          action={
            <Button
              color="inherit"
              size="small"
              variant="outlined"
              onClick={() => navigate('/agent/profile')}
            >
              Complete Profile
            </Button>
          }
        >
          <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
            Your agent profile is incomplete
          </Typography>
          <Typography variant="body2">
            The following required fields are missing: <strong>{missingRequiredFields.join(', ')}</strong>. Some features may not work until your profile is complete.
          </Typography>
        </Alert>
      )}

      {/* Pending corrections badge — non-dismissible, clears automatically */}
      {pendingCorrectionCount > 0 && (
        <Alert
          severity="warning"
          sx={{ mb: 3 }}
          action={
            <Button
              color="inherit"
              size="small"
              variant="outlined"
              onClick={() => {
                setActiveTab(1);
                setAppFilters({ productKey: '', status: 'PENDING_CORRECTION', fromDate: '', toDate: '', clientName: '' });
              }}
            >
              View {pendingCorrectionCount === 1 ? 'Application' : 'Applications'}
            </Button>
          }
        >
          <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
            {pendingCorrectionCount === 1
              ? '1 application requires corrections'
              : `${pendingCorrectionCount} applications require corrections`}
          </Typography>
          <Typography variant="body2">
            Please review the correction notes and resubmit the{' '}
            {pendingCorrectionCount === 1 ? 'application' : 'applications'}.
          </Typography>
        </Alert>
      )}

      {/* Tabs */}
      <Card>
        <Box sx={{ borderBottom: 1, borderColor: 'divider' }}>
          <Tabs value={activeTab} onChange={(_, v) => setActiveTab(v)}>
            <Tab label={`Clients (${clientTotal})`} />
            <Tab label={`Applications (${appTotal})`} />
            <Tab label="My Stats" icon={<BarChartIcon fontSize="small" />} iconPosition="start" />
          </Tabs>
        </Box>

        <CardContent sx={{ p: { xs: 1.5, sm: 3 } }}>
          {/* ────────── Clients Tab ────────── */}
          {activeTab === 0 && (
            <Box>
              {/* Filters */}
              <Box sx={{ mb: 2, pb: 2, borderBottom: 1, borderColor: 'divider' }}>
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
                  <Button variant="outlined" onClick={() => setClientFilters({ search: '', kycStatus: '' })}>Clear</Button>
                </Stack>
              </Box>

              {/* Loading bar */}
              {clientsQuery.isFetching && <LinearProgress sx={{ mb: 1, borderRadius: 1 }} />}

              {!clientsQuery.isFetching && clients.length === 0 ? (
                <Box sx={{ textAlign: 'center', py: 8, bgcolor: 'action.hover', borderRadius: 2 }}>
                  <PersonAdd sx={{ fontSize: 56, color: 'text.disabled', mb: 2 }} />
                  <Typography variant="h6" color="text.secondary" sx={{ mb: 1 }}>No clients found</Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 3, maxWidth: 400, mx: 'auto' }}>
                    Start onboarding your first client by clicking "Onboard New Client" above.
                  </Typography>
                  <Button variant="contained" startIcon={<PersonAdd />} onClick={() => navigate('/agent/kyc-wizard')}>
                    Onboard First Client
                  </Button>
                </Box>
              ) : clients.length > 0 && (
                <>
                  <TableContainer component={Paper} variant="outlined" sx={{ overflowX: 'auto' }}>
                    <Table stickyHeader sx={{ minWidth: { xs: 300, sm: 600, md: 750 } }}>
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
                            onClick={() => navigate(`/agent/clients/${client.id}`)}
                            sx={{ cursor: 'pointer', '& td': { py: 1.5 } }}
                          >
                            <TableCell>
                              <Box>
                                <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                                  {client.firstName || client.lastName
                                    ? `${client.firstName || ''} ${client.lastName || ''}`.trim()
                                    : client.email}
                                </Typography>
                                <Typography variant="body2" color="text.secondary" sx={{ fontSize: 13 }}>
                                  {client.email}
                                </Typography>
                              </Box>
                            </TableCell>
                            <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>
                              <Typography variant="body2">{client.cellPhone || '-'}</Typography>
                            </TableCell>
                            <TableCell>
                              <Stack direction="row" alignItems="center" spacing={0.5}>
                                <Chip label={client.kycStatus} color={getKycStatusColor(client.kycStatus) as any} size="small" />
                                {isKycValid(client) && <Chip label="Valid" color="success" size="small" variant="outlined" />}
                              </Stack>
                            </TableCell>
                            <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>
                              <Typography variant="body2">{formatDateDMY(client.createdAt)}</Typography>
                            </TableCell>
                            <TableCell align="center" onClick={(e) => e.stopPropagation()}>
                              <Stack direction="row" spacing={0.5} justifyContent="center">
                                <Tooltip title="View Client Details">
                                  <IconButton size="small" onClick={() => navigate(`/agent/clients/${client.id}`)}>
                                    <Visibility fontSize="small" />
                                  </IconButton>
                                </Tooltip>
                                <Tooltip title={client.kycStatus === 'PASSED' ? 'Create Application' : 'Complete KYC First'}>
                                  <span>
                                    <IconButton
                                      size="small"
                                      color="primary"
                                      disabled={client.kycStatus !== 'PASSED'}
                                      onClick={() => navigate(`/agent/applications/new?clientId=${client.id}`)}
                                    >
                                      <Assignment fontSize="small" />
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
                  <TablePagination
                    component="div"
                    count={clientTotal}
                    page={clientPage}
                    onPageChange={(_, p) => setClientPage(p)}
                    rowsPerPage={clientRowsPerPage}
                    onRowsPerPageChange={(e) => { setClientRowsPerPage(parseInt(e.target.value, 10)); setClientPage(0); }}
                    rowsPerPageOptions={[10, 25, 50]}
                    sx={{ borderTop: 1, borderColor: 'divider' }}
                  />
                </>
              )}
            </Box>
          )}

          {/* ────────── Applications Tab ────────── */}
          {activeTab === 1 && (
            <Box>
              {/* Filters */}
              <Box sx={{ mb: 2, pb: 2, borderBottom: 1, borderColor: 'divider' }}>
                <Stack spacing={2}>
                  <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} alignItems="center">
                    <TextField
                      label="Client Name"
                      placeholder="Search by client name"
                      value={appFilters.clientName}
                      onChange={(e) => setAppFilters({ ...appFilters, clientName: e.target.value })}
                      size="small"
                      sx={{ flex: 1, minWidth: 0 }}
                    />
                    <FormControl size="small" sx={{ flex: 1, minWidth: 0 }}>
                      <InputLabel>Product</InputLabel>
                      <Select
                        value={appFilters.productKey}
                        onChange={(e) => setAppFilters({ ...appFilters, productKey: e.target.value })}
                        label="Product"
                      >
                        <MenuItem value="">All Products</MenuItem>
                        {products.map((product: any) => (
                          <MenuItem key={product.key} value={product.key}>{product.name}</MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                    <FormControl size="small" sx={{ flex: 1, minWidth: 0 }}>
                      <InputLabel>Status</InputLabel>
                      <Select
                        value={appFilters.status}
                        onChange={(e) => setAppFilters({ ...appFilters, status: e.target.value })}
                        label="Status"
                      >
                        <MenuItem value="">All Statuses</MenuItem>
                        {workflowStates.map(s => (
                          <MenuItem key={s.key} value={s.key}>{getStatusLabel(s.key)}</MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                  </Stack>
                  <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} alignItems="center">
                    <TextField
                      label="From Date"
                      type="date"
                      value={appFilters.fromDate}
                      onChange={(e) => setAppFilters({ ...appFilters, fromDate: e.target.value })}
                      slotProps={{ inputLabel: { shrink: true } }}
                      size="small"
                      sx={{ flex: 1, minWidth: 0 }}
                    />
                    <TextField
                      label="To Date"
                      type="date"
                      value={appFilters.toDate}
                      onChange={(e) => setAppFilters({ ...appFilters, toDate: e.target.value })}
                      slotProps={{ inputLabel: { shrink: true } }}
                      size="small"
                      sx={{ flex: 1, minWidth: 0 }}
                    />
                    <Button
                      variant="outlined"
                      onClick={() => setAppFilters({ productKey: '', status: '', fromDate: '', toDate: '', clientName: '' })}
                      sx={{ flex: 1, minWidth: 0 }}
                    >
                      Clear Filters
                    </Button>
                  </Stack>
                </Stack>
              </Box>

              {/* Loading bar */}
              {appsQuery.isFetching && <LinearProgress sx={{ mb: 1, borderRadius: 1 }} />}

              {!appsQuery.isFetching && applications.length === 0 ? (
                <Box sx={{ textAlign: 'center', py: 8, bgcolor: 'action.hover', borderRadius: 2 }}>
                  <Assignment sx={{ fontSize: 56, color: 'text.disabled', mb: 2 }} />
                  <Typography variant="h6" color="text.secondary" sx={{ mb: 1 }}>No applications found</Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 400, mx: 'auto' }}>
                    Applications will appear here after you complete the client onboarding process.
                  </Typography>
                </Box>
              ) : applications.length > 0 && (
                <>
                  <TableContainer component={Paper} variant="outlined" sx={{ overflowX: 'auto' }}>
                    <Table stickyHeader sx={{ minWidth: { xs: 400, sm: 650, md: 800 } }}>
                      <TableHead>
                        <TableRow>
                          <TableCell>ID</TableCell>
                          <TableCell>Product</TableCell>
                          <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>Client</TableCell>
                          <TableCell>Status</TableCell>
                          <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>Created</TableCell>
                          <TableCell align="center">Actions</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {applications.map((app) => (
                          <TableRow
                            key={app.id}
                            hover
                            onClick={() => navigate(`/agent/applications/${app.id}`)}
                            sx={{ cursor: 'pointer', '& td': { py: 1.5 } }}
                          >
                            <TableCell>
                              <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>#{app.id}</Typography>
                            </TableCell>
                            <TableCell>
                              <Typography variant="body2">{app.productName || `Product ${app.productId}`}</Typography>
                            </TableCell>
                            <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>
                              <Box>
                                <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                                  {app.clientFirstName || app.clientLastName
                                    ? `${app.clientFirstName || ''} ${app.clientLastName || ''}`.trim()
                                    : app.clientEmail || '-'}
                                </Typography>
                                {(app.clientFirstName || app.clientLastName) && app.clientEmail && (
                                  <Typography variant="body2" color="text.secondary" sx={{ fontSize: 13 }}>{app.clientEmail}</Typography>
                                )}
                              </Box>
                            </TableCell>
                            <TableCell>
                              <Chip label={getStatusLabel(app.status)} color={getStatusColor(app.status) as any} size="small" variant="outlined" />
                            </TableCell>
                            <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>
                              <Typography variant="body2">{formatDateDMY(app.createdAt)}</Typography>
                            </TableCell>
                            <TableCell align="center" onClick={(e) => e.stopPropagation()}>
                              <Tooltip title="View Application">
                                <IconButton size="small" onClick={() => navigate(`/agent/applications/${app.id}`)}>
                                  <Visibility fontSize="small" />
                                </IconButton>
                              </Tooltip>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                  <TablePagination
                    component="div"
                    count={appTotal}
                    page={appPage}
                    onPageChange={(_, p) => setAppPage(p)}
                    rowsPerPage={appRowsPerPage}
                    onRowsPerPageChange={(e) => { setAppRowsPerPage(parseInt(e.target.value, 10)); setAppPage(0); }}
                    rowsPerPageOptions={[10, 25, 50]}
                    sx={{ borderTop: 1, borderColor: 'divider' }}
                  />
                </>
              )}
            </Box>
          )}

          {/* My Stats Tab */}
          {activeTab === 2 && <AgentMyStats />}
        </CardContent>
      </Card>

      {/* Help Text */}
      <Alert severity="info" sx={{ mt: 3 }}>
        <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 0.5 }}>Quick Start Guide</Typography>
        <Typography variant="body2">
          <strong>1.</strong> Click "Onboard New Client" to start the complete client onboarding process<br/>
          <strong>2.</strong> The wizard guides you through: Client creation → KYC verification → KYC form → Application creation → Submit<br/>
          <strong>3.</strong> After onboarding, you can create additional applications for verified clients from the Clients tab
        </Typography>
      </Alert>
    </Box>
  );
}
