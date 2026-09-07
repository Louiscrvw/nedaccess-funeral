import { useState, useEffect } from 'react';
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
  Table,
  TableBody,
  TableRow,
  TableCell,
  Skeleton,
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
import { RefreshButton } from '../components/RefreshButton';
import { getFormDefinition } from '../lib/formFieldMapper';
import { formatValueForDisplay, findFieldInForm, isInternalAnswerField, resolveSectionMeta } from '../lib/displayFormatters';
import { useWorkflowHistory } from '../hooks/useWorkflowHistory';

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
  /** Number of times this application has been sent back to PENDING_CORRECTION. */
  correctionCount?: number;
  /** Configured global maximum (system_settings.max_correction_cycles). */
  correctionsLimit?: number;
}

const SYSTEM_FIELD_PREFIXES = new Set([
  'verification',
  'admin_decision',
  'offer_details',
  'app',
  'invoice_verification',
]);

function groupAnswersBySection(answersMap: Record<string, any>): Record<string, Record<string, any>> {
  const grouped: Record<string, Record<string, any>> = {};
  for (const [key, value] of Object.entries(answersMap)) {
    const dotIndex = key.indexOf('.');
    if (dotIndex > 0) {
      const section = key.substring(0, dotIndex);
      if (SYSTEM_FIELD_PREFIXES.has(section)) continue;
      const fieldName = key.substring(dotIndex + 1);
      if (!grouped[section]) grouped[section] = {};
      grouped[section][fieldName] = value;
    } else {
      if (!grouped['general']) grouped['general'] = {};
      grouped['general'][key] = value;
    }
  }
  return grouped;
}

