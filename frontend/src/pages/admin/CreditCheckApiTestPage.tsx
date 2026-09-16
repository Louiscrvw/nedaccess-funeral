import { useState } from 'react';
import {
  Box, Tabs, Tab, Typography, Paper, Table, TableHead, TableRow, TableCell,
  TableBody, TableContainer, TablePagination, Button, TextField, Select, MenuItem,
  FormControl, InputLabel, IconButton, Dialog, DialogTitle, DialogContent,
  DialogActions, Chip, Alert, CircularProgress, Stack, ToggleButton,
  ToggleButtonGroup, Divider, Accordion, AccordionSummary, AccordionDetails,
  Tooltip,
} from '@mui/material';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import type { Dayjs } from 'dayjs';
import EditIcon from '@mui/icons-material/Edit';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import DownloadIcon from '@mui/icons-material/Download';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import RefreshIcon from '@mui/icons-material/Refresh';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import RemoveCircleOutlineIcon from '@mui/icons-material/RemoveCircleOutline';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AdminLayout } from '../../components/AdminLayout';
import { ApiConfigApi, CreditCheckApiTestApi, ExternalApiLogsApi } from '../../lib/api';
import { formatDateTimeDMY } from '../../lib/date';

// ── Types ──

interface ConfigRow {
  id: number;
  service_key: string;
  environment: string;
  config_key: string;
  config_value: string;
  is_secret: boolean;
  description: string | null;
  updated_by: string;
  updated_at: string;
}

interface AuditRow {
  id: number;
  config_key: string;
  previous_value: string | null;
  new_value: string;
  changed_by: string;
  changed_at: string;
  change_reason: string | null;
}

type StepResult =
  | { success: true; durationMs: number; data?: unknown; pdfBase64?: string; byteSize?: number }
  | { success: false; durationMs: number; error: unknown }
  | { skipped: true };

interface FullCheckResult {
  overallStatus: 'Complete' | 'NotFound' | 'Failed';
  steps: {
    token: StepResult;
    search: StepResult;
    report: StepResult;
    pdf: StepResult;
  };
}

type ExternalApiLogRow = {
  id: number;
  created_at: string;
  service_key: string;
  environment: string;
  operation: string;
  method: string;
  url: string;
  correlation_id?: string | null;
  application_id?: number | null;
  actor_user_id?: string | null;
  actor_user_email?: string | null;
  tracking_id?: string | null;
  status_code?: number | null;
  duration_ms?: number | null;
  query_json?: string | null;
  request_headers_json?: string | null;
  request_body_json?: string | null;
  response_headers_json?: string | null;
  response_body_json?: string | null;
  error_json?: string | null;
};

// ── Main Component ──

export default function CreditCheckApiTestPage() {
  const [tab, setTab] = useState(0);

  return (
    <AdminLayout>
      <Box sx={{ p: { xs: 1, sm: 3 }, maxWidth: 1400 }}>
        <Typography variant="h5" fontWeight={700} gutterBottom>
          Credit Bureau Testing
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Creditinfo Namibia bureau integration — sandbox testing (QA only). No bureau calls are persisted and no InProgress claims are created.
        </Typography>
        <Paper sx={{ mb: 2 }}>
          <Tabs value={tab} onChange={(_e, v) => setTab(v)}>
            <Tab label="Configuration" />
            <Tab label="API Testing" />
            <Tab label="Logs" />
          </Tabs>
        </Paper>
        {tab === 0 && <ConfigurationTab />}
        {tab === 1 && <ApiTestingTab />}
        {tab === 2 && <LogsTab />}
      </Box>
    </AdminLayout>
  );
}

// ────────────────────────────────────────────────────────────
// Configuration Tab  (reuses the generic ApiConfigApi, hardcoded to CREDITINFO)
// ────────────────────────────────────────────────────────────

