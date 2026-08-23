import { useState, useCallback, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { AdminApi, ProductsApi } from '../../lib/api';
import AdminLayout from '../../components/AdminLayout';
import {
  Box, Typography, Skeleton, Card, Chip, Table, TableHead, TableRow,
  TableCell, TableBody, TableContainer, Stack, Tabs, Tab, Button, TextField,
  FormControl, InputLabel, Select, MenuItem, TablePagination, ToggleButton,
  ToggleButtonGroup, CircularProgress, Alert, Autocomplete,
  OutlinedInput, ListItemText, Checkbox,
} from '@mui/material';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import DownloadIcon from '@mui/icons-material/Download';
import GroupIcon from '@mui/icons-material/Group';
import ArticleIcon from '@mui/icons-material/Article';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import BarChartIcon from '@mui/icons-material/BarChart';
import GavelIcon from '@mui/icons-material/Gavel';
import dayjs, { Dayjs } from 'dayjs';
import { formatDateDMY, formatDateTimeDMY } from '../../lib/date';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function downloadCSV(csvText: string, filename: string) {
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

const ALL_STATES = [
  'APPLICATION', 'SUBMITTED', 'PENDING_CORRECTION', 'UNDER_REVIEW',
  'PENDING_CREDIT_APPROVAL', 'OFFERED', 'ACCEPTED', 'FULFILLMENT',
  'COMPLETED', 'CREDIT_DECLINED', 'OFFER_REJECTED', 'OFFER_EXPIRED', 'CANCELLED', 'REFERRED',
];

const ACTIVE_STATES = [
  'APPLICATION', 'SUBMITTED', 'PENDING_CORRECTION', 'UNDER_REVIEW',
  'PENDING_CREDIT_APPROVAL', 'OFFERED', 'ACCEPTED', 'FULFILLMENT',
];

// ─── Shared: Agent Autocomplete ───────────────────────────────────────────────

interface AgentOption { id: number; name: string; email: string; }

function AgentAutocomplete({ value, onChange }: {
  value: AgentOption | null;
  onChange: (v: AgentOption | null) => void;
}) {
  const [inputValue, setInputValue] = useState('');

  const { data, isFetching } = useQuery({
    queryKey: ['agentSearch', inputValue],
    queryFn: () => AdminApi.searchAgents(inputValue).then(r => r.data.items),
    enabled: inputValue.length >= 1,
    placeholderData: (prev) => prev,
  });

  return (
    <Autocomplete<AgentOption>
      options={data ?? []}
      value={value}
      onChange={(_, v) => onChange(v)}
      inputValue={inputValue}
      onInputChange={(_, v) => setInputValue(v)}
      getOptionLabel={(o) => o.name ? `${o.name} (${o.email})` : o.email}
      isOptionEqualToValue={(a, b) => a.id === b.id}
      loading={isFetching}
      size="small"
      sx={{ minWidth: 240 }}
      renderInput={(params) => (
        <TextField
          {...params}
          label="Agent"
          placeholder="Search by name or email"
          InputProps={{
            ...params.InputProps,
            endAdornment: (
              <>
                {isFetching && <CircularProgress size={14} />}
                {params.InputProps.endAdornment}
              </>
            ),
          }}
        />
      )}
      noOptionsText={inputValue.length < 1 ? 'Type to search agents' : 'No agents found'}
    />
  );
}

// ─── Shared: Products hook ────────────────────────────────────────────────────

function useProducts() {
  const { data = [] } = useQuery({
    queryKey: ['products'],
    queryFn: () => ProductsApi.list(),
    select: (data) => data.products ?? [],
  });
  return data;
}

// ─── Tab 0: Agent Activity Summary ───────────────────────────────────────────

function AgentActivityTab({ initialAgentId }: { initialAgentId?: string }) {
  const [fromDate, setFromDate] = useState<Dayjs | null>(dayjs().subtract(30, 'day'));
  const [toDate, setToDate] = useState<Dayjs | null>(dayjs());
  const [productId, setProductId] = useState('');
  const [agent, setAgent] = useState<AgentOption | null>(null);
  const [mode, setMode] = useState<'summary' | 'detail'>('summary');
  const [page, setPage] = useState(0);
  const [rowsPerPage] = useState(25);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const products = useProducts();

  // Pre-populate agent from URL param
  useEffect(() => {
    if (!initialAgentId) return;
    AdminApi.searchAgents(initialAgentId).then(r => {
      const match = r.data.items.find(a => String(a.id) === initialAgentId);
      if (match) setAgent(match);
    }).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAgentId]);

  const filterParams = {
    fromDate: fromDate?.isValid() ? fromDate.toISOString() : undefined,
    toDate: toDate?.isValid() ? toDate.toISOString() : undefined,
    productId: productId || undefined,
    agentId: agent ? String(agent.id) : undefined,
  };

  const { data, isLoading, isError } = useQuery({
    queryKey: ['agentActivity', mode, filterParams, page],
    queryFn: () => AdminApi.getAgentActivity({
      ...filterParams,
      mode,
      offset: page * rowsPerPage,
      limit: rowsPerPage,
    }).then(r => r.data),
    placeholderData: (prev) => prev,
  });

  const handleExport = useCallback(async () => {
    setExporting(true);
    setExportError('');
    try {
      const res = await AdminApi.exportAgentActivityCSV({ ...filterParams, mode });
      downloadCSV(res.data as string, `agent-activity-${mode}-${Date.now()}.csv`);
    } catch {
      setExportError('Export failed. Please try again.');
    } finally {
      setExporting(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterParams, mode]);

  const items: any[] = data?.items ?? [];
  const total: number = mode === 'detail' ? (data?.total ?? 0) : items.length;

  return (
    <Box>
      <Card sx={{ p: 2, mb: 2 }}>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} alignItems={{ xs: 'stretch', md: 'center' }} flexWrap="wrap">
          <DatePicker label="From" value={fromDate} onChange={v => { setFromDate(v); setPage(0); }} format="DD/MM/YYYY"
            slotProps={{ textField: { size: 'small', sx: { width: 150 } } }} />
          <DatePicker label="To" value={toDate} onChange={v => { setToDate(v); setPage(0); }} format="DD/MM/YYYY"
            slotProps={{ textField: { size: 'small', sx: { width: 150 } } }} />
          <FormControl size="small" sx={{ minWidth: 160 }}>
            <InputLabel>Product</InputLabel>
            <Select value={productId} onChange={e => { setProductId(e.target.value); setPage(0); }} label="Product">
              <MenuItem value="">All</MenuItem>
              {products.map((p: any) => (
                <MenuItem key={p.id ?? p.key} value={String(p.id ?? p.key ?? '')}>{p.name}</MenuItem>
              ))}
            </Select>
          </FormControl>
          <AgentAutocomplete value={agent} onChange={v => { setAgent(v); setPage(0); }} />
        </Stack>
      </Card>

      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
        <ToggleButtonGroup size="small" exclusive value={mode} onChange={(_, v) => v && setMode(v)}>
          <ToggleButton value="summary">Summary</ToggleButton>
          <ToggleButton value="detail">Clients</ToggleButton>
        </ToggleButtonGroup>
        <Button variant="outlined" size="small"
          startIcon={exporting ? <CircularProgress size={14} /> : <DownloadIcon />}
          onClick={handleExport} disabled={exporting}>
          Export CSV
        </Button>
      </Stack>

      {exportError && <Alert severity="error" sx={{ mb: 1 }}>{exportError}</Alert>}

      <Card>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow sx={{ '& th': { bgcolor: 'action.hover', fontWeight: 700 } }}>
                {mode === 'summary' ? (
                  <>
                    <TableCell>Agent</TableCell>
                    <TableCell>Email</TableCell>
                    <TableCell align="right">Clients Onboarded</TableCell>
                    <TableCell align="right">Apps Total</TableCell>
                    <TableCell align="right">Submitted</TableCell>
                    <TableCell align="right">Approved</TableCell>
                    <TableCell align="right">Approval Rate</TableCell>
                    <TableCell align="right">Avg Hours to Decision</TableCell>
                  </>
                ) : (
                  <>
                    <TableCell>Client Name</TableCell>
                    <TableCell>Client Email</TableCell>
                    <TableCell>KYC Status</TableCell>
                    <TableCell>Onboarded</TableCell>
                    <TableCell>Agent</TableCell>
                    <TableCell align="right">App Count</TableCell>
                    <TableCell>Latest Status</TableCell>
                  </>
                )}
              </TableRow>
            </TableHead>
            <TableBody>
              {isLoading && (
                <TableRow><TableCell colSpan={mode === 'summary' ? 8 : 7} align="center" sx={{ py: 4 }}><CircularProgress size={24} /></TableCell></TableRow>
              )}
              {isError && (
                <TableRow><TableCell colSpan={mode === 'summary' ? 8 : 7} align="center" sx={{ py: 4 }}><Typography color="error">Failed to load data.</Typography></TableCell></TableRow>
              )}
              {!isLoading && !isError && items.length === 0 && (
                <TableRow><TableCell colSpan={mode === 'summary' ? 8 : 7} align="center" sx={{ py: 4 }}><Typography color="text.secondary">No data for the selected filters.</Typography></TableCell></TableRow>
              )}
              {!isLoading && !isError && mode === 'summary' && items.map((row: any) => {
                const decided = (row.apps_approved ?? 0) + (row.apps_rejected ?? 0);
                const rate = decided > 0 ? Math.round((row.apps_approved / decided) * 100) : null;
                return (
                  <TableRow key={row.agent_id} sx={{ '&:nth-of-type(odd)': { bgcolor: 'action.hover' } }}>
                    <TableCell sx={{ fontWeight: 600 }}>{row.agent_name ?? `Agent #${row.agent_id}`}</TableCell>
                    <TableCell>{row.agent_email}</TableCell>
                    <TableCell align="right">{row.clients_onboarded}</TableCell>
                    <TableCell align="right">{row.apps_total}</TableCell>
                    <TableCell align="right">{row.apps_submitted}</TableCell>
                    <TableCell align="right">{row.apps_approved}</TableCell>
                    <TableCell align="right">{rate != null ? `${rate}%` : '—'}</TableCell>
                    <TableCell align="right">{row.avg_hours_to_decision != null ? `${Number(row.avg_hours_to_decision).toFixed(1)}h` : '—'}</TableCell>
                  </TableRow>
                );
              })}
              {!isLoading && !isError && mode === 'detail' && items.map((row: any) => (
                <TableRow key={row.client_id} sx={{ '&:nth-of-type(odd)': { bgcolor: 'action.hover' } }}>
                  <TableCell>{row.client_name}</TableCell>
                  <TableCell>{row.client_email}</TableCell>
                  <TableCell><Chip size="small" label={row.kyc_status} color={row.kyc_status === 'PASSED' ? 'success' : row.kyc_status === 'FAILED' ? 'error' : 'default'} /></TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{row.onboarded_at ? formatDateDMY(row.onboarded_at) : '—'}</TableCell>
                  <TableCell>{row.agent_name ?? `Agent #${row.agent_id}`}</TableCell>
                  <TableCell align="right">{row.app_count}</TableCell>
                  <TableCell>{row.latest_app_status ? <Chip size="small" label={row.latest_app_status} /> : <Typography variant="caption" color="text.secondary">None</Typography>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
        {mode === 'detail' && (
          <TablePagination component="div" count={total} page={page}
            onPageChange={(_, p) => setPage(p)} rowsPerPage={rowsPerPage} rowsPerPageOptions={[25]} />
        )}
      </Card>
    </Box>
  );
}

// ─── Tab 1: Dormant Clients ───────────────────────────────────────────────────

function DormantClientsTab() {
  const [fromDate, setFromDate] = useState<Dayjs | null>(dayjs().subtract(30, 'day'));
  const [toDate, setToDate] = useState<Dayjs | null>(dayjs());
  const [agent, setAgent] = useState<AgentOption | null>(null);
  const [kycStatus, setKycStatus] = useState('');
  const [productId, setProductId] = useState('');
  const [mode, setMode] = useState<'summary' | 'detail'>('detail');
  const [page, setPage] = useState(0);
  const [rowsPerPage] = useState(25);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const products = useProducts();

  const filterParams = {
    fromDate: fromDate?.isValid() ? fromDate.toISOString() : undefined,
    toDate: toDate?.isValid() ? toDate.toISOString() : undefined,
    agentId: agent ? String(agent.id) : undefined,
    kycStatus: kycStatus || undefined,
    productId: productId || undefined,
  };

  const { data, isLoading, isError } = useQuery({
    queryKey: ['dormantClients', mode, filterParams, page],
    queryFn: () => AdminApi.getAgentDormantClients({ ...filterParams, mode, offset: page * rowsPerPage, limit: rowsPerPage }).then(r => r.data),
    placeholderData: (prev) => prev,
  });

  const handleExport = useCallback(async () => {
    setExporting(true); setExportError('');
    try {
      const res = await AdminApi.exportAgentDormantClientsCSV(filterParams);
      downloadCSV(res.data as string, `agent-dormant-clients-${Date.now()}.csv`);
    } catch { setExportError('Export failed. Please try again.'); }
    finally { setExporting(false); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterParams]);

  const items: any[] = data?.items ?? [];
  const total: number = mode === 'detail' ? (data?.total ?? 0) : items.length;

  return (
    <Box>
      <Card sx={{ p: 2, mb: 2 }}>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} alignItems={{ xs: 'stretch', md: 'center' }} flexWrap="wrap">
          <DatePicker label="From" value={fromDate} onChange={setFromDate} format="DD/MM/YYYY"
            slotProps={{ textField: { size: 'small', sx: { width: 150 } } }} />
          <DatePicker label="To" value={toDate} onChange={setToDate} format="DD/MM/YYYY"
            slotProps={{ textField: { size: 'small', sx: { width: 150 } } }} />
          <AgentAutocomplete value={agent} onChange={v => { setAgent(v); setPage(0); }} />
          <FormControl size="small" sx={{ minWidth: 140 }}>
            <InputLabel>KYC Status</InputLabel>
            <Select value={kycStatus} onChange={e => { setKycStatus(e.target.value); setPage(0); }} label="KYC Status">
              <MenuItem value="">All</MenuItem>
              <MenuItem value="PASSED">PASSED</MenuItem>
              <MenuItem value="FAILED">FAILED</MenuItem>
              <MenuItem value="NONE">NONE</MenuItem>
            </Select>
          </FormControl>
          <FormControl size="small" sx={{ minWidth: 160 }}>
            <InputLabel>Product</InputLabel>
            <Select value={productId} onChange={e => { setProductId(e.target.value); setPage(0); }} label="Product">
              <MenuItem value="">All</MenuItem>
              {products.map((p: any) => (
                <MenuItem key={p.id ?? p.key} value={String(p.id ?? p.key ?? '')}>{p.name}</MenuItem>
              ))}
            </Select>
          </FormControl>
        </Stack>
      </Card>

      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
        <ToggleButtonGroup size="small" exclusive value={mode} onChange={(_, v) => v && setMode(v)}>
          <ToggleButton value="summary">Summary</ToggleButton>
          <ToggleButton value="detail">Detail</ToggleButton>
        </ToggleButtonGroup>
        <Button variant="outlined" size="small"
          startIcon={exporting ? <CircularProgress size={14} /> : <DownloadIcon />}
          onClick={handleExport} disabled={exporting}>
          Export CSV
        </Button>
      </Stack>

      {exportError && <Alert severity="error" sx={{ mb: 1 }}>{exportError}</Alert>}

      <Card>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow sx={{ '& th': { bgcolor: 'action.hover', fontWeight: 700 } }}>
                {mode === 'summary' ? (
                  <><TableCell>Agent</TableCell><TableCell>Agent Email</TableCell><TableCell align="right">Dormant Clients</TableCell></>
                ) : (
                  <><TableCell>Client Name</TableCell><TableCell>Client Email</TableCell><TableCell>ID Number</TableCell><TableCell>KYC Status</TableCell><TableCell>Onboarded</TableCell><TableCell>Agent</TableCell><TableCell>Agent Email</TableCell></>
                )}
              </TableRow>
            </TableHead>
            <TableBody>
              {isLoading && <TableRow><TableCell colSpan={mode === 'summary' ? 3 : 7} align="center" sx={{ py: 4 }}><CircularProgress size={24} /></TableCell></TableRow>}
              {isError && <TableRow><TableCell colSpan={mode === 'summary' ? 3 : 7} align="center" sx={{ py: 4 }}><Typography color="error">Failed to load data.</Typography></TableCell></TableRow>}
              {!isLoading && !isError && items.length === 0 && <TableRow><TableCell colSpan={mode === 'summary' ? 3 : 7} align="center" sx={{ py: 4 }}><Typography color="text.secondary">No data for the selected filters.</Typography></TableCell></TableRow>}
              {!isLoading && !isError && mode === 'summary' && items.map((row: any) => (
                <TableRow key={row.agent_id} sx={{ '&:nth-of-type(odd)': { bgcolor: 'action.hover' } }}>
                  <TableCell>{row.agent_name ?? `Agent #${row.agent_id}`}</TableCell>
                  <TableCell>{row.agent_email}</TableCell>
                  <TableCell align="right">{row.dormant_clients}</TableCell>
                </TableRow>
              ))}
              {!isLoading && !isError && mode === 'detail' && items.map((row: any) => (
                <TableRow key={row.client_id} sx={{ '&:nth-of-type(odd)': { bgcolor: 'action.hover' } }}>
                  <TableCell>{row.client_name}</TableCell>
                  <TableCell>{row.client_email}</TableCell>
                  <TableCell>{row.id_number}</TableCell>
                  <TableCell><Chip size="small" label={row.kyc_status} color={row.kyc_status === 'PASSED' ? 'success' : row.kyc_status === 'FAILED' ? 'error' : 'default'} /></TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{row.onboarded_at ? formatDateDMY(row.onboarded_at) : '—'}</TableCell>
                  <TableCell>{row.agent_name ?? `Agent #${row.agent_id}`}</TableCell>
                  <TableCell>{row.agent_email}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
        {mode === 'detail' && (
          <TablePagination component="div" count={total} page={page}
            onPageChange={(_, p) => setPage(p)} rowsPerPage={rowsPerPage} rowsPerPageOptions={[25]} />
        )}
      </Card>
    </Box>
  );
}

// ─── Tab 2: Draft Applications ────────────────────────────────────────────────

function DraftApplicationsTab() {
  const today = dayjs();
  const [fromDate, setFromDate] = useState<Dayjs | null>(today.startOf('day'));
  const [toDate, setToDate] = useState<Dayjs | null>(today.endOf('day'));
  const [productId, setProductId] = useState('');
  const [agent, setAgent] = useState<AgentOption | null>(null);
  const [mode, setMode] = useState<'summary' | 'detail'>('detail');
  const [page, setPage] = useState(0);
  const [rowsPerPage] = useState(25);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const products = useProducts();

  const filterParams = {
    fromDate: fromDate?.isValid() ? fromDate.toISOString() : undefined,
    toDate: toDate?.isValid() ? toDate.toISOString() : undefined,
    productId: productId || undefined,
    agentId: agent ? String(agent.id) : undefined,
  };

  const { data, isLoading, isError } = useQuery({
    queryKey: ['draftAppsPerAgent', mode, filterParams, page],
    queryFn: () => AdminApi.getDraftApplicationsPerAgent({ ...filterParams, mode, offset: page * rowsPerPage, limit: rowsPerPage }).then(r => r.data),
    placeholderData: (prev) => prev,
  });

  const handleExport = useCallback(async () => {
    setExporting(true); setExportError('');
    try {
      const res = await AdminApi.exportDraftApplicationsPerAgentCSV(filterParams);
      downloadCSV(res.data as string, `draft-applications-${Date.now()}.csv`);
    } catch { setExportError('Export failed. Please try again.'); }
    finally { setExporting(false); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterParams]);

  const items: any[] = data?.items ?? [];
  const total: number = mode === 'detail' ? (data?.total ?? 0) : items.length;

  return (
    <Box>
      <Card sx={{ p: 2, mb: 2 }}>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} alignItems={{ xs: 'stretch', md: 'center' }} flexWrap="wrap">
          <DatePicker label="From" value={fromDate} onChange={v => { setFromDate(v); setPage(0); }} format="DD/MM/YYYY"
            slotProps={{ textField: { size: 'small', sx: { width: 150 } } }} />
          <DatePicker label="To" value={toDate} onChange={v => { setToDate(v); setPage(0); }} format="DD/MM/YYYY"
            slotProps={{ textField: { size: 'small', sx: { width: 150 } } }} />
          <FormControl size="small" sx={{ minWidth: 160 }}>
            <InputLabel>Product</InputLabel>
            <Select value={productId} onChange={e => { setProductId(e.target.value); setPage(0); }} label="Product">
              <MenuItem value="">All</MenuItem>
              {products.map((p: any) => (
                <MenuItem key={p.id ?? p.key} value={String(p.id ?? p.key ?? '')}>{p.name}</MenuItem>
              ))}
            </Select>
          </FormControl>
          <AgentAutocomplete value={agent} onChange={v => { setAgent(v); setPage(0); }} />
        </Stack>
      </Card>

      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
        <ToggleButtonGroup size="small" exclusive value={mode} onChange={(_, v) => v && setMode(v)}>
          <ToggleButton value="summary">Summary</ToggleButton>
          <ToggleButton value="detail">Detail</ToggleButton>
        </ToggleButtonGroup>
        <Button variant="outlined" size="small"
          startIcon={exporting ? <CircularProgress size={14} /> : <DownloadIcon />}
          onClick={handleExport} disabled={exporting}>
          Export CSV
        </Button>
      </Stack>

      {exportError && <Alert severity="error" sx={{ mb: 1 }}>{exportError}</Alert>}

      <Card>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow sx={{ '& th': { bgcolor: 'action.hover', fontWeight: 700 } }}>
                {mode === 'summary' ? (
                  <><TableCell>Agent</TableCell><TableCell>Agent Email</TableCell><TableCell>Product</TableCell><TableCell align="right">Draft Count</TableCell></>
                ) : (
                  <><TableCell>Application ID</TableCell><TableCell>Client Name</TableCell><TableCell>Client Email</TableCell><TableCell>Product</TableCell><TableCell>Agent</TableCell><TableCell>Agent Email</TableCell><TableCell>Created</TableCell></>
                )}
              </TableRow>
            </TableHead>
            <TableBody>
              {isLoading && <TableRow><TableCell colSpan={mode === 'summary' ? 4 : 7} align="center" sx={{ py: 4 }}><CircularProgress size={24} /></TableCell></TableRow>}
              {isError && <TableRow><TableCell colSpan={mode === 'summary' ? 4 : 7} align="center" sx={{ py: 4 }}><Typography color="error">Failed to load data.</Typography></TableCell></TableRow>}
              {!isLoading && !isError && items.length === 0 && <TableRow><TableCell colSpan={mode === 'summary' ? 4 : 7} align="center" sx={{ py: 4 }}><Typography color="text.secondary">No draft applications for the selected filters.</Typography></TableCell></TableRow>}
              {!isLoading && !isError && mode === 'summary' && items.map((row: any, i: number) => (
                <TableRow key={`${row.agent_id}-${row.product_key}-${i}`} sx={{ '&:nth-of-type(odd)': { bgcolor: 'action.hover' } }}>
                  <TableCell>{row.agent_name ?? `Agent #${row.agent_id}`}</TableCell>
                  <TableCell>{row.agent_email}</TableCell>
                  <TableCell>{row.product_name ?? row.product_key}</TableCell>
                  <TableCell align="right">{row.draft_count}</TableCell>
                </TableRow>
              ))}
              {!isLoading && !isError && mode === 'detail' && items.map((row: any) => (
                <TableRow key={row.application_id} sx={{ '&:nth-of-type(odd)': { bgcolor: 'action.hover' } }}>
                  <TableCell>{row.application_id}</TableCell>
                  <TableCell>{row.client_name}</TableCell>
                  <TableCell>{row.client_email}</TableCell>
                  <TableCell>{row.product_name ?? row.product_key}</TableCell>
                  <TableCell>{row.agent_name ?? `Agent #${row.agent_id}`}</TableCell>
                  <TableCell>{row.agent_email}</TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{row.created_at ? formatDateTimeDMY(row.created_at) : '—'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
        {mode === 'detail' && (
          <TablePagination component="div" count={total} page={page}
            onPageChange={(_, p) => setPage(p)} rowsPerPage={rowsPerPage} rowsPerPageOptions={[25]} />
        )}
      </Card>
    </Box>
  );
}

// ─── Tab 3: Stuck Applications ────────────────────────────────────────────────

function StuckApplicationsTab() {
  const [selectedStates, setSelectedStates] = useState<string[]>(ACTIVE_STATES);
  const [productId, setProductId] = useState('');
  const [agent, setAgent] = useState<AgentOption | null>(null);
  const [page, setPage] = useState(0);
  const [rowsPerPage] = useState(25);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const products = useProducts();

  const filterParams = {
    states: selectedStates.length > 0 ? selectedStates.join(',') : undefined,
    productId: productId || undefined,
    agentId: agent ? String(agent.id) : undefined,
  };

  const { data, isLoading, isError } = useQuery({
    queryKey: ['stuckApps', filterParams, page],
    queryFn: () => AdminApi.getStuckApplications({ ...filterParams, offset: page * rowsPerPage, limit: rowsPerPage }).then(r => r.data),
    placeholderData: (prev) => prev,
  });

  const handleExport = useCallback(async () => {
    setExporting(true); setExportError('');
    try {
      const res = await AdminApi.exportStuckApplicationsCSV(filterParams);
      downloadCSV(res.data as string, `stuck-applications-${Date.now()}.csv`);
    } catch { setExportError('Export failed. Please try again.'); }
    finally { setExporting(false); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterParams]);

  const items: any[] = data?.items ?? [];
  const total: number = data?.total ?? 0;

  return (
    <Box>
      <Card sx={{ p: 2, mb: 2 }}>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} alignItems={{ xs: 'stretch', md: 'center' }} flexWrap="wrap">
          <FormControl size="small" sx={{ minWidth: 200 }}>
            <InputLabel>States</InputLabel>
            <Select
              multiple
              value={selectedStates}
              onChange={e => { setSelectedStates(typeof e.target.value === 'string' ? e.target.value.split(',') : e.target.value); setPage(0); }}
              input={<OutlinedInput label="States" />}
              renderValue={(selected) => selected.length === ALL_STATES.length ? 'All States' : `${selected.length} selected`}
            >
              {ALL_STATES.map(s => (
                <MenuItem key={s} value={s}>
                  <Checkbox checked={selectedStates.includes(s)} />
                  <ListItemText primary={s} />
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <FormControl size="small" sx={{ minWidth: 160 }}>
            <InputLabel>Product</InputLabel>
            <Select value={productId} onChange={e => { setProductId(e.target.value); setPage(0); }} label="Product">
              <MenuItem value="">All</MenuItem>
              {products.map((p: any) => (
                <MenuItem key={p.id ?? p.key} value={String(p.id ?? p.key ?? '')}>{p.name}</MenuItem>
              ))}
            </Select>
          </FormControl>
          <AgentAutocomplete value={agent} onChange={v => { setAgent(v); setPage(0); }} />
        </Stack>
      </Card>

      <Stack direction="row" justifyContent="flex-end" sx={{ mb: 1.5 }}>
        <Button variant="outlined" size="small"
          startIcon={exporting ? <CircularProgress size={14} /> : <DownloadIcon />}
          onClick={handleExport} disabled={exporting}>
          Export CSV
        </Button>
      </Stack>

      {exportError && <Alert severity="error" sx={{ mb: 1 }}>{exportError}</Alert>}

      <Card>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow sx={{ '& th': { bgcolor: 'action.hover', fontWeight: 700 } }}>
                <TableCell>App ID</TableCell>
                <TableCell>Product</TableCell>
                <TableCell>Status</TableCell>
                <TableCell align="right">Days in State</TableCell>
                <TableCell>Client</TableCell>
                <TableCell>Agent</TableCell>
                <TableCell>Created</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {isLoading && <TableRow><TableCell colSpan={7} align="center" sx={{ py: 4 }}><CircularProgress size={24} /></TableCell></TableRow>}
              {isError && <TableRow><TableCell colSpan={7} align="center" sx={{ py: 4 }}><Typography color="error">Failed to load data.</Typography></TableCell></TableRow>}
              {!isLoading && !isError && items.length === 0 && <TableRow><TableCell colSpan={7} align="center" sx={{ py: 4 }}><Typography color="text.secondary">No applications for the selected filters.</Typography></TableCell></TableRow>}
              {!isLoading && !isError && items.map((row: any) => (
                <TableRow key={row.application_id} sx={{ '&:nth-of-type(odd)': { bgcolor: 'action.hover' } }}>
                  <TableCell>{row.application_id}</TableCell>
                  <TableCell>{row.product_name ?? row.product_key}</TableCell>
                  <TableCell><Chip size="small" label={row.status} /></TableCell>
                  <TableCell align="right">
                    <Chip
                      size="small"
                      label={`${row.days_in_state}d`}
                      color={row.days_in_state >= 7 ? 'error' : row.days_in_state >= 3 ? 'warning' : 'default'}
                    />
                  </TableCell>
                  <TableCell>{row.client_name} <Typography variant="caption" color="text.secondary">({row.client_email})</Typography></TableCell>
                  <TableCell>{row.agent_name ? `${row.agent_name}` : '—'}</TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{row.created_at ? formatDateDMY(row.created_at) : '—'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
        <TablePagination component="div" count={total} page={page}
          onPageChange={(_, p) => setPage(p)} rowsPerPage={rowsPerPage} rowsPerPageOptions={[25]} />
      </Card>
    </Box>
  );
}

// ─── Approval Decisions Tab ───────────────────────────────────────────────────

const DECISION_OPTIONS = [
  { value: '', label: 'All decisions' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'CREDIT_DECLINED', label: 'Declined' },
  { value: 'REFERRED', label: 'Referred' },
];

const DECISION_CHIP_COLOR: Record<string, 'success' | 'error' | 'warning'> = {
  APPROVED: 'success',
  CREDIT_DECLINED: 'error',
  REFERRED: 'warning',
};

function ApprovalDecisionsTab() {
  const [fromDate, setFromDate] = useState<Dayjs | null>(dayjs().subtract(30, 'day'));
  const [toDate, setToDate] = useState<Dayjs | null>(dayjs());
  const [productId, setProductId] = useState('');
  const [decision, setDecision] = useState('');
  const [page, setPage] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const rowsPerPage = 25;

  const products = useProducts();

  const filterParams = {
    from: fromDate?.toISOString() ?? undefined,
    to: toDate?.toISOString() ?? undefined,
    product_id: productId ? Number(productId) : undefined,
    decision: (decision || undefined) as 'APPROVED' | 'CREDIT_DECLINED' | 'REFERRED' | undefined,
    page: page + 1,
    limit: rowsPerPage,
  };

  const { data, isLoading, isError } = useQuery({
    queryKey: ['approvalDecisions', filterParams],
    queryFn: () => AdminApi.getApprovalDecisions(filterParams).then(r => r.data),
    placeholderData: (prev) => prev,
  });

  const handleExport = useCallback(async () => {
    setExporting(true); setExportError('');
    try {
      const res = await AdminApi.exportApprovalDecisionsCSV({
        from: filterParams.from,
        to: filterParams.to,
        product_id: filterParams.product_id,
        decision: filterParams.decision,
      });
      downloadCSV(res.data as string, `approval-decisions-${Date.now()}.csv`);
    } catch { setExportError('Export failed. Please try again.'); }
    finally { setExporting(false); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterParams]);

  const items: any[] = data?.items ?? [];
  const total: number = data?.pagination?.total ?? 0;

  const approverLabel = (row: any) => {
    if (row.is_integration) return row.integration_key_name ? `API: ${row.integration_key_name}` : 'Integration API';
    return row.actor_name?.trim() || row.actor_email || `User #${row.actor_id}`;
  };

  const snapshotField = (row: any, field: string) => {
    try {
      const snap = row.snapshot_json ? JSON.parse(row.snapshot_json) : {};
      return snap[field] ?? '—';
    } catch { return '—'; }
  };

  return (
    <Box>
      <Card sx={{ p: 2, mb: 2 }}>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} alignItems={{ xs: 'stretch', md: 'center' }} flexWrap="wrap">
          <LocalizationProvider dateAdapter={AdapterDayjs}>
            <DatePicker label="From" value={fromDate} onChange={v => { setFromDate(v); setPage(0); }} slotProps={{ textField: { size: 'small' } }} />
            <DatePicker label="To" value={toDate} onChange={v => { setToDate(v); setPage(0); }} slotProps={{ textField: { size: 'small' } }} />
          </LocalizationProvider>
          <FormControl size="small" sx={{ minWidth: 160 }}>
            <InputLabel>Product</InputLabel>
            <Select value={productId} onChange={e => { setProductId(e.target.value); setPage(0); }} label="Product">
              <MenuItem value="">All</MenuItem>
              {products.map((p: any) => (
                <MenuItem key={p.id ?? p.key} value={String(p.id ?? '')}>{p.name}</MenuItem>
              ))}
            </Select>
          </FormControl>
          <FormControl size="small" sx={{ minWidth: 160 }}>
            <InputLabel>Decision</InputLabel>
            <Select value={decision} onChange={e => { setDecision(e.target.value); setPage(0); }} label="Decision">
              {DECISION_OPTIONS.map(o => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
            </Select>
          </FormControl>
        </Stack>
      </Card>

      <Stack direction="row" justifyContent="flex-end" sx={{ mb: 1.5 }}>
        <Button variant="outlined" size="small"
          startIcon={exporting ? <CircularProgress size={14} /> : <DownloadIcon />}
          onClick={handleExport} disabled={exporting}>
          Export CSV
        </Button>
      </Stack>

      {exportError && <Alert severity="error" sx={{ mb: 1 }}>{exportError}</Alert>}

      <Card>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow sx={{ '& th': { bgcolor: 'action.hover', fontWeight: 700 } }}>
                <TableCell>App ID</TableCell>
                <TableCell>Product</TableCell>
                <TableCell>Applicant</TableCell>
                <TableCell>Decision</TableCell>
                <TableCell>Decided At</TableCell>
                <TableCell>Approver</TableCell>
                <TableCell align="right">Amount</TableCell>
                <TableCell align="right">Rate %</TableCell>
                <TableCell align="right">Term (mo)</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {isLoading && <TableRow><TableCell colSpan={9} align="center" sx={{ py: 4 }}><CircularProgress size={24} /></TableCell></TableRow>}
              {isError && <TableRow><TableCell colSpan={9} align="center" sx={{ py: 4 }}><Typography color="error">Failed to load data.</Typography></TableCell></TableRow>}
              {!isLoading && !isError && items.length === 0 && (
                <TableRow><TableCell colSpan={9} align="center" sx={{ py: 4 }}>
                  <Typography color="text.secondary">No approval decisions for the selected filters.</Typography>
                </TableCell></TableRow>
              )}
              {!isLoading && !isError && items.map((row: any) => (
                <TableRow key={row.event_id} sx={{ '&:nth-of-type(odd)': { bgcolor: 'action.hover' } }}>
                  <TableCell>{row.application_id}</TableCell>
                  <TableCell>{row.product_name}</TableCell>
                  <TableCell>
                    <Typography variant="body2">{row.applicant_name?.trim() || '—'}</Typography>
                    <Typography variant="caption" color="text.secondary">{row.applicant_email}</Typography>
                  </TableCell>
                  <TableCell>
                    <Chip
                      size="small"
                      label={row.decision === 'CREDIT_DECLINED' ? 'Declined' : row.decision === 'REFERRED' ? 'Referred' : 'Approved'}
                      color={DECISION_CHIP_COLOR[row.decision] ?? 'default'}
                    />
                  </TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDateTimeDMY(row.decided_at)}</TableCell>
                  <TableCell>
                    <Typography variant="body2">{approverLabel(row)}</Typography>
                    {row.is_integration && <Chip size="small" label="API" variant="outlined" sx={{ ml: 0.5 }} />}
                  </TableCell>
                  <TableCell align="right">
                    {row.decision === 'APPROVED' ? (snapshotField(row, 'approved_amount') !== '—' ? `N$ ${Number(snapshotField(row, 'approved_amount')).toLocaleString()}` : '—') : '—'}
                  </TableCell>
                  <TableCell align="right">
                    {row.decision === 'APPROVED' ? snapshotField(row, 'interest_rate') : '—'}
                  </TableCell>
                  <TableCell align="right">
                    {row.decision === 'APPROVED' ? snapshotField(row, 'loan_term_months') : '—'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
        <TablePagination component="div" count={total} page={page}
          onPageChange={(_, p) => setPage(p)} rowsPerPage={rowsPerPage} rowsPerPageOptions={[25]} />
      </Card>
    </Box>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────

export function ReportsPage() {
  const [searchParams] = useSearchParams();
  const initialTab = searchParams.get('tab');
  const initialAgentId = searchParams.get('agentId') ?? undefined;

  const [tab, setTab] = useState(initialTab !== null ? Number(initialTab) : 0);

  return (
    <LocalizationProvider dateAdapter={AdapterDayjs}>
      <AdminLayout>
        <Box>
          <Typography variant="h5" sx={{ fontWeight: 700, mb: 2, letterSpacing: 0.2 }}>Reports</Typography>

          <Box sx={{ borderBottom: 1, borderColor: 'divider', mb: 3 }}>
            <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="scrollable" scrollButtons="auto">
              <Tab icon={<BarChartIcon fontSize="small" />} iconPosition="start" label="Agent Activity" value={0} />
              <Tab icon={<GroupIcon fontSize="small" />} iconPosition="start" label="Dormant Clients" value={1} />
              <Tab icon={<ArticleIcon fontSize="small" />} iconPosition="start" label="Draft Applications" value={2} />
              <Tab icon={<WarningAmberIcon fontSize="small" />} iconPosition="start" label="Stuck Applications" value={3} />
              <Tab icon={<GavelIcon fontSize="small" />} iconPosition="start" label="Approval Decisions" value={4} />
            </Tabs>
          </Box>

          {tab === 0 && <AgentActivityTab initialAgentId={initialAgentId} />}
          {tab === 1 && <DormantClientsTab />}
          {tab === 2 && <DraftApplicationsTab />}
          {tab === 3 && <StuckApplicationsTab />}
          {tab === 4 && <ApprovalDecisionsTab />}
        </Box>
      </AdminLayout>
    </LocalizationProvider>
  );
}

export default ReportsPage;
