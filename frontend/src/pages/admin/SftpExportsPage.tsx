import { useState, type ChangeEvent } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AdminApi, type SftpExport } from '../../lib/api';
import AdminLayout from '../../components/AdminLayout';
import {
  Box,
  Typography,
  Paper,
  Stack,
  Button,
  Table,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
  TableContainer,
  Alert,
  Chip,
  IconButton,
  Tooltip,
  CircularProgress,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Pagination,
  Link as MuiLink,
} from '@mui/material';
import {
  Refresh as RefreshIcon,
  Visibility as VisibilityIcon,
  CloudUpload as CloudUploadIcon,
} from '@mui/icons-material';
import { formatDateTimeDMY } from '../../lib/date';
import { Link } from 'react-router-dom';

const STATUS_COLORS: Record<string, 'default' | 'primary' | 'secondary' | 'error' | 'warning' | 'info' | 'success'> = {
  PENDING: 'warning',
  UPLOADING: 'info',
  SUCCESS: 'success',
  FAILED: 'error',
  RETRYING: 'warning',
};

export function SftpExportsPage() {
  const [filters, setFilters] = useState({
    status: '',
    productKey: '',
    page: 1,
    limit: 20,
  });
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const queryClient = useQueryClient();

  const exportsQuery = useQuery({
    queryKey: ['sftpExports', filters],
    queryFn: async () => {
      const params: any = {
        page: filters.page,
        limit: filters.limit,
      };
      if (filters.status) params.status = filters.status;
      if (filters.productKey) params.productKey = filters.productKey;

      const { data } = await AdminApi.listSftpExports(params);
      return data;
    },
  });

  const retryMutation = useMutation({
    mutationFn: (id: string) => AdminApi.retrySftpExport(id),
    onSuccess: () => {
      setSuccess('Export retry initiated successfully');
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['sftpExports'] });
    },
    onError: (error: any) => {
      setError(error.response?.data?.message || 'Failed to retry export');
      setSuccess(null);
    },
  });

  const handleRetry = (exportId: string) => {
    retryMutation.mutate(exportId);
  };

  const handlePageChange = (_event: ChangeEvent<unknown>, value: number) => {
    setFilters({ ...filters, page: value });
  };

  const exports: SftpExport[] = exportsQuery.data?.items || [];
  const totalPages = exportsQuery.data?.totalPages || 1;

  return (
    <AdminLayout>
      <Box>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
          <Typography variant="h5" sx={{ fontWeight: 600 }}>
            SFTP Exports
          </Typography>
          <Button
            variant="outlined"
            startIcon={<RefreshIcon />}
            onClick={() => queryClient.invalidateQueries({ queryKey: ['sftpExports'] })}
          >
            Refresh
          </Button>
        </Stack>

        <Stack direction="row" spacing={2} sx={{ mb: 2 }}>
          <FormControl sx={{ minWidth: 200 }}>
            <InputLabel>Status</InputLabel>
            <Select
              value={filters.status}
              onChange={(e) => setFilters({ ...filters, status: e.target.value, page: 1 })}
              label="Status"
            >
              <MenuItem value="">All Statuses</MenuItem>
              <MenuItem value="PENDING">Pending</MenuItem>
              <MenuItem value="UPLOADING">Uploading</MenuItem>
              <MenuItem value="SUCCESS">Success</MenuItem>
              <MenuItem value="FAILED">Failed</MenuItem>
              <MenuItem value="RETRYING">Retrying</MenuItem>
            </Select>
          </FormControl>

          <FormControl sx={{ minWidth: 200 }}>
            <InputLabel>Product</InputLabel>
            <Select
              value={filters.productKey}
              onChange={(e) => setFilters({ ...filters, productKey: e.target.value, page: 1 })}
              label="Product"
            >
              <MenuItem value="">All Products</MenuItem>
              <MenuItem value="funeral_cover">Funeral Cover</MenuItem>
              <MenuItem value="personal_loan">Personal Loan</MenuItem>
              <MenuItem value="outgoing_payment_order">Outgoing Payment Order</MenuItem>
            </Select>
          </FormControl>
        </Stack>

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
          <TableContainer sx={{ overflowX: 'auto', maxWidth: '100%' }}>
            <Table sx={{ minWidth: { xs: 750, md: 900 } }}>
              <TableHead>
                <TableRow>
                  <TableCell>ID</TableCell>
                  <TableCell>Application</TableCell>
                  <TableCell>Product</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>Attempts</TableCell>
                  <TableCell>Last Attempt</TableCell>
                  <TableCell>Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {exportsQuery.isLoading ? (
                  <TableRow>
                    <TableCell colSpan={7} align="center">
                      <CircularProgress />
                    </TableCell>
                  </TableRow>
                ) : exports.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} align="center">
                      <Typography variant="body2" color="text.secondary">
                        No SFTP exports found
                      </Typography>
                    </TableCell>
                  </TableRow>
                ) : (
                  exports.map((exp: SftpExport) => (
                    <TableRow key={exp.id}>
                      <TableCell>
                        <Typography variant="body2" fontFamily="monospace">
                          {exp.id.substring(0, 8)}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <MuiLink
                          component={Link}
                          to={`/admin/applications/${exp.applicationId}`}
                          underline="hover"
                        >
                          {exp.applicationId}
                        </MuiLink>
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2">
                          {exp.productKey.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase())}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Chip
                          label={exp.status}
                          color={STATUS_COLORS[exp.status] || 'default'}
                          size="small"
                        />
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2">
                          {exp.attemptCount} / {exp.maxAttempts}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" color="text.secondary">
                          {formatDateTimeDMY(exp.lastAttemptAt)}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Stack direction="row" spacing={1}>
                          <Tooltip title="View Details">
                            <IconButton
                              size="small"
                              component={Link}
                              to={`/admin/sftp-exports/${exp.id}`}
                              color="primary"
                            >
                              <VisibilityIcon />
                            </IconButton>
                          </Tooltip>
                          {(exp.status === 'FAILED' || exp.status === 'RETRYING') && (
                            <Tooltip title="Retry Export">
                              <IconButton
                                size="small"
                                onClick={() => handleRetry(exp.id)}
                                disabled={retryMutation.isPending}
                                color="warning"
                              >
                                <CloudUploadIcon />
                              </IconButton>
                            </Tooltip>
                          )}
                        </Stack>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>

          {exports.length > 0 && (
            <Box sx={{ display: 'flex', justifyContent: 'center', p: 2 }}>
              <Pagination
                count={totalPages}
                page={filters.page}
                onChange={handlePageChange}
                color="primary"
              />
            </Box>
          )}
        </Paper>
      </Box>
    </AdminLayout>
  );
}

export default SftpExportsPage;