function formatSectionName(section: string): string {
  return section
    .split(/[._-]/)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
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

  const [cancelDialog, setCancelDialog] = useState<{
    open: boolean;
    reason: string;
  }>({ open: false, reason: '' });
  const [isCancelling, setIsCancelling] = useState(false);
  const [offerDialog, setOfferDialog] = useState<{ open: boolean; decision: 'ACCEPT' | 'REJECT' | null }>({ open: false, decision: null });
  const [isRespondingToOffer, setIsRespondingToOffer] = useState(false);
  const [isStartingCorrections, setIsStartingCorrections] = useState(false);

  // Workflow history — used to surface the admin's correction note
  const { events: workflowEvents } = useWorkflowHistory(id ?? '');

  // Fetch application details
  const appQuery = useQuery({
    queryKey: ['agentApplication', id],
    queryFn: async () => {
      const { data } = await AgentApi.getApplication(id!);
      return (data.application || data) as ApplicationDetail;
    },
    enabled: !!id,
  });

  const [formDef, setFormDef] = useState<any>(null);

  // Fetch application state (scalars + sections/repeaters)
  const answersQuery = useQuery({
    queryKey: ['agentApplicationAnswers', id],
    queryFn: async () => {
      try {
        const { data } = await ApplicationsApi.getState(id!);
        return {
          answers: (data.answers || {}) as Record<string, any>,
          sections: (data.sections || {}) as Record<string, any>,
        };
      } catch (err) {
        logger.application('Failed to fetch application state', { applicationId: id, error: err });
        return { answers: {}, sections: {} };
      }
    },
    enabled: !!id,
  });

  useEffect(() => {
    if (appQuery.data?.productKey) {
      getFormDefinition(appQuery.data.productKey).then(def => setFormDef(def));
    }
  }, [appQuery.data?.productKey]);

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
    const finalReason = cancelDialog.reason.trim();
    if (finalReason.length < 10) {
      showError('Cancellation reason must be at least 10 characters', 'validation');
      return;
    }

    setIsCancelling(true);
    try {
      await AgentApi.cancelApplication(id, { reason: finalReason });
      showSuccess('Application cancelled successfully', 'cancel');
      setCancelDialog({ open: false, reason: '' });
      queryClient.invalidateQueries({ queryKey: ['agentApplication', id] });
      queryClient.invalidateQueries({ queryKey: ['agentApplications'] });
      queryClient.invalidateQueries({ queryKey: ['workflowHistory', id] });
      queryClient.invalidateQueries({ queryKey: ['workflowActions', id] });
      navigate('/agent'); // Navigate to agent dashboard after cancel
    } catch (error: any) {
      showError(error?.message || 'Failed to cancel application', 'cancel');
      logger.application('Failed to cancel application', { id, error: String(error) });
    } finally {
      setIsCancelling(false);
    }
  }

  async function handleStartCorrections() {
    if (!id) return;
    setIsStartingCorrections(true);
    try {
      await ApplicationsApi.transitionWorkflow(id, { action: 'start_corrections' });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['agentApplication', id] }),
        queryClient.invalidateQueries({ queryKey: ['workflowHistory', id] }),
        queryClient.invalidateQueries({ queryKey: ['workflowActions', id] }),
        queryClient.invalidateQueries({ queryKey: ['agentPendingCorrections'] }),
      ]);
      navigate(`/agent/applications/${id}/edit`);
    } catch (error: any) {
      showError(error?.response?.data?.message || 'Failed to start corrections', 'start_corrections');
      logger.application('Failed to start corrections', { id, error: String(error) });
    } finally {
      setIsStartingCorrections(false);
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
      queryClient.invalidateQueries({ queryKey: ['workflowHistory', id] });
      queryClient.invalidateQueries({ queryKey: ['workflowActions', id] });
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

  const answers = answersQuery.data?.answers || {};
  const sections = answersQuery.data?.sections || {};

  const correctionCount = Number(app.correctionCount ?? 0);
  const correctionsLimit = Number(app.correctionsLimit ?? 0);
  const correctionsLimitReached = correctionsLimit > 0 && correctionCount >= correctionsLimit;
  const correctionsLastChance = correctionsLimit > 0 && correctionCount === correctionsLimit - 1;

  // Extract admin correction note from the most recent flag_for_correction workflow event
  const latestCorrectionEvent = [...workflowEvents]
    .reverse()
    .find(e => e.action === 'flag_for_correction' && e.to_state === 'PENDING_CORRECTION');
  const adminCorrectionNote: string | undefined = (() => {
    try {
      const snap = latestCorrectionEvent?.snapshot_json;
      const parsed = typeof snap === 'string' ? JSON.parse(snap) : snap;
      return parsed?.notes as string | undefined;
    } catch {
      return undefined;
    }
  })();

  return (
    <Box sx={{ maxWidth: 800, mx: 'auto', p: 2 }}>
      {/* Back Button + Refresh */}
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 3 }}>
        <Button
          variant="outlined"
          startIcon={<ArrowBack />}
          onClick={() => navigate('/agent')}
        >
          Back to Applications
        </Button>
        <RefreshButton
          tooltip="Refresh application data"
          size="medium"
          onRefresh={async () => {
            await Promise.all([
              queryClient.invalidateQueries({ queryKey: ['agentApplication', id] }),
              queryClient.invalidateQueries({ queryKey: ['agentApplicationAnswers', id] }),
              queryClient.invalidateQueries({ queryKey: ['agentApplicationOffer', id] }),
              queryClient.invalidateQueries({ queryKey: ['workflowHistory', id] }),
              queryClient.invalidateQueries({ queryKey: ['workflowActions', id] }),
            ]);
          }}
        />
      </Stack>

      {/* Correction Required Banner */}
      {app.status === 'PENDING_CORRECTION' && (
        <Alert
          severity={correctionsLimitReached ? 'error' : 'warning'}
          sx={{ mb: 3 }}
          icon={<WarningAmberIcon />}
        >
          <AlertTitle sx={{ fontWeight: 700 }}>
            {correctionsLimitReached ? 'Corrections Limit Reached' : 'Corrections Required'}
          </AlertTitle>

          {/* Admin correction note (admin-flagged path) */}
          {adminCorrectionNote && !correctionsLimitReached && (
            <Box
              sx={{
                mb: 2,
                p: 1.5,
                borderRadius: 1,
                bgcolor: 'warning.light',
                border: '1px solid',
                borderColor: 'warning.main',
              }}
            >
              <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.5 }}>
                Reason from back office:
              </Typography>
              <Typography variant="body2">{adminCorrectionNote}</Typography>
            </Box>
          )}

          <Typography variant="body2" paragraph sx={{ mb: 2 }}>
            {correctionsLimitReached
              ? `This application has been sent back for corrections ${correctionCount} time${correctionCount !== 1 ? 's' : ''} — the maximum allowed (${correctionsLimit}). Resubmissions are blocked. Please contact the back office to cancel or reset the application.`
              : adminCorrectionNote
                ? `Please review the correction reason above, update the application with your client, and generate a new quote before resubmitting.${correctionsLimit > 0 ? ` Corrections used: ${correctionCount} of ${correctionsLimit}.` : ''}`
                : correctionsLastChance
                  ? `This application requires corrections based on income verification. This is the last allowed correction cycle — corrections used ${correctionCount} of ${correctionsLimit}.`
                  : `This application requires corrections based on income verification${correctionsLimit > 0 ? ` (corrections used ${correctionCount} of ${correctionsLimit})` : ''}:`}
          </Typography>

          {/* Income verification flags (income-verification path — only show when no admin note) */}
          {!adminCorrectionNote && (() => {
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
            {correctionsLimitReached
              ? 'No further resubmissions are possible. The back office (admin) will need to cancel or override this application.'
              : 'Please review the application with your client and update the required information before resubmitting.'}
          </Typography>

          {/* Start Corrections button — transitions PENDING_CORRECTION → APPLICATION then opens edit */}
          <Button
            variant="contained"
            color={correctionsLimitReached ? 'inherit' : 'warning'}
            onClick={handleStartCorrections}
            disabled={correctionsLimitReached || isStartingCorrections}
            sx={{ mt: 1 }}
          >
            {isStartingCorrections
              ? 'Starting...'
              : correctionsLimitReached
                ? 'Edit Disabled'
                : 'Start Corrections'}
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
                <Typography>{appQuery.data?.productKey === 'overdraft' ? 'Approved Limit' : 'Approved Amount'}</Typography>
              </Box>
              
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2 }}>
                <Box>
                  <Typography variant="body2" sx={{ opacity: 0.9 }}>Interest Rate</Typography>
                  <Typography variant="h6" sx={{ fontWeight: 700 }}>
                    {offerQuery.data.interest_rate}%
                  </Typography>
                </Box>
                {offerQuery.data.loan_term_months != null && (
                <Box>
                  <Typography variant="body2" sx={{ opacity: 0.9 }}>Loan Term</Typography>
                  <Typography variant="h6" sx={{ fontWeight: 700 }}>
                    {offerQuery.data.loan_term_months} months
                  </Typography>
                </Box>
                )}
                {offerQuery.data.monthly_payment != null && (
                <Box>
                  <Typography variant="body2" sx={{ opacity: 0.9 }}>Monthly Payment</Typography>
                  <Typography variant="h6" sx={{ fontWeight: 700 }}>
                    N${offerQuery.data.monthly_payment?.toLocaleString()}
                  </Typography>
                </Box>
                )}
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
      {(appQuery.data?.status === 'ACCEPTED' || appQuery.data?.status === 'OFFER_REJECTED' || appQuery.data?.status === 'OFFER_EXPIRED') && (
        <Alert
          severity={appQuery.data.status === 'ACCEPTED' ? 'success' : appQuery.data.status === 'OFFER_EXPIRED' ? 'error' : 'info'}
          sx={{ mb: 3 }}
        >
          <AlertTitle sx={{ fontWeight: 700 }}>
            {appQuery.data.status === 'ACCEPTED' ? 'Offer Accepted' : appQuery.data.status === 'OFFER_EXPIRED' ? 'Offer Expired' : 'Offer Rejected'}
          </AlertTitle>
          <Typography>
            {appQuery.data.status === 'ACCEPTED'
              ? 'The offer was accepted on behalf of your client.'
              : appQuery.data.status === 'OFFER_EXPIRED'
              ? 'This offer has expired and the application is closed. Please advise the client to submit a new application if the loan is still required.'
              : 'The offer was rejected on behalf of your client.'}
          </Typography>
        </Alert>
      )}

      {/* Application Card */}
      <Card>
        <CardContent>
          {/* Header */}
          <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1.5, mb: 3 }}>
            <Box>
              <Typography variant="h5" gutterBottom>
                {app.productName}
              </Typography>
              <Typography variant="body2" color="text.secondary">
            Application #{app.id}
          </Typography>
        </Box>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ flexShrink: 0 }}>
            {correctionsLimit > 0 && correctionCount > 0 && (
              <Chip
                label={`Corrections ${correctionCount}/${correctionsLimit}`}
                color={correctionsLimitReached ? 'error' : (correctionsLastChance ? 'warning' : 'default')}
                variant={correctionsLimitReached ? 'filled' : 'outlined'}
                size="small"
              />
            )}
            <Chip
              label={getStatusLabel(app.status)}
              color={getStatusColor(app.status)}
              size="medium"
            />
          </Stack>
      </Box>

                <Divider sx={{ my: 2 }} />

          {/* Application Details */}
                <Stack spacing={2}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 0.5 }}>
              <Typography variant="body2" color="text.secondary" sx={{ flexShrink: 0 }}>Client Email</Typography>
              <Typography variant="body2" fontWeight={500} sx={{ wordBreak: 'break-all', textAlign: 'right' }}>{app.clientEmail || 'N/A'}</Typography>
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 0.5 }}>
              <Typography variant="body2" color="text.secondary" sx={{ flexShrink: 0 }}>Client Phone</Typography>
              <Typography variant="body2" fontWeight={500} sx={{ textAlign: 'right' }}>{app.clientPhone || 'N/A'}</Typography>
                  </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 0.5 }}>
              <Typography variant="body2" color="text.secondary" sx={{ flexShrink: 0 }}>Created</Typography>
              <Typography variant="body2" fontWeight={500} sx={{ textAlign: 'right' }}>
                      {formatDateTimeDMY(app.createdAt)}
                    </Typography>
                  </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 0.5 }}>
              <Typography variant="body2" color="text.secondary" sx={{ flexShrink: 0 }}>Last Updated</Typography>
              <Typography variant="body2" fontWeight={500} sx={{ textAlign: 'right' }}>
                {formatDateTimeDMY(app.updatedAt)}
              </Typography>
            </Box>
                  {app.submittedAt && (
              <Box sx={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 0.5 }}>
                <Typography variant="body2" color="text.secondary" sx={{ flexShrink: 0 }}>Submitted</Typography>
                <Typography variant="body2" fontWeight={500} sx={{ textAlign: 'right' }}>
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
                  disabled={app.status === 'PENDING_CORRECTION' && correctionsLimitReached}
                >
                  {app.status === 'PENDING_CORRECTION' && correctionsLimitReached
                    ? 'Edit Disabled (Limit Reached)'
                    : 'Continue Editing'}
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
                      <Typography variant="body2" color="text.secondary">{appQuery.data?.productKey === 'overdraft' ? 'Approved Limit' : 'Approved Amount'}</Typography>
                      <Typography variant="body2" fontWeight={700}>N$ {Number(offerQuery.data.approved_amount).toLocaleString('en-NA', { minimumFractionDigits: 2 })}</Typography>
                    </Box>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                      <Typography variant="body2" color="text.secondary">Interest Rate</Typography>
                      <Typography variant="body2" fontWeight={600}>{offerQuery.data.interest_rate}% per annum</Typography>
                    </Box>
                    {offerQuery.data.loan_term_months != null && (
                    <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                      <Typography variant="body2" color="text.secondary">Loan Term</Typography>
                      <Typography variant="body2" fontWeight={600}>{offerQuery.data.loan_term_months} months</Typography>
                    </Box>
                    )}
                    {offerQuery.data.monthly_payment != null && (
                    <>
                    <Divider />
                    <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                      <Typography variant="body2" color="text.secondary">Monthly Payment</Typography>
                      <Typography variant="body1" fontWeight={700} color="success.dark">N$ {Number(offerQuery.data.monthly_payment).toLocaleString('en-NA', { minimumFractionDigits: 2 })}</Typography>
                    </Box>
                    </>
                    )}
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

      {/* Application Answers */}
      <Box sx={{ mt: 3 }}>
        <Typography variant="h6" sx={{ fontWeight: 700, mb: 2 }}>
          Application Details
        </Typography>

        {answersQuery.isLoading ? (
          <Card variant="outlined">
            <CardContent>
              <Stack spacing={1}>
                {[1, 2, 3, 4, 5].map(i => (
                  <Skeleton key={i} variant="text" height={32} />
                ))}
              </Stack>
            </CardContent>
          </Card>
        ) : Object.keys(groupAnswersBySection(answers)).length === 0 && Object.keys(sections).length === 0 ? (
          <Card variant="outlined">
            <CardContent>
              <Typography color="text.secondary">No application answers recorded yet.</Typography>
            </CardContent>
          </Card>
        ) : (
          <>
            {/* Scalar answers grouped by section */}
            {Object.keys(groupAnswersBySection(answers)).length > 0 && (
              <Card variant="outlined" sx={{ mb: 2 }}>
                <CardContent>
                  {Object.entries(groupAnswersBySection(answers)).map(([section, fields]) => (
                    <Box key={section} sx={{ mb: 3, '&:last-child': { mb: 0 } }}>
                      <Typography
                        variant="subtitle1"
                        sx={{
                          fontWeight: 700,
                          mb: 1.5,
                          pb: 0.5,
                          borderBottom: '2px solid',
                          borderColor: 'primary.main',
                          color: 'primary.main',
                          textTransform: 'capitalize',
                        }}
                      >
                        {formatSectionName(section)}
                      </Typography>
                      <Table size="small">
                        <TableBody>
                          {Object.entries(fields as Record<string, any>).map(([fieldName, value]) => {
                            const fullKey = `${section}.${fieldName}`;
                            const field = findFieldInForm(formDef, fullKey);
                            if (isInternalAnswerField(fullKey, field)) return null;
                            const formattedValue = formatValueForDisplay(value, field);
                            return (
                              <TableRow key={fieldName}>
                                <TableCell sx={{ fontWeight: 500, width: '40%', pl: 2, textTransform: 'capitalize' }}>
                                  {field?.label || fieldName.replace(/_/g, ' ')}
                                </TableCell>
                                <TableCell sx={{ whiteSpace: 'pre-wrap' }}>{formattedValue || 'N/A'}</TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </Box>
                  ))}
                </CardContent>
              </Card>
            )}

            {/* Sections / repeaters */}
            {Object.keys(sections).length > 0 && (() => {
              const entries = Object.entries(sections);
              const grouped: Array<{ parentTitle?: string; items: Array<{ sectionKey: string; value: any; meta: ReturnType<typeof resolveSectionMeta> }> }> = [];
              const parentMap = new Map<string, Array<{ sectionKey: string; value: any; meta: ReturnType<typeof resolveSectionMeta> }>>();

              for (const [sectionKey, value] of entries) {
                const meta = resolveSectionMeta(formDef, sectionKey);
                const item = { sectionKey, value, meta };
                if (meta?.parentTitle) {
                  if (!parentMap.has(meta.parentTitle)) {
                    parentMap.set(meta.parentTitle, []);
                    grouped.push({ parentTitle: meta.parentTitle, items: parentMap.get(meta.parentTitle)! });
                  }
                  parentMap.get(meta.parentTitle)!.push(item);
                } else {
                  grouped.push({ items: [item] });
                }
              }

              return (
                <Card variant="outlined">
                  <CardContent>
                    <Typography variant="h6" sx={{ mb: 2 }}>Additional Information</Typography>
                    {grouped.map((group, gIdx) => (
                      <Box key={gIdx} sx={{ mb: 3, '&:last-child': { mb: 0 } }}>
                        {group.parentTitle && (
                          <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1.5, pb: 0.5, borderBottom: '2px solid', borderColor: 'primary.main', color: 'primary.main' }}>
                            {group.parentTitle}
                          </Typography>
                        )}
                        {group.items.map(({ sectionKey, value, meta }) => {
                          const sectionTitle = meta?.title || formatSectionName(sectionKey);
                          const itemLabel = meta?.itemLabel;
                          const fieldDefs = meta?.fields || [];

                          let sectionData: any[] = [];
                          try {
                            if (Array.isArray(value)) {
                              sectionData = value;
                            } else if (typeof value === 'string') {
                              const parsed = JSON.parse(value);
                              sectionData = Array.isArray(parsed) ? parsed : [parsed];
                            } else {
                              sectionData = [value];
                            }
                          } catch {
                            sectionData = [];
                          }

                          return (
                            <Box key={sectionKey} sx={{ mb: 2, ml: group.parentTitle ? 2 : 0 }}>
                              <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1, textTransform: 'capitalize' }}>
                                {sectionTitle}
                              </Typography>
                              {sectionData.length === 0 ? (
                                <Typography variant="body2" color="text.secondary">No data</Typography>
                              ) : (
                                <Stack spacing={1.5}>
                                  {sectionData.map((item: any, itemIndex: number) => (
                                    <Card key={itemIndex} variant="outlined" sx={{ backgroundColor: 'grey.50' }}>
                                      <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
                                        <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1, color: 'primary.main' }}>
                                          {itemLabel ? `${itemLabel} ${itemIndex + 1}` : `Item ${itemIndex + 1}`}
                                        </Typography>
                                        <Table size="small">
                                          <TableBody>
                                            {Object.entries(item).map(([key, val]) => {
                                              const fieldDef = fieldDefs.find((f: any) => f.key === key);
                                              const label = fieldDef?.label || key.replace(/_/g, ' ');
                                              const isNestedObjectArray =
                                                Array.isArray(val) && val.length > 0 && typeof (val as any[])[0] === 'object' && (val as any[])[0] !== null;

                                              if (isNestedObjectArray) {
                                                return (
                                                  <TableRow key={key}>
                                                    <TableCell colSpan={2} sx={{ pl: 2, pt: 1.5, pb: 0.5, verticalAlign: 'top' }}>
                                                      <Typography variant="caption" sx={{ fontWeight: 600, textTransform: 'capitalize', color: 'text.secondary', display: 'block', mb: 1 }}>
                                                        {label}
                                                      </Typography>
                                                      <Stack spacing={1} sx={{ mb: 1 }}>
                                                        {(val as any[]).map((nestedItem: any, nestedIdx: number) => (
                                                          <Card key={nestedIdx} variant="outlined" sx={{ backgroundColor: 'background.paper' }}>
                                                            <CardContent sx={{ py: 1, px: 1.5, '&:last-child': { pb: 1 } }}>
                                                              <Typography variant="caption" sx={{ fontWeight: 700, color: 'primary.main', display: 'block', mb: 0.5, textTransform: 'capitalize' }}>
                                                                {label} {nestedIdx + 1}
                                                              </Typography>
                                                              <Table size="small">
                                                                <TableBody>
                                                                  {Object.entries(nestedItem).map(([nKey, nVal]) => {
                                                                    const nLabel = nKey.replace(/_/g, ' ');
                                                                    const nFormatted =
                                                                      typeof nVal === 'number' && (nKey.includes('amount') || nKey.includes('value'))
                                                                        ? `N$ ${(nVal as number).toLocaleString('en-NA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                                                                        : String(nVal ?? 'N/A');
                                                                    return (
                                                                      <TableRow key={nKey}>
                                                                        <TableCell sx={{ fontWeight: 500, width: '40%', textTransform: 'capitalize', borderBottom: 'none', py: 0.25, pl: 0 }}>
                                                                          {nLabel}
                                                                        </TableCell>
                                                                        <TableCell sx={{ borderBottom: 'none', py: 0.25 }}>{nFormatted}</TableCell>
                                                                      </TableRow>
                                                                    );
                                                                  })}
                                                                </TableBody>
                                                              </Table>
                                                            </CardContent>
                                                          </Card>
                                                        ))}
                                                      </Stack>
                                                    </TableCell>
                                                  </TableRow>
                                                );
                                              }

                                              const formatted = fieldDef
                                                ? formatValueForDisplay(val, fieldDef)
                                                : typeof val === 'number' && (key.includes('amount') || key.includes('value') || key.includes('installment') || key.includes('outstanding') || key.includes('payment') || key.includes('balance'))
                                                  ? `N$ ${val.toLocaleString('en-NA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                                                  : String(val ?? 'N/A');

                                              return (
                                                <TableRow key={key}>
                                                  <TableCell sx={{ fontWeight: 600, width: '40%', pl: 2, textTransform: 'capitalize' }}>{label}</TableCell>
                                                  <TableCell>{formatted}</TableCell>
                                                </TableRow>
                                              );
                                            })}
                                          </TableBody>
                                        </Table>
                                      </CardContent>
                                    </Card>
                                  ))}
                                </Stack>
                              )}
                            </Box>
                          );
                        })}
                      </Box>
                    ))}
                  </CardContent>
                </Card>
              );
            })()}
          </>
        )}
      </Box>

      {/* Cancel Dialog */}
      <Dialog
        open={cancelDialog.open}
        onClose={() =>
          !isCancelling &&
          setCancelDialog({ open: false, reason: '' })
        }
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
            onChange={(e) =>
              setCancelDialog((prev) => ({ ...prev, reason: e.target.value }))
            }
            multiline
            rows={3}
            disabled={isCancelling}
            helperText="Minimum 10 characters required"
          />
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => setCancelDialog({ open: false, reason: '' })}
            disabled={isCancelling}
          >
            Keep Application
          </Button>
          <Button
            onClick={handleCancelApplication}
            color="error"
            variant="contained"
            disabled={isCancelling || cancelDialog.reason.trim().length < 10}
            startIcon={isCancelling ? <CircularProgress size={20} /> : <CancelIcon />}
          >
            {isCancelling ? 'Cancelling...' : 'Yes, Cancel Application'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
