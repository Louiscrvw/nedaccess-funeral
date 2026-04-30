import { useState, useCallback } from 'react';
import {
  Box, Tabs, Tab, Typography, Paper, Table, TableHead, TableRow, TableCell,
  TableBody, TableContainer, Button, TextField, Select, MenuItem, FormControl,
  InputLabel, IconButton, Dialog, DialogTitle, DialogContent, DialogActions,
  Chip, Alert, CircularProgress, Stack, ToggleButton, ToggleButtonGroup, Divider,
  Accordion, AccordionSummary, AccordionDetails, Radio, RadioGroup, FormControlLabel,
} from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import RefreshIcon from '@mui/icons-material/Refresh';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AdminLayout } from '../../components/AdminLayout';
import { ApiConfigApi, FuneralApiTestApi } from '../../lib/api';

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

interface TestResult {
  success: boolean;
  data?: unknown;
  error?: unknown;
  durationMs: number;
}

// ── Endpoint definitions for the test tab ──

interface EndpointDef {
  name: string;
  label: string;
  method: string;
  fields?: string[];
  jsonField?: string;
}

const ENDPOINTS: EndpointDef[] = [
  { name: 'getMaximumDependents', label: 'Maximum Dependents', method: 'GET', fields: ['productId', 'isMMCovered'] },
  { name: 'getCoverAmountRanges', label: 'Cover Amount Ranges', method: 'POST', fields: ['productId'], jsonField: 'payload' },
  { name: 'getCoverAmountDetails', label: 'Cover Amount Details', method: 'POST', fields: ['productId'], jsonField: 'idNumbers' },
  { name: 'getPolicySectionCount', label: 'Policy Section Count', method: 'POST', fields: ['productCategoryId', 'clientId'] },
  { name: 'getDependentList', label: 'Dependent List', method: 'POST', jsonField: 'payload' },
  { name: 'generateQuote', label: 'Generate Quote', method: 'POST', fields: ['productCode'], jsonField: 'payload' },
  { name: 'issuePolicy', label: 'Issue Policy', method: 'POST', fields: ['productCode'], jsonField: 'payload' },
  { name: 'getRejectionReasons', label: 'Rejection Reasons', method: 'GET', fields: ['featureType'] },
  { name: 'getBanks', label: 'Get Banks', method: 'GET' },
  { name: 'getEducationContent', label: 'Education Content', method: 'GET', fields: ['productId', 'type'] },
  { name: 'trackConsent', label: 'Track Consent', method: 'PUT', fields: ['productId', 'type'], jsonField: 'payload' },
  { name: 'getClientDetails', label: 'Client Details', method: 'POST', fields: ['idNumber'] },
];

// ── Main Component ──

export default function ApiIntegrationsPage() {
  const [tab, setTab] = useState(0);

  return (
    <AdminLayout>
      <Box sx={{ p: { xs: 1, sm: 3 }, maxWidth: 1400 }}>
        <Typography variant="h5" fontWeight={700} gutterBottom>API Integrations</Typography>
        <Paper sx={{ mb: 2 }}>
          <Tabs value={tab} onChange={(_e, v) => setTab(v)}>
            <Tab label="Configuration" />
            <Tab label="API Testing" />
          </Tabs>
        </Paper>
        {tab === 0 && <ConfigurationTab />}
        {tab === 1 && <ApiTestingTab />}
      </Box>
    </AdminLayout>
  );
}

// ────────────────────────────────────────────────────────────
// Configuration Tab
// ────────────────────────────────────────────────────────────

