import { useState, useMemo, useCallback, type ChangeEvent } from 'react';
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
  CircularProgress,
  Paper,
  List,
  ListItem,
  ListItemText,
  ListItemIcon,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  IconButton,
  Tooltip,
  LinearProgress,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Snackbar,
} from '@mui/material';
import {
  ArrowBack,
  CheckCircle,
  Warning,
  ExpandMore,
  Edit,
  CloudUpload,
  Visibility as VisibilityIcon,
  InsertDriveFile,
  Cancel as CancelIcon,
} from '@mui/icons-material';
import { AgentApi, ApplicationsApi, DocumentsApi, UploadsApi } from '../lib/api';
import { ErrorDisplay } from '../components/ErrorDisplay';
import { OcrSuggestionsPanel, type OcrSuggestion } from '../components/OcrSuggestionsPanel';
import { mapOcrToFormFields, isOcrSupported } from '../lib/ocrFieldMappings';
import { useNotificationHelpers } from '../contexts/NotificationContext';
import { useOcrStatus } from '../hooks/useOcrStatus';
import logger from '../lib/logger';

interface ApplicationDetail {
  id: string;
  status: string;
  submitted_at?: string;
  created_at: string;
  updated_at: string;
  notes?: string;
  client_id: string;
  client_email: string;
  client_phone: string;
  product_id: string;
  product_name: string;
  product_key: string;
  answers: Record<string, any>;
}

interface FormField {
  key: string;
  label: string;
  type: string;
  required?: boolean;
  visibleWhen?: any;
}

interface FormSection {
  key: string;
  title: string;
  fields: FormField[];
}

interface FormSchema {
  sections: FormSection[];
  documents?: Array<{
    key: string;
    label: string;
    required: boolean;
    accept?: string[];
    maxSizeMB?: number;
  }>;
}

interface ApplicationDocument {
  id: number;
  doc_key: string;
  mime_type: string;
  size_bytes: number;
  uploaded_at: string;
}

