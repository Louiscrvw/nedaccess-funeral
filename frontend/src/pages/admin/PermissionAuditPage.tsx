import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AdminApi } from '../../lib/api';
import AdminLayout from '../../components/AdminLayout';
import {
  Box,
  Typography,
  Paper,
  Stack,
  Button,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Alert,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Pagination,
  Autocomplete,
  TextField,
} from '@mui/material';
import {
  Security as SecurityIcon,
  FileDownload as FileDownloadIcon,
  Person as PersonIcon,
} from '@mui/icons-material';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';
import { format } from 'date-fns';

interface AuditEntry {
  id: number;
  action: string;
  entity_type: string;
  entity_id: number;
  user_id: number;
  performed_by: number | null;
  performed_at: string;
  ip_address: string | null;
  details: string | null;
  user_email?: string;
  performer_email?: string;
  entity_name?: string;
}

export default function PermissionAuditPage() {
  const [filters, setFilters] = useState({
    userId: null as number | null,
    action: 'all',
    dateFrom: null as Date | null,
    dateTo: null as Date | null,
  });
  const [page, setPage] = useState(1);
  const limit = 20;

  const auditQuery = useQuery({
    queryKey: ['permissionAudit', filters, page],
    queryFn: async () => {
      const { data } = await AdminApi.getPermissionAuditLog({
        userId: filters.userId || undefined,
        action: filters.action !== 'all' ? filters.action : undefined,
        dateFrom: filters.dateFrom ? format(filters.dateFrom, 'yyyy-MM-dd') : undefined,
        dateTo: filters.dateTo ? format(filters.dateTo, 'yyyy-MM-dd') : undefined,
        offset: (page - 1) * limit,
        limit,
      });
      return data;
    },
  });

  const usersQuery = useQuery({
    queryKey: ['users'],
    queryFn: async () => {
      const { data } = await AdminApi.listUsers();
      return data.users || [];
    },
  });

  const getActionColor = (action: string): 'success' | 'error' | 'warning' | 'default' => {
    switch (action.toLowerCase()) {
      case 'granted': return 'success';
      case 'revoked': return 'error';
      case 'expired': return 'warning';
      default: return 'default';
    }
  };

  const getActionText = (entry: AuditEntry): string => {
    const performer = entry.performer_email || 'System';
    const user = entry.user_email || `User #${entry.user_id}`;
    const entityName = entry.entity_name || `#${entry.entity_id}`;
    
    switch (entry.action.toLowerCase()) {
      case 'granted':
        return `${performer} GRANTED ${entry.entity_type} '${entityName}' to ${user}`;
      case 'revoked':
        return `${performer} REVOKED ${entry.entity_type} '${entityName}' from ${user}`;
      case 'expired':
        return `System EXPIRED ${entry.entity_type} '${entityName}' for ${user}`;
      default:
        return `${performer} ${entry.action} ${entry.entity_type} for ${user}`;
    }
  };

  const getDetailsText = (entry: AuditEntry): string | null => {
    if (!entry.details) return null;
    try {
      const details = JSON.parse(entry.details);
      const parts: string[] = [];
      if (details.expires_at) {
        parts.push(`Expires: ${format(new Date(details.expires_at), 'MMM d, yyyy')}`);
      }
      if (entry.ip_address) {
        parts.push(`IP: ${entry.ip_address}`);
      }
      return parts.join(' • ');
    } catch {
      return entry.details;
    }
  };

  const handleExportCSV = async () => {
    // TODO: Implement CSV export
    alert('CSV export not yet implemented');
  };

  const totalPages = Math.ceil((auditQuery.data?.total || 0) / limit);

  return (
    <AdminLayout>
      <Box>
        <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 3 }}>
          <Stack direction="row" alignItems="center" spacing={2}>
            <SecurityIcon fontSize="large" />
            <Typography variant="h4">Permission Audit Log</Typography>
          </Stack>
          <Button
            variant="outlined"
            startIcon={<FileDownloadIcon />}
            onClick={handleExportCSV}
          >
            Export CSV
          </Button>
        </Stack>

        <Paper sx={{ p: 3, mb: 3 }}>
          <LocalizationProvider dateAdapter={AdapterDateFns}>
            <Stack spacing={2}>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <Autocomplete
                  options={usersQuery.data || []}
                  getOptionLabel={(option: any) => option.email || ''}
                  renderInput={(params) => <TextField {...params} label="Filter by User" />}
                  onChange={(_, value: any) => {
                    setFilters({ ...filters, userId: value?.id || null });
                    setPage(1);
                  }}
                  sx={{ flex: 1 }}
                  size="small"
                />
                <FormControl size="small" sx={{ minWidth: 150 }}>
                  <InputLabel>Action</InputLabel>
                  <Select
                    value={filters.action}
                    label="Action"
                    onChange={(e) => {
                      setFilters({ ...filters, action: e.target.value });
                      setPage(1);
                    }}
                  >
                    <MenuItem value="all">All Actions</MenuItem>
                    <MenuItem value="granted">Granted</MenuItem>
                    <MenuItem value="revoked">Revoked</MenuItem>
                    <MenuItem value="expired">Expired</MenuItem>
                  </Select>
                </FormControl>
              </Stack>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <DatePicker
                  label="Date From"
                  value={filters.dateFrom}
                  onChange={(date: Date | null) => {
                    setFilters({ ...filters, dateFrom: date });
                    setPage(1);
                  }}
                  slotProps={{ textField: { size: 'small', fullWidth: true } }}
                />
                <DatePicker
                  label="Date To"
                  value={filters.dateTo}
                  onChange={(date: Date | null) => {
                    setFilters({ ...filters, dateTo: date });
                    setPage(1);
                  }}
                  slotProps={{ textField: { size: 'small', fullWidth: true } }}
                />
              </Stack>
            </Stack>
          </LocalizationProvider>
        </Paper>

        {auditQuery.isLoading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
            <CircularProgress />
          </Box>
        ) : auditQuery.data?.audit && auditQuery.data.audit.length > 0 ? (
          <>
            <Stack spacing={2} sx={{ mb: 3 }}>
              {auditQuery.data.audit.map((entry: AuditEntry) => (
                <Card key={entry.id} variant="outlined">
                  <CardContent>
                    <Stack spacing={1}>
                      <Stack direction="row" alignItems="center" justifyContent="space-between">
                        <Typography variant="caption" color="text.secondary">
                          {format(new Date(entry.performed_at), 'MMM d, yyyy \'at\' h:mm a')}
                        </Typography>
                        <Chip
                          label={entry.action.toUpperCase()}
                          size="small"
                          color={getActionColor(entry.action)}
                        />
                      </Stack>
                      <Typography variant="body1">
                        {getActionText(entry)}
                      </Typography>
                      {getDetailsText(entry) && (
                        <Typography variant="body2" color="text.secondary">
                          {getDetailsText(entry)}
                        </Typography>
                      )}
                    </Stack>
                  </CardContent>
                </Card>
              ))}
            </Stack>

            {totalPages > 1 && (
              <Box sx={{ display: 'flex', justifyContent: 'center', mt: 3 }}>
                <Pagination
                  count={totalPages}
                  page={page}
                  onChange={(_, value) => setPage(value)}
                  color="primary"
                />
              </Box>
            )}
          </>
        ) : (
          <Paper sx={{ p: 4, textAlign: 'center' }}>
            <PersonIcon sx={{ fontSize: 48, color: 'text.secondary', mb: 2 }} />
            <Typography variant="body1" color="text.secondary">
              No audit log entries found
            </Typography>
          </Paper>
        )}
      </Box>
    </AdminLayout>
  );
}
