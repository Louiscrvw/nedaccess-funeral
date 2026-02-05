import { useState } from 'react';
import {
  Box,
  Typography,
  Container,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Button,
  Chip,
  Stack,
  CircularProgress,
  Alert,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
} from '@mui/material';
import { CheckCircle, Cancel, PendingActions } from '@mui/icons-material';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AdminApi, type KycReviewListItem } from '../../lib/api';
import AdminLayout from '../../components/AdminLayout';
import { formatDateTimeDMY } from '../../lib/date';

export default function KycReviewsPage() {
  const queryClient = useQueryClient();
  const [reviewDialog, setReviewDialog] = useState<{
    open: boolean;
    sessionId: number | string | null;
    action: 'APPROVE' | 'REJECT' | null;
    notes: string;
  }>({ open: false, sessionId: null, action: null, notes: '' });

  const { data, isLoading } = useQuery({
    queryKey: ['admin-kyc-reviews', 'PENDING'],
    queryFn: async () => {
      const res = await AdminApi.listKycReviews({ status: 'PENDING' });
      return res.data;
    },
    staleTime: 30000,
  });

  const reviewMutation = useMutation({
    mutationFn: async ({
      sessionId,
      action,
      notes,
    }: {
      sessionId: number | string;
      action: 'APPROVE' | 'REJECT';
      notes?: string;
    }) => {
      await AdminApi.reviewKycSession(sessionId, {
        action,
        notes: notes || undefined,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-kyc-reviews'] });
      setReviewDialog({ open: false, sessionId: null, action: null, notes: '' });
    },
  });

  const items: KycReviewListItem[] = data?.items ?? [];

  const openReview = (sessionId: number | string, action: 'APPROVE' | 'REJECT') => {
    setReviewDialog({ open: true, sessionId, action, notes: '' });
  };

  const submitReview = () => {
    if (reviewDialog.sessionId == null || reviewDialog.action == null) return;
    reviewMutation.mutate({
      sessionId: reviewDialog.sessionId,
      action: reviewDialog.action,
      notes: reviewDialog.notes || undefined,
    });
  };

  return (
    <AdminLayout>
      <Container maxWidth="xl" sx={{ py: 4 }}>
        <Stack spacing={3}>
          <Box>
            <Typography variant="h4" fontWeight={600} gutterBottom>
              KYC Manual Reviews
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Approve or reject KYC sessions that were submitted for manual review (e.g. when automated KYC is disabled).
            </Typography>
          </Box>

          {isLoading ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}>
              <CircularProgress />
            </Box>
          ) : items.length === 0 ? (
            <Alert severity="info">
              No pending KYC reviews. Sessions submitted for manual review will appear here.
            </Alert>
          ) : (
            <Paper>
              <TableContainer sx={{ overflowX: 'auto' }}>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Session ID</TableCell>
                      <TableCell>User ID</TableCell>
                      <TableCell>Review Type</TableCell>
                      <TableCell>Created</TableCell>
                      <TableCell align="right">Actions</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {items.map((row) => (
                      <TableRow key={String(row.kyc_session_id)} hover>
                        <TableCell>
                          <Typography variant="body2" fontWeight={600}>
                            #{row.kyc_session_id}
                          </Typography>
                        </TableCell>
                        <TableCell>#{row.user_id}</TableCell>
                        <TableCell>
                          <Chip
                            label={row.review_type ?? 'Manual'}
                            size="small"
                            color="warning"
                            icon={<PendingActions sx={{ fontSize: 16 }} />}
                          />
                        </TableCell>
                        <TableCell>{formatDateTimeDMY(row.created_at)}</TableCell>
                        <TableCell align="right">
                          <Stack direction="row" spacing={1} justifyContent="flex-end">
                            <Button
                              size="small"
                              variant="contained"
                              color="success"
                              startIcon={<CheckCircle />}
                              onClick={() => openReview(row.kyc_session_id, 'APPROVE')}
                            >
                              Approve
                            </Button>
                            <Button
                              size="small"
                              variant="outlined"
                              color="error"
                              startIcon={<Cancel />}
                              onClick={() => openReview(row.kyc_session_id, 'REJECT')}
                            >
                              Reject
                            </Button>
                          </Stack>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </Paper>
          )}
        </Stack>
      </Container>

      <Dialog
        open={reviewDialog.open}
        onClose={() => !reviewMutation.isPending && setReviewDialog((d) => ({ ...d, open: false }))}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>
          {reviewDialog.action === 'APPROVE' ? 'Approve' : 'Reject'} KYC Session #{reviewDialog.sessionId}
        </DialogTitle>
        <DialogContent>
          <TextField
            label="Notes (optional)"
            multiline
            rows={3}
            fullWidth
            value={reviewDialog.notes}
            onChange={(e) => setReviewDialog((d) => ({ ...d, notes: e.target.value }))}
            sx={{ mt: 1 }}
          />
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => setReviewDialog((d) => ({ ...d, open: false }))}
            disabled={reviewMutation.isPending}
          >
            Cancel
          </Button>
          <Button
            variant="contained"
            color={reviewDialog.action === 'APPROVE' ? 'success' : 'error'}
            onClick={submitReview}
            disabled={reviewMutation.isPending}
          >
            {reviewMutation.isPending ? 'Submitting…' : reviewDialog.action === 'APPROVE' ? 'Approve' : 'Reject'}
          </Button>
        </DialogActions>
      </Dialog>
    </AdminLayout>
  );
}
