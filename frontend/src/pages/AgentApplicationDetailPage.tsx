import { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Box,
  Card,
  CardContent,
  Typography,
  Stack,
  Button,
  Chip,
  Divider,
  Alert,
  AlertTitle,
  CircularProgress,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
} from '@mui/material';
import {
  ArrowBack,
  Edit,
  Cancel as CancelIcon,
  WarningAmber as WarningAmberIcon,
  LocalOffer as LocalOfferIcon,
  CheckCircle as CheckCircleIcon,
  ThumbDown as ThumbDownIcon,
} from '@mui/icons-material';
import { AgentApi, ApplicationsApi } from '../lib/api';
import { formatDateDMY, formatDateTimeDMY } from '../lib/date';
import { useNotificationHelpers } from '../contexts/NotificationContext';
import logger from '../lib/logger';
import { getStatusColor, getStatusLabel } from '../lib/statusHelpers';

interface ApplicationDetail {
  id: string;
  status: string;
  submittedAt?: string;
  createdAt: string;
  updatedAt: string;
  notes?: string;
  clientId?: string;
  clientEmail?: string;
  clientPhone?: string;
  productId: string;
  productName: string;
  productKey: string;
}

/** Align with POST /applications/:id/cancel — OFFERED uses accept/decline offer only */
const AGENT_CANCELLABLE_STATUSES = new Set([
  'DRAFT',
  'SUBMITTED',
  'RETURNED',
  'APPLICATION',
  'PENDING_CORRECTION',
]);

function canCancelApplication(status: string): boolean {
  return AGENT_CANCELLABLE_STATUSES.has((status || '').toUpperCase());
}

