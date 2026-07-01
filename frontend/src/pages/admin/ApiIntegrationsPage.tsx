import { useState, useCallback, useEffect, useRef } from 'react';
import {
  Box, Tabs, Tab, Typography, Paper, Table, TableHead, TableRow, TableCell,
  TableBody, TableContainer, TablePagination, Button, TextField, Select, MenuItem, FormControl,
  InputLabel, IconButton, Dialog, DialogTitle, DialogContent, DialogActions,
  Chip, Alert, CircularProgress, Stack, ToggleButton, ToggleButtonGroup, Divider,
  Accordion, AccordionSummary, AccordionDetails, Radio, RadioGroup, FormControlLabel,
  LinearProgress,
} from '@mui/material';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import type { Dayjs } from 'dayjs';
import EditIcon from '@mui/icons-material/Edit';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import StopIcon from '@mui/icons-material/Stop';
import DownloadIcon from '@mui/icons-material/Download';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import RefreshIcon from '@mui/icons-material/Refresh';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AdminLayout } from '../../components/AdminLayout';
import { ApiConfigApi, ExternalApiLogsApi, FuneralApiTestApi, FuneralPayloadTemplatesApi } from '../../lib/api';
import { FUNERAL_ENDPOINTS } from '../../lib/funeralApiRegistry';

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

const ENDPOINTS: EndpointDef[] = FUNERAL_ENDPOINTS.map((e) => ({
  name: e.operation,
  label: e.label,
  method: e.method,
  fields: e.fields,
  jsonField: e.jsonField,
}));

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
            <Tab label="Payload Templates" />
            <Tab label="Logs" />
          </Tabs>
        </Paper>
        {tab === 0 && <ConfigurationTab />}
        {tab === 1 && <ApiTestingTab />}
        {tab === 2 && <PayloadTemplatesTab />}
        {tab === 3 && <LogsTab />}
      </Box>
    </AdminLayout>
  );
}

// ────────────────────────────────────────────────────────────
// Payload Templates Tab
// ────────────────────────────────────────────────────────────

type PayloadTemplateRow = {
  id: number;
  service_key: string;
  environment: string;
  operation: string;
  template_json: string;
  description?: string | null;
  updated_by: string;
  updated_at: string;
};

const TEMPLATE_BACKED_ENDPOINTS = FUNERAL_ENDPOINTS.filter((e) => e.templateBacked === true);