function ConfigurationTab() {
  const qc = useQueryClient();
  const [environment, setEnvironment] = useState<'QA' | 'PRODUCTION'>('QA');
  const [editRow, setEditRow] = useState<ConfigRow | null>(null);
  const [editValue, setEditValue] = useState('');
  const [editReason, setEditReason] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [showSecrets, setShowSecrets] = useState<Record<string, boolean>>({});

  const SERVICE_KEY = 'CREDITINFO';

  const configQuery = useQuery({
    queryKey: ['apiConfig', SERVICE_KEY, environment],
    queryFn: async () => {
      const { data } = await ApiConfigApi.getConfig(SERVICE_KEY, environment);
      return data.configs as ConfigRow[];
    },
  });

  const auditQuery = useQuery({
    queryKey: ['apiConfigAudit', SERVICE_KEY, environment],
    queryFn: async () => {
      const { data } = await ApiConfigApi.getAudit(SERVICE_KEY, environment);
      return data.audit as AuditRow[];
    },
  });

  const updateMutation = useMutation({
    mutationFn: async (params: { configKey: string; value: string; isSecret: boolean; changeReason: string }) =>
      ApiConfigApi.updateConfig(SERVICE_KEY, environment, params.configKey, params.value, params.isSecret, params.changeReason),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['apiConfig', SERVICE_KEY, environment] });
      qc.invalidateQueries({ queryKey: ['apiConfigAudit', SERVICE_KEY, environment] });
      setEditError(null);
      setEditRow(null);
    },
    onError: (error: any) => {
      const code = error?.response?.data?.error;
      if (code === 'config_encryption_not_configured') {
        setEditError('Secret config storage is not configured on the server. Ask the platform team to set SECRETS_ENC_KEY, then redeploy.');
        return;
      }
      setEditError(error?.response?.data?.message || error?.message || 'Failed to save value');
    },
  });

  const handleEdit = (row: ConfigRow) => {
    setEditRow(row);
    setEditValue(row.is_secret ? '' : row.config_value);
    setEditReason('');
    setEditError(null);
  };

  const handleSave = () => {
    if (!editRow) return;
    updateMutation.mutate({
      configKey: editRow.config_key,
      value: editValue,
      isSecret: editRow.is_secret,
      changeReason: editReason,
    });
  };

  return (
    <Box>
      <Stack direction="row" spacing={2} sx={{ mb: 2 }} alignItems="center">
        <ToggleButtonGroup
          size="small"
          exclusive
          value={environment}
          onChange={(_e, v) => v && setEnvironment(v)}
        >
          <ToggleButton value="QA">QA</ToggleButton>
          <ToggleButton value="PRODUCTION">PRODUCTION</ToggleButton>
        </ToggleButtonGroup>
        <IconButton onClick={() => { qc.invalidateQueries({ queryKey: ['apiConfig'] }); qc.invalidateQueries({ queryKey: ['apiConfigAudit'] }); }}>
          <RefreshIcon />
        </IconButton>
      </Stack>

      {configQuery.isLoading && <CircularProgress size={24} />}
      {configQuery.data && (
        <TableContainer component={Paper} sx={{ mb: 3 }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Key</TableCell>
                <TableCell>Value</TableCell>
                <TableCell>Secret</TableCell>
                <TableCell>Description</TableCell>
                <TableCell>Updated</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {configQuery.data.map((row) => (
                <TableRow key={row.id}>
                  <TableCell><strong>{row.config_key}</strong></TableCell>
                  <TableCell sx={{ maxWidth: 300, wordBreak: 'break-all' }}>
                    {row.is_secret ? (
                      <Stack direction="row" alignItems="center" spacing={0.5}>
                        <span>{showSecrets[row.config_key] ? row.config_value : '••••••••'}</span>
                        <IconButton size="small" onClick={() => setShowSecrets((s) => ({ ...s, [row.config_key]: !s[row.config_key] }))}>
                          {showSecrets[row.config_key] ? <VisibilityOffIcon fontSize="small" /> : <VisibilityIcon fontSize="small" />}
                        </IconButton>
                      </Stack>
                    ) : (
                      row.config_value || <em style={{ color: '#999' }}>(empty)</em>
                    )}
                  </TableCell>
                  <TableCell>{row.is_secret ? <Chip label="Secret" size="small" color="warning" /> : <Chip label="Plain" size="small" />}</TableCell>
                  <TableCell sx={{ maxWidth: 220 }}>{row.description}</TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>
                    {row.updated_at ? formatDateTimeDMY(row.updated_at) : '-'}
                    <br /><Typography variant="caption">by {row.updated_by}</Typography>
                  </TableCell>
                  <TableCell align="right">
                    <IconButton size="small" onClick={() => handleEdit(row)}><EditIcon fontSize="small" /></IconButton>
                  </TableCell>
                </TableRow>
              ))}
              {configQuery.data.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6}>
                    <Typography variant="body2" color="text.secondary">
                      No config rows found. Run the migration or add rows manually.
                    </Typography>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      <Accordion>
        <AccordionSummary expandIcon={<ExpandMoreIcon />}>
          <Typography fontWeight={600}>Audit Log</Typography>
        </AccordionSummary>
        <AccordionDetails>
          {auditQuery.isLoading && <CircularProgress size={20} />}
          {auditQuery.data && (
            <TableContainer sx={{ maxHeight: 300 }}>
              <Table size="small" stickyHeader>
                <TableHead>
                  <TableRow>
                    <TableCell>Key</TableCell>
                    <TableCell>Previous</TableCell>
                    <TableCell>New</TableCell>
                    <TableCell>Changed By</TableCell>
                    <TableCell>When</TableCell>
                    <TableCell>Reason</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {auditQuery.data.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell>{a.config_key}</TableCell>
                      <TableCell sx={{ maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.previous_value ?? '-'}</TableCell>
                      <TableCell sx={{ maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.new_value}</TableCell>
                      <TableCell>{a.changed_by}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDateTimeDMY(a.changed_at)}</TableCell>
                      <TableCell>{a.change_reason ?? '-'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </AccordionDetails>
      </Accordion>

      <Dialog open={!!editRow} onClose={() => { setEditRow(null); setEditError(null); }} maxWidth="sm" fullWidth>
        <DialogTitle>Edit: {editRow?.config_key}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            {editError && <Alert severity="error" onClose={() => setEditError(null)}>{editError}</Alert>}
            {editRow?.is_secret && (
              <Alert severity="warning">This is a secret value. Enter the new plaintext — it will be encrypted before storage.</Alert>
            )}
            <TextField
              label="Value"
              fullWidth
              multiline={!editRow?.is_secret}
              type={editRow?.is_secret ? 'password' : 'text'}
              value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
            />
            {editRow?.is_secret && (
              <TextField
                label="Change Reason"
                fullWidth
                value={editReason}
                onChange={(e) => setEditReason(e.target.value)}
                helperText="Required for audit trail on secret changes"
              />
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => { setEditRow(null); setEditError(null); }}>Cancel</Button>
          <Button
            onClick={handleSave}
            variant="contained"
            disabled={updateMutation.isPending || (!editValue && editRow?.is_secret)}
          >
            {updateMutation.isPending ? <CircularProgress size={20} /> : 'Save'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

// ────────────────────────────────────────────────────────────
// API Testing Tab
// ────────────────────────────────────────────────────────────

function ApiTestingTab() {
  const [idNumber, setIdNumber] = useState('');
  const [firstName, setFirstName] = useState('');
  const [surname, setSurname] = useState('');
  const [sex, setSex] = useState<'M' | 'F'>('M');
  const [dob, setDob] = useState<Dayjs | null>(null);
  const [mobile, setMobile] = useState('');
  const [inquiryReason, setInquiryReason] = useState('CustomerInquiry');
  const [result, setResult] = useState<FullCheckResult | null>(null);
  const [history, setHistory] = useState<{ ts: number; status: string; idNumber: string }[]>([]);
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});

  const runMutation = useMutation({
    mutationFn: async () => {
      if (!dob || !dob.isValid()) throw new Error('Date of birth is required and must be valid');
      const dateOfBirthIso = dob.format('YYYY-MM-DD');
      const { data } = await CreditCheckApiTestApi.runFullCheck('QA', {
        idNumber, firstName, surname, sex,
        dateOfBirthIso, mobile, inquiryReason: inquiryReason || 'CustomerInquiry',
      });
      return data as FullCheckResult;
    },
    onSuccess: (data) => {
      setResult(data);
      setExpandedSteps({});
      setHistory((h) => [{ ts: Date.now(), status: data.overallStatus, idNumber }, ...h].slice(0, 20));
    },
    onError: (err: any) => {
      setResult(null);
    },
  });

  const toggleStep = (step: string) => setExpandedSteps((s) => ({ ...s, [step]: !s[step] }));

  const stepLabel: Record<string, string> = {
    token: 'Get Access Token',
    search: 'Smart Search Individual',
    report: 'Get Custom Report',
    pdf: 'Get Report PDF',
  };

  const isValid = idNumber && firstName && surname && mobile && dob && dob.isValid();

  return (
    <LocalizationProvider dateAdapter={AdapterDayjs}>
      <Box>
        <Alert severity="info" sx={{ mb: 2 }}>
          PRODUCTION is blocked — test enquiries create real paid hard-enquiries on a subject's credit file. QA only.
        </Alert>

        <Paper sx={{ p: 2, mb: 2 }}>
          <Typography variant="subtitle1" fontWeight={600} gutterBottom>Identity (Manual Entry)</Typography>
          <Divider sx={{ mb: 2 }} />
          <Stack spacing={2}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                label="ID Number"
                size="small"
                fullWidth
                value={idNumber}
                onChange={(e) => setIdNumber(e.target.value)}
                inputProps={{ style: { fontFamily: 'monospace' } }}
              />
              <FormControl size="small" sx={{ minWidth: 120 }}>
                <InputLabel>Gender</InputLabel>
                <Select value={sex} label="Gender" onChange={(e) => setSex(e.target.value as 'M' | 'F')}>
                  <MenuItem value="M">Male</MenuItem>
                  <MenuItem value="F">Female</MenuItem>
                </Select>
              </FormControl>
            </Stack>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                label="First Name"
                size="small"
                fullWidth
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
              />
              <TextField
                label="Surname"
                size="small"
                fullWidth
                value={surname}
                onChange={(e) => setSurname(e.target.value)}
              />
            </Stack>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <DatePicker
                label="Date of Birth"
                value={dob}
                onChange={(v) => setDob(v)}
                slotProps={{ textField: { size: 'small', sx: { minWidth: 200 } } }}
              />
              <TextField
                label="Mobile Number"
                size="small"
                fullWidth
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                placeholder="+264..."
              />
            </Stack>
            <TextField
              label="Inquiry Reason"
              size="small"
              sx={{ maxWidth: 320 }}
              value={inquiryReason}
              onChange={(e) => setInquiryReason(e.target.value)}
              helperText='Default: CustomerInquiry'
            />
          </Stack>
          <Stack direction="row" spacing={2} alignItems="center" sx={{ mt: 2 }}>
            <Tooltip title={!isValid ? 'Fill in all required identity fields' : ''}>
              <span>
                <Button
                  variant="contained"
                  startIcon={runMutation.isPending ? <CircularProgress size={16} color="inherit" /> : <PlayArrowIcon />}
                  disabled={runMutation.isPending || !isValid}
                  onClick={() => runMutation.mutate()}
                >
                  Run Full Check
                </Button>
              </span>
            </Tooltip>
            {runMutation.isError && (
              <Alert severity="error" sx={{ flex: 1 }}>
                {(runMutation.error as any)?.response?.data?.message || (runMutation.error as any)?.message || 'Request failed'}
              </Alert>
            )}
          </Stack>
        </Paper>

        {result && (
          <Paper sx={{ p: 2, mb: 2 }}>
            <Stack direction="row" spacing={2} alignItems="center" sx={{ mb: 2 }}>
              <Typography variant="subtitle1" fontWeight={600}>Result</Typography>
              <Chip
                label={result.overallStatus}
                color={result.overallStatus === 'Complete' ? 'success' : result.overallStatus === 'NotFound' ? 'warning' : 'error'}
              />
            </Stack>
            <Divider sx={{ mb: 2 }} />
            <Stack spacing={1.5}>
              {(['token', 'search', 'report', 'pdf'] as const).map((stepKey) => {
                const step = result.steps[stepKey];
                return (
                  <Paper key={stepKey} variant="outlined" sx={{ p: 1.5 }}>
                    <Stack direction="row" spacing={1} alignItems="center">
                      <StepStatusIcon step={step} />
                      <Typography variant="body2" fontWeight={600} sx={{ flex: 1 }}>
                        {stepLabel[stepKey]}
                      </Typography>
                      {'durationMs' in step && (
                        <Typography variant="caption" color="text.secondary">{step.durationMs}ms</Typography>
                      )}
                      {'skipped' in step && (
                        <Chip label="Skipped" size="small" />
                      )}
                      {'success' in step && (
                        <Chip label={step.success ? 'Success' : 'Error'} size="small" color={step.success ? 'success' : 'error'} />
                      )}
                      {'data' in step || 'error' in step ? (
                        <Button size="small" onClick={() => toggleStep(stepKey)}>
                          {expandedSteps[stepKey] ? 'Hide' : 'Show'} details
                        </Button>
                      ) : null}
                      {stepKey === 'pdf' && 'pdfBase64' in step && step.success && step.pdfBase64 && (
                        <Button
                          size="small"
                          variant="outlined"
                          startIcon={<DownloadIcon />}
                          onClick={() => downloadPdf(step.pdfBase64!)}
                        >
                          Download PDF
                        </Button>
                      )}
                    </Stack>
                    {expandedSteps[stepKey] && (
                      <Box sx={{ mt: 1.5, maxHeight: 420, overflow: 'auto', bgcolor: '#1e1e1e', color: '#d4d4d4', borderRadius: 1, p: 1.5, fontFamily: 'monospace', fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                        {'data' in step && JSON.stringify(step.data, null, 2)}
                        {'error' in step && JSON.stringify(step.error, null, 2)}
                      </Box>
                    )}
                  </Paper>
                );
              })}
            </Stack>
          </Paper>
        )}

        {history.length > 0 && (
          <Accordion>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Typography variant="subtitle2">Test History ({history.length})</Typography>
            </AccordionSummary>
            <AccordionDetails>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>ID Number</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Time</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {history.map((h, i) => (
                    <TableRow key={i}>
                      <TableCell sx={{ fontFamily: 'monospace', fontSize: 12 }}>{h.idNumber}</TableCell>
                      <TableCell>
                        <Chip
                          label={h.status}
                          size="small"
                          color={h.status === 'Complete' ? 'success' : h.status === 'NotFound' ? 'warning' : 'error'}
                        />
                      </TableCell>
                      <TableCell>{formatDateTimeDMY(h.ts)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </AccordionDetails>
          </Accordion>
        )}
      </Box>
    </LocalizationProvider>
  );
}

function StepStatusIcon({ step }: { step: StepResult }) {
  if ('skipped' in step) return <RemoveCircleOutlineIcon fontSize="small" color="disabled" />;
  if (step.success) return <CheckCircleOutlineIcon fontSize="small" color="success" />;
  return <ErrorOutlineIcon fontSize="small" color="error" />;
}

function downloadPdf(pdfBase64: string) {
  const bytes = Uint8Array.from(atob(pdfBase64), (c) => c.charCodeAt(0));
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `creditinfo-report-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.pdf`;
  a.click();
  URL.revokeObjectURL(url);
}

// ────────────────────────────────────────────────────────────
// Logs Tab  (generic ExternalApiLogsApi filtered to CREDITINFO)
// ────────────────────────────────────────────────────────────

const LOGS_PAGE_SIZE = 25;

function prettyJson(raw: string | null | undefined): string {
  if (!raw) return '(none)';
  try { return JSON.stringify(JSON.parse(raw), null, 2); } catch { return raw; }
}

function formatActorUser(row: Pick<ExternalApiLogRow, 'actor_user_id' | 'actor_user_email'>): string {
  if (row.actor_user_email) return row.actor_user_email;
  if (row.actor_user_id) return `User #${row.actor_user_id}`;
  return '-';
}

function LogsTab() {
  const qc = useQueryClient();
  const [environment, setEnvironment] = useState<'QA' | 'PRODUCTION'>('QA');
  const [operation, setOperation] = useState('');
  const [fromDate, setFromDate] = useState<Dayjs | null>(null);
  const [toDate, setToDate] = useState<Dayjs | null>(null);
  const [page, setPage] = useState(0);
  const [selectedRow, setSelectedRow] = useState<ExternalApiLogRow | null>(null);

  const logsQuery = useQuery({
    queryKey: ['creditCheckApiLogs', environment, operation, fromDate?.toISOString(), toDate?.toISOString(), page],
    queryFn: async () => {
      const { data } = await ExternalApiLogsApi.list({
        serviceKey: 'CREDITINFO',
        environment,
        operation: operation || undefined,
        from: fromDate ? fromDate.startOf('day').toISOString() : undefined,
        to: toDate ? toDate.endOf('day').toISOString() : undefined,
        limit: LOGS_PAGE_SIZE,
        offset: page * LOGS_PAGE_SIZE,
      });
      return data as { rows: ExternalApiLogRow[]; total: number };
    },
  });

  return (
    <LocalizationProvider dateAdapter={AdapterDayjs}>
      <Box>
        <Stack direction="row" spacing={2} sx={{ mb: 2 }} alignItems="center" flexWrap="wrap" useFlexGap>
          <Typography variant="subtitle2">Environment:</Typography>
          <ToggleButtonGroup
            size="small"
            exclusive
            value={environment}
            onChange={(_e, v) => { if (v) { setEnvironment(v); setPage(0); } }}
          >
            <ToggleButton value="QA">QA</ToggleButton>
            <ToggleButton value="PRODUCTION">PRODUCTION</ToggleButton>
          </ToggleButtonGroup>
          <TextField
            size="small"
            label="Operation"
            value={operation}
            onChange={(e) => { setOperation(e.target.value); setPage(0); }}
            placeholder="e.g. smartSearchIndividual"
            sx={{ minWidth: 220 }}
          />
          <DatePicker
            label="From"
            value={fromDate}
            onChange={(v) => { setFromDate(v); setPage(0); }}
            slotProps={{ textField: { size: 'small', sx: { width: 160 } } }}
          />
          <DatePicker
            label="To"
            value={toDate}
            onChange={(v) => { setToDate(v); setPage(0); }}
            slotProps={{ textField: { size: 'small', sx: { width: 160 } } }}
          />
          <IconButton onClick={() => { setPage(0); qc.invalidateQueries({ queryKey: ['creditCheckApiLogs'] }); }} title="Refresh">
            <RefreshIcon />
          </IconButton>
        </Stack>

        {logsQuery.isLoading && <CircularProgress size={24} />}
        {logsQuery.isError && <Alert severity="error">Failed to load logs</Alert>}

        {logsQuery.data && (
          <Paper>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Time</TableCell>
                    <TableCell>Operation</TableCell>
                    <TableCell>Method</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Duration</TableCell>
                    <TableCell>Actor</TableCell>
                    <TableCell sx={{ maxWidth: 340 }}>URL</TableCell>
                    <TableCell align="right">Details</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {logsQuery.data.rows.map((r) => (
                    <TableRow key={r.id} hover>
                      <TableCell>{formatDateTimeDMY(r.created_at)}</TableCell>
                      <TableCell><strong>{r.operation}</strong></TableCell>
                      <TableCell><Chip label={r.method} size="small" /></TableCell>
                      <TableCell>
                        {r.status_code != null
                          ? <Chip label={String(r.status_code)} size="small" color={r.status_code >= 400 ? 'error' : 'success'} />
                          : '-'}
                      </TableCell>
                      <TableCell>{r.duration_ms != null ? `${r.duration_ms}ms` : '-'}</TableCell>
                      <TableCell sx={{ maxWidth: 200, wordBreak: 'break-word' }}>{formatActorUser(r)}</TableCell>
                      <TableCell sx={{ maxWidth: 340, wordBreak: 'break-all' }}>{r.url}</TableCell>
                      <TableCell align="right">
                        <IconButton size="small" onClick={() => setSelectedRow(r)}>
                          <VisibilityIcon fontSize="small" />
                        </IconButton>
                      </TableCell>
                    </TableRow>
                  ))}
                  {logsQuery.data.rows.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={8}>
                        <Typography variant="body2" color="text.secondary">No logs found.</Typography>
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
            <TablePagination
              component="div"
              count={logsQuery.data.total}
              page={page}
              onPageChange={(_e, newPage) => setPage(newPage)}
              rowsPerPage={LOGS_PAGE_SIZE}
              rowsPerPageOptions={[LOGS_PAGE_SIZE]}
            />
          </Paper>
        )}

        <Dialog open={!!selectedRow} onClose={() => setSelectedRow(null)} fullWidth maxWidth="lg">
          <DialogTitle>
            API Call Details — {selectedRow?.operation}
            {selectedRow?.status_code != null && (
              <Chip
                label={selectedRow.status_code}
                size="small"
                color={selectedRow.status_code >= 400 ? 'error' : 'success'}
                sx={{ ml: 1.5 }}
              />
            )}
          </DialogTitle>
          <DialogContent dividers>
            {selectedRow && (
              <Stack spacing={2}>
                <Stack direction="row" spacing={3} flexWrap="wrap" useFlexGap>
                  <Typography variant="body2"><strong>Time:</strong> {formatDateTimeDMY(selectedRow.created_at)}</Typography>
                  <Typography variant="body2"><strong>Method:</strong> {selectedRow.method}</Typography>
                  <Typography variant="body2"><strong>Env:</strong> {selectedRow.environment}</Typography>
                  {selectedRow.duration_ms != null && <Typography variant="body2"><strong>Duration:</strong> {selectedRow.duration_ms}ms</Typography>}
                  {(selectedRow.actor_user_id || selectedRow.actor_user_email) && (
                    <Typography variant="body2"><strong>Actor:</strong> {formatActorUser(selectedRow)}</Typography>
                  )}
                </Stack>
                <Typography variant="body2" sx={{ wordBreak: 'break-all' }}>
                  <strong>URL:</strong> {selectedRow.url}
                </Typography>
                <Divider />
                {selectedRow.request_body_json && (
                  <>
                    <Typography variant="subtitle2">Request Body (masked)</Typography>
                    <Box sx={{ maxHeight: 280, overflow: 'auto', bgcolor: '#1e1e1e', color: '#d4d4d4', borderRadius: 1, p: 1.5, fontFamily: 'monospace', fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                      {prettyJson(selectedRow.request_body_json)}
                    </Box>
                  </>
                )}
                <Typography variant="subtitle2">Response Body</Typography>
                <Box sx={{ maxHeight: 340, overflow: 'auto', bgcolor: '#1e1e1e', color: '#d4d4d4', borderRadius: 1, p: 1.5, fontFamily: 'monospace', fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                  {prettyJson(selectedRow.response_body_json)}
                </Box>
                {selectedRow.error_json && (
                  <>
                    <Typography variant="subtitle2" color="error">Error</Typography>
                    <Box sx={{ maxHeight: 200, overflow: 'auto', bgcolor: '#2d1515', color: '#f48fb1', borderRadius: 1, p: 1.5, fontFamily: 'monospace', fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                      {prettyJson(selectedRow.error_json)}
                    </Box>
                  </>
                )}
              </Stack>
            )}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setSelectedRow(null)}>Close</Button>
          </DialogActions>
        </Dialog>
      </Box>
    </LocalizationProvider>
  );
}
