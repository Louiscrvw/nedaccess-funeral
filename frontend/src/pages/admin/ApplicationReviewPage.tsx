import { useState, useEffect, type ReactNode } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '../../app/auth';
import {
  Box,
  Typography,
  Paper,
  Tabs,
  Tab,
  Button,
  Chip,
  Stack,
  Divider,
  TextField,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Card,
  CardContent,
  Alert,
  CircularProgress,
  Table,
  TableBody,
  TableRow,
  TableCell,
  IconButton,
  Tooltip
} from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import CancelIcon from '@mui/icons-material/Cancel';
import DownloadIcon from '@mui/icons-material/Download';
import VisibilityIcon from '@mui/icons-material/Visibility';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import LocalOfferIcon from '@mui/icons-material/LocalOffer';
import AdminLayout from '../../components/AdminLayout';
import { AdminApi, FormsApi, AdminIncomeVerificationApi, AdminInvoiceVerificationApi } from '../../lib/api';
import type { ApplicationOcrSummary, WorkflowActionsResponse } from '../../lib/api';
import type { FormJson } from '../../types/form';
import { formatDateDMY, formatDateTimeDMY } from '../../lib/date';
import logger from '../../lib/logger';
import { OcrResultsPanel } from '../../components/OcrResultsPanel';
import { canViewOcr } from '../../lib/permissions';
import { useNotificationHelpers } from '../../contexts/NotificationContext';
import { formatValueForDisplay, findFieldInForm, isInternalAnswerField, resolveSectionMeta } from '../../lib/displayFormatters';
import { useFeatureFlag } from '../../hooks/useFeatureFlags';
import { useWorkflowHistory } from '../../hooks/useWorkflowHistory';
import { RefreshButton } from '../../components/RefreshButton';

interface TabPanelProps {
  children?: ReactNode;
  index: number;
  value: number;
}

function TabPanel(props: TabPanelProps) {
  const { children, value, index, ...other } = props;
  return (
    <div role="tabpanel" hidden={value !== index} {...other}>
      {value === index && <Box sx={{ py: 3 }}>{children}</Box>}
    </div>
  );
}

/**
 * Group application answers by their prefix (section)
 * Input: { "employment.job title": "Developer", "employment.company": "ABC" }
 * Output: { "employment": { "job title": "Developer", "company": "ABC" } }
 */
function groupAnswersBySection(answersMap: Record<string, any>): Record<string, Record<string, any>> {
  const grouped: Record<string, Record<string, any>> = {};
  
  Object.entries(answersMap).forEach(([key, value]) => {
    const dotIndex = key.indexOf('.');
    
    if (dotIndex > 0) {
      // Has a prefix (section)
      const section = key.substring(0, dotIndex);
      const fieldName = key.substring(dotIndex + 1);
      
      if (!grouped[section]) {
        grouped[section] = {};
      }
      grouped[section][fieldName] = value;
    } else {
      // No prefix - put in "General" section
      if (!grouped['general']) {
        grouped['general'] = {};
      }
      grouped['general'][key] = value;
    }
  });
  
  return grouped;
}

/**
 * Format section name for display
 * Input: "loan details" or "employment"
 * Output: "Loan Details" or "Employment"
 */
function formatSectionName(section: string): string {
  return section
    .split(/[._-]/)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/**
 * Format document key for display
 * Maps technical doc_key values to user-friendly labels
 */
function formatDocKeyLabel(docKey: string): string {
  const labels: Record<string, string> = {
    'id_document_front': 'ID Document (Front)',
    'id_document_back': 'ID Document (Back)',
    'selfie': 'Selfie Photo',
    'liveness_video': 'Liveness Video',
    'proof_of_residence': 'Proof of Residence',
    'passport': 'Passport',
    'drivers_license_front': 'Driver\'s License (Front)',
    'drivers_license_back': 'Driver\'s License (Back)',
  };
  return labels[docKey] || docKey?.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase()) || 'Unknown';
}

