import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AdminApi } from '../../lib/api';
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
  Tab
} from '@mui/material';
import VisibilityIcon from '@mui/icons-material/Visibility';
import AdminLayout from '../../components/AdminLayout';
import { useNavigate } from 'react-router-dom';
import { formatDateTimeDMY } from '../../lib/date';
import { ExportCSVDropdown } from '../../components/admin/ExportCSVDropdown';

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
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(25);
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const { data, isLoading, error } = useQuery({ 
    queryKey: ['adminSubmitted', page + 1, rowsPerPage, statusFilter], 
    queryFn: () => {
      const status = statusFilter === 'all' ? undefined : statusFilter;
      return AdminApi.listSubmittedApplications(page + 1, rowsPerPage, status).then(r => r.data);
    }
  });

  const items: Application[] = data?.items ?? [];
  const total = data?.total ?? 0;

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
    { value: 'UNDER_REVIEW', label: 'Under Review' },
    { value: 'OFFERED', label: 'Offered' },
    { value: 'APPROVED', label: 'Approved' },
    { value: 'COMPLETED', label: 'Completed' },
    { value: 'ONBOARDED', label: 'Onboarded' },
    { value: 'REJECTED', label: 'Rejected' },
    { value: 'PENDING_DOCUMENTS', label: 'Pending Docs' },
    { value: 'PENDING_INFORMATION', label: 'Pending Info' },
  ];

  const getSourceBadge = (source: string) => {
    return source === 'agent' 
      ? <Chip size="small" label="Agent" color="primary" variant="outlined" />
      : <Chip size="small" label="Self-Service" color="default" variant="outlined" />;
  };

  const getStatusColor = (status: string): 'default' | 'primary' | 'secondary' | 'success' | 'warning' | 'error' | 'info' => {
    switch (status) {
      case 'SUBMITTED':
        return 'info';
      case 'UNDER_REVIEW':
        return 'warning';
      case 'OFFERED':
        return 'secondary';
      case 'APPROVED':
      case 'COMPLETED':
      case 'ONBOARDED':
        return 'success';
      case 'REJECTED':
      case 'CANCELLED':
        return 'error';
      case 'PENDING_DOCUMENTS':
      case 'PENDING_INFORMATION':
        return 'warning';
      default:
        return 'default';
    }
  };

  return (
    <AdminLayout>
      <Box>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 3 }}>
          <Typography variant="h5" sx={{ fontWeight: 600 }}>Applications</Typography>
          <ExportCSVDropdown />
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
                <TableContainer component={Paper} variant="outlined">
                  <Table>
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
                              label={app.status} 
                              color={getStatusColor(app.status)}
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


