import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import AdminLayout from '../../components/AdminLayout';
import { AdminApi } from '../../lib/api';
import {
  Box,
  Typography,
  Paper,
  Stack,
  TextField,
  Table,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
  Pagination,
  Chip,
  TableContainer,
  Alert,
  CircularProgress,
} from '@mui/material';
import PersonSearchIcon from '@mui/icons-material/PersonSearch';
import { formatDateDMY } from '../../lib/date';

type KycStatus = 'PASSED' | 'FAILED' | 'PENDING_REVIEW' | 'EXPIRED' | 'CREATED' | 'PROCESSING';

function kycStatusColor(status: string | null): 'success' | 'error' | 'warning' | 'default' {
  if (!status) return 'default';
  if (status === 'PASSED') return 'success';
  if (status === 'FAILED') return 'error';
  if (status === 'PENDING_REVIEW') return 'warning';
  return 'default';
}

export default function AdminClientsPage() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [page, setPage] = useState(1);
  const limit = 25;

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedQ(q);
      setPage(1);
    }, 300);
    return () => clearTimeout(handler);
  }, [q]);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['adminClients', { q: debouncedQ, page, limit }],
    queryFn: async () => (await AdminApi.searchClients({ q: debouncedQ, page, limit })).data as any,
    enabled: debouncedQ.length > 0,
  });

  const items = (data?.items ?? []) as any[];
  const total = Number(data?.total ?? 0);
  const pageCount = Math.max(1, Math.ceil(total / limit));

  return (
    <AdminLayout>
      <Box>
        <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 2 }}>
          <PersonSearchIcon color="action" />
          <Typography variant="h5" sx={{ fontWeight: 600 }}>Clients</Typography>
        </Stack>

        <Paper sx={{ p: 2, mb: 2 }}>
          <TextField
            label="Search by email, name, or ID number"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            fullWidth
            placeholder="Enter email, first name, last name, or ID number..."
            autoFocus
          />
        </Paper>

        {debouncedQ.length === 0 && (
          <Alert severity="info">
            Enter a search term to find clients. You can search by email address, first or last name, or ID number.
          </Alert>
        )}

        {debouncedQ.length > 0 && isLoading && (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
            <CircularProgress />
          </Box>
        )}

        {debouncedQ.length > 0 && isError && (
          <Alert severity="error">Failed to search clients. Please try again.</Alert>
        )}

        {debouncedQ.length > 0 && !isLoading && !isError && items.length === 0 && (
          <Alert severity="info">No clients found matching "{debouncedQ}".</Alert>
        )}

        {items.length > 0 && (
          <Paper>
            <TableContainer sx={{ borderRadius: 1, border: '1px solid', borderColor: 'divider', overflowX: 'auto' }}>
              <Table size="small" stickyHeader sx={{ minWidth: 700 }}>
                <TableHead>
                  <TableRow sx={{ '& th': { bgcolor: 'action.hover', fontWeight: 700 } }}>
                    <TableCell>Email</TableCell>
                    <TableCell>Full Name</TableCell>
                    <TableCell>ID Number</TableCell>
                    <TableCell>KYC Status</TableCell>
                    <TableCell>KYC Valid Until</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {items.map((client: any) => (
                    <TableRow
                      key={client.user_id}
                      hover
                      sx={{ cursor: 'pointer', '&:nth-of-type(odd)': { bgcolor: 'action.hover' } }}
                      onClick={() => navigate(`/admin/clients/${client.user_id}`)}
                    >
                      <TableCell>{client.email}</TableCell>
                      <TableCell>
                        {[client.first_name, client.last_name].filter(Boolean).join(' ') || (
                          <Typography variant="body2" color="text.secondary" component="span">—</Typography>
                        )}
                      </TableCell>
                      <TableCell>
                        {client.id_number_masked ? (
                          <Typography variant="body2" sx={{ fontFamily: 'monospace' }}>
                            {client.id_number_masked}
                          </Typography>
                        ) : (
                          <Typography variant="body2" color="text.secondary" component="span">—</Typography>
                        )}
                      </TableCell>
                      <TableCell>
                        {client.kyc_status ? (
                          <Chip
                            size="small"
                            label={client.kyc_status}
                            color={kycStatusColor(client.kyc_status)}
                          />
                        ) : (
                          <Chip size="small" label="NONE" color="default" />
                        )}
                      </TableCell>
                      <TableCell>
                        {client.kyc_valid_until
                          ? formatDateDMY(client.kyc_valid_until)
                          : '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
            <Box sx={{ p: 2, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <Typography variant="caption">Total: {total}</Typography>
              <Pagination page={page} count={pageCount} onChange={(_, p) => setPage(p)} />
            </Box>
          </Paper>
        )}
      </Box>
    </AdminLayout>
  );
}