export function ApplicationReviewPage() {
  const ocrEnabled = useFeatureFlag('ocr_enabled', true);
  const { applicationId } = useParams<{ applicationId: string }>();
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const { showError, showWarning, showInfo, showSuccess } = useNotificationHelpers();
  const [currentTab, setCurrentTab] = useState(0);
  const [approveDialogOpen, setApproveDialogOpen] = useState(false);
  const [declineDialogOpen, setDeclineDialogOpen] = useState(false);
  const defaultExpiryDate = () => {
    const d = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    return d.toISOString().slice(0, 10); // YYYY-MM-DD
  };

  const [approvalData, setApprovalData] = useState({
    approved_amount: '',
    interest_rate: '',
    loan_term_months: '',
    monthly_payment: '',
    notes: '',
    offer_expires_at: defaultExpiryDate(),
  });
  const [, setApproveNotes] = useState('');
  const [declineReason, setDeclineReason] = useState('');
  const [declineNotes, setDeclineNotes] = useState('');
  const [transitionDialogOpen, setTransitionDialogOpen] = useState(false);
  const [selectedTransition, setSelectedTransition] = useState<{ action?: string; to: string; label?: string } | null>(null);
  const [transitionNotes, setTransitionNotes] = useState('');

  // Check OCR permissions
  const canAccessOcr = canViewOcr(user);

  // Fetch application details — staleTime: 0 ensures data is always fresh on mount,
  // bypassing the global 5-minute staleTime so CDE-written answers are always visible.
  const { data, isLoading, error } = useQuery({
    queryKey: ['adminApplicationDetails', applicationId],
    queryFn: async () => {
      const response = await AdminApi.getApplicationFull(applicationId!);
      return response.data;
    },
    enabled: !!applicationId,
    staleTime: 0,
  });

  const isOverdraft = data?.application?.product_key === 'overdraft';

  // Auto-calculate monthly payment when loan terms change (term products only)
  useEffect(() => {
    if (isOverdraft) {
      setApprovalData(prev => (prev.monthly_payment === '' ? prev : { ...prev, monthly_payment: '' }));
      return;
    }
    const amount = parseFloat(approvalData.approved_amount);
    const rate = parseFloat(approvalData.interest_rate);
    const months = parseInt(approvalData.loan_term_months);

    if (!isNaN(amount) && !isNaN(rate) && !isNaN(months) && amount > 0 && months > 0) {
      const monthlyRate = rate / 12 / 100;
      if (rate === 0) {
        setApprovalData(prev => ({ ...prev, monthly_payment: (amount / months).toFixed(2) }));
      } else {
        const numerator = monthlyRate * Math.pow(1 + monthlyRate, months);
        const denominator = Math.pow(1 + monthlyRate, months) - 1;
        const payment = amount * (numerator / denominator);
        setApprovalData(prev => ({ ...prev, monthly_payment: payment.toFixed(2) }));
      }
    } else {
      setApprovalData(prev => ({ ...prev, monthly_payment: '' }));
    }
  }, [approvalData.approved_amount, approvalData.interest_rate, approvalData.loan_term_months, isOverdraft]);

  // Fetch form schema for formatting
  const { data: formSchema } = useQuery<FormJson>({
    queryKey: ['formSchema', data?.application?.product_key],
    queryFn: async () => {
      const response = await FormsApi.byProductKey(data?.application?.product_key ?? '');
      return response.data as FormJson;
    },
    enabled: !!data?.application?.product_key,
  });

  // Fetch OCR data
  const { data: ocrData, isLoading: ocrLoading, refetch: refetchOcr } = useQuery<ApplicationOcrSummary>({
    queryKey: ['applicationOcr', applicationId],
    queryFn: async () => {
      const response = await AdminApi.getApplicationOcr(applicationId!);
      return response.data;
    },
    enabled: !!applicationId && canAccessOcr,
  });

  // Fetch workflow actions - what transitions are available for this application
  const { data: workflowActions } = useQuery<WorkflowActionsResponse>({
    queryKey: ['workflowActions', applicationId],
    queryFn: async () => {
      const response = await AdminApi.getWorkflowActions(applicationId!);
      return response.data;
    },
    enabled: !!applicationId,
  });

  // Fetch workflow event history (rendered on the History tab).
  // Backed by useQuery, so mutations invalidate it via queryKey ['workflowHistory', applicationId].
  const {
    events: workflowEvents,
    loading: workflowHistoryLoading,
  } = useWorkflowHistory(applicationId!);

  // Fetch income verification for this application
  const { data: incomeVerificationData, isLoading: incomeVerLoading } = useQuery({
    queryKey: ['applicationIncomeVerification', applicationId],
    queryFn: async () => {
      try {
        const response = await AdminIncomeVerificationApi.getByApplicationId(Number(applicationId!));
        return response.data;
      } catch (err: any) {
        if (err.response?.status === 404) {
          return null; // No verification exists yet
        }
        throw err;
      }
    },
    enabled: !!applicationId,
    retry: false, // Don't retry on 404
  });

  // Fetch invoice verification for this application (VAF only)
  const { data: invoiceVerificationData, isLoading: invoiceVerLoading } = useQuery({
    queryKey: ['applicationInvoiceVerification', applicationId],
    queryFn: async () => {
      try {
        const response = await AdminInvoiceVerificationApi.getByApplicationId(Number(applicationId!));
        return response.data;
      } catch (err: any) {
        if (err.response?.status === 404) {
          return null;
        }
        throw err;
      }
    },
    enabled: !!applicationId,
    retry: false,
  });

  // Generic transition mutation - handles all workflow actions
  const transitionMutation = useMutation({
    mutationFn: async ({ action, notes }: { action: string; notes?: string }) => {
      const response = await AdminApi.transitionApplication(applicationId!, { action, notes });
      return response.data;
    },
    onSuccess: (result) => {
      logger.info('ADMIN', 'Application transitioned', { applicationId, from: result.from, to: result.to });
      queryClient.invalidateQueries({ queryKey: ['adminApplicationDetails', applicationId] });
      queryClient.invalidateQueries({ queryKey: ['workflowActions', applicationId] });
      queryClient.invalidateQueries({ queryKey: ['workflowHistory', applicationId] });
      queryClient.invalidateQueries({ queryKey: ['adminApplications'] });
      queryClient.invalidateQueries({ queryKey: ['adminSubmitted'] });
      setTransitionDialogOpen(false);
      setSelectedTransition(null);
      setTransitionNotes('');
      setApproveDialogOpen(false);
      setDeclineDialogOpen(false);
      setApproveNotes('');
      setDeclineReason('');
      setDeclineNotes('');
    },
    onError: (rawError: unknown) => {
      const error = rawError as { response?: { data?: { message?: string; error?: string } }; message?: string };
      logger.error('ADMIN', 'Failed to transition application', { applicationId, error });
      showError('Action Failed', error?.response?.data?.message || error.message || 'Action failed');
    },
  });

  // Approve mutation with loan terms
  const approveMutation = useMutation({
    mutationFn: async (data: {
      interest_rate: number;
      monthly_payment?: number;
      approved_amount: number;
      loan_term_months?: number;
      notes?: string;
      expires_at?: string;
    }) => {
      await AdminApi.approveApplication(applicationId!, data);
    },
    onSuccess: () => {
      logger.info('ADMIN', 'Application approved with loan terms', { applicationId });
      queryClient.invalidateQueries({ queryKey: ['adminApplicationDetails', applicationId] });
      queryClient.invalidateQueries({ queryKey: ['adminApplications'] });
      queryClient.invalidateQueries({ queryKey: ['adminSubmitted'] });
      queryClient.invalidateQueries({ queryKey: ['workflowActions', applicationId] });
      queryClient.invalidateQueries({ queryKey: ['workflowHistory', applicationId] });
      setApproveDialogOpen(false);
      setApprovalData({
        approved_amount: '',
        interest_rate: '',
        loan_term_months: '',
        monthly_payment: '',
        notes: '',
        offer_expires_at: defaultExpiryDate(),
      });
    },
    onError: (rawError: unknown) => {
      const error = rawError as { response?: { data?: { message?: string; error?: string } }; message?: string };
      logger.error('ADMIN', 'Failed to approve application', { applicationId, error });
      showError('Approval Failed', error?.response?.data?.message || error.message || 'Approval failed');
    },
  });

  // Create offer mutation — used when app is already APPROVED (no offer data yet)
  const createOfferMutation = useMutation({
    mutationFn: async (data: { interest_rate: number; approved_amount: number; loan_term_months?: number; expires_at: string }) => {
      await AdminApi.createOffer(applicationId!, {
        approved_amount: data.approved_amount,
        interest_rate: data.interest_rate,
        loan_term_months: data.loan_term_months,
        expires_at: data.expires_at,
      });
    },
    onSuccess: () => {
      logger.info('ADMIN', 'Offer created for approved application', { applicationId });
      queryClient.invalidateQueries({ queryKey: ['adminApplicationDetails', applicationId] });
      queryClient.invalidateQueries({ queryKey: ['adminApplications'] });
      queryClient.invalidateQueries({ queryKey: ['workflowActions', applicationId] });
      setApproveDialogOpen(false);
      setApprovalData({ approved_amount: '', interest_rate: '', loan_term_months: '', monthly_payment: '', notes: '', offer_expires_at: defaultExpiryDate() });
      showSuccess('Offer Created', 'Loan offer sent to agent/client');
    },
    onError: (rawError: unknown) => {
      const error = rawError as { response?: { data?: { message?: string; error?: string } }; message?: string };
      logger.error('ADMIN', 'Failed to create offer', { applicationId, error });
      showError('Create Offer Failed', error?.response?.data?.message || error.message || 'Create offer failed');
    },
  });

  // Decline mutation (kept for future use)
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const declineMutation = useMutation({
    mutationFn: async ({ reason, notes }: { reason: string; notes: string }) => {
      await AdminApi.rejectApplication(applicationId!, { reason, notes });
    },
    onSuccess: () => {
      logger.info('ADMIN', 'Application declined', { applicationId });
      queryClient.invalidateQueries({ queryKey: ['adminApplicationDetails', applicationId] });
      queryClient.invalidateQueries({ queryKey: ['adminApplications'] });
      queryClient.invalidateQueries({ queryKey: ['adminSubmitted'] });
      queryClient.invalidateQueries({ queryKey: ['workflowActions', applicationId] });
      queryClient.invalidateQueries({ queryKey: ['workflowHistory', applicationId] });
      setDeclineDialogOpen(false);
      setDeclineReason('');
      setDeclineNotes('');
    },
    onError: (rawError: unknown) => {
      const error = rawError as { response?: { data?: { message?: string; error?: string } }; message?: string };
      logger.error('ADMIN', 'Failed to decline application', { applicationId, error });
      showError('Decline Failed', error?.response?.data?.message || error.message || 'Decline failed');
    },
  });

  // OCR retry mutation (per-document)
  const retryOcrMutation = useMutation({
    mutationFn: async ({ documentId }: { documentId: number }) => {
      await AdminApi.retryDocumentOcr(applicationId!, documentId);
    },
    onSuccess: () => {
      logger.info('ADMIN', 'OCR retry queued', { applicationId });
      refetchOcr();
    },
    onError: (rawError: unknown) => {
      const error = rawError as { response?: { data?: { message?: string; error?: string } }; message?: string };
      logger.error('ADMIN', 'Failed to retry OCR', { applicationId, error });
      showError('OCR Retry Failed', error?.response?.data?.message || error.message || 'Operation failed');
    },
  });

  // OCR retry mutation (all documents)
  const retryAllOcrMutation = useMutation({
    mutationFn: async () => {
      const response = await AdminApi.retryOcr(applicationId!, { clearExisting: true });
      return response.data;
    },
    onSuccess: (result) => {
      logger.info('ADMIN', 'OCR retry for all documents queued', { applicationId, stats: result.stats });
      showInfo('OCR Retry Queued', `Processing queued for ${result.stats.documentsQueued} document(s). Cleared ${result.stats.ocrRecordsCleared} old record(s).`);
      refetchOcr();
      queryClient.invalidateQueries({ queryKey: ['applicationIncomeVerification', applicationId] });
    },
    onError: (rawError: unknown) => {
      const error = rawError as { response?: { data?: { message?: string; error?: string } }; message?: string };
      logger.error('ADMIN', 'Failed to retry all OCR', { applicationId, error });
      showError('OCR Retry Failed', error?.response?.data?.message || error.message || 'Operation failed');
    },
  });

  const handleApprove = () => {
    const amount = parseFloat(approvalData.approved_amount);
    const rate = parseFloat(approvalData.interest_rate);
    const term = parseInt(approvalData.loan_term_months);

    if (!amount || rate === undefined || isNaN(rate) || (!isOverdraft && !term)) {
      showWarning(
        isOverdraft ? 'Missing Offer Terms' : 'Missing Loan Terms',
        isOverdraft
          ? 'Please provide approved limit and interest rate'
          : 'Please provide approved amount, interest rate, and loan term'
      );
      return;
    }

    if (!approvalData.offer_expires_at) {
      showWarning('Missing Expiry Date', 'Please provide an offer expiry date');
      return;
    }
    const expiryDate = new Date(approvalData.offer_expires_at);
    if (isNaN(expiryDate.getTime()) || expiryDate <= new Date()) {
      showWarning('Invalid Expiry Date', 'Offer expiry date must be a future date');
      return;
    }
    // Convert local date (YYYY-MM-DD) to end-of-day UTC ISO string
    const expiresAt = new Date(`${approvalData.offer_expires_at}T23:59:59`).toISOString();

    // When app is APPROVED or UNDER_REVIEW, call createOffer to save offer + move directly to OFFERED
    if (data?.application?.status === 'APPROVED' || data?.application?.status === 'UNDER_REVIEW') {
      createOfferMutation.mutate({
        approved_amount: amount,
        interest_rate: rate,
        expires_at: expiresAt,
        ...(isOverdraft ? {} : { loan_term_months: term }),
      });
      return;
    }

    if (isOverdraft) {
      approveMutation.mutate({
        interest_rate: rate,
        approved_amount: amount,
        notes: approvalData.notes || undefined,
        expires_at: expiresAt,
      });
      return;
    }

    // monthly_payment is auto-calculated; recalculate here as a fallback in case state hasn't updated
    let monthly = parseFloat(approvalData.monthly_payment);
    if (!monthly || monthly <= 0) {
      const monthlyRate = rate / 12 / 100;
      monthly = monthlyRate === 0
        ? amount / term
        : amount * (monthlyRate * Math.pow(1 + monthlyRate, term)) / (Math.pow(1 + monthlyRate, term) - 1);
    }

    approveMutation.mutate({
      interest_rate: rate,
      monthly_payment: monthly,
      approved_amount: amount,
      loan_term_months: term,
      notes: approvalData.notes || undefined,
      expires_at: expiresAt,
    });
  };

  const handleDecline = () => {
    if (!declineReason.trim()) {
      showWarning('Missing Reason', 'Please provide a reason for declining');
      return;
    }
    const transitions = workflowActions?.availableTransitions || [];
    const declineTransition = transitions.find((t: any) => t.action === 'decline' || t.action === 'credit_decline' || t.to === 'CREDIT_DECLINED');
    const declineAction = declineTransition?.action || 'decline';
    transitionMutation.mutate({ 
      action: declineAction,
      notes: `${declineReason}${declineNotes ? ` - ${declineNotes}` : ''}` 
    });
  };

  const handleTransition = () => {
    if (!selectedTransition) return;
    const action = selectedTransition.action || selectedTransition.to.toLowerCase();
    transitionMutation.mutate({ action, notes: transitionNotes || undefined });
  };

  const handleDownloadKycDocument = async (documentId: number) => {
    try {
      const response = await AdminApi.issueKycDocumentDownload({ kycDocumentId: documentId });
      const downloadUrl = response.data.url;
      
      // Open download in new tab
      window.open(downloadUrl, '_blank');
      
      showInfo('Download Ready', 'Document download initiated');
    } catch (error: any) {
      logger.error('ADMIN', 'Failed to download KYC document', { documentId, error });
      showError('Download Failed', error?.response?.data?.message || 'Failed to generate download link');
    }
  };

  if (isLoading) {
    return (
      <AdminLayout>
        <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '400px' }}>
          <CircularProgress />
        </Box>
      </AdminLayout>
    );
  }

  if (error || !data) {
    return (
      <AdminLayout>
        <Alert severity="error">Failed to load application details. Please try again.</Alert>
      </AdminLayout>
    );
  }

  const application = data.application;
  const answers = data.answers || [];
  const sections = data.sections || [];
  const documents = data.documents || [];
  const kyc = data.kyc || {};
  const kycDocuments = data.kycDocuments || [];
  const status = application?.status || 'UNKNOWN';
  
  // Use workflow actions to determine available transitions
  const availableTransitions = workflowActions?.availableTransitions || [];
  const hasWorkflow = workflowActions && !workflowActions.noWorkflow;
  const isTerminal = workflowActions?.isTerminal || false;
  
  // Check if approve/decline are available (for backwards compatibility with existing UI)
  const canApprove = availableTransitions.some(t => t.action === 'approve' || t.to === 'APPROVED');
  const canDecline = availableTransitions.some(t => t.action === 'decline' || t.action === 'credit_decline' || t.to === 'CREDIT_DECLINED');
  const canComplete = availableTransitions.some(t => t.action === 'complete' || t.to === 'COMPLETED' || t.to === 'ONBOARDED');
  
  // Fallback: if no workflow, show approve/decline for SUBMITTED/UNDER_REVIEW
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const canApproveDecline = hasWorkflow 
    ? (canApprove || canDecline)
    : (status === 'SUBMITTED' || status === 'UNDER_REVIEW');

  // Parse answers into key-value pairs (application_answers table — individual fields)
  const answersMap = answers.reduce((acc: any, answer: any) => {
    try {
      acc[answer.field_key] = JSON.parse(answer.field_value);
    } catch {
      acc[answer.field_key] = answer.field_value;
    }
    return acc;
  }, {});


  return (
    <AdminLayout>
      <Box sx={{ maxWidth: 1200, mx: 'auto' }}>
        {/* Header */}
        <Paper sx={{ p: 3, mb: 3 }}>
          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
            <Box>
              <Typography variant="h5" sx={{ fontWeight: 600 }}>
                Application #{applicationId}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {application?.product_name || 'Product'}
              </Typography>
            </Box>
            <Stack direction="row" spacing={1} alignItems="center">
              <RefreshButton
                tooltip="Refresh application data"
                size="medium"
                onRefresh={async () => {
                  await Promise.all([
                    queryClient.invalidateQueries({ queryKey: ['adminApplicationDetails', applicationId] }),
                    queryClient.invalidateQueries({ queryKey: ['workflowActions', applicationId] }),
                    queryClient.invalidateQueries({ queryKey: ['workflowHistory', applicationId] }),
                    queryClient.invalidateQueries({ queryKey: ['applicationOcr', applicationId] }),
                    queryClient.invalidateQueries({ queryKey: ['applicationIncomeVerification', applicationId] }),
                    queryClient.invalidateQueries({ queryKey: ['applicationInvoiceVerification', applicationId] }),
                  ]);
                }}
              />
              <Button
                onClick={() => {
                  console.log('Current user:', user);
                  console.log('User roles:', user?.roles);
                  console.log('Is admin?', user?.roles?.includes('admin'));
                  showInfo('Debug Info', `User: ${user?.email}\nRoles: ${user?.roles?.join(', ') || 'none'}\nIs Admin: ${user?.roles?.includes('admin')}`);
                }}
                variant="outlined"
                size="small"
              >
                Check Roles
              </Button>
            </Stack>
          </Stack>

          <Divider sx={{ my: 2 }} />

          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: '1fr 1fr 1fr 1fr' }, gap: 2 }}>
            <Box>
              <Typography variant="caption" color="text.secondary">Client Email</Typography>
              <Typography variant="body2" sx={{ fontWeight: 500 }}>
                {application?.user_email || 'N/A'}
              </Typography>
            </Box>
            <Box>
              <Typography variant="caption" color="text.secondary">Client Phone</Typography>
              <Typography variant="body2" sx={{ fontWeight: 500 }}>
                {application?.user_cell_phone || 'N/A'}
              </Typography>
            </Box>
            <Box>
              <Typography variant="caption" color="text.secondary">Agent</Typography>
              <Typography variant="body2" sx={{ fontWeight: 500 }}>
                {application?.agent_email || 'Self-service'}
              </Typography>
            </Box>
            <Box>
              <Typography variant="caption" color="text.secondary">Submitted</Typography>
              <Typography variant="body2" sx={{ fontWeight: 500 }}>
                {application?.submitted_at 
                  ? formatDateTimeDMY(application.submitted_at)
                  : (application?.status && !['DRAFT', 'IN_PROGRESS'].includes(application.status))
                    ? 'Yes (date unknown)'
                    : 'Not submitted'}
              </Typography>
            </Box>
          </Box>

          {/* Workflow-aware action buttons */}
          {availableTransitions.length > 0 && !isTerminal && (
            <>
              <Divider sx={{ my: 2 }} />
              <Stack direction="row" spacing={2} flexWrap="wrap" useFlexGap>
                {/* Show specific buttons for known actions */}
                {canApprove && (
                  <Button
                    variant="contained"
                    color="success"
                    startIcon={<CheckCircleIcon />}
                    onClick={() => {
                      setApprovalData({
                        approved_amount:  String(answersMap['admin_decision.approved_amount'] ?? ''),
                        interest_rate:    String(answersMap['admin_decision.interest_rate'] ?? answersMap['admin_decision.approved_interest_rate'] ?? ''),
                        loan_term_months: String(answersMap['admin_decision.loan_term_months'] ?? answersMap['admin_decision.approved_term_months'] ?? ''),
                        monthly_payment:  String(answersMap['admin_decision.monthly_payment'] ?? answersMap['admin_decision.approved_monthly_instalment'] ?? ''),
                        notes:            String(answersMap['admin_decision.admin_notes'] ?? ''),
                        offer_expires_at: defaultExpiryDate(),
                      });
                      setApproveDialogOpen(true);
                    }}
                    disabled={transitionMutation.isPending}
                  >
                    Approve Application
                  </Button>
                )}
                {canDecline && (
                  <Button
                    variant="contained"
                    color="error"
                    startIcon={<CancelIcon />}
                    onClick={() => setDeclineDialogOpen(true)}
                    disabled={transitionMutation.isPending}
                  >
                    Decline Application
                  </Button>
                )}
                {/* Create Offer button for APPROVED or UNDER_REVIEW apps with a make_offer transition */}
                {(status === 'APPROVED' && !canApprove) || (status === 'UNDER_REVIEW' && availableTransitions.some((t: any) => t.action === 'make_offer')) ? (
                  <Button
                    variant="contained"
                    color="success"
                    startIcon={<LocalOfferIcon />}
                    onClick={() => {
                      setApprovalData({
                        approved_amount:  String(answersMap['admin_decision.approved_amount'] ?? ''),
                        interest_rate:    String(answersMap['admin_decision.interest_rate'] ?? answersMap['admin_decision.approved_interest_rate'] ?? ''),
                        loan_term_months: String(answersMap['admin_decision.loan_term_months'] ?? answersMap['admin_decision.approved_term_months'] ?? ''),
                        monthly_payment:  String(answersMap['admin_decision.monthly_payment'] ?? answersMap['admin_decision.approved_monthly_instalment'] ?? ''),
                        notes:            String(answersMap['admin_decision.admin_notes'] ?? ''),
                        offer_expires_at: defaultExpiryDate(),
                      });
                      setApproveDialogOpen(true);
                    }}
                    disabled={createOfferMutation.isPending || transitionMutation.isPending}
                  >
                    Create Offer
                  </Button>
                ) : null}
                {/* Reconsider button for CREDIT_DECLINED or REFERRED applications */}
                {(status === 'CREDIT_DECLINED' || status === 'REFERRED') && (
                  <Button
                    variant="outlined"
                    color="primary"
                    onClick={() => {
                      const reconsiderTransition = availableTransitions.find(
                        t => t.action === 'reconsider_decision' || t.to === 'PENDING_CREDIT_APPROVAL'
                      );
                      if (reconsiderTransition) {
                        setSelectedTransition(reconsiderTransition);
                        setTransitionDialogOpen(true);
                      }
                    }}
                    disabled={transitionMutation.isPending}
                  >
                    Reconsider Decision
                  </Button>
                )}
                {canComplete && !canApprove && !canDecline && (
                  <Button
                    variant="contained"
                    color="primary"
                    startIcon={<CheckCircleIcon />}
                    onClick={() => {
                      const completeTransition = availableTransitions.find(t => 
                        t.action === 'complete' || t.to === 'COMPLETED' || t.to === 'ONBOARDED'
                      );
                      if (completeTransition) {
                        setSelectedTransition(completeTransition);
                        setTransitionDialogOpen(true);
                      }
                    }}
                    disabled={transitionMutation.isPending}
                  >
                    Complete Application
                  </Button>
                )}
                {/* Show other transitions that aren't approve/decline/complete */}
                {availableTransitions
                  .filter(t => 
                    !['approve', 'decline', 'credit_decline', 'complete'].includes(t.action || '') &&
                    !['APPROVED', 'CREDIT_DECLINED', 'COMPLETED', 'ONBOARDED'].includes(t.to)
                  )
                  .map((transition, idx) => (
                    <Button
                      key={idx}
                      variant="outlined"
                      startIcon={<PlayArrowIcon />}
                      onClick={() => {
                        setSelectedTransition(transition);
                        setTransitionDialogOpen(true);
                      }}
                      disabled={transitionMutation.isPending}
                    >
                      {transition.label || transition.action || `Move to ${transition.to}`}
                    </Button>
                  ))
                }
              </Stack>
            </>
          )}
          
          {/* Show terminal state indicator */}
          {isTerminal && (
            <>
              <Divider sx={{ my: 2 }} />
              <Alert severity="info">
                This application is in a terminal state ({status}). No further actions are available.
              </Alert>
            </>
          )}
        </Paper>

        {/* Tabs */}
        <Paper sx={{ mb: 3 }}>
          <Tabs value={currentTab} onChange={(_, newValue) => setCurrentTab(newValue)}>
            <Tab label="Client Info" />
            <Tab label="Form Answers" />
            <Tab label="Documents" />
            <Tab label="KYC Verification" />
            <Tab label="Income Verification" />
            <Tab label="Invoice Verification" />
            <Tab label="History" />
            {canAccessOcr && <Tab label="OCR Results" />}
          </Tabs>

          {/* Tab 1: Client Info */}
          <TabPanel value={currentTab} index={0}>
            <Stack spacing={2}>
              <Card variant="outlined">
                <CardContent>
                  <Typography variant="h6" sx={{ mb: 2 }}>Basic Information</Typography>
                  <Table size="small">
                    <TableBody>
                      <TableRow>
                        <TableCell sx={{ fontWeight: 600 }}>User ID</TableCell>
                        <TableCell>{application?.user_id}</TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell sx={{ fontWeight: 600 }}>Email</TableCell>
                        <TableCell>{application?.user_email || 'N/A'}</TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell sx={{ fontWeight: 600 }}>Phone</TableCell>
                        <TableCell>{application?.user_cell_phone || 'N/A'}</TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell sx={{ fontWeight: 600 }}>First Name</TableCell>
                        <TableCell>{application?.first_name || 'N/A'}</TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell sx={{ fontWeight: 600 }}>Last Name</TableCell>
                        <TableCell>{application?.last_name || 'N/A'}</TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell sx={{ fontWeight: 600 }}>ID Number</TableCell>
                        <TableCell>{application?.id_number || 'N/A'}</TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell sx={{ fontWeight: 600 }}>KYC Status</TableCell>
                        <TableCell>
                          {application?.kyc_session_status ? (
                            <Chip
                              label={application.kyc_session_status}
                              size="small"
                              color={application.kyc_session_status === 'PASSED' ? 'success' : 'secondary' }
                            />
                          ) : application?.kyc_status ? (
                            <Chip
                              label={application.kyc_status}
                              size="small"
                              color={application.kyc_status === 'VERIFIED' || application.kyc_status === 'PASSED' ? 'success' : 'secondary' }
                            />
                          ) : kyc?.session?.status ? (
                            <Chip
                              label={kyc.session.status}
                              size="small"
                              color={kyc.session.status === 'PASSED' ? 'success' : 'secondary' }
                            />
                          ) : (data?.application?.user?.kyc || data?.application?.user?.profile?.kyc_data) ? (
                            <Chip
                              label="VERIFIED"
                              size="small"
                              color="success"
                            />
                          ) : (
                            'Not verified'
                          )}
                        </TableCell>
                      </TableRow>
                      {(kyc?.identity || data?.application?.user?.kyc) && (
                        <>
                          <TableRow>
                            <TableCell sx={{ fontWeight: 600 }}>Full Name</TableCell>
                            <TableCell>
                              {kyc?.identity?.first_names && kyc?.identity?.surname 
                                ? `${kyc.identity.first_names} ${kyc.identity.surname}`
                                : data?.application?.user?.kyc?.first_names && data?.application?.user?.kyc?.surname
                                ? `${data.application.user.kyc.first_names} ${data.application.user.kyc.surname}`
                                : 'N/A'
                              }
                            </TableCell>
                          </TableRow>
                          <TableRow>
                            <TableCell sx={{ fontWeight: 600 }}>ID Number</TableCell>
                            <TableCell>
                              {kyc?.identity?.id_number || data?.application?.user?.kyc?.id_number || 'N/A'}
                            </TableCell>
                          </TableRow>
                          <TableRow>
                            <TableCell sx={{ fontWeight: 600 }}>Date of Birth</TableCell>
                            <TableCell>
                              {kyc?.identity?.dob || data?.application?.user?.kyc?.dob || 'N/A'}
                            </TableCell>
                          </TableRow>
                          <TableRow>
                            <TableCell sx={{ fontWeight: 600 }}>Nationality</TableCell>
                            <TableCell>
                              {kyc?.identity?.nationality || data?.application?.user?.kyc?.nationality || 'N/A'}
                            </TableCell>
                          </TableRow>
                          <TableRow>
                            <TableCell sx={{ fontWeight: 600 }}>Gender</TableCell>
                            <TableCell>
                              {kyc?.identity?.gender || data?.application?.user?.kyc?.gender || 'N/A'}
                            </TableCell>
                          </TableRow>
                        </>
                      )}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </Stack>
          </TabPanel>

          {/* Tab 2: Form Answers */}
          <TabPanel value={currentTab} index={1}>
            <Stack spacing={2}>
              {Object.keys(answersMap).length === 0 ? (
                <Alert severity="info">No form answers recorded.</Alert>
              ) : (
                <Card variant="outlined">
                  <CardContent>
                    <Typography variant="h6" sx={{ mb: 2 }}>Application Answers</Typography>
                    
                    {Object.entries(groupAnswersBySection(answersMap)).map(([section, fields]) => (
                      <Box key={section} sx={{ mb: 3, '&:last-child': { mb: 0 } }}>
                        {/* Section Header */}
                        <Typography 
                          variant="subtitle1" 
                          sx={{ 
                            fontWeight: 700, 
                            mb: 1.5, 
                            pb: 0.5,
                            borderBottom: '2px solid',
                            borderColor: 'primary.main',
                            color: 'primary.main',
                            textTransform: 'capitalize'
                          }}
                        >
                          {formatSectionName(section)}
                        </Typography>
                        
                        {/* Fields Table */}
                        <Table size="small">
                          <TableBody>
                            {Object.entries(fields).map(([fieldName, value]: [string, any]) => {
                              const fullKey = `${section}.${fieldName}`;
                              const field = findFieldInForm(formSchema || null, fullKey);
                              if (isInternalAnswerField(fullKey, field)) return null;
                              const formattedValue = formatValueForDisplay(value, field);
                              
                              return (
                                <TableRow key={fieldName}>
                                  <TableCell sx={{ 
                                    fontWeight: 500, 
                                    textTransform: 'capitalize',
                                    width: '40%',
                                    pl: 2
                                  }}>
                                    {field?.label || fieldName?.replace(/_/g, ' ') || 'N/A'}
                                  </TableCell>
                                  <TableCell sx={{ whiteSpace: 'pre-wrap' }}>
                                    {formattedValue}
                                  </TableCell>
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

              {sections.length > 0 && (
                <Card variant="outlined">
                  <CardContent>
                    <Typography variant="h6" sx={{ mb: 2 }}>Sections Data</Typography>
                    {(() => {
                      // Group sections by parent (multi_group) for visual nesting
                      const grouped: Array<{ parentTitle?: string; items: any[] }> = [];
                      const parentMap = new Map<string, any[]>();

                      for (const section of sections) {
                        const meta = resolveSectionMeta(formSchema || null, section.section_key);
                        const enriched = { ...section, _meta: meta };
                        if (meta?.parentTitle) {
                          if (!parentMap.has(meta.parentTitle)) {
                            parentMap.set(meta.parentTitle, []);
                            grouped.push({ parentTitle: meta.parentTitle, items: parentMap.get(meta.parentTitle)! });
                          }
                          parentMap.get(meta.parentTitle)!.push(enriched);
                        } else {
                          grouped.push({ items: [enriched] });
                        }
                      }

                      return grouped.map((group, gIdx) => (
                        <Box key={gIdx} sx={{ mb: 3 }}>
                          {group.parentTitle && (
                            <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1.5, pb: 0.5, borderBottom: '2px solid', borderColor: 'primary.main', color: 'primary.main' }}>
                              {group.parentTitle}
                            </Typography>
                          )}
                          {group.items.map((section: any, index: number) => {
                            const meta = section._meta;
                            const sectionTitle = meta?.title || section.section_key?.replace(/_/g, ' ') || 'Unknown Section';
                            const itemLabel = meta?.itemLabel;
                            const fieldDefs = meta?.fields || [];

                            let sectionData: any[] = [];
                            try {
                              const parsed = JSON.parse(section.section_data || section.section_json || '[]');
                              sectionData = Array.isArray(parsed) ? parsed : [parsed];
                            } catch {
                              sectionData = [];
                            }

                            return (
                              <Box key={index} sx={{ mb: 2, ml: group.parentTitle ? 2 : 0 }}>
                                <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1, textTransform: 'capitalize' }}>
                                  {sectionTitle}
                                </Typography>

                                {sectionData.length === 0 ? (
                                  <Typography variant="body2" color="text.secondary">No data</Typography>
                                ) : (
                                  <Stack spacing={1.5}>
                                    {sectionData.map((item: any, itemIndex: number) => (
                                      <Card key={itemIndex} variant="outlined" sx={{ backgroundColor: '#f9f9f9' }}>
                                        <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
                                          <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1, color: 'primary.main' }}>
                                            {itemLabel
                                              ? `${itemLabel} ${itemIndex + 1}`
                                              : section.section_key === 'debt_obligations'
                                              ? `Debt Obligation ${itemIndex + 1}`
                                              : section.section_key === 'assets'
                                              ? `Asset ${itemIndex + 1}`
                                              : `Item ${itemIndex + 1}`}
                                          </Typography>
                                          {(() => {
                                            const isDomesticWorker = String(item?.relationship_to_you ?? '').toLowerCase() === 'domestic_worker';
                                            const allEntries = Object.entries(item);
                                            const mainEntries = isDomesticWorker
                                              ? allEntries.filter(([k]) => !k.startsWith('beneficiary_'))
                                              : allEntries;
                                            const beneficiaryEntries = isDomesticWorker
                                              ? allEntries.filter(([k]) => k.startsWith('beneficiary_'))
                                              : [];

                                            const renderRows = (entries: [string, unknown][]) =>
                                              entries.map(([key, value]) => {
                                                // Look up fieldDef in top-level fields and inside modal_group children
                                                let fieldDef = fieldDefs.find((f: any) => f.key === key);
                                                if (!fieldDef) {
                                                  for (const f of fieldDefs) {
                                                    if (f.type === 'modal_group' && Array.isArray(f.fields)) {
                                                      const child = (f.fields as any[]).find((c: any) => c.key === key);
                                                      if (child) { fieldDef = child; break; }
                                                    }
                                                  }
                                                }
                                                const label = fieldDef?.label || key?.replace(/_/g, ' ') || 'N/A';

                                                const isNestedObjectArray =
                                                  Array.isArray(value) &&
                                                  value.length > 0 &&
                                                  typeof value[0] === 'object' &&
                                                  value[0] !== null;

                                                if (isNestedObjectArray) {
                                                  return (
                                                    <TableRow key={key}>
                                                      <TableCell colSpan={2} sx={{ pt: 1.5, pb: 0.5, verticalAlign: 'top' }}>
                                                        <Typography variant="caption" sx={{ fontWeight: 600, textTransform: 'capitalize', color: 'text.secondary', display: 'block', mb: 1 }}>
                                                          {label}
                                                        </Typography>
                                                        <Stack spacing={1} sx={{ mb: 1 }}>
                                                          {(value as any[]).map((nestedItem: any, nestedIdx: number) => (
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
                                                  ? formatValueForDisplay(value, fieldDef)
                                                  : typeof value === 'number' && (key.includes('amount') || key.includes('value') || key.includes('installment') || key.includes('outstanding') || key.includes('balance'))
                                                    ? `N$ ${value.toLocaleString()}`
                                                    : String(value ?? 'N/A');
                                                return (
                                                  <TableRow key={key}>
                                                    <TableCell sx={{ fontWeight: 600, width: '40%' }}>
                                                      {label}
                                                    </TableCell>
                                                    <TableCell>{formatted}</TableCell>
                                                  </TableRow>
                                                );
                                              });

                                            return (
                                              <>
                                                <Table size="small">
                                                  <TableBody>
                                                    {renderRows(mainEntries)}
                                                  </TableBody>
                                                </Table>
                                                {beneficiaryEntries.length > 0 && (
                                                  <Box sx={{ mt: 1.5, borderTop: '1px solid', borderColor: 'divider', pt: 1 }}>
                                                    <Typography variant="subtitle2" sx={{ fontWeight: 600, color: 'primary.main', mb: 0.5, px: 0.5 }}>
                                                      Beneficiary
                                                    </Typography>
                                                    <Table size="small">
                                                      <TableBody>
                                                        {renderRows(beneficiaryEntries)}
                                                      </TableBody>
                                                    </Table>
                                                  </Box>
                                                )}
                                              </>
                                            );
                                          })()}
                                        </CardContent>
                                      </Card>
                                    ))}
                                  </Stack>
                                )}
                              </Box>
                            );
                          })}
                        </Box>
                      ));
                    })()}
                  </CardContent>
                </Card>
              )}
            </Stack>
          </TabPanel>

          {/* Tab 3: Documents */}
          <TabPanel value={currentTab} index={2}>
            <Stack spacing={2}>
              {documents.length === 0 ? (
                <Alert severity="info">No documents uploaded.</Alert>
              ) : (
                documents.map((doc: any) => (
                  <Card key={doc.id} variant="outlined">
                    <CardContent>
                      <Stack direction="row" justifyContent="space-between" alignItems="center">
                        <Box>
                          <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                            {doc.doc_key?.replace(/_/g, ' ').toUpperCase()}
                          </Typography>
                          <Typography variant="body2" color="text.secondary">
                            {doc.mime_type} - {(doc.size_bytes / 1024).toFixed(2)} KB
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            Uploaded: {formatDateTimeDMY(doc.created_at)}
                          </Typography>
                        </Box>
                        <Stack direction="row" spacing={1}>
                          <Tooltip title="View Document">
                            <IconButton 
                              color="primary" 
                              size="small"
                              onClick={() => {
                                const baseUrl = import.meta.env.VITE_API_BASE_URL || '';
                                const url = `${baseUrl}/applications/${applicationId}/documents/${doc.id}/content`;
                                window.open(url, '_blank');
                              }}
                            >
                              <VisibilityIcon />
                            </IconButton>
                          </Tooltip>
                          <Tooltip title="Download">
                            <IconButton 
                              color="primary" 
                              size="small"
                              onClick={() => {
                                const baseUrl = import.meta.env.VITE_API_BASE_URL || '';
                                const url = `${baseUrl}/applications/${applicationId}/documents/${doc.id}/content`;
                                const link = document.createElement('a');
                                link.href = url;
                                link.download = `${doc.doc_key}_${doc.id}`;
                                link.target = '_blank';
                                document.body.appendChild(link);
                                link.click();
                                document.body.removeChild(link);
                              }}
                            >
                              <DownloadIcon />
                            </IconButton>
                          </Tooltip>
                        </Stack>
                      </Stack>
                    </CardContent>
                  </Card>
                ))
              )}
            </Stack>
          </TabPanel>

          {/* Tab 4: KYC Verification */}
          <TabPanel value={currentTab} index={3}>
            <Stack spacing={2}>
              {/* KYC Status Overview */}
              <Card variant="outlined">
                <CardContent>
                  <Typography variant="h6" sx={{ mb: 2 }}>KYC Status Overview</Typography>
                  <Table size="small">
                    <TableBody>
                      <TableRow>
                        <TableCell sx={{ fontWeight: 600 }}>KYC Status</TableCell>
                        <TableCell>
                          {kyc?.session?.status ? (
                            <Chip
                              label={kyc.session.status}
                              size="small"
                              color={kyc.session.status === 'PASSED' ? 'success' : kyc.session.status === 'FAILED' ? 'error' : 'secondary' }
                            />
                          ) : (
                            <Chip
                              label="VERIFIED"
                              size="small"
                              color="success"
                            />
                          )}
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell sx={{ fontWeight: 600 }}>Verification Type</TableCell>
                        <TableCell>
                        {application?.onboarded_by_agent_id ? (
                          <Chip label="Agent Verified" size="small" color="primary" />
                        ) : (
                          <Chip label="Self-Service" size="small" color="info" />
                        )}
                        </TableCell>
                      </TableRow>
                      {application?.agent_email && (
                        <TableRow>
                          <TableCell sx={{ fontWeight: 600 }}>Verified By Agent</TableCell>
                          <TableCell>{application.agent_email}</TableCell>
                        </TableRow>
                      )}
                      <TableRow>
                        <TableCell sx={{ fontWeight: 600 }}>KYC Session ID</TableCell>
                        <TableCell>{application?.kyc_session_id || 'N/A'}</TableCell>
                      </TableRow>
                      {application?.kyc_session_created_at && (
                        <TableRow>
                          <TableCell sx={{ fontWeight: 600 }}>KYC Verified Date</TableCell>
                          <TableCell>{formatDateTimeDMY(application.kyc_session_created_at)}</TableCell>
                        </TableRow>
                      )}
                      {kyc?.session?.id && (
                        <TableRow>
                          <TableCell sx={{ fontWeight: 600 }}>Session ID</TableCell>
                          <TableCell>{kyc.session.id}</TableCell>
                        </TableRow>
                      )}
                      {kyc?.session?.created_at && (
                        <TableRow>
                          <TableCell sx={{ fontWeight: 600 }}>Verified Date</TableCell>
                          <TableCell>{formatDateTimeDMY(kyc.session.created_at)}</TableCell>
                        </TableRow>
                      )}
                      {data?.application?.user?.profile?.updated_at && (
                        <TableRow>
                          <TableCell sx={{ fontWeight: 600 }}>Last Updated</TableCell>
                          <TableCell>{formatDateTimeDMY(data.application.user.profile.updated_at)}</TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>

              {/* Verified Identity Information */}
              {(kyc?.identity || data?.application?.user?.kyc || data?.application?.user?.profile?.kyc_data) && (
                <Card variant="outlined">
                  <CardContent>
                    <Typography variant="h6" sx={{ mb: 2 }}>Verified Identity Information</Typography>
                    <Table size="small">
                      <TableBody>
                        <TableRow>
                          <TableCell sx={{ fontWeight: 600 }}>Full Name</TableCell>
                          <TableCell>
                            {kyc?.identity?.first_names && kyc?.identity?.surname 
                              ? `${kyc.identity.first_names} ${kyc.identity.surname}`
                              : data?.application?.user?.kyc?.first_names && data?.application?.user?.kyc?.surname
                              ? `${data.application.user.kyc.first_names} ${data.application.user.kyc.surname}`
                              : 'N/A'
                            }
                          </TableCell>
                        </TableRow>
                        <TableRow>
                          <TableCell sx={{ fontWeight: 600 }}>ID Number</TableCell>
                          <TableCell>
                            {kyc?.identity?.id_number || data?.application?.user?.kyc?.id_number || 'N/A'}
                          </TableCell>
                        </TableRow>
                        <TableRow>
                          <TableCell sx={{ fontWeight: 600 }}>Date of Birth</TableCell>
                          <TableCell>
                            {kyc?.identity?.dob || data?.application?.user?.kyc?.dob || 'N/A'}
                          </TableCell>
                        </TableRow>
                        <TableRow>
                          <TableCell sx={{ fontWeight: 600 }}>Nationality</TableCell>
                          <TableCell>
                            {kyc?.identity?.nationality || data?.application?.user?.kyc?.nationality || 'N/A'}
                          </TableCell>
                        </TableRow>
                        <TableRow>
                          <TableCell sx={{ fontWeight: 600 }}>Gender</TableCell>
                          <TableCell>
                            {kyc?.identity?.gender || data?.application?.user?.kyc?.gender || 'N/A'}
                          </TableCell>
                        </TableRow>
                        <TableRow>
                          <TableCell sx={{ fontWeight: 600 }}>ID Type</TableCell>
                          <TableCell>
                            {kyc?.identity?.id_type || 'National ID'}
                          </TableCell>
                        </TableRow>
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              )}

              {/* Complete Identity Details from Database */}
              {(application?.first_name || application?.last_name || application?.id_number) && (
                <Card variant="outlined">
                  <CardContent>
                    <Typography variant="h6" sx={{ mb: 2 }}>Complete Identity Record</Typography>
                    <Table size="small">
                      <TableBody>
                        <TableRow>
                          <TableCell sx={{ fontWeight: 600 }}>Full Name</TableCell>
                          <TableCell>
                            {[application?.title, application?.first_name, application?.middle_name, application?.last_name]
                              .filter(Boolean)
                              .join(' ') || 'N/A'}
                          </TableCell>
                        </TableRow>
                        <TableRow>
                          <TableCell sx={{ fontWeight: 600 }}>ID Number</TableCell>
                          <TableCell>{application?.id_number || 'N/A'}</TableCell>
                        </TableRow>
                        <TableRow>
                          <TableCell sx={{ fontWeight: 600 }}>ID Type</TableCell>
                          <TableCell>{application?.id_type?.replace(/_/g, ' ') || 'N/A'}</TableCell>
                        </TableRow>
                        <TableRow>
                          <TableCell sx={{ fontWeight: 600 }}>Date of Birth</TableCell>
                          <TableCell>
                            {application?.date_of_birth ? formatDateDMY(application.date_of_birth) : 'N/A'}
                          </TableCell>
                        </TableRow>
                        <TableRow>
                          <TableCell sx={{ fontWeight: 600 }}>Gender</TableCell>
                          <TableCell>{application?.sex || 'N/A'}</TableCell>
                        </TableRow>
                        <TableRow>
                          <TableCell sx={{ fontWeight: 600 }}>Nationality</TableCell>
                          <TableCell>{application?.nationality || 'N/A'}</TableCell>
                        </TableRow>
                        {application?.identity_created_at && (
                          <TableRow>
                            <TableCell sx={{ fontWeight: 600 }}>Identity Record Created</TableCell>
                            <TableCell>{formatDateTimeDMY(application.identity_created_at)}</TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              )}

              {/* Address Information */}
              {data?.application?.user?.addresses && data.application.user.addresses.length > 0 && (
                <>
                  {data.application.user.addresses.map((address: any, index: number) => (
                    <Card key={address.id || index} variant="outlined">
                      <CardContent>
                        <Typography variant="h6" sx={{ mb: 2 }}>
                          {address.address_type} Address {address.is_primary && '(Primary)'}
                        </Typography>
                        <Table size="small">
                          <TableBody>
                            {address.unit_number && (
                              <TableRow>
                                <TableCell sx={{ fontWeight: 600, width: '40%' }}>Unit Number</TableCell>
                                <TableCell>{address.unit_number}</TableCell>
                              </TableRow>
                            )}
                            {address.building_name && (
                              <TableRow>
                                <TableCell sx={{ fontWeight: 600 }}>Building Name</TableCell>
                                <TableCell>{address.building_name}</TableCell>
                              </TableRow>
                            )}
                            {address.street_number && (
                              <TableRow>
                                <TableCell sx={{ fontWeight: 600 }}>Street Number</TableCell>
                                <TableCell>{address.street_number}</TableCell>
                              </TableRow>
                            )}
                            {address.street_name && (
                              <TableRow>
                                <TableCell sx={{ fontWeight: 600 }}>Street Name</TableCell>
                                <TableCell>{address.street_name}</TableCell>
                              </TableRow>
                            )}
                            {address.address_line_1 && (
                              <TableRow>
                                <TableCell sx={{ fontWeight: 600 }}>Address Line 1</TableCell>
                                <TableCell>{address.address_line_1}</TableCell>
                              </TableRow>
                            )}
                            {address.address_line_2 && (
                              <TableRow>
                                <TableCell sx={{ fontWeight: 600 }}>Address Line 2</TableCell>
                                <TableCell>{address.address_line_2}</TableCell>
                              </TableRow>
                            )}
                            {address.suburb && (
                              <TableRow>
                                <TableCell sx={{ fontWeight: 600 }}>Suburb</TableCell>
                                <TableCell>{address.suburb}</TableCell>
                              </TableRow>
                            )}
                            <TableRow>
                              <TableCell sx={{ fontWeight: 600 }}>City</TableCell>
                              <TableCell>{address.city}</TableCell>
                            </TableRow>
                            <TableRow>
                              <TableCell sx={{ fontWeight: 600 }}>Region</TableCell>
                              <TableCell>{address.region}</TableCell>
                            </TableRow>
                            {address.postal_code && (
                              <TableRow>
                                <TableCell sx={{ fontWeight: 600 }}>Postal Code</TableCell>
                                <TableCell>{address.postal_code}</TableCell>
                              </TableRow>
                            )}
                            <TableRow>
                              <TableCell sx={{ fontWeight: 600 }}>Country</TableCell>
                              <TableCell>{address.country}</TableCell>
                            </TableRow>
                          </TableBody>
                        </Table>
                      </CardContent>
                    </Card>
                  ))}
                </>
              )}

              {/* Employment Information */}
              {data?.application?.user?.employment && (() => {
                const emp = data.application.user.employment;
                // Parse income_sources into label array for display
                const INCOME_SOURCE_LABELS: Record<string, string> = {
                  COMMISSION_EARNER:  'Commission Earner',
                  COURT_ORDER:        'Court Order',
                  DIRECTOR_LISTED:    'Director Of A Listed Company',
                  DIRECTOR_OWN:       'Director Of Own Small Business Or Unlisted Company',
                  MAINTENANCE:        'Maintenance',
                  MEMBER_CC:          'Member Of Close Corporation',
                  OTHER:              'Other',
                  PENSIONER:          'Pensioner',
                  PERMANENT_EMPLOYEE: 'Permanent Employee',
                  SELF_EMPLOYED:      'Self Employed',
                };
                const incomeSources: Array<{ value: string; label: string }> = emp.income_sources
                  ? emp.income_sources.split(',').map((v: string) => v.trim()).filter(Boolean).map((v: string) => ({
                      value: v,
                      label: INCOME_SOURCE_LABELS[v] ?? v,
                    }))
                  : [];
                // Legacy source-of-funds fallback labels
                const legacySrcFunds = [
                  emp.srcfunds_salary    && 'Salary / Employment',
                  emp.srcfunds_business  && 'Business',
                  emp.srcfunds_investment && 'Investment',
                  emp.srcfunds_pension   && 'Pension',
                  emp.srcfunds_other     && `Other${emp.srcfunds_other_description ? ` (${emp.srcfunds_other_description})` : ''}`,
                ].filter(Boolean) as string[];
                return (
                  <Card variant="outlined">
                    <CardContent>
                      <Typography variant="h6" sx={{ mb: 2 }}>Employment Details</Typography>
                      <Table size="small">
                        <TableBody>
                          {/* Sources of Income (new field takes priority; falls back to legacy srcfunds) */}
                          <TableRow>
                            <TableCell sx={{ fontWeight: 600, width: '40%', verticalAlign: 'top' }}>
                              Sources of Income
                            </TableCell>
                            <TableCell>
                              {incomeSources.length > 0 ? (
                                <Stack direction="row" flexWrap="wrap" gap={0.5}>
                                  {incomeSources.map(s => (
                                    <Chip key={s.value} label={s.label} size="small" variant="outlined" />
                                  ))}
                                </Stack>
                              ) : legacySrcFunds.length > 0 ? (
                                legacySrcFunds.join(', ')
                              ) : (
                                'N/A'
                              )}
                            </TableCell>
                          </TableRow>
                          {emp.employment_status && (
                            <TableRow>
                              <TableCell sx={{ fontWeight: 600 }}>Employment Status</TableCell>
                              <TableCell sx={{ textTransform: 'capitalize' }}>
                                {emp.employment_status.replace('_', ' ').toLowerCase()}
                              </TableCell>
                            </TableRow>
                          )}
                          {emp.occupation && (
                            <TableRow>
                              <TableCell sx={{ fontWeight: 600 }}>Occupation</TableCell>
                              <TableCell>{emp.occupation}</TableCell>
                            </TableRow>
                          )}
                          {emp.employer_name && (
                            <TableRow>
                              <TableCell sx={{ fontWeight: 600 }}>Employer / Business Name</TableCell>
                              <TableCell>{emp.employer_name}</TableCell>
                            </TableRow>
                          )}
                          {emp.income_frequency && (
                            <TableRow>
                              <TableCell sx={{ fontWeight: 600 }}>Income Frequency</TableCell>
                              <TableCell sx={{ textTransform: 'capitalize' }}>
                                {emp.income_frequency}
                              </TableCell>
                            </TableRow>
                          )}
                          {emp.total_monthly_income && (
                            <TableRow>
                              <TableCell sx={{ fontWeight: 600 }}>Total Monthly Income</TableCell>
                              <TableCell>
                                N$ {parseFloat(emp.total_monthly_income).toLocaleString()}
                              </TableCell>
                            </TableRow>
                          )}
                          <TableRow>
                            <TableCell sx={{ fontWeight: 600 }}>Married in Community of Property</TableCell>
                            <TableCell>
                              {emp.married_in_community_of_property ? 'Yes' : 'No'}
                            </TableCell>
                          </TableRow>
                        </TableBody>
                      </Table>
                    </CardContent>
                  </Card>
                );
              })()}

              {/* Face Match Results */}
              {kyc?.comparisons && kyc.comparisons.length > 0 && (
                <Card variant="outlined">
                  <CardContent>
                    <Typography variant="h6" sx={{ mb: 2 }}>Face Match Results</Typography>
                    {kyc.comparisons.map((comparison: any, index: number) => (
                      <Box key={index} sx={{ mb: 2 }}>
                        <Table size="small">
                          <TableBody>
                            <TableRow>
                              <TableCell sx={{ fontWeight: 600 }}>Compared To</TableCell>
                              <TableCell>{comparison.compared_to}</TableCell>
                            </TableRow>
                            <TableRow>
                              <TableCell sx={{ fontWeight: 600 }}>Similarity Score</TableCell>
                              <TableCell>
                                {comparison.similarity ? `${comparison.similarity.toFixed(2)}%` : 'N/A'}
                              </TableCell>
                            </TableRow>
                            <TableRow>
                              <TableCell sx={{ fontWeight: 600 }}>Threshold</TableCell>
                              <TableCell>{comparison.threshold || 'N/A'}%</TableCell>
                            </TableRow>
                            <TableRow>
                              <TableCell sx={{ fontWeight: 600 }}>Result</TableCell>
                              <TableCell>
                                <Chip
                                  label={comparison.passed ? 'PASSED' : 'FAILED'}
                                  size="small"
                                  color={comparison.passed ? 'success' : 'error'}
                                />
                              </TableCell>
                            </TableRow>
                          </TableBody>
                        </Table>
                        {index < kyc.comparisons.length - 1 && <Divider sx={{ my: 2 }} />}
                      </Box>
                    ))}
                  </CardContent>
                </Card>
              )}

              {/* KYC Documents */}
              {kycDocuments && kycDocuments.length > 0 && (
                <Card variant="outlined">
                  <CardContent>
                    <Typography variant="h6" sx={{ mb: 2 }}>KYC Documents</Typography>
                    <Stack spacing={2}>
                      {kycDocuments.map((doc: any) => (
                        <Box
                          key={doc.id}
                          sx={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            p: 2,
                            border: 1,
                            borderColor: 'divider',
                            borderRadius: 1,
                          }}
                        >
                          <Box>
                            <Typography variant="body1" sx={{ fontWeight: 600 }}>
                              {formatDocKeyLabel(doc.docKey)}
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                              Uploaded: {formatDateTimeDMY(doc.createdAt)}
                            </Typography>
                          </Box>
                          <Tooltip title="Download Document">
                            <IconButton
                              size="small"
                              color="primary"
                              onClick={() => handleDownloadKycDocument(doc.id)}
                            >
                              <DownloadIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        </Box>
                      ))}
                    </Stack>
                  </CardContent>
                </Card>
              )}
            </Stack>
          </TabPanel>

          {/* Tab 5: Income Verification */}
          <TabPanel value={currentTab} index={4}>
            <Stack spacing={2}>
              {incomeVerLoading ? (
                <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}>
                  <CircularProgress />
                </Box>
              ) : !incomeVerificationData?.verification ? (
                <Alert severity="info">
                  No income verification has been performed for this application yet.
                </Alert>
              ) : (
                <>
                  {/* Verification Summary Card */}
                  <Card variant="outlined">
                    <CardContent>
                      <Typography variant="h6" sx={{ mb: 2 }}>Verification Summary</Typography>
                      
                      {/* Status Badge */}
                      <Box sx={{ mb: 2 }}>
                        <Chip 
                          label={incomeVerificationData.verification.status} 
                          color={
                            incomeVerificationData.verification.status === 'PASSED' ? 'success' :
                            incomeVerificationData.verification.status === 'FLAGGED' ? 'warning' : 'secondary' }
                          sx={{ fontWeight: 600 }}
                        />
                      </Box>
                      
                      {/* Income Comparison */}
                      <Table size="small">
                        <TableBody>
                          <TableRow>
                            <TableCell sx={{ fontWeight: 600, width: '40%' }}>Detected Bank</TableCell>
                            <TableCell>{incomeVerificationData.verification.detectedBank || 'N/A'}</TableCell>
                          </TableRow>
                          <TableRow>
                            <TableCell sx={{ fontWeight: 600 }}>Income Type</TableCell>
                            <TableCell sx={{ textTransform: 'capitalize' }}>
                              {incomeVerificationData.verification.incomeType || 'N/A'}
                            </TableCell>
                          </TableRow>
                          <TableRow>
                            <TableCell sx={{ fontWeight: 600 }}>Declared Income</TableCell>
                            <TableCell>
                              N$ {incomeVerificationData.verification.declaredIncome?.toLocaleString() || '0'}
                            </TableCell>
                          </TableRow>
                          <TableRow>
                            <TableCell sx={{ fontWeight: 600 }}>Extracted Average</TableCell>
                            <TableCell>
                              N$ {incomeVerificationData.verification.extractedAverage?.toLocaleString() || '0'}
                            </TableCell>
                          </TableRow>
                          <TableRow>
                            <TableCell sx={{ fontWeight: 600 }}>Variance</TableCell>
                            <TableCell>
                              <Typography
                                color={
                                  Math.abs(incomeVerificationData.verification.variancePercent || 0) > 20
                                    ? 'error'
                                    : 'success.main'
                                }
                                sx={{ fontWeight: 600 }}
                              >
                                {incomeVerificationData.verification.variancePercent?.toFixed(2)}%
                              </Typography>
                            </TableCell>
                          </TableRow>
                        </TableBody>
                      </Table>
                    </CardContent>
                  </Card>

                  {/* Name Match Card */}
                  <Card variant="outlined">
                    <CardContent>
                      <Typography variant="h6" sx={{ mb: 2 }}>Name Verification</Typography>
                      <Table size="small">
                        <TableBody>
                          <TableRow>
                            <TableCell sx={{ fontWeight: 600, width: '40%' }}>Match Status</TableCell>
                            <TableCell>
                              <Chip 
                                label={incomeVerificationData.verification.nameMatchStatus} 
                                color={incomeVerificationData.verification.nameMatchStatus === 'MATCH' ? 'success' : 'error'}
                                size="small"
                              />
                            </TableCell>
                          </TableRow>
                          <TableRow>
                            <TableCell sx={{ fontWeight: 600 }}>Declared Name</TableCell>
                            <TableCell>{incomeVerificationData.verification.declaredName || 'N/A'}</TableCell>
                          </TableRow>
                          <TableRow>
                            <TableCell sx={{ fontWeight: 600 }}>Extracted Name</TableCell>
                            <TableCell>{incomeVerificationData.verification.extractedName || 'N/A'}</TableCell>
                          </TableRow>
                        </TableBody>
                      </Table>
                    </CardContent>
                  </Card>

                  {/* Flags Card (if any) */}
                  {incomeVerificationData.verification.flags && incomeVerificationData.verification.flags.length > 0 && (
                    <Card variant="outlined">
                      <CardContent>
                        <Typography variant="h6" sx={{ mb: 2 }}>Flags</Typography>
                        <Stack spacing={1}>
                          {incomeVerificationData.verification.flags.map((flag: string, index: number) => (
                            <Alert key={index} severity="warning" sx={{ py: 0 }}>
                              {flag}
                            </Alert>
                          ))}
                        </Stack>
                      </CardContent>
                    </Card>
                  )}

                  {/* Monthly Credits Chart */}
                  {incomeVerificationData.verification.monthlyCredits && 
                   incomeVerificationData.verification.monthlyCredits.length > 0 && (
                    <Card variant="outlined">
                      <CardContent>
                        <Typography variant="h6" sx={{ mb: 2 }}>Monthly Credits</Typography>
                        <Table size="small">
                          <TableBody>
                            {incomeVerificationData.verification.monthlyCredits.map((credit: any, index: number) => (
                              <TableRow key={index}>
                                <TableCell sx={{ fontWeight: 500 }}>{credit.month}</TableCell>
                                <TableCell align="right">N$ {credit.amount?.toLocaleString()}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </CardContent>
                    </Card>
                  )}

                  {/* View Detailed Transactions Link */}
                  <Box sx={{ textAlign: 'center' }}>
                    <Button
                      variant="outlined"
                      component={Link}
                      to={`/admin/income-verifications?id=${incomeVerificationData.verification.id}`}
                    >
                      View Detailed Transactions
                    </Button>
                  </Box>
                </>
              )}
            </Stack>
          </TabPanel>

          {/* Tab 6: Invoice Verification */}
          <TabPanel value={currentTab} index={5}>
            <Stack spacing={2}>
              {invoiceVerLoading ? (
                <CircularProgress size={24} />
              ) : !invoiceVerificationData?.verification ? (
                <Alert severity="info">
                  No invoice verification has been performed for this application yet. Invoice verification runs automatically when the vehicle quote document is OCR-processed.
                </Alert>
              ) : (
                <>
                  <Card variant="outlined">
                    <CardContent>
                      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
                        <Typography variant="h6">Invoice Verification Result</Typography>
                        <Chip
                          label={invoiceVerificationData.verification.status}
                          color={
                            invoiceVerificationData.verification.status === 'PASSED' ? 'success' :
                            invoiceVerificationData.verification.status === 'FLAGGED' ? 'warning' : 'default'
                          }
                        />
                      </Stack>
                      <Table size="small">
                        <TableBody>
                          <TableRow>
                            <TableCell sx={{ fontWeight: 600, width: '35%' }}>Field</TableCell>
                            <TableCell sx={{ fontWeight: 600 }}>Declared (Form)</TableCell>
                            <TableCell sx={{ fontWeight: 600 }}>Extracted (Invoice)</TableCell>
                            <TableCell sx={{ fontWeight: 600 }}>Match</TableCell>
                          </TableRow>
                          <TableRow>
                            <TableCell>Make</TableCell>
                            <TableCell>{invoiceVerificationData.verification.declaredMake || 'N/A'}</TableCell>
                            <TableCell>{invoiceVerificationData.verification.extractedMake || 'N/A'}</TableCell>
                            <TableCell>
                              <Chip
                                size="small"
                                label={invoiceVerificationData.verification.makeMatchStatus || 'N/A'}
                                color={invoiceVerificationData.verification.makeMatchStatus === 'MATCH' ? 'success' : 'error'}
                              />
                            </TableCell>
                          </TableRow>
                          <TableRow>
                            <TableCell>Model</TableCell>
                            <TableCell>{invoiceVerificationData.verification.declaredModel || 'N/A'}</TableCell>
                            <TableCell>{invoiceVerificationData.verification.extractedModel || 'N/A'}</TableCell>
                            <TableCell>
                              <Chip
                                size="small"
                                label={invoiceVerificationData.verification.modelMatchStatus || 'N/A'}
                                color={invoiceVerificationData.verification.modelMatchStatus === 'MATCH' ? 'success' : 'error'}
                              />
                            </TableCell>
                          </TableRow>
                          <TableRow>
                            <TableCell>Year</TableCell>
                            <TableCell>{invoiceVerificationData.verification.declaredYear ?? 'N/A'}</TableCell>
                            <TableCell>{invoiceVerificationData.verification.extractedYear ?? 'N/A'}</TableCell>
                            <TableCell>
                              <Chip
                                size="small"
                                label={invoiceVerificationData.verification.yearMatchStatus || 'N/A'}
                                color={invoiceVerificationData.verification.yearMatchStatus === 'MATCH' ? 'success' : 'error'}
                              />
                            </TableCell>
                          </TableRow>
                          <TableRow>
                            <TableCell>
                              Price
                              {invoiceVerificationData.verification.priceVariancePercent !== null && (
                                <Typography variant="caption" display="block" color={
                                  Math.abs(invoiceVerificationData.verification.priceVariancePercent) > 5 ? 'error' : 'text.secondary'
                                }>
                                  Variance: {invoiceVerificationData.verification.priceVariancePercent?.toFixed(2)}%
                                </Typography>
                              )}
                            </TableCell>
                            <TableCell>
                              {invoiceVerificationData.verification.declaredPrice != null
                                ? `N$ ${invoiceVerificationData.verification.declaredPrice.toLocaleString()}`
                                : 'N/A'}
                            </TableCell>
                            <TableCell>
                              {invoiceVerificationData.verification.extractedPrice != null
                                ? `N$ ${invoiceVerificationData.verification.extractedPrice.toLocaleString()}`
                                : 'N/A'}
                            </TableCell>
                            <TableCell>
                              <Chip
                                size="small"
                                label={invoiceVerificationData.verification.priceVariancePercent !== null
                                  ? (Math.abs(invoiceVerificationData.verification.priceVariancePercent) <= 5 ? 'MATCH' : 'MISMATCH')
                                  : 'N/A'}
                                color={invoiceVerificationData.verification.priceVariancePercent !== null
                                  ? (Math.abs(invoiceVerificationData.verification.priceVariancePercent) <= 5 ? 'success' : 'error')
                                  : 'default'}
                              />
                            </TableCell>
                          </TableRow>
                          <TableRow>
                            <TableCell>Supplier / Dealership</TableCell>
                            <TableCell>{invoiceVerificationData.verification.declaredSupplier || 'N/A'}</TableCell>
                            <TableCell>{invoiceVerificationData.verification.extractedSupplier || 'N/A'}</TableCell>
                            <TableCell>
                              <Chip
                                size="small"
                                label={invoiceVerificationData.verification.supplierMatchStatus || 'N/A'}
                                color={invoiceVerificationData.verification.supplierMatchStatus === 'MATCH' ? 'success' : 'warning'}
                              />
                            </TableCell>
                          </TableRow>
                          {invoiceVerificationData.verification.extractedInvoiceNumber && (
                            <TableRow>
                              <TableCell>Invoice Number</TableCell>
                              <TableCell colSpan={2}>{invoiceVerificationData.verification.extractedInvoiceNumber}</TableCell>
                              <TableCell />
                            </TableRow>
                          )}
                          {invoiceVerificationData.verification.extractedInvoiceDate && (
                            <TableRow>
                              <TableCell>Invoice Date</TableCell>
                              <TableCell colSpan={2}>{invoiceVerificationData.verification.extractedInvoiceDate}</TableCell>
                              <TableCell />
                            </TableRow>
                          )}
                          {invoiceVerificationData.verification.extractedVin && (
                            <TableRow>
                              <TableCell>VIN / Chassis</TableCell>
                              <TableCell colSpan={2}>{invoiceVerificationData.verification.extractedVin}</TableCell>
                              <TableCell />
                            </TableRow>
                          )}
                        </TableBody>
                      </Table>
                    </CardContent>
                  </Card>

                  {/* Flags */}
                  {invoiceVerificationData.verification.flags && invoiceVerificationData.verification.flags.length > 0 && (
                    <Card variant="outlined">
                      <CardContent>
                        <Typography variant="h6" sx={{ mb: 1 }}>Flags</Typography>
                        <Stack spacing={1}>
                          {invoiceVerificationData.verification.flags.map((flag: string, index: number) => (
                            <Alert key={index} severity="warning" sx={{ py: 0.5 }}>
                              {flag}
                            </Alert>
                          ))}
                        </Stack>
                      </CardContent>
                    </Card>
                  )}
                </>
              )}
            </Stack>
          </TabPanel>

          {/* Tab 7: History */}
          <TabPanel value={currentTab} index={6}>
            <Stack spacing={3}>
              <Card variant="outlined">
                <CardContent>
                  <Typography variant="h6" sx={{ mb: 2 }}>Audit Trail</Typography>
                  <Table size="small">
                    <TableBody>
                      <TableRow>
                        <TableCell sx={{ fontWeight: 600 }}>Created</TableCell>
                        <TableCell>{formatDateTimeDMY(application?.created_at)}</TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell sx={{ fontWeight: 600 }}>Last Updated</TableCell>
                        <TableCell>{formatDateTimeDMY(application?.updated_at)}</TableCell>
                      </TableRow>
                      {application?.submitted_at && (
                        <TableRow>
                          <TableCell sx={{ fontWeight: 600 }}>Submitted</TableCell>
                          <TableCell>{formatDateTimeDMY(application.submitted_at)}</TableCell>
                        </TableRow>
                      )}
                      {application?.rejection_reason && (
                        <TableRow>
                          <TableCell sx={{ fontWeight: 600 }}>Decline Reason</TableCell>
                          <TableCell>{application.rejection_reason}</TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>

              <Card variant="outlined">
                <CardContent>
                  <Typography variant="h6" sx={{ mb: 2 }}>Workflow Transitions</Typography>
                  {workflowHistoryLoading ? (
                    <Box sx={{ display: 'flex', justifyContent: 'center', p: 3 }}>
                      <CircularProgress size={24} />
                    </Box>
                  ) : workflowEvents.length === 0 ? (
                    <Typography variant="body2" color="text.secondary">
                      No transitions yet.
                    </Typography>
                  ) : (
                    <Stack spacing={2}>
                      {workflowEvents.map((e) => {
                        const humanAction = e.action
                          ? e.action.charAt(0).toUpperCase() + e.action.slice(1).replace(/_/g, ' ')
                          : null;
                        let notes: string | undefined;
                        try {
                          const s = typeof e.snapshot_json === 'string'
                            ? JSON.parse(e.snapshot_json)
                            : e.snapshot_json;
                          if (s && typeof s.notes === 'string' && s.notes.trim()) {
                            notes = s.notes;
                          }
                        } catch {
                          // ignore malformed snapshot_json
                        }
                        return (
                          <Box
                            key={e.id}
                            sx={{
                              p: 2,
                              border: 1,
                              borderColor: 'divider',
                              borderRadius: 1,
                              bgcolor: 'background.paper',
                            }}
                          >
                            <Stack
                              direction="row"
                              spacing={1}
                              alignItems="center"
                              flexWrap="wrap"
                              sx={{ mb: 1 }}
                            >
                              {e.from_state ? (
                                <Chip label={e.from_state} size="small" variant="outlined" />
                              ) : (
                                <Chip label="—" size="small" variant="outlined" />
                              )}
                              <Typography variant="body2" color="text.secondary">→</Typography>
                              <Chip label={e.to_state} size="small" color="primary" />
                              {humanAction && (
                                <Chip label={humanAction} size="small" variant="outlined" />
                              )}
                            </Stack>
                            <Stack
                              direction="row"
                              spacing={2}
                              flexWrap="wrap"
                              sx={{ color: 'text.secondary', fontSize: 13, mb: notes ? 1 : 0 }}
                            >
                              <Typography variant="caption">
                                {formatDateTimeDMY(e.created_at)}
                              </Typography>
                              {e.actor_id != null && (
                                <Typography variant="caption">
                                  User #{String(e.actor_id)}
                                </Typography>
                              )}
                            </Stack>
                            {notes && (
                              <Box
                                sx={{
                                  mt: 1,
                                  p: 1.5,
                                  bgcolor: 'grey.50',
                                  borderRadius: 1,
                                  borderLeft: 3,
                                  borderColor: 'primary.main',
                                }}
                              >
                                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5, fontWeight: 600 }}>
                                  Notes
                                </Typography>
                                <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
                                  {notes}
                                </Typography>
                              </Box>
                            )}
                          </Box>
                        );
                      })}
                    </Stack>
                  )}
                </CardContent>
              </Card>
            </Stack>
          </TabPanel>

          {/* Tab 8: OCR Results */}
          {canAccessOcr && (
            <TabPanel value={currentTab} index={7}>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
                <Typography variant="h6">OCR Results</Typography>
                <Button
                  variant="outlined"
                  size="small"
                  startIcon={<PlayArrowIcon />}
                  onClick={() => retryAllOcrMutation.mutate()}
                  disabled={!ocrEnabled || retryAllOcrMutation.isPending || !application}
                >
                  Retry All OCR
                </Button>
              </Stack>
              
              {!ocrEnabled && (
                <Alert severity="info" sx={{ mb: 2 }}>
                  OCR processing is currently disabled. The "Retry All OCR" button will not function until OCR is re-enabled in System Settings.
                </Alert>
              )}
              
              {ocrLoading ? (
                <Box sx={{ display: 'flex', justifyContent: 'center', p: 3 }}>
                  <CircularProgress />
                </Box>
              ) : ocrData ? (
                <Stack spacing={3}>
                  {/* Summary Cards */}
                  <Stack direction="row" spacing={2}>
                    <Card sx={{ flex: 1 }}>
                      <CardContent>
                        <Typography color="text.secondary" gutterBottom>Total Documents</Typography>
                        <Typography variant="h5">{ocrData.totalDocuments}</Typography>
                      </CardContent>
                    </Card>
                    <Card sx={{ flex: 1 }}>
                      <CardContent>
                        <Typography color="text.secondary" gutterBottom>Processed</Typography>
                        <Typography variant="h5" color="success.main">{ocrData.processedDocuments}</Typography>
                      </CardContent>
                    </Card>
                    <Card sx={{ flex: 1 }}>
                      <CardContent>
                        <Typography color="text.secondary" gutterBottom>Pending</Typography>
                        <Typography variant="h5" color="warning.main">{ocrData.pendingDocuments}</Typography>
                      </CardContent>
                    </Card>
                    <Card sx={{ flex: 1 }}>
                      <CardContent>
                        <Typography color="text.secondary" gutterBottom>Failed</Typography>
                        <Typography variant="h5" color="error.main">{ocrData.failedDocuments}</Typography>
                      </CardContent>
                    </Card>
                  </Stack>

                  {/* Document List with OCR Results */}
                  {ocrData.documents.map(doc => (
                    <Box key={doc.documentId}>
                      <Typography variant="subtitle1" sx={{ mb: 1, fontWeight: 600 }}>
                        {formatDocumentLabel(doc.documentKey)}
                      </Typography>
                      {doc.ocr ? (
                        <OcrResultsPanel 
                          ocr={doc.ocr} 
                          onRetry={() => retryOcrMutation.mutate({ documentId: doc.documentId })}
                        />
                      ) : (
                        <Alert severity="info">No OCR data available for this document</Alert>
                      )}
                    </Box>
                  ))}
                </Stack>
              ) : (
                <Alert severity="info">No OCR data available</Alert>
              )}
            </TabPanel>
          )}
        </Paper>

        {/* Approve Dialog */}
        <Dialog open={approveDialogOpen} onClose={() => setApproveDialogOpen(false)} maxWidth="sm" fullWidth>
          <DialogTitle>{isOverdraft ? 'Approve Application with Facility Terms' : 'Approve Application with Loan Terms'}</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ mt: 1 }}>
              <TextField
                label={isOverdraft ? 'Approved Limit (N$)' : 'Approved Loan Amount (N$)'}
                type="number"
                required
                fullWidth
                value={approvalData.approved_amount}
                onChange={(e) => setApprovalData({ ...approvalData, approved_amount: e.target.value })}
                inputProps={{ min: 0, step: 100 }}
                helperText={isOverdraft ? 'The approved overdraft limit' : 'The approved loan amount'}
              />
              <TextField
                label="Interest Rate (% per annum)"
                type="number"
                required
                fullWidth
                value={approvalData.interest_rate}
                onChange={(e) => setApprovalData({ ...approvalData, interest_rate: e.target.value })}
                inputProps={{ min: 0, max: 100, step: 0.1 }}
                helperText="Annual interest rate"
              />
              {!isOverdraft && (
              <TextField
                label="Loan Term (Months)"
                type="number"
                required
                fullWidth
                value={approvalData.loan_term_months}
                onChange={(e) => setApprovalData({ ...approvalData, loan_term_months: e.target.value })}
                inputProps={{ min: 1, max: 240, step: 1 }}
                helperText="Repayment period in months"
              />
              )}
              {!isOverdraft && approvalData.monthly_payment && (
                <Alert severity="info">
                  <Typography variant="body2">
                    <strong>Calculated Monthly Payment:</strong> N$ {parseFloat(approvalData.monthly_payment).toLocaleString('en-NA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </Typography>
                </Alert>
              )}
              <TextField
                label="Offer Expiry Date"
                type="date"
                required
                fullWidth
                value={approvalData.offer_expires_at}
                onChange={(e) => setApprovalData({ ...approvalData, offer_expires_at: e.target.value })}
                inputProps={{ min: new Date(Date.now() + 86400000).toISOString().slice(0, 10) }}
                helperText="Last date the client can accept the offer"
                slotProps={{ inputLabel: { shrink: true } }}
              />
              <TextField
                fullWidth
                multiline
                rows={3}
                label="Admin Notes (Optional)"
                value={approvalData.notes}
                onChange={(e) => setApprovalData({ ...approvalData, notes: e.target.value })}
                placeholder="All documents verified, income confirmed..."
              />
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setApproveDialogOpen(false)} disabled={approveMutation.isPending || createOfferMutation.isPending}>
              Cancel
            </Button>
            <Button
              variant="contained"
              color="success"
              onClick={handleApprove}
              disabled={(approveMutation.isPending || createOfferMutation.isPending) || !approvalData.approved_amount || !approvalData.interest_rate || (!isOverdraft && !approvalData.loan_term_months) || !approvalData.offer_expires_at}
            >
              {(approveMutation.isPending || createOfferMutation.isPending) ? 'Processing...' : (['APPROVED', 'UNDER_REVIEW'].includes(data?.application?.status) ? 'Create Offer' : 'Approve with Terms')}
            </Button>
          </DialogActions>
        </Dialog>

        {/* Decline Dialog */}
        <Dialog open={declineDialogOpen} onClose={() => setDeclineDialogOpen(false)} maxWidth="sm" fullWidth>
          <DialogTitle>Decline Application</DialogTitle>
          <DialogContent>
            <Typography variant="body2" sx={{ mb: 2 }}>
              Please provide a reason for declining this application. This will be visible to the client and agent.
            </Typography>
            <Stack spacing={2}>
              <TextField
                fullWidth
                required
                label="Decline Reason"
                value={declineReason}
                onChange={(e) => setDeclineReason(e.target.value)}
                placeholder="Insufficient proof of income"
              />
              <TextField
                fullWidth
                multiline
                rows={4}
                label="Additional Notes (Optional)"
                value={declineNotes}
                onChange={(e) => setDeclineNotes(e.target.value)}
                placeholder="Client needs to provide 3 months bank statements..."
              />
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDeclineDialogOpen(false)} disabled={transitionMutation.isPending}>
              Cancel
            </Button>
            <Button
              variant="contained"
              color="error"
              onClick={handleDecline}
              disabled={transitionMutation.isPending}
            >
              {transitionMutation.isPending ? 'Declining...' : 'Decline Application'}
            </Button>
          </DialogActions>
        </Dialog>

        {/* Generic Transition Dialog (for workflow actions like Complete / Flag for Corrections) */}
        <Dialog 
          open={transitionDialogOpen} 
          onClose={() => {
            setTransitionDialogOpen(false);
            setSelectedTransition(null);
            setTransitionNotes('');
          }} 
          maxWidth="sm" 
          fullWidth
        >
          <DialogTitle>
            {selectedTransition?.action === 'flag_for_correction'
              ? 'Flag for Corrections'
              : selectedTransition?.label || selectedTransition?.action || `Transition to ${selectedTransition?.to}`}
          </DialogTitle>
          <DialogContent>
            <Typography variant="body2" sx={{ mb: 2 }}>
              {selectedTransition?.action === 'flag_for_correction'
                ? 'The application will be sent back to the agent for corrections. The agent will be notified with the reason you provide below.'
                : `Are you sure you want to ${selectedTransition?.action || `move this application to ${selectedTransition?.to}`}?`}
            </Typography>
            <TextField
              fullWidth
              multiline
              rows={4}
              label={selectedTransition?.action === 'flag_for_correction' ? 'Correction reason (required)' : 'Notes (Optional)'}
              required={selectedTransition?.action === 'flag_for_correction'}
              value={transitionNotes}
              onChange={(e) => setTransitionNotes(e.target.value)}
              placeholder={
                selectedTransition?.action === 'flag_for_correction'
                  ? 'Describe what the agent must correct...'
                  : 'Add any notes about this action...'
              }
              error={selectedTransition?.action === 'flag_for_correction' && transitionNotes.trim().length === 0}
              helperText={
                selectedTransition?.action === 'flag_for_correction' && transitionNotes.trim().length === 0
                  ? 'A correction reason is required'
                  : undefined
              }
            />
          </DialogContent>
          <DialogActions>
            <Button 
              onClick={() => {
                setTransitionDialogOpen(false);
                setSelectedTransition(null);
                setTransitionNotes('');
              }} 
              disabled={transitionMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="contained"
              color={selectedTransition?.action === 'flag_for_correction' ? 'warning' : 'primary'}
              onClick={handleTransition}
              disabled={
                transitionMutation.isPending ||
                (selectedTransition?.action === 'flag_for_correction' && !transitionNotes.trim())
              }
            >
              {transitionMutation.isPending
                ? 'Processing...'
                : selectedTransition?.action === 'flag_for_correction'
                  ? 'Flag for Corrections'
                  : 'Confirm'}
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    </AdminLayout>
  );
}

function formatDocumentLabel(key: string): string {
  return key.split('_').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

export default ApplicationReviewPage;

