import { useState, useEffect, type ReactElement } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Box,
  Paper,
  Typography,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Chip,
  Button,
  IconButton,
  TextField,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  CircularProgress,
  Alert,
  Stack,
  Card,
  CardContent,
  Tooltip,
  Pagination,
  Snackbar,
  Accordion,
  AccordionSummary,
  AccordionDetails,
} from '@mui/material';
import {
  Refresh as RefreshIcon,
  Visibility as ViewIcon,
  CheckCircle as CheckIcon,
  Warning as WarningIcon,
  Error as ErrorIcon,
  Schedule as PendingIcon,
  ExpandMore as ExpandMoreIcon,
} from '@mui/icons-material';
import { AdminIncomeVerificationApi, type IncomeVerification } from '../../lib/api';
import AdminLayout from '../../components/AdminLayout';
import { TransactionDetailsPanel } from '../../components/admin/TransactionDetailsPanel';

const STATUS_COLORS: Record<string, 'success' | 'error' | 'warning' | 'info' | 'secondary'> = {
  PASSED: 'success',
  FLAGGED: 'error',
  REVIEWED: 'info',
  PENDING: 'warning',
  ERROR: 'secondary',
};

const STATUS_ICONS: Record<string, ReactElement> = {
  PASSED: <CheckIcon fontSize="small" />,
  FLAGGED: <WarningIcon fontSize="small" />,
  REVIEWED: <CheckIcon fontSize="small" />,
  PENDING: <PendingIcon fontSize="small" />,
  ERROR: <ErrorIcon fontSize="small" />,
};