export default function AgentApplicationDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { showSuccess, showError } = useNotificationHelpers();
  const queryClient = useQueryClient();

  const [cancelDialog, setCancelDialog] = useState({ open: false, reason: '' });
  const [isCancelling, setIsCancelling] = useState(false);
  const [offerDialog, setOfferDialog] = useState<{ open: boolean; decision: 'ACCEPT' | 'REJECT' | null }>({ open: false, decision: null });
  const [isRespondingToOffer, setIsRespondingToOffer] = useState(false);

  // Fetch application details
  const appQuery = useQuery({
    queryKey: ['agentApplication', id],
    queryFn: async () => {
      const { data } = await AgentApi.getApplication(id!);
      return (data.application || data) as ApplicationDetail;
    },
    enabled: !!id,
  });

  // Fetch application answers to get verification flags
  const answersQuery = useQuery({
    queryKey: ['agentApplicationAnswers', id],
    queryFn: async () => {
      try {
        const { data } = await ApplicationsApi.getAnswers(id!);
        // data.answers is a Record<string,unknown> map (already parsed values), not an array
        return (data.answers || {}) as Record<string, any>;
      } catch (err) {
        logger.application('Failed to fetch application answers', { applicationId: id, error: err });
        return {};
      }
    },
    enabled: !!id,
  });

  // Fetch offer details only when application is in OFFERED state (offer data only exists after admin creates it)
  const offerQuery = useQuery({
    queryKey: ['agentApplicationOffer', id],
    queryFn: () => AgentApi.getClientApplicationOffer(id!),
    enabled: !!id && !!appQuery.data && appQuery.data.status === 'OFFERED',
  });

  /**
   * Check if application can be edited
   * Only DRAFT, RETURNED, APPLICATION, and PENDING_CORRECTION statuses allow editing
   */
  function canEditApplication(status: string): boolean {
    const editableStatuses = ['DRAFT', 'RETURNED', 'APPLICATION', 'PENDING_CORRECTION'];
    return editableStatuses.includes(status?.toUpperCase());
  }

  async function handleCancelApplication() {
    if (!id) return;
    if (cancelDialog.reason.trim().length < 10) {
      showError('Cancellation reason must be at least 10 characters', 'validation');
      return;
    }

    setIsCancelling(true);
    try {
      await AgentApi.cancelApplication(id, { reason: cancelDialog.reason.trim() });
      showSuccess('Application cancelled successfully', 'cancel');
      setCancelDialog({ open: false, reason: '' });
      queryClient.invalidateQueries({ queryKey: ['agentApplication', id] });
      queryClient.invalidateQueries({ queryKey: ['agentApplications'] });
      navigate('/agent'); // Navigate to agent dashboard after cancel
    } catch (error: any) {
      showError(error?.message || 'Failed to cancel application', 'cancel');
      logger.application('Failed to cancel application', { id, error: String(error) });
    } finally {
      setIsCancelling(false);
    }
  }

  function handleOfferResponse(decision: 'ACCEPT' | 'REJECT') {
    setOfferDialog({ open: true, decision });
  }

  async function confirmOfferResponse() {
    if (!id || !offerDialog.decision) return;
    const decision = offerDialog.decision;
    setIsRespondingToOffer(true);
    try {
      await AgentApi.respondToClientOffer(id, decision);
      setOfferDialog({ open: false, decision: null });
      // Optimistically update status so offer card disappears immediately
      queryClient.setQueryData(['agentApplication', id], (old: any) =>
        old ? { ...old, status: decision === 'ACCEPT' ? 'ACCEPTED' : 'OFFER_REJECTED' } : old
      );
      // Then background-refresh everything for consistency
      queryClient.invalidateQueries({ queryKey: ['agentApplicationOffer', id] });
      queryClient.invalidateQueries({ queryKey: ['agentApplication', id] });
      queryClient.invalidateQueries({ queryKey: ['agentApplications'] });
      showSuccess(`Offer ${decision === 'ACCEPT' ? 'accepted' : 'rejected'} successfully`, 'offer');
    } catch (err: any) {
      showError(err?.response?.data?.message || `Failed to ${decision === 'ACCEPT' ? 'accept' : 'reject'} offer`, 'offer');
      logger.application(`Failed to ${decision === 'ACCEPT' ? 'accept' : 'reject'} offer`, { id, error: String(err) });
    } finally {
      setIsRespondingToOffer(false);
    }
  }

  if (appQuery.isLoading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '400px' }}>
        <CircularProgress />
      </Box>
    );
  }

  if (appQuery.error || !appQuery.data) {
    return (
      <Alert severity="error">
        Failed to load application details. Please try again.
      </Alert>
    );
  }

  const app = appQuery.data;

  const answers = answersQuery.data || {};

  return (
    <Box sx={{ maxWidth: 800, mx: 'auto', p: 2 }}>
      {/* Back Button */}
          <Button
        variant="outlined"
            startIcon={<ArrowBack />}
        onClick={() => navigate('/agent')}
        sx={{ mb: 3 }}
          >
        Back to Applications
          </Button>

      {/* Correction Required Banner */}
      {app.status === 'PENDING_CORRECTION' && (
        <Alert severity="warning" sx={{ mb: 3 }} icon={<WarningAmberIcon />}>
          <AlertTitle sx={{ fontWeight: 700 }}>Corrections Required</AlertTitle>
          <Typography variant="body2" paragraph sx={{ mb: 2 }}>
            This application requires corrections based on income verification:
          </Typography>
          {(() => {
            try {
              const flagsAnswer = answers?.['verification.flags'];
              // collectCurrentAnswers already JSON.parses stored values, so flagsAnswer
              // may be a string[] array or (for older records) a JSON string — handle both
              let verificationFlags: string[] = [];
              if (Array.isArray(flagsAnswer)) {
                verificationFlags = flagsAnswer;
              } else if (typeof flagsAnswer === 'string' && flagsAnswer) {
                verificationFlags = JSON.parse(flagsAnswer);
              }
              if (verificationFlags.length > 0) {
                return (
                  <Box component="ul" sx={{ mt: 1, mb: 2, pl: 2, color: 'warning.dark' }}>
                    {verificationFlags.map((flag: string, idx: number) => (
                      <Typography component="li" variant="body2" key={idx} sx={{ mb: 0.5 }}>
                        {flag}
                      </Typography>
                    ))}
                  </Box>
                );
              }
            } catch (err) {
              logger.application('Error reading verification flags', { applicationId: id, error: err });
            }
            return null;
          })()}
          <Typography variant="body2" sx={{ mb: 1, fontStyle: 'italic' }}>
            Please review the application with your client and update the bank statement or application information as needed.
          </Typography>
          <Button 
            variant="contained" 
            color="warning"
            onClick={() => navigate(`/agent/applications/${id}/edit`)}
            sx={{ mt: 1 }}
          >
            Edit Application
          </Button>
        </Alert>
      )}

      {/* Offer Card - Show prominently when application is in OFFERED state and awaiting decision */}
      {offerQuery.data && appQuery.data?.status === 'OFFERED' && (
        <Card sx={{ 
          background: (t) => `linear-gradient(135deg, ${t.palette.success.light} 0%, ${t.palette.success.main} 100%)`,
          color: 'white',
          border: '3px solid',
          borderColor: 'success.dark',
          mb: 3
        }}>
          <CardContent>
            <Stack spacing={2}>
              <Stack direction="row" alignItems="center" spacing={1.5}>
                <LocalOfferIcon sx={{ fontSize: 32 }} />
                <Typography variant="h5" sx={{ fontWeight: 700 }}>
                  Loan Offer for {app.clientEmail}
                </Typography>
              </Stack>
              
              <Box sx={{ bgcolor: 'rgba(255,255,255,0.2)', p: 2, borderRadius: 1 }}>
                <Typography variant="h4" sx={{ fontWeight: 700 }}>
                  N${offerQuery.data.approved_amount?.toLocaleString()}
                </Typography>
                <Typography>Approved Amount</Typography>
              </Box>
              
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2 }}>
                <Box>
                  <Typography variant="body2" sx={{ opacity: 0.9 }}>Interest Rate</Typography>
                  <Typography variant="h6" sx={{ fontWeight: 700 }}>
                    {offerQuery.data.interest_rate}%
                  </Typography>
                </Box>
                <Box>
                  <Typography variant="body2" sx={{ opacity: 0.9 }}>Loan Term</Typography>
                  <Typography variant="h6" sx={{ fontWeight: 700 }}>
                    {offerQuery.data.loan_term_months} months
                  </Typography>
                </Box>
                <Box>
                  <Typography variant="body2" sx={{ opacity: 0.9 }}>Monthly Payment</Typography>
                  <Typography variant="h6" sx={{ fontWeight: 700 }}>
                    N${offerQuery.data.monthly_payment?.toLocaleString()}
                  </Typography>
                </Box>
                <Box>
                  <Typography variant="body2" sx={{ opacity: 0.9 }}>Expires</Typography>
                  <Typography variant="h6" sx={{ fontWeight: 700 }}>
                    {formatDateDMY(offerQuery.data.expires_at)}
                  </Typography>
                </Box>
              </Box>
              
              {offerQuery.data.notes && (
                <Alert severity="info" sx={{ bgcolor: 'rgba(255,255,255,0.9)' }}>
                  <AlertTitle sx={{ color: 'text.primary', fontWeight: 700 }}>
                    Credit Team Notes
                  </AlertTitle>
                  <Typography variant="body2" color="text.primary">
                    {offerQuery.data.notes}
                  </Typography>
                </Alert>
              )}
              
              <Stack direction="row" spacing={2}>
                <Button 
                  variant="contained" 
                  size="large" 
                  fullWidth
                  startIcon={<CheckCircleIcon />}
                  onClick={() => handleOfferResponse('ACCEPT')}
                  sx={{ 
                    bgcolor: 'white', 
                    color: 'success.dark',
                    '&:hover': { bgcolor: 'rgba(255,255,255,0.9)' }
                  }}
                >
                  Accept on Behalf of Client
                </Button>
                <Button 
                  variant="outlined" 
                  size="large" 
                  fullWidth
                  onClick={() => handleOfferResponse('REJECT')}
                  sx={{ 
                    borderColor: 'white', 
                    color: 'white',
                    '&:hover': { 
                      borderColor: 'white',
                      bgcolor: 'rgba(255,255,255,0.1)'
                    }
                  }}
                >
                  Reject Offer
                </Button>
              </Stack>
            </Stack>
          </CardContent>
        </Card>
      )}

      {/* Credit Declined Alert — shown when admin declined the application */}
      {appQuery.data?.status === 'CREDIT_DECLINED' && (
        <Alert severity="error" sx={{ mb: 3 }}>
          <AlertTitle sx={{ fontWeight: 700 }}>Application Declined</AlertTitle>
          <Typography>
            This application was declined by the credit team.
          </Typography>
          {answers['admin_decision.rejection_reason'] && (
            <Typography variant="body2" sx={{ mt: 1 }}>
              <strong>Reason:</strong> {String(answers['admin_decision.rejection_reason'])}
            </Typography>
          )}
        </Alert>
      )}

      {/* Decision Confirmation Card — shown once workflow has moved past OFFERED */}
      {(appQuery.data?.status === 'ACCEPTED' || appQuery.data?.status === 'OFFER_REJECTED') && (
        <Alert
          severity={appQuery.data.status === 'ACCEPTED' ? 'success' : 'info'}
          sx={{ mb: 3 }}
        >
          <AlertTitle sx={{ fontWeight: 700 }}>
            Offer {appQuery.data.status === 'ACCEPTED' ? 'Accepted' : 'Rejected'}
          </AlertTitle>
          <Typography>
            The offer was {appQuery.data.status === 'ACCEPTED' ? 'accepted' : 'rejected'} on behalf of your client.
          </Typography>
        </Alert>
      )}

      {/* Application Card */}
      <Card>
        <CardContent>
          {/* Header */}
          <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', mb: 3 }}>
            <Box>
              <Typography variant="h5" gutterBottom>
                {app.productName}
              </Typography>
              <Typography variant="body2" color="text.secondary">
            Application #{app.id}
          </Typography>
        </Box>
          <Chip
              label={getStatusLabel(app.status)}
              color={getStatusColor(app.status)}
            size="medium"
          />
      </Box>

                <Divider sx={{ my: 2 }} />

          {/* Application Details */}
                <Stack spacing={2}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="body2" color="text.secondary">Client Email</Typography>
              <Typography variant="body2" fontWeight={500}>{app.clientEmail || 'N/A'}</Typography>
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="body2" color="text.secondary">Client Phone</Typography>
              <Typography variant="body2" fontWeight={500}>{app.clientPhone || 'N/A'}</Typography>
                  </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="body2" color="text.secondary">Created</Typography>
              <Typography variant="body2" fontWeight={500}>
                      {formatDateTimeDMY(app.createdAt)}
                    </Typography>
                  </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="body2" color="text.secondary">Last Updated</Typography>
              <Typography variant="body2" fontWeight={500}>
                {formatDateTimeDMY(app.updatedAt)}
              </Typography>
            </Box>
                  {app.submittedAt && (
              <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                <Typography variant="body2" color="text.secondary">Submitted</Typography>
                <Typography variant="body2" fontWeight={500}>
                        {formatDateTimeDMY(app.submittedAt)}
                      </Typography>
                    </Box>
                  )}
                  {app.notes && (
              <>
                <Divider sx={{ my: 1 }} />
                    <Box>
                  <Typography variant="body2" color="text.secondary" gutterBottom>
                        Notes
                      </Typography>
                      <Typography variant="body2">{app.notes}</Typography>
                    </Box>
              </>
            )}
          </Stack>

          <Divider sx={{ my: 3 }} />

          {/* Action Buttons */}
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            {canEditApplication(app.status) ? (
              <>
                <Button
                  variant="contained"
                  size="large"
                  fullWidth
                  startIcon={<Edit />}
                  onClick={() => navigate(`/agent/applications/${id}/edit`)}
                >
                  Continue Editing
                </Button>
                {canCancelApplication(app.status) && (
                  <Button
                    variant="outlined"
                    size="large"
                    fullWidth
                    color="error"
                    onClick={() => setCancelDialog({ open: true, reason: '' })}
                  >
                    Cancel Application
                  </Button>
                )}
              </>
            ) : (
              <Stack spacing={2} sx={{ width: '100%' }}>
                <Alert
                  severity={app.status === 'CANCELLED' ? 'error' : 'info'}
                  sx={{ width: '100%' }}
                >
                  {app.status === 'CANCELLED'
                    ? 'This application has been cancelled and can no longer be edited.'
                    : app.status === 'RETURNED'
                      ? 'This application has been returned for corrections.'
                      : app.status === 'OFFERED'
                        ? 'A loan offer is available. Use Accept or Reject above.'
                        : 'This application has been submitted and can no longer be edited.'}
                </Alert>
                {canCancelApplication(app.status) && (
                  <Button
                    variant="outlined"
                    size="large"
                    fullWidth
                    color="error"
                    onClick={() => setCancelDialog({ open: true, reason: '' })}
                  >
                    Cancel Application
                  </Button>
                )}
              </Stack>
            )}
          </Stack>
              </CardContent>
            </Card>

      {/* Offer Response Confirmation Dialog */}
      <Dialog
        open={offerDialog.open}
        onClose={() => !isRespondingToOffer && setOfferDialog({ open: false, decision: null })}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          {offerDialog.decision === 'ACCEPT' ? (
            <CheckCircleIcon color="success" />
          ) : (
            <ThumbDownIcon color="error" />
          )}
          {offerDialog.decision === 'ACCEPT' ? 'Accept Loan Offer' : 'Reject Loan Offer'}
        </DialogTitle>
        <DialogContent>
          {offerDialog.decision === 'ACCEPT' ? (
            <>
              <Typography variant="body1" gutterBottom>
                You are about to <strong>accept</strong> this loan offer on behalf of your client.
              </Typography>
              {offerQuery.data && (
                <Box sx={{ bgcolor: 'success.50', border: '1px solid', borderColor: 'success.200', borderRadius: 1, p: 2, mt: 2 }}>
                  <Stack spacing={1}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                      <Typography variant="body2" color="text.secondary">Approved Amount</Typography>
                      <Typography variant="body2" fontWeight={700}>N$ {Number(offerQuery.data.approved_amount).toLocaleString('en-NA', { minimumFractionDigits: 2 })}</Typography>
                    </Box>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                      <Typography variant="body2" color="text.secondary">Interest Rate</Typography>
                      <Typography variant="body2" fontWeight={600}>{offerQuery.data.interest_rate}% per annum</Typography>
                    </Box>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                      <Typography variant="body2" color="text.secondary">Loan Term</Typography>
                      <Typography variant="body2" fontWeight={600}>{offerQuery.data.loan_term_months} months</Typography>
                    </Box>
                    <Divider />
                    <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                      <Typography variant="body2" color="text.secondary">Monthly Payment</Typography>
                      <Typography variant="body1" fontWeight={700} color="success.dark">N$ {Number(offerQuery.data.monthly_payment).toLocaleString('en-NA', { minimumFractionDigits: 2 })}</Typography>
                    </Box>
                  </Stack>
                </Box>
              )}
              <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
                By confirming, the application will proceed to the next processing stage. This action cannot be undone.
              </Typography>
            </>
          ) : (
            <>
              <Typography variant="body1" gutterBottom>
                You are about to <strong>reject</strong> this loan offer on behalf of your client.
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                The application will be marked as rejected. This action cannot be undone.
              </Typography>
            </>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2, gap: 1 }}>
          <Button
            onClick={() => setOfferDialog({ open: false, decision: null })}
            disabled={isRespondingToOffer}
          >
            Cancel
          </Button>
          <Button
            onClick={confirmOfferResponse}
            variant="contained"
            color={offerDialog.decision === 'ACCEPT' ? 'success' : 'error'}
            disabled={isRespondingToOffer}
            startIcon={isRespondingToOffer ? <CircularProgress size={18} /> : offerDialog.decision === 'ACCEPT' ? <CheckCircleIcon /> : <ThumbDownIcon />}
          >
            {isRespondingToOffer
              ? (offerDialog.decision === 'ACCEPT' ? 'Accepting...' : 'Rejecting...')
              : (offerDialog.decision === 'ACCEPT' ? 'Yes, Accept Offer' : 'Yes, Reject Offer')}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Cancel Dialog */}
      <Dialog
        open={cancelDialog.open}
        onClose={() => !isCancelling && setCancelDialog({ open: false, reason: '' })}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>Cancel Application</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 2 }}>
            Are you sure you want to cancel this application? This action cannot be undone.
          </Typography>
          <TextField
            fullWidth
            required
            label="Reason for Cancellation"
            placeholder="E.g., Client requested cancellation, duplicate application, etc."
            value={cancelDialog.reason}
            onChange={(e) => setCancelDialog((prev) => ({ ...prev, reason: e.target.value }))}
            multiline
            rows={3}
            disabled={isCancelling}
            helperText="Minimum 10 characters required"
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCancelDialog({ open: false, reason: '' })} disabled={isCancelling}>
            Keep Application
          </Button>
          <Button
            onClick={handleCancelApplication}
            color="error"
            variant="contained"
            disabled={isCancelling || !cancelDialog.reason.trim() || cancelDialog.reason.trim().length < 10}
            startIcon={isCancelling ? <CircularProgress size={20} /> : <CancelIcon />}
          >
            {isCancelling ? 'Cancelling...' : 'Yes, Cancel Application'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
