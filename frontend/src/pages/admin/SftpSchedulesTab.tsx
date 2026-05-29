import { Fragment, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  IconButton,
  InputLabel,
  List,
  ListItem,
  ListItemText,
  MenuItem,
  Paper,
  Radio,
  RadioGroup,
  Select,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import {
  Add as AddIcon,
  Cancel as CancelIcon,
  CheckCircle as CheckCircleIcon,
  Delete as DeleteIcon,
  Edit as EditIcon,
  PlayArrow as PlayArrowIcon,
  Schedule as ScheduleIcon,
} from '@mui/icons-material';
import {
  AdminApi,
  WorkflowApi,
  type SftpConfiguration,
  type SftpExportFormat,
  type SftpSchedule,
  type SftpScheduleFormData,
  type SftpScheduleLookbackMode,
} from '../../lib/api';
import { formatDateTimeDMY } from '../../lib/date';

const TIMEZONES = ['Africa/Windhoek', 'UTC', 'Africa/Johannesburg'];

/** Products that support the Nedbank TCS 23-column export format. */
const FUNERAL_PRODUCTS = new Set(['funeral_cover_tcs', 'funeral_fixed']);

const EMPTY_FORM: SftpScheduleFormData = {
  sftpConfigId: '',
  productKey: '',
  name: '',
  scheduleCron: '0 2 * * *',
  timezone: 'Africa/Windhoek',
  statusFilter: ['SUBMITTED'],
  lookbackMode: 'INCREMENTAL',
  lookbackHours: null,
  enabled: true,
  exportFormat: 'STANDARD',
  fileExtension: 'csv',
  fileNamePrefix: null,
  staticFilename: false,
};

interface SftpSchedulesTabProps {
  productOptions: Array<{ key_slug: string; name: string; is_active: boolean }>;
  productNameByKey: Map<string, string>;
  configurations: SftpConfiguration[];
}

export function SftpSchedulesTab({
  productOptions,
  productNameByKey,
  configurations,
}: SftpSchedulesTabProps) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<SftpScheduleFormData>(EMPTY_FORM);
  const [cronError, setCronError] = useState<string | null>(null);
  const [cronPreview, setCronPreview] = useState<string[]>([]);
  const [previewLoading, setPreviewLoading] = useState(false);

  const [deleteConfirm, setDeleteConfirm] = useState<{ open: boolean; id: string | null; name: string | null }>({
    open: false,
    id: null,
    name: null,
  });

  const schedulesQuery = useQuery({
    queryKey: ['sftpSchedules'],
    queryFn: async () => {
      const { data } = await AdminApi.listSftpSchedules();
      return data.items || [];
    },
  });

  const { data: workflowStates = [] } = useQuery({
    queryKey: ['workflow', 'states'],
    queryFn: async () => (await WorkflowApi.getStates()).data,
    staleTime: 5 * 60 * 1000,
  });

  const enabledConfigs = useMemo(
    () => configurations.filter((c) => c.enabled),
    [configurations]
  );

  const productNameFor = (key: string) => productNameByKey.get(key) || key;

  const previewCron = async (cron: string, timezone: string) => {
    setPreviewLoading(true);
    setCronError(null);
    try {
      const { data } = await AdminApi.previewSftpCron(cron, timezone);
      setCronPreview(data.next || []);
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.response?.data?.error ||
        'Invalid cron expression';
      setCronError(msg);
      setCronPreview([]);
    } finally {
      setPreviewLoading(false);
    }
  };

  // Re-preview the cron whenever the value or timezone changes (debounced).
  useEffect(() => {
    if (!dialogOpen) return;
    const t = setTimeout(() => {
      if (formData.scheduleCron && formData.scheduleCron.trim().length > 0) {
        previewCron(formData.scheduleCron.trim(), formData.timezone);
      } else {
        setCronPreview([]);
      }
    }, 400);
    return () => clearTimeout(t);
  }, [formData.scheduleCron, formData.timezone, dialogOpen]);

  const createMutation = useMutation({
    mutationFn: (data: SftpScheduleFormData) => AdminApi.createSftpSchedule(data),
    onSuccess: () => {
      setSuccess('Schedule created');
      setError(null);
      setDialogOpen(false);
      queryClient.invalidateQueries({ queryKey: ['sftpSchedules'] });
    },
    onError: (err: any) => {
      setError(err?.response?.data?.message || 'Failed to create schedule');
      setSuccess(null);
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: SftpScheduleFormData }) =>
      AdminApi.updateSftpSchedule(id, data),
    onSuccess: () => {
      setSuccess('Schedule updated');
      setError(null);
      setDialogOpen(false);
      queryClient.invalidateQueries({ queryKey: ['sftpSchedules'] });
    },
    onError: (err: any) => {
      setError(err?.response?.data?.message || 'Failed to update schedule');
      setSuccess(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => AdminApi.deleteSftpSchedule(id),
    onSuccess: () => {
      setSuccess('Schedule deleted');
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['sftpSchedules'] });
    },
    onError: (err: any) => {
      setError(err?.response?.data?.message || 'Failed to delete schedule');
      setSuccess(null);
    },
  });

  const runNowMutation = useMutation({
    mutationFn: (id: string) => AdminApi.runSftpScheduleNow(id),
    onSuccess: () => {
      setSuccess('Schedule queued for the next worker tick');
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['sftpSchedules'] });
    },
    onError: (err: any) => {
      setError(err?.response?.data?.message || 'Failed to queue schedule');
      setSuccess(null);
    },
  });

  const handleAdd = () => {
    setEditingId(null);
    setFormData({
      ...EMPTY_FORM,
      sftpConfigId: enabledConfigs[0]?.id || '',
      productKey: productOptions[0]?.key_slug || '',
    });
    setCronPreview([]);
    setCronError(null);
    setDialogOpen(true);
  };

  const handleEdit = (s: SftpSchedule) => {
    setEditingId(s.id);
    setFormData({
      sftpConfigId: s.sftpConfigId,
      productKey: s.productKey,
      name: s.name,
      scheduleCron: s.scheduleCron,
      timezone: s.timezone,
      statusFilter: s.statusFilter ?? [],
      lookbackMode: s.lookbackMode,
      lookbackHours: s.lookbackHours,
      enabled: s.enabled,
      exportFormat: s.exportFormat ?? 'STANDARD',
      fileExtension: s.fileExtension ?? 'csv',
      fileNamePrefix: s.fileNamePrefix ?? null,
      staticFilename: s.staticFilename ?? false,
    });
    setCronPreview([]);
    setCronError(null);
    setDialogOpen(true);
  };

  const handleSubmit = () => {
    if (!formData.name.trim()) {
      setError('Name is required');
      return;
    }
    if (!formData.sftpConfigId) {
      setError('SFTP destination is required');
      return;
    }
    if (!formData.productKey) {
      setError('Product is required');
      return;
    }
    if (!formData.scheduleCron.trim()) {
      setError('Cron expression is required');
      return;
    }
    if (cronError) {
      setError(`Invalid cron: ${cronError}`);
      return;
    }
    if (formData.lookbackMode === 'WINDOW' && (!formData.lookbackHours || formData.lookbackHours <= 0)) {
      setError('Lookback hours is required for Window mode');
      return;
    }

    const payload: SftpScheduleFormData = {
      ...formData,
      lookbackHours: formData.lookbackMode === 'WINDOW' ? formData.lookbackHours : null,
      statusFilter: formData.statusFilter && formData.statusFilter.length > 0 ? formData.statusFilter : null,
    };

    if (editingId) {
      updateMutation.mutate({ id: editingId, data: payload });
    } else {
      createMutation.mutate(payload);
    }
  };

  const handleDelete = (s: SftpSchedule) => {
    setDeleteConfirm({ open: true, id: s.id, name: s.name });
  };

  const schedules: SftpSchedule[] = schedulesQuery.data || [];

  return (
    <Box>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
        <Typography variant="h6" sx={{ fontWeight: 600 }}>
          Scheduled Exports
        </Typography>
        <Button
          variant="contained"
          startIcon={<AddIcon />}
          onClick={handleAdd}
          disabled={enabledConfigs.length === 0}
          sx={{ background: (t) => t.palette.gradients.primary }}
        >
          Add Schedule
        </Button>
      </Stack>

      {enabledConfigs.length === 0 && (
        <Alert severity="info" sx={{ mb: 2 }}>
          No enabled SFTP configurations. Create or enable a configuration on the Configurations tab first.
        </Alert>
      )}

      {error && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
      {success && (
        <Alert severity="success" sx={{ mb: 2 }} onClose={() => setSuccess(null)}>
          {success}
        </Alert>
      )}

      <Paper>
        <TableContainer>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Name</TableCell>
                <TableCell>Destination</TableCell>
                <TableCell>Product</TableCell>
                <TableCell>Cron</TableCell>
                <TableCell>Mode</TableCell>
                <TableCell>Last Run</TableCell>
                <TableCell>Next Run</TableCell>
                <TableCell>Status</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {schedulesQuery.isLoading ? (
                <TableRow>
                  <TableCell colSpan={9} align="center">
                    <CircularProgress />
                  </TableCell>
                </TableRow>
              ) : schedules.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} align="center">
                    <Typography variant="body2" color="text.secondary">
                      No schedules yet. Click "Add Schedule" to create one.
                    </Typography>
                  </TableCell>
                </TableRow>
              ) : (
                schedules.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell>
                      <Stack direction="row" alignItems="center" spacing={1}>
                        <ScheduleIcon color="primary" fontSize="small" />
                        <Typography variant="body2" sx={{ fontWeight: 500 }}>
                          {s.name}
                        </Typography>
                      </Stack>
                    </TableCell>
                    <TableCell>
                      <Typography variant="body2">{s.sftpConfigName ?? '—'}</Typography>
                    </TableCell>
                    <TableCell>
                      <Typography variant="body2">{productNameFor(s.productKey)}</Typography>
                    </TableCell>
                    <TableCell>
                      <Typography variant="body2" fontFamily="monospace">
                        {s.scheduleCron}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {s.timezone}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <Chip label={s.lookbackMode} size="small" variant="outlined" />
                      {s.lookbackMode === 'WINDOW' && s.lookbackHours ? (
                        <Typography variant="caption" color="text.secondary" display="block">
                          {s.lookbackHours}h window
                        </Typography>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <Typography variant="caption" color="text.secondary">
                        {s.lastRunAt ? formatDateTimeDMY(s.lastRunAt) : '—'}
                      </Typography>
                      {s.lastRunRowCount !== null && (
                        <Typography variant="caption" color="text.secondary" display="block">
                          {s.lastRunRowCount} rows
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell>
                      <Typography variant="caption" color="text.secondary">
                        {s.nextRunAt ? formatDateTimeDMY(s.nextRunAt) : '—'}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <Stack spacing={0.5}>
                        <Chip
                          label={s.enabled ? 'Enabled' : 'Disabled'}
                          color={s.enabled ? 'success' : 'default'}
                          size="small"
                        />
                        {s.lastRunStatus && (
                          <Chip
                            label={s.lastRunStatus}
                            color={
                              s.lastRunStatus === 'SUCCESS'
                                ? 'success'
                                : s.lastRunStatus === 'FAILED'
                                  ? 'error'
                                  : s.lastRunStatus === 'RUNNING'
                                    ? 'info'
                                    : 'default'
                            }
                            size="small"
                            variant="outlined"
                          />
                        )}
                      </Stack>
                    </TableCell>
                    <TableCell align="right">
                      <Stack direction="row" spacing={0.5} justifyContent="flex-end">
                        <Tooltip title={s.enabled ? 'Run now (next worker tick)' : 'Enable the schedule first'}>
                          <span>
                            <IconButton
                              size="small"
                              color="info"
                              disabled={!s.enabled || runNowMutation.isPending}
                              onClick={() => runNowMutation.mutate(s.id)}
                            >
                              <PlayArrowIcon />
                            </IconButton>
                          </span>
                        </Tooltip>
                        <Tooltip title="Edit">
                          <IconButton size="small" color="primary" onClick={() => handleEdit(s)}>
                            <EditIcon />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title="Delete">
                          <IconButton
                            size="small"
                            color="error"
                            onClick={() => handleDelete(s)}
                            disabled={deleteMutation.isPending}
                          >
                            <DeleteIcon />
                          </IconButton>
                        </Tooltip>
                      </Stack>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </Paper>

      {/* Add / Edit Dialog */}
      <Dialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        maxWidth="md"
        fullWidth
      >
        <DialogTitle>
          <Stack direction="row" alignItems="center" spacing={1}>
            <ScheduleIcon color="primary" />
            <Typography variant="h6">{editingId ? 'Edit Schedule' : 'Add Schedule'}</Typography>
          </Stack>
        </DialogTitle>
        <DialogContent>
          <Stack spacing={3} sx={{ mt: 1 }}>
            <TextField
              label="Name"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              fullWidth
              required
              helperText="A human-readable name (e.g. 'Funeral nightly dump')"
            />

            <FormControl fullWidth required>
              <InputLabel>SFTP Destination</InputLabel>
              <Select
                value={formData.sftpConfigId}
                label="SFTP Destination"
                onChange={(e) => setFormData({ ...formData, sftpConfigId: String(e.target.value) })}
              >
                {enabledConfigs.map((c) => (
                  <MenuItem key={c.id} value={c.id}>
                    {c.name} ({c.host})
                  </MenuItem>
                ))}
              </Select>
            </FormControl>

            <FormControl fullWidth required>
              <InputLabel>Product</InputLabel>
              <Select
                value={formData.productKey}
                label="Product"
                onChange={(e) => {
                  const key = String(e.target.value);
                  setFormData({
                    ...formData,
                    productKey: key,
                    // Reset export format to STANDARD when switching to a non-funeral product
                    exportFormat: FUNERAL_PRODUCTS.has(key) ? formData.exportFormat : 'STANDARD',
                  });
                }}
              >
                {productOptions.map((p) => (
                  <MenuItem key={p.key_slug} value={p.key_slug}>
                    {p.name}
                  </MenuItem>
                ))}
                {/* Preserve unknown/legacy product key from existing schedule */}
                {formData.productKey &&
                  !productOptions.some((p) => p.key_slug === formData.productKey) && (
                    <MenuItem value={formData.productKey}>
                      {productNameByKey.get(formData.productKey) || formData.productKey}
                    </MenuItem>
                  )}
              </Select>
            </FormControl>

            {FUNERAL_PRODUCTS.has(formData.productKey) && (
              <FormControl fullWidth>
                <InputLabel>Export Format</InputLabel>
                <Select
                  value={formData.exportFormat}
                  label="Export Format"
                  onChange={(e) =>
                    setFormData({ ...formData, exportFormat: e.target.value as SftpExportFormat })
                  }
                >
                  <MenuItem value="STANDARD">Standard (131-column)</MenuItem>
                  <MenuItem value="NEDBANK_TCS">Nedbank TCS (23-column)</MenuItem>
                </Select>
              </FormControl>
            )}

            <TextField
              label="File Name Prefix"
              value={formData.fileNamePrefix ?? ''}
              onChange={(e) =>
                setFormData({
                  ...formData,
                  fileNamePrefix: e.target.value.trim() || null,
                })
              }
              fullWidth
              placeholder="Leave blank to use the schedule name"
              helperText={(() => {
                const prefix =
                  formData.fileNamePrefix?.trim() ||
                  formData.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') ||
                  'schedule';
                const ext = formData.fileExtension ?? 'csv';
                return formData.staticFilename
                  ? `Output: ${prefix}.${ext}  (overwrites each run)`
                  : `Output: ${prefix}YYYYMMDD.${ext}  (falls back to ${prefix}YYYYMMDD-HHMMSS.${ext} if same-day file exists)`;
              })()}
              inputProps={{ maxLength: 100 }}
            />

            <FormControlLabel
              control={
                <Switch
                  checked={formData.staticFilename ?? false}
                  onChange={(e) =>
                    setFormData({ ...formData, staticFilename: e.target.checked })
                  }
                />
              }
              label="Static filename (overwrite on each run)"
            />

            <FormControl fullWidth>
              <InputLabel>File Extension</InputLabel>
              <Select
                value={formData.fileExtension ?? 'csv'}
                label="File Extension"
                onChange={(e) =>
                  setFormData({ ...formData, fileExtension: e.target.value })
                }
              >
                <MenuItem value="csv">CSV (.csv)</MenuItem>
                <MenuItem value="txt">Text (.txt)</MenuItem>
              </Select>
            </FormControl>

            <TextField
              label="Cron Expression"
              value={formData.scheduleCron}
              onChange={(e) => setFormData({ ...formData, scheduleCron: e.target.value })}
              fullWidth
              required
              error={!!cronError}
              helperText={
                cronError
                  ? cronError
                  : "Standard 5-field cron: 'minute hour day month weekday' (e.g. '0 2 * * *' = 02:00 daily)"
              }
              inputProps={{ style: { fontFamily: 'monospace' } }}
            />

            <FormControl fullWidth>
              <InputLabel>Timezone</InputLabel>
              <Select
                value={formData.timezone}
                label="Timezone"
                onChange={(e) => setFormData({ ...formData, timezone: String(e.target.value) })}
              >
                {TIMEZONES.map((tz) => (
                  <MenuItem key={tz} value={tz}>
                    {tz}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>

            <Box>
              <Typography variant="caption" color="text.secondary" sx={{ mb: 0.5, display: 'block' }}>
                Next 5 fire times {previewLoading ? '(computing…)' : ''}
              </Typography>
              {cronPreview.length > 0 ? (
                <List dense disablePadding sx={{ bgcolor: 'background.default', borderRadius: 1, p: 1 }}>
                  {cronPreview.map((d, idx) => (
                    <ListItem key={idx} disableGutters sx={{ py: 0 }}>
                      <ListItemText
                        primary={
                          <Typography variant="caption" fontFamily="monospace">
                            {formatDateTimeDMY(d)}
                          </Typography>
                        }
                      />
                    </ListItem>
                  ))}
                </List>
              ) : (
                <Typography variant="caption" color="text.secondary">
                  {cronError ? '—' : 'Enter a valid cron above to preview…'}
                </Typography>
              )}
            </Box>

            <Autocomplete
              multiple
              freeSolo
              options={workflowStates.map(s => s.key)}
              value={formData.statusFilter ?? []}
              onChange={(_e, value) => setFormData({ ...formData, statusFilter: value })}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Status Filter"
                  placeholder="SUBMITTED"
                  helperText="Only export applications whose workflow state is in this list. Leave empty for SUBMITTED only."
                />
              )}
            />

            <FormControl>
              <Typography variant="body2" sx={{ mb: 1, fontWeight: 500 }}>
                Lookback Mode
              </Typography>
              <RadioGroup
                row
                value={formData.lookbackMode}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    lookbackMode: e.target.value as SftpScheduleLookbackMode,
                  })
                }
              >
                <FormControlLabel
                  value="INCREMENTAL"
                  control={<Radio />}
                  label="Incremental (since last run)"
                />
                <FormControlLabel
                  value="SNAPSHOT"
                  control={<Radio />}
                  label="Snapshot (everything matching)"
                />
                <FormControlLabel
                  value="WINDOW"
                  control={<Radio />}
                  label="Rolling window"
                />
              </RadioGroup>
            </FormControl>

            {formData.lookbackMode === 'WINDOW' && (
              <TextField
                label="Lookback Hours"
                type="number"
                value={formData.lookbackHours ?? ''}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  setFormData({ ...formData, lookbackHours: Number.isFinite(v) ? v : null });
                }}
                inputProps={{ min: 1, max: 24 * 30 }}
                helperText="How many hours back to include on every run"
                required
              />
            )}

            <FormControlLabel
              control={
                <Switch
                  checked={formData.enabled}
                  onChange={(e) => setFormData({ ...formData, enabled: e.target.checked })}
                />
              }
              label="Enabled"
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialogOpen(false)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={handleSubmit}
            disabled={createMutation.isPending || updateMutation.isPending}
            sx={{ background: (t) => t.palette.gradients.primary }}
            startIcon={
              createMutation.isPending || updateMutation.isPending ? (
                <CircularProgress size={16} color="inherit" />
              ) : editingId ? (
                <CheckCircleIcon />
              ) : (
                <AddIcon />
              )
            }
          >
            {editingId ? 'Update' : 'Create'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Delete confirm */}
      <Dialog
        open={deleteConfirm.open}
        onClose={() => setDeleteConfirm({ open: false, id: null, name: null })}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>Delete Schedule?</DialogTitle>
        <DialogContent>
          <Typography variant="body2">
            Delete schedule <strong>{deleteConfirm.name}</strong>? This action cannot be undone.
            Past run history (sftp_exports rows) is preserved.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteConfirm({ open: false, id: null, name: null })}>Cancel</Button>
          <Button
            color="error"
            variant="contained"
            startIcon={<CancelIcon />}
            disabled={deleteMutation.isPending || !deleteConfirm.id}
            onClick={() => {
              if (deleteConfirm.id) deleteMutation.mutate(deleteConfirm.id);
              setDeleteConfirm({ open: false, id: null, name: null });
            }}
          >
            Delete
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

export default SftpSchedulesTab;