// Helper to format file size
function formatFileSize(bytes: number): string {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

// Helper to format accepted types
function prettyAccept(accept?: string[]) {
  if (!accept || accept.length === 0) return 'Any';
  return accept.map((a) => (a.startsWith('image/') ? a.replace('image/', '').toUpperCase() : a.split('/')[1]?.toUpperCase() || a)).join(', ');
}

export default function AgentApplicationDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // Cancel dialog state
  const [cancelDialog, setCancelDialog] = useState<{ open: boolean; reason: string; notes: string }>({
    open: false,
    reason: '',
    notes: '',
  });
  const [isCancelling, setIsCancelling] = useState(false);
  const [snackbar, setSnackbar] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({
    open: false,
    message: '',
    severity: 'success',
  });
  const [ocrSuggestions, setOcrSuggestions] = useState<Record<string, OcrSuggestion>>({});
  const { showSuccess, showInfo } = useNotificationHelpers();

  // Fetch application data
  const appQuery = useQuery({
    queryKey: ['agentApp', id],
    queryFn: async () => {
      const { data } = await AgentApi.getApplication(id!);
      return (data.application || data) as ApplicationDetail;
    },
    enabled: !!id,
  });

  // Fetch form schema
  const formQuery = useQuery({
    queryKey: ['agentForm', appQuery.data?.product_key],
    queryFn: async () => {
      if (!appQuery.data?.product_key) return null;
      const { data } = await AgentApi.getForm(appQuery.data.product_key);
      return (data.schema || data) as FormSchema;
    },
    enabled: !!appQuery.data?.product_key,
  });

  // Fetch application documents
  const documentsQuery = useQuery({
    queryKey: ['appDocuments', id],
    queryFn: async () => {
      const { data } = await ApplicationsApi.listDocuments(id!);
      return (Array.isArray(data) ? data : []) as ApplicationDocument[];
    },
    enabled: !!id,
  });

  // Calculate completion status
  const completionStatus = useMemo(() => {
    if (!formQuery.data?.sections || !appQuery.data?.answers) {
      return { total: 0, completed: 0, missing: [] as string[] };
    }

    let total = 0;
    let completed = 0;
    const missing: string[] = [];
    const answers = appQuery.data.answers;

    formQuery.data.sections.forEach((section) => {
      section.fields.forEach((field) => {
        // Check if field is conditionally visible
        if (field.visibleWhen) {
          const dependentValue = answers[field.visibleWhen.field];
          if (dependentValue !== field.visibleWhen.equals) {
            return; // Skip this field as it's not visible
          }
        }

        if (field.required) {
          total++;
          const value = answers[`${section.key}.${field.key}`] || answers[field.key];
          if (value !== undefined && value !== null && value !== '') {
            completed++;
          } else {
            missing.push(`${section.title}: ${field.label}`);
          }
        }
      });
    });

    return { total, completed, missing };
  }, [formQuery.data, appQuery.data]);

  const getStatusColor = (status: string) => {
    switch (status.toUpperCase()) {
      case 'DRAFT':
        return 'warning';
      case 'SUBMITTED':
        return 'info';
      case 'APPROVED':
      case 'ONBOARDED':
        return 'success';
      case 'REJECTED':
      case 'CANCELLED':
        return 'error';
      case 'UNDER_REVIEW':
        return 'info';
      default:
        return 'default';
    }
  };

  const formatValue = (value: any, field: FormField): string => {
    if (value === undefined || value === null || value === '') return '-';
    
    if (field.type === 'boolean') {
      return value ? 'Yes' : 'No';
    }
    
    if (field.type === 'date' && typeof value === 'string') {
      return new Date(value).toLocaleDateString();
    }
    
    return String(value);
  };

  const isFieldVisible = (field: FormField, answers: Record<string, any>): boolean => {
    if (!field.visibleWhen) return true;
    
    const dependentValue = answers[field.visibleWhen.field];
    return dependentValue === field.visibleWhen.equals;
  };

  const handleCancelClick = () => {
    setCancelDialog({ open: true, reason: '', notes: '' });
  };

  const handleCancelConfirm = async () => {
    if (!cancelDialog.reason.trim() || cancelDialog.reason.trim().length < 10) {
      setSnackbar({
        open: true,
        message: 'Please provide a reason (minimum 10 characters)',
        severity: 'error',
      });
      return;
    }

    setIsCancelling(true);
    try {
      await AgentApi.cancelApplication(id!, {
        reason: cancelDialog.reason.trim(),
        notes: cancelDialog.notes.trim() || undefined,
      });

      setSnackbar({
        open: true,
        message: 'Application cancelled successfully',
        severity: 'success',
      });

      setCancelDialog({ open: false, reason: '', notes: '' });

      // Refresh application data
      queryClient.invalidateQueries({ queryKey: ['agentApp', id] });
      queryClient.invalidateQueries({ queryKey: ['agentApplications'] });
      queryClient.invalidateQueries({ queryKey: ['clientApplications'] });

      // Navigate back after a brief delay
      setTimeout(() => {
        navigate(-1);
      }, 1500);
    } catch (error: any) {
      setSnackbar({
        open: true,
        message: error.response?.data?.message || 'Failed to cancel application',
        severity: 'error',
      });
    } finally {
      setIsCancelling(false);
    }
  };

  const handleCancelDialogClose = () => {
    if (!isCancelling) {
      setCancelDialog({ open: false, reason: '', notes: '' });
    }
  };

  // OCR suggestion handlers
  const handleOcrComplete = useCallback((docKey: string, ocrResults: Record<string, { text: string; confidence?: number }>) => {
    if (!isOcrSupported(docKey)) {
      logger.debug('OCR', 'Document type not supported for auto-fill', { docKey });
      return;
    }
    const mappedFields = mapOcrToFormFields(docKey, ocrResults);
    const suggestionCount = Object.keys(mappedFields).length;

    if (suggestionCount > 0) {
      const suggestions: Record<string, OcrSuggestion> = {};
      Object.entries(mappedFields).forEach(([formFieldKey, data]) => {
        suggestions[formFieldKey] = {
          formFieldKey,
          value: data.value,
          confidence: data.confidence,
          source: data.source
        };
      });
      setOcrSuggestions(prev => ({ ...prev, ...suggestions }));
      showInfo(
        'Document Analyzed',
        `Found ${suggestionCount} field${suggestionCount !== 1 ? 's' : ''} to pre-fill. Review suggestions below.`
      );
      logger.application('OCR suggestions available', { docKey, count: suggestionCount });
    }
  }, [showInfo]);

  const handleApplySingleSuggestion = async (fieldKey: string) => {
    const suggestion = ocrSuggestions[fieldKey];
    if (!suggestion || !id) return;

    try {
      // Update via API
      await AgentApi.updateApplication(id, { answers: { [fieldKey]: suggestion.value } });
      
      // Invalidate queries to refresh data
      queryClient.invalidateQueries({ queryKey: ['agentApp', id] });
      
      // Remove from suggestions
      setOcrSuggestions(prev => {
        const next = { ...prev };
        delete next[fieldKey];
        return next;
      });

      showSuccess('Applied', `Field "${fieldKey}" updated successfully`);
    } catch (err) {
      logger.error('OCR', 'Failed to apply suggestion', { fieldKey, error: err });
    }
  };

  const handleApplyAllSuggestions = async () => {
    if (!id || Object.keys(ocrSuggestions).length === 0) return;

    try {
      const updates: Record<string, any> = {};
      Object.entries(ocrSuggestions).forEach(([key, suggestion]) => {
        updates[key] = suggestion.value;
      });

      await AgentApi.updateApplication(id, { answers: updates });
      queryClient.invalidateQueries({ queryKey: ['agentApp', id] });
      
      setOcrSuggestions({});
      showSuccess('Applied All', `${Object.keys(updates).length} fields updated successfully`);
    } catch (err) {
      logger.error('OCR', 'Failed to apply all suggestions', { error: err });
    }
  };

  const handleDismissAllSuggestions = () => {
    setOcrSuggestions({});
  };

  if (appQuery.isLoading || formQuery.isLoading) {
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
  const schema = formQuery.data;
  const answers = app.answers || {};

  return (
    <Box>
      {/* Header */}
      <Box sx={{ mb: 3, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <Box>
          <Button
            startIcon={<ArrowBack />}
            onClick={() => navigate(-1)}
            sx={{ mb: 2 }}
          >
            Back
          </Button>
          <Typography variant="h4" sx={{ fontWeight: 700 }}>
            Application #{app.id}
          </Typography>
          <Typography variant="body1" color="text.secondary">
            {app.product_name}
          </Typography>
        </Box>
        <Stack direction="row" spacing={2} alignItems="center">
          <Chip
            label={app.status}
            color={getStatusColor(app.status) as any}
            size="medium"
          />
          {app.status === 'DRAFT' && (
            <>
              <Button
                variant="contained"
                startIcon={<Edit />}
                onClick={() => navigate(`/agent/applications/${app.id}/edit`)}
              >
                Continue Editing
              </Button>
              <Button
                variant="outlined"
                color="error"
                startIcon={<CancelIcon />}
                onClick={handleCancelClick}
              >
                Cancel Application
              </Button>
            </>
          )}
          {['SUBMITTED', 'UNDER_REVIEW'].includes(app.status) && (
            <Button
              variant="outlined"
              color="error"
              startIcon={<CancelIcon />}
              onClick={handleCancelClick}
            >
              Cancel Application
            </Button>
          )}
        </Stack>
      </Box>

      <Box sx={{ display: 'flex', flexDirection: { xs: 'column', md: 'row' }, gap: 3 }}>
        {/* Left Column - Application Info & Progress */}
        <Box sx={{ flexBasis: { xs: '100%', md: '33%' }, flexShrink: 0 }}>
          <Stack spacing={2}>
            {/* Application Details Card */}
            <Card>
              <CardContent>
                <Typography variant="h6" gutterBottom>
                  Application Details
                </Typography>
                <Divider sx={{ my: 2 }} />
                <Stack spacing={2}>
                  <Box>
                    <Typography variant="caption" color="text.secondary">
                      Client
                    </Typography>
                    <Typography variant="body2">{app.client_email}</Typography>
                    {app.client_phone && (
                      <Typography variant="body2" color="text.secondary">
                        {app.client_phone}
                      </Typography>
                    )}
                  </Box>
                  <Box>
                    <Typography variant="caption" color="text.secondary">
                      Created
                    </Typography>
                    <Typography variant="body2">
                      {new Date(app.created_at).toLocaleString()}
                    </Typography>
                  </Box>
                  {app.submitted_at && (
                    <Box>
                      <Typography variant="caption" color="text.secondary">
                        Submitted
                      </Typography>
                      <Typography variant="body2">
                        {new Date(app.submitted_at).toLocaleString()}
                      </Typography>
                    </Box>
                  )}
                  {app.notes && (
                    <Box>
                      <Typography variant="caption" color="text.secondary">
                        Notes
                      </Typography>
                      <Typography variant="body2">{app.notes}</Typography>
                    </Box>
                  )}
                </Stack>
              </CardContent>
            </Card>

            {/* Completion Progress Card */}
            <Card>
              <CardContent>
                <Typography variant="h6" gutterBottom>
                  Completion Progress
                </Typography>
                <Divider sx={{ my: 2 }} />
                <Box sx={{ mb: 2 }}>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 1 }}>
                    <Typography variant="body2" color="text.secondary">
                      Completed Fields
                    </Typography>
                    <Typography variant="body2" fontWeight="bold">
                      {completionStatus.completed} / {completionStatus.total}
                    </Typography>
                  </Box>
                  <Box
                    sx={{
                      height: 8,
                      bgcolor: 'grey.200',
                      borderRadius: 1,
                      overflow: 'hidden',
                    }}
                  >
                    <Box
                      sx={{
                        height: '100%',
                        width: `${(completionStatus.completed / completionStatus.total) * 100}%`,
                        bgcolor:
                          completionStatus.completed === completionStatus.total
                            ? 'success.main'
                            : 'warning.main',
                        transition: 'width 0.3s',
                      }}
                    />
                  </Box>
                </Box>

                {completionStatus.missing.length > 0 && (
                  <Alert severity="warning" sx={{ mt: 2 }}>
                    <Typography variant="body2" fontWeight="bold" gutterBottom>
                      Missing Required Fields ({completionStatus.missing.length})
                    </Typography>
                    <List dense>
                      {completionStatus.missing.slice(0, 5).map((field, index) => (
                        <ListItem key={index} sx={{ py: 0 }}>
                          <ListItemIcon sx={{ minWidth: 32 }}>
                            <Warning fontSize="small" color="warning" />
                          </ListItemIcon>
                          <ListItemText
                            primary={field}
                            primaryTypographyProps={{ variant: 'caption' }}
                          />
                        </ListItem>
                      ))}
                      {completionStatus.missing.length > 5 && (
                        <Typography variant="caption" color="text.secondary" sx={{ pl: 4 }}>
                          ... and {completionStatus.missing.length - 5} more
                        </Typography>
                      )}
                    </List>
                  </Alert>
                )}

                {completionStatus.completed === completionStatus.total && (
                  <Alert severity="success" icon={<CheckCircle />}>
                    All required fields completed!
                  </Alert>
                )}
              </CardContent>
            </Card>
          </Stack>
        </Box>

        {/* Right Column - Form Sections */}
        <Box sx={{ flex: 1, minWidth: 0 }}>
          {!schema ? (
            <Alert severity="info">
              Form schema not available. Showing raw answers.
              <pre style={{ marginTop: 8, fontSize: 12 }}>
                {JSON.stringify(answers, null, 2)}
              </pre>
            </Alert>
          ) : (
            <Stack spacing={2}>
              {schema.sections.map((section) => {
                const visibleFields = section.fields.filter((field) =>
                  isFieldVisible(field, answers)
                );

                if (visibleFields.length === 0) return null;

                const sectionCompleted = visibleFields
                  .filter((f) => f.required)
                  .every((f) => {
                    const value = answers[`${section.key}.${f.key}`] || answers[f.key];
                    return value !== undefined && value !== null && value !== '';
                  });

                return (
                  <Accordion key={section.key} defaultExpanded>
                    <AccordionSummary expandIcon={<ExpandMore />}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, width: '100%' }}>
                        {sectionCompleted ? (
                          <CheckCircle color="success" />
                        ) : (
                          <Warning color="warning" />
                        )}
                        <Typography variant="h6" sx={{ flex: 1 }}>
                          {section.title}
                        </Typography>
                      </Box>
                    </AccordionSummary>
                    <AccordionDetails>
                      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2 }}>
                        {visibleFields.map((field) => {
                          const value =
                            answers[`${section.key}.${field.key}`] || answers[field.key];
                          const hasValue = value !== undefined && value !== null && value !== '';

                          return (
                            <Box key={field.key}>
                              <Paper
                                variant="outlined"
                                sx={{
                                  p: 2,
                                  bgcolor: hasValue ? 'background.paper' : 'grey.50',
                                  borderColor: !hasValue && field.required ? 'warning.main' : 'divider',
                                }}
                              >
                                <Typography variant="caption" color="text.secondary" display="block">
                                  {field.label}
                                  {field.required && (
                                    <Typography component="span" color="error.main">
                                      {' '}*
                                    </Typography>
                                  )}
                                </Typography>
                                <Typography
                                  variant="body2"
                                  sx={{
                                    fontWeight: hasValue ? 500 : 400,
                                    color: hasValue ? 'text.primary' : 'text.disabled',
                                    fontStyle: !hasValue ? 'italic' : 'normal',
                                  }}
                                >
                                  {formatValue(value, field)}
                                </Typography>
                              </Paper>
                            </Box>
                          );
                        })}
                      </Box>
                    </AccordionDetails>
                  </Accordion>
                );
              })}

              {/* OCR Suggestions Panel */}
              {Object.keys(ocrSuggestions).length > 0 && (
                <Box sx={{ mb: 2 }}>
                  <OcrSuggestionsPanel
                    suggestions={ocrSuggestions}
                    currentValues={answers}
                    onApplySingle={handleApplySingleSuggestion}
                    onApplyAll={handleApplyAllSuggestions}
                    onDismissAll={handleDismissAllSuggestions}
                  />
                </Box>
              )}

              {/* Documents Section */}
              {schema.documents && schema.documents.length > 0 && (
                <Accordion defaultExpanded>
                  <AccordionSummary expandIcon={<ExpandMore />}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, width: '100%' }}>
                      <InsertDriveFile color="primary" />
                      <Typography variant="h6">Documents</Typography>
                      <Chip
                        size="small"
                        label={`${documentsQuery.data?.length || 0} / ${schema.documents.length}`}
                        color={
                          documentsQuery.data?.length === schema.documents.length
                            ? 'success'
                            : 'warning'
                        }
                      />
                    </Box>
                  </AccordionSummary>
                  <AccordionDetails>
                    <Stack spacing={2}>
                      {schema.documents.map((docDef) => {
                        const uploadedDoc = documentsQuery.data?.find(
                          (d) => d.doc_key === docDef.key
                        );
                        return (
                          <DocumentRow
                            key={docDef.key}
                            applicationId={id!}
                            docDef={docDef}
                            uploadedDoc={uploadedDoc}
                            onUploadSuccess={() => {
                              queryClient.invalidateQueries({ queryKey: ['appDocuments', id] });
                            }}
                            onOcrComplete={handleOcrComplete}
                          />
                        );
                      })}
                      {documentsQuery.isLoading && <LinearProgress />}
                    </Stack>
                  </AccordionDetails>
                </Accordion>
              )}
            </Stack>
          )}
        </Box>
      </Box>

      {/* Cancel Confirmation Dialog */}
      <Dialog
        open={cancelDialog.open}
        onClose={handleCancelDialogClose}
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
            sx={{ mb: 2 }}
            disabled={isCancelling}
            helperText="Minimum 10 characters required"
          />
          <TextField
            fullWidth
            label="Additional Notes (Optional)"
            placeholder="Any additional information about the cancellation"
            value={cancelDialog.notes}
            onChange={(e) =>
              setCancelDialog((prev) => ({ ...prev, notes: e.target.value }))
            }
            multiline
            rows={2}
            disabled={isCancelling}
          />
        </DialogContent>
        <DialogActions>
          <Button 
            onClick={handleCancelDialogClose} 
            disabled={isCancelling}
            variant="outlined"
          >
            No, Keep Application
          </Button>
          <Button
            onClick={handleCancelConfirm}
            color="error"
            variant="contained"
            disabled={isCancelling || !cancelDialog.reason.trim() || cancelDialog.reason.trim().length < 10}
            startIcon={isCancelling ? <CircularProgress size={20} /> : <CancelIcon />}
          >
            {isCancelling ? 'Cancelling...' : 'Yes, Cancel Application'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Success/Error Snackbar */}
      <Snackbar
        open={snackbar.open}
        autoHideDuration={6000}
        onClose={() => setSnackbar((prev) => ({ ...prev, open: false }))}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert
          onClose={() => setSnackbar((prev) => ({ ...prev, open: false }))}
          severity={snackbar.severity}
          sx={{ width: '100%' }}
        >
          {snackbar.message}
        </Alert>
      </Snackbar>
    </Box>
  );
}

