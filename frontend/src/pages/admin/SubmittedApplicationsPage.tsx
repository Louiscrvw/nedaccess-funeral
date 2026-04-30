import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AdminApi, ProductsApi } from '../../lib/api';
import { RefreshButton } from '../../components/RefreshButton';
import { 
  Box, 
  Typography, 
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
  Stack,
  CircularProgress,
  Alert,
  Tabs,
  Tab,
  TextField,
  Button,
  FormControl,
  InputLabel,
  Select,
  MenuItem
} from '@mui/material';
import VisibilityIcon from '@mui/icons-material/Visibility';
import AdminLayout from '../../components/AdminLayout';
import { useNavigate } from 'react-router-dom';
import { formatDateTimeDMY } from '../../lib/date';
import { ExportCSVDropdown } from '../../components/admin/ExportCSVDropdown';
import { getStatusColor, getStatusLabel } from '../../lib/statusHelpers';

interface Application {
  id: string;
  user_id: string;
  user_email: string;
  product_id: string;
  product_key: string;
  product_name: string;
  status: string;
  source: 'user' | 'agent';
  created_at: string;
  updated_at: string;
}

export function SubmittedApplicationsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(25);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [filters, setFilters] = useState({
    productKey: '',
    agentId: '',
    clientName: '',
    fromDate: '',
    toDate: '',
  });

  const { data, isLoading, error } = useQuery({ 
    queryKey: ['adminSubmitted', page + 1, rowsPerPage, statusFilter, filters], 
    queryFn: () => {
      const apiFilters: any = {
        status: statusFilter === 'all' ? undefined : statusFilter,
      };
      if (filters.productKey) apiFilters.productKey = filters.productKey;
      if (filters.agentId) apiFilters.agentId = filters.agentId;
      if (filters.clientName) apiFilters.clientName = filters.clientName;
      if (filters.fromDate) apiFilters.fromDate = filters.fromDate;
      if (filters.toDate) apiFilters.toDate = filters.toDate;
      
      return AdminApi.listSubmittedApplications(page + 1, rowsPerPage, apiFilters).then(r => r.data);
    }
  });

  const { data: productsData } = useQuery({
    queryKey: ['products'],
    queryFn: () => ProductsApi.list()
  });

  const items: Application[] = data?.items ?? [];
  const total = data?.total ?? 0;
  const products = productsData ?? [];

  const handleChangePage = (_event: unknown, newPage: number) => {
    setPage(newPage);
  };

  const handleChangeRowsPerPage = (event: React.ChangeEvent<HTMLInputElement>) => {
    setRowsPerPage(parseInt(event.target.value, 10));
    setPage(0);
  };

  const handleStatusChange = (_event: React.SyntheticEvent, newValue: string) => {
    setStatusFilter(newValue);
    setPage(0);
  };

  const statusTabs = [
    { value: 'all', label: 'All' },
    { value: 'SUBMITTED', label: 'Submitted' },
    { value: 'PENDING_CORRECTION', label: 'Corrections Required' },
    { value: 'UNDER_REVIEW', label: 'Under Review' },
    { value: 'PENDING_CREDIT_APPROVAL', label: 'Credit Review' },
    { value: 'APPROVED', label: 'Approved' },
    { value: 'OFFERED', label: 'Offered' },
    { value: 'ACCEPTED', label: 'Accepted' },
    { value: 'REFERRED', label: 'Referred' },
    { value: 'OFFER_REJECTED', label: 'Offer Rejected' },
    { value: 'PROCESSING', label: 'Processing' },
    { value: 'FULFILLMENT', label: 'Fulfillment' },
    { value: 'DISBURSEMENT', label: 'Disbursed' },
    { value: 'COMPLETED', label: 'Completed' },
    { value: 'ONBOARDED', label: 'Onboarded' },
    { value: 'CREDIT_DECLINED', label: 'Credit Declined' },
    { value: 'PENDING_DOCUMENTS', label: 'Pending Docs' },
    { value: 'PENDING_INFORMATION', label: 'Pending Info' },
    { value: 'CANCELLED', label: 'Cancelled' },
  ];

  const getSourceBadge = (source: string) => {
    return source === 'agent' 
      ? <Chip size="small" label="Agent" color="primary" variant="outlined" />
      : <Chip size="small" label="Self-Service" color="info" variant="outlined" />;
  };

  return (
    <AdminLayout>
      <Box>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 3 }}>
          <Typography variant="h5" sx={{ fontWeight: 600 }}>Applications</Typography>
          <Stack direction="row" spacing={1} alignItems="center">
            <RefreshButton
              tooltip="Refresh applications"
              size="medium"
              onRefresh={async () => {
                await Promise.all([
                  queryClient.invalidateQueries({ queryKey: ['adminSubmitted'] }),
                  queryClient.invalidateQueries({ queryKey: ['products'] }),
                ]);
              }}
            />
            <ExportCSVDropdown />
          </Stack>
        </Stack>

        <Card sx={{ mb: 2 }}>
          <Tabs 
            value={statusFilter} 
            onChange={handleStatusChange}
            variant="scrollable"
            scrollButtons="auto"
          >
            {statusTabs.map(tab => (
              <Tab 
                key={tab.value} 
                value={tab.value} 
                label={tab.label}
              />
            ))}
          </Tabs>
        </Card>

        {/* Filter Panel */}
        <Card sx={{ mb: 2, p: 2 }}>
          <Stack spacing={2}>
            <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
              <TextField
                label="Client Name"
                value={filters.clientName}
                onChange={(e) => setFilters({ ...filters, clientName: e.target.value })}
                fullWidth
                size="small"
                placeholder="Search by name or email"
                sx={{ flex: 1 }}
              />
              <FormControl fullWidth size="small" sx={{ flex: 1 }}>
                <InputLabel>Product</InputLabel>
                <Select
                  value={filters.productKey}
                  onChange={(e) => setFilters({ ...filters, productKey: e.target.value })}
                  label="Product"
                >
                  <MenuItem value="">All Products</MenuItem>
                  {products.map((product) => (
                    <MenuItem key={product.key} value={product.key}>
                      {product.name}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
              <TextField
                label="From Date"
                type="date"
                value={filters.fromDate}
                onChange={(e) => setFilters({ ...filters, fromDate: e.target.value })}
                slotProps={{ inputLabel: { shrink: true } }}
                fullWidth
                size="small"
                sx={{ flex: 0.8 }}
              />
              <TextField
                label="To Date"
                type="date"
                value={filters.toDate}
                onChange={(e) => setFilters({ ...filters, toDate: e.target.value })}
                slotProps={{ inputLabel: { shrink: true } }}
                fullWidth
                size="small"
                sx={{ flex: 0.8 }}
              />
              <Button
                variant="outlined"
                onClick={() => setFilters({
                  productKey: '',
                  agentId: '',
                  clientName: '',
                  fromDate: '',
                  toDate: '',
                })}
                sx={{ minWidth: 120 }}
              >
                Clear Filters
              </Button>
            </Stack>
          </Stack>
        </Card>

        <Card>
          <CardContent>
            {isLoading ? (
              <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}>
                <CircularProgress />
              </Box>
            ) : error ? (
              <Alert severity="error">Failed to load submitted applications.</Alert>
            ) : items.length === 0 ? (
              <Alert severity="info">No submitted applications found.</Alert>
            ) : (
              <>
                <TableContainer 
                  component={Paper} 
                  variant="outlined"
                  sx={{ overflowX: 'auto', maxWidth: '100%' }}
                >
                  <Table sx={{ minWidth: { xs: 850, md: 1000 } }}>
                    <TableHead>
                      <TableRow>
                        <TableCell sx={{ fontWeight: 600 }}>Application ID</TableCell>
                        <TableCell sx={{ fontWeight: 600 }}>Product</TableCell>
                        <TableCell sx={{ fontWeight: 600 }}>Client Email</TableCell>
                        <TableCell sx={{ fontWeight: 600 }}>Source</TableCell>
                        <TableCell sx={{ fontWeight: 600 }}>Status</TableCell>
                        <TableCell sx={{ fontWeight: 600 }}>Submitted Date</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 600 }}>Actions</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {items.map((app) => (
                        <TableRow 
                          key={app.id} 
                          hover
                          sx={{ 
                            cursor: 'pointer',
                            '&:hover': { backgroundColor: 'action.hover' }
                          }}
                          onClick={() => navigate(`/admin/applications/${app.id}/review`)}
                        >
                          <TableCell>
                            <Typography variant="body2" sx={{ fontWeight: 600 }}>
                              #{app.id}
                            </Typography>
                          </TableCell>
                          <TableCell>
                            <Typography variant="body2" sx={{ fontWeight: 500 }}>
                              {app.product_name}
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                              {app.product_key}
                            </Typography>
                          </TableCell>
                          <TableCell>
                            <Typography variant="body2">
                              {app.user_email}
                            </Typography>
                          </TableCell>
                          <TableCell>
                            {getSourceBadge(app.source)}
                          </TableCell>
                          <TableCell>
                            <Chip 
                              size="small" 
                              label={getStatusLabel(app.status)} 
                              color={getStatusColor(app.status)}
                              variant="outlined"
                            />
                          </TableCell>
                          <TableCell>
                            <Typography variant="body2">
                              {formatDateTimeDMY(app.updated_at || app.created_at)}
                            </Typography>
                          </TableCell>
                          <TableCell align="right" onClick={(e) => e.stopPropagation()}>
                            <Tooltip title="Review Application">
                              <IconButton 
                                color="primary" 
                                size="small"
                                onClick={() => navigate(`/admin/applications/${app.id}/review`)}
                              >
                                <VisibilityIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>

                <TablePagination
                  rowsPerPageOptions={[10, 25, 50, 100]}
                  component="div"
                  count={total}
                  rowsPerPage={rowsPerPage}
                  page={page}
                  onPageChange={handleChangePage}
                  onRowsPerPageChange={handleChangeRowsPerPage}
                  sx={{
                    borderTop: 1,
                    borderColor: 'divider',
                    '.MuiTablePagination-toolbar': {
                      paddingLeft: 2,
                      paddingRight: 2,
                    },
                  }}
                />
              </>
            )}
          </CardContent>
        </Card>
      </Box>
    </AdminLayout>
  );
}

export default SubmittedApplicationsPage;