export default function IncomeVerificationsPage() {
  const queryClient = useQueryClient();
  
  // Toast state
  const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({
    open: false,
    message: '',
    severity: 'success',
  });

  const showToast = (message: string, severity: 'success' | 'error' = 'success') => {
    setToast({ open: true, message, severity });
  };

  const handleCloseToast = () => {
    setToast({ ...toast, open: false });
  };

  // Filters
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  // Detail dialog
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [reviewDialogOpen, setReviewDialogOpen] = useState(false);
  const [reviewStatus, setReviewStatus] = useState<'REVIEWED' | 'PASSED' | 'FLAGGED'>('REVIEWED');
  const [reviewNotes, setReviewNotes] = useState('');

  // Check URL for pre-selected verification ID (e.g., from external link)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const idParam = params.get('id');
    if (idParam) {
      const id = parseInt(idParam, 10);
      if (!isNaN(id)) {
        setSelectedId(id);
      }
    }
  }, []);

  // Fetch stats
  const { data: statsData, isLoading: statsLoading } = useQuery({
    queryKey: ['incomeVerifications', 'stats'],
    queryFn: () => AdminIncomeVerificationApi.getStats().then(res => res.data),
  });

  // Fetch list
  const { data: listData, isLoading: listLoading, refetch } = useQuery({
    queryKey: ['incomeVerifications', 'list', statusFilter, page],
    queryFn: () =>
      AdminIncomeVerificationApi.list({
        status: statusFilter || undefined,
        limit: pageSize,
        offset: (page - 1) * pageSize,
      }).then(res => res.data),
  });

  // Fetch detail
  const { data: detailData, isLoading: detailLoading } = useQuery({
    queryKey: ['incomeVerifications', 'detail', selectedId],
    queryFn: () =>
      selectedId ? AdminIncomeVerificationApi.getById(selectedId).then(res => res.data) : null,
    enabled: !!selectedId,
  });

  // Review mutation
  const reviewMutation = useMutation({
    mutationFn: ({ id, status, reviewNotes }: { id: number; status: 'REVIEWED' | 'PASSED' | 'FLAGGED'; reviewNotes?: string }) =>
      AdminIncomeVerificationApi.review(id, { status, reviewNotes }),
    onSuccess: () => {
      showToast('Verification has been updated');
      setReviewDialogOpen(false);
      setSelectedId(null);
      queryClient.invalidateQueries({ queryKey: ['incomeVerifications'] });
    },
    onError: () => {
      showToast('Failed to save review', 'error');
    },
  });

  // Retry mutation
  const retryMutation = useMutation({
    mutationFn: (applicationId: number) => AdminIncomeVerificationApi.retry(applicationId),
    onSuccess: () => {
      showToast('Verification is being reprocessed');
      queryClient.invalidateQueries({ queryKey: ['incomeVerifications'] });
    },
    onError: () => {
      showToast('Failed to retry verification', 'error');
    },
  });

  const stats = statsData?.stats;
  const verifications = listData?.verifications || [];
  const totalPages = Math.ceil((listData?.pagination?.total || 0) / pageSize);
  const detail = detailData?.verification;

  const handleViewDetail = (id: number) => {
    setSelectedId(id);
  };

  const handleOpenReview = (verification: IncomeVerification) => {
    setSelectedId(verification.id);
    setReviewStatus(verification.status === 'FLAGGED' ? 'REVIEWED' : 'PASSED');
    setReviewNotes(verification.reviewNotes || '');
    setReviewDialogOpen(true);
  };

  const handleSubmitReview = () => {
    if (selectedId) {
      reviewMutation.mutate({
        id: selectedId,
        status: reviewStatus,
        reviewNotes: reviewNotes || undefined,
      });
    }
  };

  const formatCurrency = (value: number | null) => {
    if (value === null) return '-';
    return `N$ ${value.toLocaleString('en-NA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  const formatPercent = (value: number | null) => {
    if (value === null) return '-';
    return `${value.toFixed(1)}%`;
  };

  return (
    <AdminLayout>
      <Alert severity="info" sx={{ mb: 2, borderRadius: 2 }}>
        Income verification uses OCR-extracted bank statement data. When OCR is disabled, verification is skipped and applications require manual review.
      </Alert>
      <Box sx={{ p: { xs: 2, sm: 3 } }}>
        <Typography variant="h5" fontWeight={700} gutterBottom>
          Income Verifications
        </Typography>

        {/* Stats Cards */}
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 3 }}>
          <Card sx={{ flex: 1 }}>
            <CardContent sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <WarningIcon color="error" />
              <Box>
                <Typography variant="h4" fontWeight={700} color="error.main">
                  {statsLoading ? '-' : stats?.flagged || 0}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  Flagged
                </Typography>
              </Box>
            </CardContent>
          </Card>
          <Card sx={{ flex: 1 }}>
            <CardContent sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <PendingIcon color="warning" />
              <Box>
                <Typography variant="h4" fontWeight={700} color="warning.main">
                  {statsLoading ? '-' : stats?.pending || 0}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  Pending
                </Typography>
              </Box>
            </CardContent>
          </Card>
          <Card sx={{ flex: 1 }}>
            <CardContent sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <CheckIcon color="success" />
              <Box>
                <Typography variant="h4" fontWeight={700} color="success.main">
                  {statsLoading ? '-' : stats?.passed || 0}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  Passed
                </Typography>
              </Box>
            </CardContent>
          </Card>
          <Card sx={{ flex: 1 }}>
            <CardContent sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <ErrorIcon color="disabled" />
              <Box>
                <Typography variant="h4" fontWeight={700} color="text.secondary">
                  {statsLoading ? '-' : stats?.error || 0}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  Errors
                </Typography>
              </Box>
            </CardContent>
          </Card>
        </Stack>

        {/* Filters */}
        <Paper sx={{ p: 2, mb: 2 }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems="center">
            <FormControl size="small" sx={{ minWidth: 150 }}>
              <InputLabel>Status</InputLabel>
              <Select
                value={statusFilter}
                label="Status"
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
              >
                <MenuItem value="">All</MenuItem>
                <MenuItem value="FLAGGED">Flagged</MenuItem>
                <MenuItem value="PENDING">Pending</MenuItem>
                <MenuItem value="PASSED">Passed</MenuItem>
                <MenuItem value="REVIEWED">Reviewed</MenuItem>
                <MenuItem value="ERROR">Error</MenuItem>
              </Select>
            </FormControl>
            <Box sx={{ flex: 1 }} />
            <Button
              startIcon={<RefreshIcon />}
              onClick={() => refetch()}
              disabled={listLoading}
            >
              Refresh
            </Button>
          </Stack>
        </Paper>

        {/* Table */}
        <TableContainer component={Paper} sx={{ overflowX: 'auto', maxWidth: '100%' }}>
          {listLoading ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}>
              <CircularProgress />
            </Box>
          ) : verifications.length === 0 ? (
            <Alert severity="info" sx={{ m: 2 }}>
              No income verifications found.
            </Alert>
          ) : (
            <Table size="small" sx={{ minWidth: { xs: 900, md: 1000 } }}>
              <TableHead>
                <TableRow>
                  <TableCell>ID</TableCell>
                  <TableCell>App ID</TableCell>
                  <TableCell>User</TableCell>
                  <TableCell>Bank</TableCell>
                  <TableCell align="right">Declared</TableCell>
                  <TableCell align="right">Extracted</TableCell>
                  <TableCell align="right">Variance</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>Flags</TableCell>
                  <TableCell>Unpaid</TableCell>
                  <TableCell align="right">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {verifications.map((v) => (
                  <TableRow key={v.id} hover>
                    <TableCell>{v.id}</TableCell>
                    <TableCell>{v.applicationId}</TableCell>
                    <TableCell>
                      <Typography variant="body2" noWrap sx={{ maxWidth: 150 }}>
                        {v.userEmail || '-'}
                      </Typography>
                    </TableCell>
                    <TableCell>{v.detectedBank || '-'}</TableCell>
                    <TableCell align="right">{formatCurrency(v.declaredIncome)}</TableCell>
                    <TableCell align="right">{formatCurrency(v.extractedAverage)}</TableCell>
                    <TableCell align="right">
                      <Typography
                        color={(v.variancePercent ?? 0) > 20 ? 'error' : 'inherit'}
                        fontWeight={(v.variancePercent ?? 0) > 20 ? 700 : 400}
                      >
                        {formatPercent(v.variancePercent)}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <Chip
                        icon={STATUS_ICONS[v.status]}
                        label={v.status}
                        size="small"
                        color={STATUS_COLORS[v.status]}
                      />
                    </TableCell>
                    <TableCell>
                      {v.flags && v.flags.length > 0 && (
                        <Tooltip title={v.flags.join(', ')}>
                          <Chip label={v.flags.length} size="small" color="warning" />
                        </Tooltip>
                      )}
                    </TableCell>
                    <TableCell>
                      {(v.unpaidDebitOrderCount ?? 0) > 0 && (
                        <Tooltip title={`${v.unpaidDebitOrderCount} unpaid/dishonored debit order(s) detected`}>
                          <Chip
                            label={v.unpaidDebitOrderCount}
                            size="small"
                            color={(v.unpaidDebitOrderCount ?? 0) > 3 ? 'error' : 'warning'}
                          />
                        </Tooltip>
                      )}
                    </TableCell>
                    <TableCell align="right">
                      <IconButton size="small" onClick={() => handleViewDetail(v.id)}>
                        <ViewIcon fontSize="small" />
                      </IconButton>
                      {v.status === 'FLAGGED' && (
                        <Button size="small" onClick={() => handleOpenReview(v)}>
                          Review
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </TableContainer>

        {/* Pagination */}
        {totalPages > 1 && (
          <Box sx={{ display: 'flex', justifyContent: 'center', mt: 2 }}>
            <Pagination
              count={totalPages}
              page={page}
              onChange={(_, p) => setPage(p)}
              color="primary"
            />
          </Box>
        )}

        {/* Detail Dialog */}
        <Dialog
          open={!!selectedId && !reviewDialogOpen}
          onClose={() => setSelectedId(null)}
          maxWidth="md"
          fullWidth
        >
          <DialogTitle>Verification Details</DialogTitle>
          <DialogContent>
            {detailLoading ? (
              <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}>
                <CircularProgress />
              </Box>
            ) : detail ? (
              <Box sx={{ pt: 1 }}>
                <Stack direction={{ xs: 'column', md: 'row' }} spacing={3}>
                  {/* Left Column */}
                  <Box sx={{ flex: 1 }}>
                    <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                      Application & User
                    </Typography>
                    <Box sx={{ mb: 2 }}>
                      <Typography>
                        <strong>Application ID:</strong> {detail.applicationId}
                      </Typography>
                      <Typography>
                        <strong>Income Type:</strong> {detail.incomeType}
                      </Typography>
                      <Typography>
                        <strong>Bank Detected:</strong> {detail.detectedBank || 'Unknown'}
                      </Typography>
                    </Box>

                    <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                      Income Comparison
                    </Typography>
                    <Box sx={{ mb: 2 }}>
                      <Typography>
                        <strong>Declared Income:</strong> {formatCurrency(detail.declaredIncome)}
                      </Typography>
                      <Typography>
                        <strong>Extracted Average:</strong> {formatCurrency(detail.extractedAverage)}
                      </Typography>
                      <Typography color={detail.variancePercent && detail.variancePercent > 20 ? 'error' : 'inherit'}>
                        <strong>Variance:</strong> {formatPercent(detail.variancePercent)}
                      </Typography>
                    </Box>

                    <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                      Name Matching
                    </Typography>
                    <Box sx={{ mb: 2 }}>
                      <Typography>
                        <strong>Declared Name:</strong> {detail.declaredName || '-'}
                      </Typography>
                      <Typography>
                        <strong>Extracted Name:</strong> {detail.extractedName || '-'}
                      </Typography>
                      <Typography color={detail.nameMatchStatus === 'MISMATCH' ? 'error' : 'success'}>
                        <strong>Match Status:</strong> {detail.nameMatchStatus}
                      </Typography>
                    </Box>
                  </Box>

                  {/* Right Column */}
                  <Box sx={{ flex: 1 }}>
                    <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                      Monthly Credits Detected
                    </Typography>
                    {detail.monthlyCredits && detail.monthlyCredits.length > 0 ? (
                      <TableContainer component={Paper} variant="outlined" sx={{ mb: 2, overflowX: 'auto', maxWidth: '100%' }}>
                        <Table size="small" sx={{ minWidth: { xs: 400, md: 500 } }}>
                          <TableHead>
                            <TableRow>
                              <TableCell>Month</TableCell>
                              <TableCell align="right">Amount</TableCell>
                            </TableRow>
                          </TableHead>
                          <TableBody>
                            {detail.monthlyCredits.map((mc, idx) => (
                              <TableRow key={idx}>
                                <TableCell>{mc.month}</TableCell>
                                <TableCell align="right">{formatCurrency(mc.amount)}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </TableContainer>
                    ) : (
                      <Typography color="text.secondary" sx={{ mb: 2 }}>
                        No monthly credits detected
                      </Typography>
                    )}

                    <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                      Flags
                    </Typography>
                    {detail.flags && detail.flags.length > 0 ? (
                      <Stack spacing={1} sx={{ mb: 2 }}>
                        {detail.flags.map((flag, idx) => (
                          <Alert key={idx} severity="warning" icon={<WarningIcon />}>
                            {flag}
                          </Alert>
                        ))}
                      </Stack>
                    ) : (
                      <Typography color="success.main" sx={{ mb: 2 }}>
                        No flags
                      </Typography>
                    )}

                    <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                      Unpaid Debit Orders
                    </Typography>
                    {detail.unpaidDebitOrders && detail.unpaidDebitOrders.length > 0 ? (
                      <Stack spacing={1} sx={{ mb: 2 }}>
                        {(detail.unpaidDebitOrderCount ?? 0) <= 3 && (
                          <Alert severity="info" sx={{ mb: 1 }}>
                            {detail.unpaidDebitOrderCount} unpaid order(s) detected — below the threshold of 3 that triggers auto-flagging.
                          </Alert>
                        )}
                        <TableContainer component={Paper} variant="outlined">
                          <Table size="small">
                            <TableHead>
                              <TableRow>
                                <TableCell>Month</TableCell>
                                <TableCell>Description</TableCell>
                              </TableRow>
                            </TableHead>
                            <TableBody>
                              {detail.unpaidDebitOrders.map((u, idx) => (
                                <TableRow key={idx}>
                                  <TableCell>{u.month}</TableCell>
                                  <TableCell>{u.description}</TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </TableContainer>
                      </Stack>
                    ) : (
                      <Typography color="text.secondary" sx={{ mb: 2 }}>
                        No unpaid debit orders detected
                      </Typography>
                    )}

                    {detail.reviewNotes && (
                      <>
                        <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                          Review Notes
                        </Typography>
                        <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
                          <Typography>{detail.reviewNotes}</Typography>
                        </Paper>
                      </>
                    )}
                  </Box>
                </Stack>

                {/* Transaction & Calculation Details Accordion */}
                <Box sx={{ mt: 3 }}>
                  <Accordion>
                    <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                      <Typography variant="h6">Transaction & Calculation Details</Typography>
                    </AccordionSummary>
                    <AccordionDetails>
                      <TransactionDetailsPanel verificationId={detail.id} />
                    </AccordionDetails>
                  </Accordion>
                </Box>
              </Box>
            ) : (
              <Alert severity="error">Verification not found</Alert>
            )}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setSelectedId(null)}>Close</Button>
            {detail && detail.status === 'FLAGGED' && (
              <Button
                variant="contained"
                onClick={() => {
                  setReviewStatus('REVIEWED');
                  setReviewNotes(detail.reviewNotes || '');
                  setReviewDialogOpen(true);
                }}
              >
                Review
              </Button>
            )}
            {detail && (
              <Button
                color="secondary"
                onClick={() => retryMutation.mutate(detail.applicationId)}
                disabled={retryMutation.isPending}
              >
                {retryMutation.isPending ? 'Retrying...' : 'Retry Verification'}
              </Button>
            )}
          </DialogActions>
        </Dialog>

        {/* Review Dialog */}
        <Dialog
          open={reviewDialogOpen}
          onClose={() => setReviewDialogOpen(false)}
          maxWidth="sm"
          fullWidth
        >
          <DialogTitle>Review Verification</DialogTitle>
          <DialogContent>
            <Box sx={{ pt: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <FormControl fullWidth>
                <InputLabel>Status</InputLabel>
                <Select
                  value={reviewStatus}
                  label="Status"
                  onChange={(e) => setReviewStatus(e.target.value as 'REVIEWED' | 'PASSED' | 'FLAGGED')}
                >
                  <MenuItem value="REVIEWED">Reviewed</MenuItem>
                  <MenuItem value="PASSED">Mark as Passed</MenuItem>
                  <MenuItem value="FLAGGED">Keep Flagged</MenuItem>
                </Select>
              </FormControl>
              <TextField
                label="Review Notes"
                multiline
                rows={4}
                value={reviewNotes}
                onChange={(e) => setReviewNotes(e.target.value)}
                placeholder="Add notes about your review..."
                fullWidth
              />
            </Box>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setReviewDialogOpen(false)}>Cancel</Button>
            <Button
              variant="contained"
              onClick={handleSubmitReview}
              disabled={reviewMutation.isPending}
            >
              {reviewMutation.isPending ? 'Saving...' : 'Save Review'}
            </Button>
          </DialogActions>
        </Dialog>

        {/* Toast */}
        <Snackbar
          open={toast.open}
          autoHideDuration={6000}
          onClose={handleCloseToast}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        >
          <Alert onClose={handleCloseToast} severity={toast.severity} sx={{ width: '100%' }}>
            {toast.message}
          </Alert>
        </Snackbar>
      </Box>
    </AdminLayout>
  );
}

