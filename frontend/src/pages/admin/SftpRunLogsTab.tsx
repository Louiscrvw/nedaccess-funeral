import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Box,
  Typography,
  Stack,
  Table,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
  TableContainer,
  Paper,
  Chip,
  CircularProgress,
  Alert,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Pagination,
  Tooltip,
  IconButton,
} from '@mui/material';
import {
  Refresh as RefreshIcon,
  Visibility as VisibilityIcon,
} from '@mui/icons-material';
import { AdminApi } from '../../lib/api';
import { formatDateTimeDMY, parseDisplayDate } from '../../lib/date';

const STATUS_COLORS: Record<string, 'default' | 'success' | 'error' | 'warning' | 'info'> = {
  SUCCESS: 'success',
  FAILED: 'error',
  PENDING: 'warning',
  UPLOADING: 'info',
  RETRYING: 'warning',
};

function durationLabel(started: string | null, finished: string | null): string {
  if (!started || !finished) return '—';
  const start = parseDisplayDate(started);
  const end = parseDisplayDate(finished);
  if (!start || !end) return '—';
  const ms = end.getTime() - start.getTime();
  if (ms < 0) return '—';
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60000)}m ${Math.floor((ms % 60000) / 1000)}s`;
}

function shortPath(path: string | null): string {
  if (!path) return '—';
  const parts = path.replace(/\\/g, '/').split('/');
  return parts[parts.length - 1] ?? path;
}

export default function SftpRunLogsTab() {
  const [filters, setFilters] = useState({ scheduleId: '', status: '', page: 1 });

  const { data: schedulesData } = useQuery({
    queryKey: ['sftpSchedulesForLogs'],
    queryFn: () => AdminApi.listSftpSchedules().then((r) => r.data),
    staleTime: 60_000,
  });
  const schedules = schedulesData?.items ?? [];

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ['sftpBatchRuns', filters],
    queryFn: () =>
      AdminApi.listBatchExportRuns({
        scheduleId: filters.scheduleId || undefined,
        status: filters.status || undefined,
        page: filters.page,
        size: 20,
      }).then((r) => r.data),
    placeholderData: (prev) => prev,
  });

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / 20));

  const setFilter = (key: keyof typeof filters, value: string | number) => {
    setFilters((f) => ({ ...f, [key]: value, page: key !== 'page' ? 1 : (value as number) }));
  };

  return (
    <Box>
      {/* Filter row */}
      <Stack direction="row" spacing={2} alignItems="center" sx={{ mb: 2, flexWrap: 'wrap' }}>
        <FormControl size="small" sx={{ minWidth: 220 }}>
          <InputLabel>Schedule</InputLabel>
          <Select
            value={filters.scheduleId}
            onChange={(e) => setFilter('scheduleId', e.target.value)}
            label="Schedule"
          >
            <MenuItem value="">All Schedules</MenuItem>
            {schedules.map((s) => (
              <MenuItem key={s.id} value={s.id}>
                {s.name}
              </MenuItem>
            ))}
          </Select>
        </FormControl>

        <FormControl size="small" sx={{ minWidth: 160 }}>
          <InputLabel>Status</InputLabel>
          <Select
            value={filters.status}
            onChange={(e) => setFilter('status', e.target.value)}
            label="Status"
          >
            <MenuItem value="">All Statuses</MenuItem>
            <MenuItem value="SUCCESS">Success</MenuItem>
            <MenuItem value="FAILED">Failed</MenuItem>
            <MenuItem value="PENDING">Pending</MenuItem>
          </Select>
        </FormControl>

        <Tooltip title="Refresh">
          <IconButton onClick={() => refetch()} disabled={isFetching} size="small">
            <RefreshIcon />
          </IconButton>
        </Tooltip>

        <Typography variant="body2" color="text.secondary" sx={{ ml: 'auto' }}>
          {total} run{total !== 1 ? 's' : ''}
        </Typography>
      </Stack>

      {isError && (
        <Alert severity="error" sx={{ mb: 2 }}>
          Failed to load run logs.
        </Alert>
      )}

      <Paper>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Schedule</TableCell>
                <TableCell>Status</TableCell>
                <TableCell align="right">Rows</TableCell>
                <TableCell>File</TableCell>
                <TableCell>Error</TableCell>
                <TableCell>Started</TableCell>
                <TableCell>Completed</TableCell>
                <TableCell>Duration</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={9} align="center" sx={{ py: 4 }}>
                    <CircularProgress size={28} />
                  </TableCell>
                </TableRow>
              ) : items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} align="center" sx={{ py: 4 }}>
                    <Typography variant="body2" color="text.secondary">
                      No run logs found.
                    </Typography>
                  </TableCell>
                </TableRow>
              ) : (
                items.map((run) => (
                  <TableRow key={run.id} hover>
                    <TableCell>
                      <Typography variant="body2" sx={{ fontWeight: 500 }}>
                        {run.scheduleName ?? '—'}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <Chip
                        label={run.status}
                        color={STATUS_COLORS[run.status] ?? 'default'}
                        size="small"
                      />
                    </TableCell>
                    <TableCell align="right">
                      <Typography variant="body2">
                        {run.rowCount ?? '—'}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <Tooltip title={run.remoteCsvPath ?? ''}>
                        <Typography variant="body2" sx={{ maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {shortPath(run.csvFilename)}
                        </Typography>
                      </Tooltip>
                    </TableCell>
                    <TableCell>
                      {run.errorMessage ? (
                        <Tooltip title={run.errorMessage}>
                          <Typography
                            variant="body2"
                            color="error"
                            sx={{ maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', cursor: 'help' }}
                          >
                            {run.errorMessage.slice(0, 60)}
                            {run.errorMessage.length > 60 ? '…' : ''}
                          </Typography>
                        </Tooltip>
                      ) : (
                        <Typography variant="body2" color="text.disabled">—</Typography>
                      )}
                    </TableCell>
                    <TableCell>
                      <Typography variant="body2" sx={{ whiteSpace: 'nowrap' }}>
                        {formatDateTimeDMY(run.createdAt)}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <Typography variant="body2" sx={{ whiteSpace: 'nowrap' }}>
                        {run.exportedAt ? formatDateTimeDMY(run.exportedAt) : '—'}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <Typography variant="body2" sx={{ whiteSpace: 'nowrap' }}>
                        {durationLabel(run.createdAt, run.exportedAt)}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <Tooltip title="View export details">
                        <IconButton
                          size="small"
                          component={Link}
                          to={`/admin/sftp-exports/${run.id}`}
                          color="primary"
                        >
                          <VisibilityIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </Paper>

      {pageCount > 1 && (
        <Stack alignItems="center" sx={{ mt: 2 }}>
          <Pagination
            count={pageCount}
            page={filters.page}
            onChange={(_e, p) => setFilter('page', p)}
            color="primary"
            size="small"
          />
        </Stack>
      )}
    </Box>
  );
}