function PayloadTemplatesTab() {
  const qc = useQueryClient();
  const [environment, setEnvironment] = useState<'QA' | 'PRODUCTION'>('QA');
  const [operation, setOperation] = useState<string>(TEMPLATE_BACKED_ENDPOINTS[0]?.operation ?? 'generateQuote');
  const [description, setDescription] = useState<string>('');
  const [templateJson, setTemplateJson] = useState<string>('{}');
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [previewApplicationId, setPreviewApplicationId] = useState<string>('');
  const [previewResult, setPreviewResult] = useState<{ template: string; resolved: unknown } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const templatesQuery = useQuery({
    queryKey: ['funeralPayloadTemplates', environment],
    queryFn: async () => {
      const { data } = await FuneralPayloadTemplatesApi.list(environment);
      return (data as any)?.templates as PayloadTemplateRow[];
    },
  });

  const currentTemplateRow = (templatesQuery.data ?? []).find((t) => t.operation === operation) ?? null;

  // Keep editor in sync when operation/env changes or templates reload
  // (but don't overwrite user edits while saving/previewing — only set from server snapshot)
  const syncFromServer = useCallback(() => {
    setSaveMessage(null);
    setSaveError(null);
    setPreviewResult(null);
    setPreviewError(null);
    setDescription(currentTemplateRow?.description ?? '');
    setTemplateJson(currentTemplateRow?.template_json ?? '{}');
  }, [currentTemplateRow?.description, currentTemplateRow?.template_json]);

  useEffect(() => {
    syncFromServer();
  }, [syncFromServer, operation, environment, templatesQuery.data]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      // validate JSON client-side so we fail fast
      JSON.parse(templateJson);
      await FuneralPayloadTemplatesApi.upsert(environment, operation, templateJson, description || null);
    },
    onSuccess: () => {
      setSaveError(null);
      setSaveMessage('Saved.');
      qc.invalidateQueries({ queryKey: ['funeralPayloadTemplates', environment] });
    },
    onError: (err: any) => {
      setSaveMessage(null);
      setSaveError(err?.response?.data?.message || err?.message || 'Failed to save template');
    },
  });

  const previewMutation = useMutation({
    mutationFn: async () => {
      setPreviewResult(null);
      setPreviewError(null);
      const appId = Number(previewApplicationId);
      if (!appId || Number.isNaN(appId)) {
        throw new Error('Application ID is required for preview');
      }
      const { data } = await FuneralPayloadTemplatesApi.preview(environment, operation, appId);
      return data as { template: string; resolved: unknown };
    },
    onSuccess: (data) => {
      setPreviewError(null);
      setPreviewResult(data);
    },
    onError: (err: any) => {
      setPreviewResult(null);
      setPreviewError(err?.response?.data?.message || err?.message || 'Failed to preview template');
    },
  });

  return (
    <Box>
      <Stack direction="row" spacing={2} sx={{ mb: 2 }} alignItems="center">
        <Typography variant="subtitle2">Environment:</Typography>
        <ToggleButtonGroup
          size="small"
          exclusive
          value={environment}
          onChange={(_e, v) => v && setEnvironment(v)}
        >
          <ToggleButton value="QA">QA</ToggleButton>
          <ToggleButton value="PRODUCTION">PRODUCTION</ToggleButton>
        </ToggleButtonGroup>

        <FormControl size="small" sx={{ minWidth: 260 }}>
          <InputLabel>Operation</InputLabel>
          <Select
            value={operation}
            label="Operation"
            onChange={(e) => setOperation(String(e.target.value))}
          >
            {TEMPLATE_BACKED_ENDPOINTS.map((e) => (
              <MenuItem key={e.operation} value={e.operation}>
                {e.label} ({e.operation})
              </MenuItem>
            ))}
          </Select>
        </FormControl>

        <IconButton
          onClick={() => qc.invalidateQueries({ queryKey: ['funeralPayloadTemplates'] })}
          title="Refresh"
        >
          <RefreshIcon />
        </IconButton>
      </Stack>

      {templatesQuery.isLoading && <CircularProgress size={24} />}
      {templatesQuery.isError && <Alert severity="error">Failed to load templates</Alert>}

      {(saveError || saveMessage) && (
        <Alert severity={saveError ? 'error' : 'success'} sx={{ mb: 2 }} onClose={() => { setSaveError(null); setSaveMessage(null); }}>
          {saveError ?? saveMessage}
        </Alert>
      )}

      <Paper sx={{ p: 2, mb: 2 }}>
        <Typography variant="subtitle1" fontWeight={600} gutterBottom>
          Template
        </Typography>
        <Divider sx={{ mb: 2 }} />

        <TextField
          label="Description (optional)"
          size="small"
          fullWidth
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          sx={{ mb: 2 }}
        />

        <TextField
          label="templateJson (JSON with {{placeholders}})"
          multiline
          minRows={10}
          maxRows={22}
          fullWidth
          value={templateJson}
          onChange={(e) => setTemplateJson(e.target.value)}
          sx={{ fontFamily: 'monospace', mb: 2 }}
        />

        <Stack direction="row" spacing={2} alignItems="center">
          <Button
            variant="contained"
            disabled={saveMutation.isPending}
            onClick={() => saveMutation.mutate()}
          >
            {saveMutation.isPending ? <CircularProgress size={18} /> : 'Save'}
          </Button>
          {currentTemplateRow && (
            <Typography variant="caption" color="text.secondary">
              Last updated {new Date(currentTemplateRow.updated_at).toLocaleString()} by {currentTemplateRow.updated_by}
            </Typography>
          )}
        </Stack>
      </Paper>

      <Paper sx={{ p: 2 }}>
        <Typography variant="subtitle1" fontWeight={600} gutterBottom>
          Preview (requires Application ID)
        </Typography>
        <Divider sx={{ mb: 2 }} />

        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 2 }} alignItems="center">
          <TextField
            size="small"
            label="Application ID"
            value={previewApplicationId}
            onChange={(e) => setPreviewApplicationId(e.target.value)}
            sx={{ width: { xs: '100%', sm: 220 } }}
          />
          <Button
            variant="outlined"
            disabled={previewMutation.isPending}
            onClick={() => previewMutation.mutate()}
          >
            {previewMutation.isPending ? <CircularProgress size={18} /> : 'Preview'}
          </Button>
        </Stack>

        {previewError && (
          <Alert severity="error" sx={{ mb: 2 }} onClose={() => setPreviewError(null)}>
            {previewError}
          </Alert>
        )}

        {previewResult && (
          <Stack spacing={1.5}>
            <Typography variant="subtitle2">Stored template</Typography>
            <Box sx={{ maxHeight: 220, overflow: 'auto', bgcolor: '#1e1e1e', color: '#d4d4d4', borderRadius: 1, p: 1.5, fontFamily: 'monospace', fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
              {previewResult.template}
            </Box>
            <Typography variant="subtitle2">Resolved payload</Typography>
            <Box sx={{ maxHeight: 320, overflow: 'auto', bgcolor: '#1e1e1e', color: '#d4d4d4', borderRadius: 1, p: 1.5, fontFamily: 'monospace', fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
              {JSON.stringify(previewResult.resolved, null, 2)}
            </Box>
          </Stack>
        )}
      </Paper>
    </Box>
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
  const [templateJson, setTemplateJson] = useState<string | null>(null);
  const [templateInfo, setTemplateInfo] = useState<{ updated_at: string; updated_by: string; description?: string | null } | null>(null);
  const [previewApplicationId, setPreviewApplicationId] = useState<string>('');
  const [previewResolved, setPreviewResolved] = useState<unknown | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [result, setResult] = useState<TestResult | null>(null);
  const [resultTab, setResultTab] = useState(0);
  const [history, setHistory] = useState<{ endpoint: string; ts: number; success: boolean; durationMs: number }[]>([]);

  const ep = ENDPOINTS.find((e) => e.name === selected)!;

  const templatesQuery = useQuery({
    queryKey: ['funeralPayloadTemplatesForTest', testEnv],
    queryFn: async () => {
      const { data } = await FuneralPayloadTemplatesApi.list(testEnv);
      return (data as any)?.templates as PayloadTemplateRow[];
    },
  });

  useEffect(() => {
    const row = (templatesQuery.data ?? []).find((t) => t.operation === ep.name) ?? null;
    if (row) {
      setTemplateJson(row.template_json);
      setTemplateInfo({ updated_at: row.updated_at, updated_by: row.updated_by, description: row.description });
      // Prefill editor with template (placeholders visible) so tests are easy to iterate.
      if (ep.jsonField) setJsonValue(row.template_json || '{}');
    } else {
      setTemplateJson(null);
      setTemplateInfo(null);
      setPreviewResolved(null);
      setPreviewError(null);
    }
  }, [templatesQuery.data, ep.name, ep.jsonField]);

  const previewMutation = useMutation({
    mutationFn: async () => {
      setPreviewResolved(null);
      setPreviewError(null);
      const appId = Number(previewApplicationId);
      if (!appId || Number.isNaN(appId)) throw new Error('Application ID is required for preview');
      // Parse the JSON editor value so {{body.*}} placeholders resolve in the preview
      let previewBody: unknown = {};
      if (ep.jsonField && jsonValue && jsonValue.trim() !== '{}') {
        try { previewBody = JSON.parse(jsonValue); } catch { /* ignore parse errors during preview */ }
      }
      const { data } = await FuneralPayloadTemplatesApi.preview(testEnv, ep.name, appId, previewBody);
      return data as { resolved: unknown };
    },
    onSuccess: (data) => {
      setPreviewError(null);
      setPreviewResolved((data as any)?.resolved ?? data);
    },
    onError: (err: any) => {
      setPreviewResolved(null);
      setPreviewError(err?.response?.data?.message || err?.message || 'Failed to preview template');
    },
  });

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
          // If a template exists, backend will ignore payload and use template-only.
          // We still parse JSON so errors are surfaced while editing the template JSON.
          params[ep.jsonField] = JSON.parse(jsonValue);
        } catch {
          throw new Error(`Invalid JSON in ${ep.jsonField}`);
        }
      }
      const appId = previewApplicationId ? Number(previewApplicationId) : undefined;
      const { data } = await FuneralApiTestApi.runTest(ep.name, params, testEnv, appId && !Number.isNaN(appId) ? appId : undefined);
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
    setTemplateJson(null);
    setTemplateInfo(null);
    setPreviewApplicationId('');
    setPreviewResolved(null);
    setPreviewError(null);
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

          {templateJson && (
            <Alert severity="info" sx={{ mb: 2 }}>
              A payload template exists for <strong>{ep.name}</strong> in <strong>{testEnv}</strong>. The backend will use the template (template-only) when running this test.
              {templateInfo && (
                <>
                  <br />
                  <span style={{ opacity: 0.85 }}>
                    Last updated {new Date(templateInfo.updated_at).toLocaleString()} by {templateInfo.updated_by}
                  </span>
                </>
              )}
            </Alert>
          )}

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

          {templateJson && (
            <Paper variant="outlined" sx={{ p: 1.5, mb: 2 }}>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems="center">
                <TextField
                  size="small"
                  label="Preview Application ID"
                  value={previewApplicationId}
                  onChange={(e) => setPreviewApplicationId(e.target.value)}
                  sx={{ width: { xs: '100%', sm: 220 } }}
                />
                <Button
                  variant="outlined"
                  disabled={previewMutation.isPending}
                  onClick={() => previewMutation.mutate()}
                >
                  {previewMutation.isPending ? <CircularProgress size={18} /> : 'Preview Resolved'}
                </Button>
              </Stack>
              {previewError && <Alert severity="error" sx={{ mt: 1.5 }} onClose={() => setPreviewError(null)}>{previewError}</Alert>}
              {previewResolved != null && (
                <Box sx={{ mt: 1.5, maxHeight: 240, overflow: 'auto', bgcolor: '#1e1e1e', color: '#d4d4d4', borderRadius: 1, p: 1.5, fontFamily: 'monospace', fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                  {JSON.stringify(previewResolved as any, null, 2)}
                </Box>
              )}
            </Paper>
          )}

          <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap">
            <Button
              variant="contained"
              startIcon={testMutation.isPending ? <CircularProgress size={16} color="inherit" /> : <PlayArrowIcon />}
              disabled={testMutation.isPending}
              onClick={() => testMutation.mutate()}
            >
              Run Test
            </Button>
            {templateJson && previewApplicationId && Number(previewApplicationId) > 0 && (
              <Typography variant="caption" color="text.secondary">
                Using application <strong>#{previewApplicationId}</strong> context to resolve template placeholders
              </Typography>
            )}
            {templateJson && (!previewApplicationId || Number(previewApplicationId) <= 0) && (
              <Typography variant="caption" color="warning.main">
                No application ID set — template placeholders like <code>{'{{identity.*}}'}</code> will not resolve
              </Typography>
            )}
          </Stack>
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

        {/* Batch check — only for getClientDetails */}
        {selected === 'getClientDetails' && (
          <ClientDetailsBatchSection testEnv={testEnv} />
        )}
      </Box>
      </Box>
    </Box>
  );
}

// ────────────────────────────────────────────────────────────
// Client Details Batch Check
// ────────────────────────────────────────────────────────────

type BatchRow = {
  idNumber: string;
  status: 'ok' | 'error';
  fullName: string;
  cisNumber: string;
  resultCode: string;
  resultDescription: string;
  durationMs: number;
};

function ClientDetailsBatchSection({ testEnv }: { testEnv: 'QA' | 'PRODUCTION' }) {
  const [idListText, setIdListText] = useState('');
  const [rows, setRows] = useState<BatchRow[]>([]);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const abortRef = useRef(false);

  const parseIds = (text: string): string[] =>
    text.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean);

  const handleRun = async () => {
    const ids = parseIds(idListText);
    if (!ids.length) return;
    abortRef.current = false;
    setRunning(true);
    setRows([]);
    setProgress({ current: 0, total: ids.length });

    for (let i = 0; i < ids.length; i++) {
      if (abortRef.current) break;
      const id = ids[i];
      setProgress({ current: i + 1, total: ids.length });
      try {
        const { data } = await FuneralApiTestApi.runTest('getClientDetails', { idNumber: id }, testEnv);
        const result = data as TestResult;
        const rd = result.data as any;
        const resultCode: string = rd?.resultSet?.resultCode ?? '';
        const resultDescription: string = rd?.resultSet?.resultDescription ?? '';
        const d = rd?.data ?? {};
        const fullName = [d.firstName, d.middleName, d.surname].filter(Boolean).join(' ');
        setRows((prev) => [...prev, {
          idNumber: id,
          status: result.success && resultCode === 'R00' ? 'ok' : 'error',
          fullName,
          cisNumber: d.cisNumber ?? '',
          resultCode,
          resultDescription,
          durationMs: result.durationMs,
        }]);
      } catch (err: any) {
        setRows((prev) => [...prev, {
          idNumber: id,
          status: 'error',
          fullName: '',
          cisNumber: '',
          resultCode: 'ERR',
          resultDescription: err?.message ?? 'Request failed',
          durationMs: 0,
        }]);
      }
    }
    setRunning(false);
  };

  const handleStop = () => { abortRef.current = true; };

  const handleDownloadCsv = () => {
    const header = ['ID Number', 'Status', 'Full Name', 'CIS Number', 'Result Code', 'Description', 'Duration (ms)'];
    const csvRows = rows.map((r) =>
      [r.idNumber, r.status === 'ok' ? 'SUCCESS' : 'FAILED', r.fullName, r.cisNumber, r.resultCode, r.resultDescription, String(r.durationMs)]
        .map((v) => `"${v.replace(/"/g, '""')}"`)
        .join(',')
    );
    const csv = [header.join(','), ...csvRows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `client-details-batch-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const ids = parseIds(idListText);
  const successCount = rows.filter((r) => r.status === 'ok').length;
  const failCount = rows.filter((r) => r.status === 'error').length;
  const stoppedEarly = !running && rows.length > 0 && rows.length < progress.total;

  return (
    <Paper sx={{ p: 2, mt: 2 }}>
      <Typography variant="subtitle1" fontWeight={600} gutterBottom>
        Batch Check
      </Typography>
      <Divider sx={{ mb: 2 }} />

      <TextField
        label="ID Numbers (newline or comma-separated)"
        multiline
        minRows={4}
        maxRows={10}
        fullWidth
        value={idListText}
        onChange={(e) => setIdListText(e.target.value)}
        placeholder={'00123456789\n98765432100\n12345678901'}
        disabled={running}
        sx={{ mb: 2, '& textarea': { fontFamily: 'monospace' } }}
        helperText={ids.length > 0 ? `${ids.length} ID${ids.length !== 1 ? 's' : ''} detected` : 'Paste IDs above'}
      />

      <Stack direction="row" spacing={2} alignItems="center" sx={{ mb: 2 }}>
        <Button
          variant="contained"
          startIcon={running ? <CircularProgress size={16} color="inherit" /> : <PlayArrowIcon />}
          disabled={running || ids.length === 0}
          onClick={handleRun}
        >
          {running ? `Running… (${progress.current}/${progress.total})` : `Run Batch (${ids.length})`}
        </Button>
        {running && (
          <Button variant="outlined" color="error" startIcon={<StopIcon />} onClick={handleStop}>
            Stop
          </Button>
        )}
        {rows.length > 0 && !running && (
          <Button variant="outlined" startIcon={<DownloadIcon />} onClick={handleDownloadCsv}>
            Download CSV
          </Button>
        )}
      </Stack>

      {running && (
        <Box sx={{ mb: 2 }}>
          <Typography variant="caption" color="text.secondary" sx={{ mb: 0.5, display: 'block' }}>
            Checking {progress.current} / {progress.total}…
          </Typography>
          <LinearProgress variant="determinate" value={progress.total > 0 ? (progress.current / progress.total) * 100 : 0} />
        </Box>
      )}

      {rows.length > 0 && (
        <>
          <Stack direction="row" spacing={1} sx={{ mb: 1.5 }} alignItems="center">
            <Chip label={`${successCount} passed`} color="success" size="small" />
            <Chip label={`${failCount} failed`} color={failCount > 0 ? 'error' : 'default'} size="small" />
            {stoppedEarly && <Chip label="Stopped early" color="warning" size="small" />}
          </Stack>
          <TableContainer sx={{ maxHeight: 420 }}>
            <Table size="small" stickyHeader>
              <TableHead>
                <TableRow>
                  <TableCell>ID Number</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>Full Name</TableCell>
                  <TableCell>CIS Number</TableCell>
                  <TableCell>Result Code</TableCell>
                  <TableCell>Description</TableCell>
                  <TableCell align="right">Duration</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((r, i) => (
                  <TableRow key={i}>
                    <TableCell sx={{ fontFamily: 'monospace', fontSize: 12 }}>{r.idNumber}</TableCell>
                    <TableCell>
                      <Chip label={r.status === 'ok' ? '✓' : '✗'} color={r.status === 'ok' ? 'success' : 'error'} size="small" />
                    </TableCell>
                    <TableCell>{r.fullName || '-'}</TableCell>
                    <TableCell sx={{ fontFamily: 'monospace', fontSize: 12 }}>{r.cisNumber || '-'}</TableCell>
                    <TableCell><code>{r.resultCode}</code></TableCell>
                    <TableCell>{r.resultDescription}</TableCell>
                    <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{r.durationMs}ms</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </>
      )}
    </Paper>
  );
}

// ────────────────────────────────────────────────────────────
// Logs Tab
// ────────────────────────────────────────────────────────────

function prettyJson(raw: string | null | undefined): string {
  if (!raw) return '(none)';
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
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

const LOGS_PAGE_SIZE = 25;

function formatActorUser(row: Pick<ExternalApiLogRow, 'actor_user_id' | 'actor_user_email'>): string {
  if (row.actor_user_email) return row.actor_user_email;
  if (row.actor_user_id) return `User #${row.actor_user_id}`;
  return '-';
}

function LogsTab() {
  const qc = useQueryClient();
  const [environment, setEnvironment] = useState<'QA' | 'PRODUCTION'>('QA');
  const [operation, setOperation] = useState('');
  const [applicationId, setApplicationId] = useState('');
  const [trackingId, setTrackingId] = useState('');
  const [fromDate, setFromDate] = useState<Dayjs | null>(null);
  const [toDate, setToDate] = useState<Dayjs | null>(null);
  const [page, setPage] = useState(0);
  const [selectedRow, setSelectedRow] = useState<ExternalApiLogRow | null>(null);

  const resetPage = () => setPage(0);
  const handleEnvironmentChange = (_e: any, v: any) => { if (v) { setEnvironment(v); resetPage(); } };
  const handleOperationChange = (e: React.ChangeEvent<HTMLInputElement>) => { setOperation(e.target.value); resetPage(); };
  const handleApplicationIdChange = (e: React.ChangeEvent<HTMLInputElement>) => { setApplicationId(e.target.value); resetPage(); };
  const handleTrackingIdChange = (e: React.ChangeEvent<HTMLInputElement>) => { setTrackingId(e.target.value); resetPage(); };
  const handleFromDateChange = (v: Dayjs | null) => { setFromDate(v); resetPage(); };
  const handleToDateChange = (v: Dayjs | null) => { setToDate(v); resetPage(); };

  const logsQuery = useQuery({
    queryKey: ['externalApiLogs', environment, operation, applicationId, trackingId, fromDate?.toISOString(), toDate?.toISOString(), page],
    queryFn: async () => {
      const { data } = await ExternalApiLogsApi.list({
        serviceKey: 'NEDBANK_FUNERAL',
        environment,
        operation: operation || undefined,
        applicationId: applicationId || undefined,
        trackingId: trackingId || undefined,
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
          onChange={handleEnvironmentChange}
        >
          <ToggleButton value="QA">QA</ToggleButton>
          <ToggleButton value="PRODUCTION">PRODUCTION</ToggleButton>
        </ToggleButtonGroup>

        <TextField
          size="small"
          label="Operation"
          value={operation}
          onChange={handleOperationChange}
          placeholder="e.g. generateQuote"
          sx={{ minWidth: 200 }}
        />
        <TextField
          size="small"
          label="Application ID"
          value={applicationId}
          onChange={handleApplicationIdChange}
          sx={{ width: 160 }}
        />
        <TextField
          size="small"
          label="Quote / Tracking ID"
          value={trackingId}
          onChange={handleTrackingIdChange}
          sx={{ width: 200 }}
        />
        <DatePicker
          label="From"
          value={fromDate}
          onChange={handleFromDateChange}
          slotProps={{ textField: { size: 'small', sx: { width: 160 } } }}
        />
        <DatePicker
          label="To"
          value={toDate}
          onChange={handleToDateChange}
          slotProps={{ textField: { size: 'small', sx: { width: 160 } } }}
        />

        <IconButton
          onClick={() => { resetPage(); qc.invalidateQueries({ queryKey: ['externalApiLogs'] }); }}
          title="Refresh"
        >
          <RefreshIcon />
        </IconButton>
      </Stack>

      {logsQuery.isLoading && <CircularProgress size={24} />}
      {logsQuery.isError && (
        <Alert severity="error">Failed to load logs</Alert>
      )}

      {logsQuery.data && (
        <Paper>
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Time</TableCell>
                  <TableCell>Op</TableCell>
                  <TableCell>Method</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>Duration</TableCell>
                  <TableCell>App</TableCell>
                  <TableCell>Quote ID</TableCell>
                  <TableCell>User</TableCell>
                  <TableCell sx={{ maxWidth: 420 }}>URL</TableCell>
                  <TableCell align="right">Details</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {logsQuery.data.rows.map((r) => (
                  <TableRow key={r.id} hover>
                    <TableCell>{new Date(r.created_at).toLocaleString()}</TableCell>
                    <TableCell><strong>{r.operation}</strong></TableCell>
                    <TableCell><Chip label={r.method} size="small" /></TableCell>
                    <TableCell>
                      {r.status_code != null
                        ? <Chip label={String(r.status_code)} size="small" color={(r.status_code >= 400) ? 'error' : 'success'} />
                        : '-'}
                    </TableCell>
                    <TableCell>{r.duration_ms != null ? `${r.duration_ms}ms` : '-'}</TableCell>
                    <TableCell>{r.application_id ?? '-'}</TableCell>
                    <TableCell sx={{ fontFamily: 'monospace', fontSize: 12 }}>{r.tracking_id ?? '-'}</TableCell>
                    <TableCell sx={{ maxWidth: 220, wordBreak: 'break-word' }}>{formatActorUser(r)}</TableCell>
                    <TableCell sx={{ maxWidth: 420, wordBreak: 'break-all' }}>{r.url}</TableCell>
                    <TableCell align="right">
                      <IconButton size="small" onClick={() => setSelectedRow(r)}>
                        <VisibilityIcon fontSize="small" />
                      </IconButton>
                    </TableCell>
                  </TableRow>
                ))}
                {logsQuery.data.rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={10}>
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
              {/* Summary row */}
              <Stack direction="row" spacing={3} flexWrap="wrap" useFlexGap>
                <Typography variant="body2"><strong>Time:</strong> {new Date(selectedRow.created_at).toLocaleString()}</Typography>
                <Typography variant="body2"><strong>Method:</strong> {selectedRow.method}</Typography>
                <Typography variant="body2"><strong>Env:</strong> {selectedRow.environment}</Typography>
                {selectedRow.duration_ms != null && (
                  <Typography variant="body2"><strong>Duration:</strong> {selectedRow.duration_ms}ms</Typography>
                )}
                {selectedRow.application_id != null && (
                  <Typography variant="body2"><strong>App ID:</strong> {selectedRow.application_id}</Typography>
                )}
                {(selectedRow.actor_user_id || selectedRow.actor_user_email) && (
                  <Typography variant="body2">
                    <strong>User:</strong> {formatActorUser(selectedRow)}
                    {selectedRow.actor_user_email && selectedRow.actor_user_id && (
                      <> (ID: {selectedRow.actor_user_id})</>
                    )}
                  </Typography>
                )}
                {selectedRow.tracking_id && (
                  <Typography variant="body2" sx={{ fontFamily: 'monospace' }}>
                    <strong>Quote ID:</strong> {selectedRow.tracking_id}
                  </Typography>
                )}
                {selectedRow.correlation_id && (
                  <Typography variant="body2" sx={{ wordBreak: 'break-all' }}>
                    <strong>Correlation:</strong> {selectedRow.correlation_id}
                  </Typography>
                )}
              </Stack>

              <Typography variant="body2" sx={{ wordBreak: 'break-all' }}>
                <strong>URL:</strong> {selectedRow.url}
              </Typography>

              <Divider />

              {/* Query params */}
              {selectedRow.query_json && (
                <>
                  <Typography variant="subtitle2">Query Parameters</Typography>
                  <Box sx={{ maxHeight: 120, overflow: 'auto', bgcolor: '#1e1e1e', color: '#d4d4d4', borderRadius: 1, p: 1.5, fontFamily: 'monospace', fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                    {prettyJson(selectedRow.query_json)}
                  </Box>
                </>
              )}

              {/* Request headers */}
              {selectedRow.request_headers_json && (
                <>
                  <Typography variant="subtitle2">Request Headers (masked)</Typography>
                  <Box sx={{ maxHeight: 160, overflow: 'auto', bgcolor: '#1e1e1e', color: '#d4d4d4', borderRadius: 1, p: 1.5, fontFamily: 'monospace', fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                    {prettyJson(selectedRow.request_headers_json)}
                  </Box>
                </>
              )}

              {/* Request body */}
              <Typography variant="subtitle2">Request Body (masked)</Typography>
              <Box sx={{ maxHeight: 280, overflow: 'auto', bgcolor: '#1e1e1e', color: '#d4d4d4', borderRadius: 1, p: 1.5, fontFamily: 'monospace', fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                {prettyJson(selectedRow.request_body_json)}
              </Box>

              {/* Response headers */}
              {selectedRow.response_headers_json && (
                <>
                  <Typography variant="subtitle2">Response Headers</Typography>
                  <Box sx={{ maxHeight: 120, overflow: 'auto', bgcolor: '#1e1e1e', color: '#d4d4d4', borderRadius: 1, p: 1.5, fontFamily: 'monospace', fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                    {prettyJson(selectedRow.response_headers_json)}
                  </Box>
                </>
              )}

              {/* Response body */}
              <Typography variant="subtitle2">Response Body (masked)</Typography>
              <Box sx={{ maxHeight: 340, overflow: 'auto', bgcolor: '#1e1e1e', color: '#d4d4d4', borderRadius: 1, p: 1.5, fontFamily: 'monospace', fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                {prettyJson(selectedRow.response_body_json)}
              </Box>

              {/* Error */}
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