function ConfigurationTab() {
  const qc = useQueryClient();
  const [serviceKey, setServiceKey] = useState('NEDBANK_FUNERAL');
  const [environment, setEnvironment] = useState<'QA' | 'PRODUCTION'>('QA');
  const [editRow, setEditRow] = useState<ConfigRow | null>(null);
  const [editValue, setEditValue] = useState('');
  const [editReason, setEditReason] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [showSecrets, setShowSecrets] = useState<Record<string, boolean>>({});

  const servicesQuery = useQuery({
    queryKey: ['apiConfigServices'],
    queryFn: async () => {
      const { data } = await ApiConfigApi.getServices();
      return data.services as string[];
    },
  });

  const configQuery = useQuery({
    queryKey: ['apiConfig', serviceKey, environment],
    queryFn: async () => {
      const { data } = await ApiConfigApi.getConfig(serviceKey, environment);
      return data.configs as ConfigRow[];
    },
    enabled: !!serviceKey,
  });

  const auditQuery = useQuery({
    queryKey: ['apiConfigAudit', serviceKey, environment],
    queryFn: async () => {
      const { data } = await ApiConfigApi.getAudit(serviceKey, environment);
      return data.audit as AuditRow[];
    },
    enabled: !!serviceKey,
  });

  const updateMutation = useMutation({
    mutationFn: async (params: { configKey: string; value: string; isSecret: boolean; changeReason: string }) =>
      ApiConfigApi.updateConfig(serviceKey, environment, params.configKey, params.value, params.isSecret, params.changeReason),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['apiConfig', serviceKey, environment] });
      qc.invalidateQueries({ queryKey: ['apiConfigAudit', serviceKey, environment] });
      setEditError(null);
      setEditRow(null);
    },
    onError: (error: any) => {
      const code = error?.response?.data?.error;
      if (code === 'config_encryption_not_configured') {
        setEditError(
          'Secret config storage is not configured on the server. Ask the platform team to set SECRETS_ENC_KEY in the backend environment, then redeploy.'
        );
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
        <FormControl size="small" sx={{ minWidth: 200 }}>
          <InputLabel>Service</InputLabel>
          <Select value={serviceKey} label="Service" onChange={(e) => setServiceKey(e.target.value)}>
            {(servicesQuery.data ?? ['NEDBANK_FUNERAL']).map((s) => (
              <MenuItem key={s} value={s}>{s}</MenuItem>
            ))}
          </Select>
        </FormControl>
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
                  <TableCell sx={{ maxWidth: 200 }}>{row.description}</TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>
                    {row.updated_at ? new Date(row.updated_at).toLocaleString() : '-'}
                    <br /><Typography variant="caption">by {row.updated_by}</Typography>
                  </TableCell>
                  <TableCell align="right">
                    <IconButton size="small" onClick={() => handleEdit(row)}><EditIcon fontSize="small" /></IconButton>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      {/* Audit Log */}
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
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{new Date(a.changed_at).toLocaleString()}</TableCell>
                      <TableCell>{a.change_reason ?? '-'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </AccordionDetails>
      </Accordion>

      {/* Edit Dialog */}
      <Dialog open={!!editRow} onClose={() => { setEditRow(null); setEditError(null); }} maxWidth="sm" fullWidth>
        <DialogTitle>Edit: {editRow?.config_key}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            {editError && (
              <Alert severity="error" onClose={() => setEditError(null)}>{editError}</Alert>
            )}
            {editRow?.is_secret && (
              <Alert severity="warning">This is a secret value. Enter the new plaintext value — it will be encrypted before storage.</Alert>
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
  const [selected, setSelected] = useState<string>(ENDPOINTS[0].name);
  const [testEnv, setTestEnv] = useState<'QA' | 'PRODUCTION'>('QA');
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [jsonValue, setJsonValue] = useState('{}');
  const [result, setResult] = useState<TestResult | null>(null);
  const [resultTab, setResultTab] = useState(0);
  const [history, setHistory] = useState<{ endpoint: string; ts: number; success: boolean; durationMs: number }[]>([]);

  const ep = ENDPOINTS.find((e) => e.name === selected)!;

  const testMutation = useMutation({
    mutationFn: async () => {
      const params: Record<string, unknown> = {};
      // Simple fields
      for (const f of ep.fields ?? []) {
        const v = fieldValues[f];
        if (f === 'isMMCovered') {
          params[f] = v === 'true';
        } else {
          params[f] = v ?? '';
        }
      }
      // JSON field
      if (ep.jsonField) {
        try {
          params[ep.jsonField] = JSON.parse(jsonValue);
        } catch {
          throw new Error(`Invalid JSON in ${ep.jsonField}`);
        }
      }
      const { data } = await FuneralApiTestApi.runTest(ep.name, params, testEnv);
      return data as TestResult;
    },
    onSuccess: (data) => {
      setResult(data);
      setHistory((h) => [{ endpoint: ep.name, ts: Date.now(), success: data.success, durationMs: data.durationMs }, ...h].slice(0, 20));
    },
    onError: (err: Error) => {
      setResult({ success: false, error: err.message, durationMs: 0 });
    },
  });

  const handleEndpointChange = useCallback((name: string) => {
    setSelected(name);
    setFieldValues({});
    setJsonValue('{}');
    setResult(null);
  }, []);

  return (
    <Box>
      <Stack direction="row" spacing={2} sx={{ mb: 2 }} alignItems="center">
        <Typography variant="subtitle2">Environment:</Typography>
        <ToggleButtonGroup
          size="small"
          exclusive
          value={testEnv}
          onChange={(_e, v) => v && setTestEnv(v)}
        >
          <ToggleButton value="QA">QA</ToggleButton>
          <ToggleButton value="PRODUCTION">PRODUCTION</ToggleButton>
        </ToggleButtonGroup>
      </Stack>
      <Box sx={{ display: 'flex', gap: 2, flexDirection: { xs: 'column', md: 'row' } }}>
      {/* Left: endpoint list */}
      <Paper sx={{ width: { xs: '100%', md: 280 }, flexShrink: 0, p: 1 }}>
        <Typography variant="subtitle2" sx={{ px: 1, pb: 1 }}>Endpoints</Typography>
        <RadioGroup value={selected} onChange={(e) => handleEndpointChange(e.target.value)}>
          {ENDPOINTS.map((e) => (
            <FormControlLabel
              key={e.name}
              value={e.name}
              control={<Radio size="small" />}
              label={
                <Stack direction="row" spacing={1} alignItems="center">
                  <Chip label={e.method} size="small" sx={{ fontFamily: 'monospace', fontSize: 11 }} />
                  <Typography variant="body2">{e.label}</Typography>
                </Stack>
              }
              sx={{ mx: 0 }}
            />
          ))}
        </RadioGroup>
      </Paper>

      {/* Right: params + result */}
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Paper sx={{ p: 2, mb: 2 }}>
          <Typography variant="subtitle1" fontWeight={600} gutterBottom>
            {ep.label} <Chip label={ep.method} size="small" sx={{ ml: 1 }} />
          </Typography>
          <Divider sx={{ mb: 2 }} />

          {/* Simple parameter fields */}
          {ep.fields && ep.fields.length > 0 && (
            <Stack spacing={1.5} sx={{ mb: 2 }}>
              {ep.fields.map((f) => (
                <TextField
                  key={f}
                  label={f}
                  size="small"
                  fullWidth
                  value={fieldValues[f] ?? ''}
                  onChange={(e) => setFieldValues((v) => ({ ...v, [f]: e.target.value }))}
                  placeholder={f === 'productId' ? 'e.g. 1390' : f === 'isMMCovered' ? 'true / false' : ''}
                />
              ))}
            </Stack>
          )}

          {/* JSON payload field */}
          {ep.jsonField && (
            <TextField
              label={`${ep.jsonField} (JSON)`}
              multiline
              minRows={4}
              maxRows={12}
              fullWidth
              value={jsonValue}
              onChange={(e) => setJsonValue(e.target.value)}
              sx={{ fontFamily: 'monospace', mb: 2 }}
            />
          )}

          <Button
            variant="contained"
            startIcon={testMutation.isPending ? <CircularProgress size={16} color="inherit" /> : <PlayArrowIcon />}
            disabled={testMutation.isPending}
            onClick={() => testMutation.mutate()}
          >
            Run Test
          </Button>
        </Paper>

        {/* Result panel */}
        {result && (
          <Paper sx={{ p: 2, mb: 2 }}>
            <Stack direction="row" spacing={2} alignItems="center" sx={{ mb: 1 }}>
              <Chip
                label={result.success ? 'Success' : 'Error'}
                color={result.success ? 'success' : 'error'}
                size="small"
              />
              <Typography variant="caption">{result.durationMs}ms</Typography>
            </Stack>
            <Tabs value={resultTab} onChange={(_e, v) => setResultTab(v)} sx={{ mb: 1 }}>
              <Tab label="Response" />
              <Tab label="Error" disabled={result.success} />
            </Tabs>
            <Box sx={{ maxHeight: 400, overflow: 'auto', bgcolor: '#1e1e1e', color: '#d4d4d4', borderRadius: 1, p: 1.5, fontFamily: 'monospace', fontSize: 13, whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
              {resultTab === 0 && JSON.stringify(result.data ?? result.error, null, 2)}
              {resultTab === 1 && JSON.stringify(result.error, null, 2)}
            </Box>
          </Paper>
        )}

        {/* Test History */}
        {history.length > 0 && (
          <Accordion>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Typography variant="subtitle2">Test History ({history.length})</Typography>
            </AccordionSummary>
            <AccordionDetails>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Endpoint</TableCell>
                    <TableCell>Result</TableCell>
                    <TableCell>Duration</TableCell>
                    <TableCell>Time</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {history.map((h, i) => (
                    <TableRow key={i}>
                      <TableCell>{h.endpoint}</TableCell>
                      <TableCell><Chip label={h.success ? 'OK' : 'ERR'} color={h.success ? 'success' : 'error'} size="small" /></TableCell>
                      <TableCell>{h.durationMs}ms</TableCell>
                      <TableCell>{new Date(h.ts).toLocaleTimeString()}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </AccordionDetails>
          </Accordion>
        )}
      </Box>
      </Box>
    </Box>
  );
}