// Document upload component
interface DocumentRowProps {
  applicationId: string;
  docDef: {
    key: string;
    label: string;
    required: boolean;
    accept?: string[];
    maxSizeMB?: number;
  };
  uploadedDoc?: ApplicationDocument;
  onUploadSuccess: () => void;
  onOcrComplete?: (docKey: string, ocrResults: Record<string, { text: string; confidence?: number }>) => void;
}

function DocumentRow({ applicationId, docDef, uploadedDoc, onUploadSuccess, onOcrComplete }: DocumentRowProps) {
  const [uploadStatus, setUploadStatus] = useState<'idle' | 'uploading' | 'success' | 'error'>('idle');
  const [errorDetails, setErrorDetails] = useState<any>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [documentId, setDocumentId] = useState<number | null>(uploadedDoc?.id || null);
  const { showInfo, showError: showNotificationError } = useNotificationHelpers();

  const isUploaded = !!uploadedDoc;

  // OCR polling for supported document types
  useOcrStatus(
    applicationId,
    documentId || 0,
    {
      autoStart: documentId !== null && isOcrSupported(docDef.key),
      stopOnComplete: true,
      onComplete: (result) => {
        if (result.queryResults && onOcrComplete) {
          onOcrComplete(docDef.key, result.queryResults);
        }
      },
      onError: (error) => {
        logger.error('OCR', 'OCR processing failed', { docKey: docDef.key, error: error.message });
        showNotificationError(
          'Document Analysis Failed',
          error.message
        );
      }
    }
  );

  async function handleFile(e: ChangeEvent<HTMLInputElement>) {
    if (!e.target.files || e.target.files.length === 0) return;
    const file = e.target.files[0];

    // Reset status
    setUploadStatus('uploading');
    setErrorDetails(null);
    setUploadProgress(0);

    try {
      // Validation: size
      if (docDef.maxSizeMB && file.size > docDef.maxSizeMB * 1024 * 1024) {
        throw new Error(`File too large. Max ${docDef.maxSizeMB}MB`);
      }

      // Validation: type
      if (Array.isArray(docDef.accept) && docDef.accept.length > 0 && !docDef.accept.includes(file.type)) {
        // Allow common JPEG aliases
        const ok = docDef.accept.includes('image/jpeg') && (file.type === 'image/jpg' || file.type === 'image/jpeg');
        if (!ok) {
          throw new Error(`Invalid file type. Allowed: ${prettyAccept(docDef.accept)}`);
        }
      }

      // Simulate progress for UX
      setUploadProgress(30);

      // Upload file
      const uploadRes = await UploadsApi.uploadLocal(file);
      const { tempId, mimeType, sizeBytes } = uploadRes;

      setUploadProgress(70);

      // Convert tempId to number (backend validation expects number)
      const tempIdNum = typeof tempId === 'string' ? parseInt(tempId, 10) : tempId;

      // Register document
      const reg = await DocumentsApi.register(applicationId, {
        docKey: docDef.key,
        tempId: tempIdNum,
        mimeType,
        sizeBytes,
      });

      setUploadProgress(100);
      setUploadStatus('success');
      
      // Set document ID for OCR polling
      const id = reg?.data?.applicationDocumentId;
      if (id) {
        setDocumentId(id);
        console.log(`${docDef.label} uploaded (ID ${id})`);
        if (isOcrSupported(docDef.key)) {
          showInfo(
            'Document Uploaded',
            'Analyzing document for auto-fill...'
          );
        }
      }
      
      onUploadSuccess();
    } catch (err: any) {
      setUploadStatus('error');
      setErrorDetails(err);
    }
  }

  async function handleView() {
    if (!uploadedDoc) return;
    try {
      const response = await ApplicationsApi.viewDocument(applicationId, uploadedDoc.id);
      const blob = new Blob([response.data], { type: uploadedDoc.mime_type });
      const url = window.URL.createObjectURL(blob);
      window.open(url, '_blank');
    } catch (err) {
      console.error('Failed to view document:', err);
    }
  }

  return (
    <Paper
      variant="outlined"
      sx={{
        p: 2,
        borderColor:
          uploadStatus === 'error'
            ? 'error.main'
            : isUploaded || uploadStatus === 'success'
            ? 'success.main'
            : 'divider',
        bgcolor:
          isUploaded || uploadStatus === 'success'
            ? 'success.50'
            : uploadStatus === 'error'
            ? 'error.50'
            : 'background.paper',
      }}
    >
      <Stack spacing={2}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
          <Box sx={{ flex: 1 }}>
            <Typography variant="body1" sx={{ fontWeight: 500 }}>
              {docDef.label}
            </Typography>
            <Stack direction="row" flexWrap="wrap" spacing={1} sx={{ mt: 0.5 }}>
              {docDef.required && <Chip size="small" color="error" label="Required" />}
              {docDef.accept && <Chip size="small" variant="outlined" label={prettyAccept(docDef.accept)} />}
              {docDef.maxSizeMB && <Chip size="small" variant="outlined" label={`≤ ${docDef.maxSizeMB}MB`} />}
              {uploadStatus === 'uploading' && <Chip size="small" color="info" label="Uploading..." />}
              {(isUploaded || uploadStatus === 'success') && <Chip size="small" color="success" label="Uploaded" />}
              {uploadStatus === 'error' && <Chip size="small" color="error" label="Upload Failed" />}
            </Stack>
            {isUploaded && (
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                {formatFileSize(uploadedDoc.size_bytes)} • {new Date(uploadedDoc.uploaded_at).toLocaleString()}
              </Typography>
            )}
          </Box>
          <Stack direction="row" spacing={1}>
            {isUploaded && (
              <Tooltip title="View Document">
                <IconButton size="small" color="primary" onClick={handleView}>
                  <VisibilityIcon />
                </IconButton>
              </Tooltip>
            )}
            <Button
              variant={isUploaded ? 'outlined' : 'contained'}
              component="label"
              disabled={uploadStatus === 'uploading'}
              color={uploadStatus === 'error' ? 'error' : isUploaded ? 'success' : 'primary'}
              startIcon={<CloudUpload />}
              size="small"
            >
              {uploadStatus === 'uploading' ? 'Uploading...' : isUploaded ? 'Replace' : 'Upload'}
              <input
                type="file"
                hidden
                onChange={handleFile}
                accept={Array.isArray(docDef.accept) ? docDef.accept.join(',') : undefined}
              />
            </Button>
          </Stack>
        </Box>

        {uploadStatus === 'uploading' && (
          <Box>
            <LinearProgress variant="determinate" value={uploadProgress} />
            <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5 }}>
              {uploadProgress}% complete
            </Typography>
          </Box>
        )}

        {errorDetails && <ErrorDisplay error={errorDetails} />}
      </Stack>
    </Paper>
  );
}
