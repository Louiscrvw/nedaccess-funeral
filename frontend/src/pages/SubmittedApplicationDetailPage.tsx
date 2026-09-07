import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { ApplicationsApi, AdminApi } from '../lib/api';
import { formatErrorMessage } from '../lib/errorUtils';
import { Box, Typography, Stack, Divider, Chip, Card, CardContent, Button, Avatar, Tooltip, Container, Skeleton, Table, TableBody, TableRow, TableCell, Alert, AlertTitle, Dialog, DialogTitle, DialogContent, DialogContentText, DialogActions } from '@mui/material';
import DescriptionIcon from '@mui/icons-material/Description';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import LocalOfferIcon from '@mui/icons-material/LocalOffer';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import { useAuthStore } from '../app/auth';
import { formatDateTimeDMY } from '../lib/date';
import { getDemoStatus } from '../lib/demoState';
import { useNotificationHelpers } from '../contexts/NotificationContext';
import { useEffect, useState } from 'react';
import { getFormDefinition, getFieldLabel, getSectionTitle, getFieldDefinition, formatFieldValue, formatFieldKey } from '../lib/formFieldMapper';
import { getStatusColor, getStatusLabel } from '../lib/statusHelpers';
import { formatValueForDisplay, findFieldInForm, isInternalAnswerField, resolveSectionMeta } from '../lib/displayFormatters';
import { RefreshButton } from '../components/RefreshButton';

function renderValue(val: any) {
  if (val === null || val === undefined) return '-';
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (Array.isArray(val)) return val.join(', ');
  return String(val);
}

/**
 * Group application answers by their prefix (section)
 * Input: { "employment.job_title": "Developer", "employment.company": "ABC" }
 * Output: { "employment": { "job_title": "Developer", "company": "ABC" } }
 */
function groupAnswersBySection(answersMap: Record<string, any>): Record<string, Record<string, any>> {
  const grouped: Record<string, Record<string, any>> = {};
  
  Object.entries(answersMap).forEach(([key, value]) => {
    const dotIndex = key.indexOf('.');
    
    if (dotIndex > 0) {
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
 * Input: "loan_details" or "employment"
 * Output: "Loan Details" or "Employment"
 */
function formatSectionName(section: string): string {
  return section
    .split(/[._-]/)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export default function SubmittedApplicationDetailPage() {
  const { applicationId, status: urlStatus } = useParams();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const { showError } = useNotificationHelpers();
  const queryClient = useQueryClient();
  const roles = user?.roles || [];
  const isAdminOrOps = roles.includes('admin') || roles.includes('ops');
  const numericId = Number(applicationId);
  const [localStatus, setLocalStatus] = useState<string | undefined>(() => getDemoStatus(numericId));
  const [formDef, setFormDef] = useState<any>(null);

  const { data, isLoading: answersLoading } = useQuery({
    queryKey: ['submittedState', applicationId],
    queryFn: async () => {
      const [{ data: state }] = await Promise.all([
        ApplicationsApi.getState(applicationId!),
      ]);
      return state as any as { answers: Record<string, any>; sections: Record<string, any> };
    },
    enabled: !!applicationId,
  });

  // Fetch application details to get actual status and product key
  const { data: appDetails, isLoading: detailsLoading } = useQuery({
    queryKey: ['applicationDetails', applicationId],
    queryFn: async () => {
      const { data } = await ApplicationsApi.getDetails(applicationId!);
      return data.application;
    },
    enabled: !!applicationId,
  });

  const { data: docsData, isLoading: docsLoading } = useQuery({
    queryKey: ['submittedDocs', applicationId],
    queryFn: async () => {
      const { data } = await ApplicationsApi.listDocuments(applicationId!);
      return data as any as { items: Array<{ id: number; doc_key: string; mime_type: string; size_bytes: number; created_at: string }> };
    },
    enabled: !!applicationId,
  });

  const answers = data?.answers ?? {};
  const sections = data?.sections ?? {};
  const effectiveStatus = appDetails?.status || localStatus || 'SUBMITTED';
  const productKey = (appDetails as any)?.product_key || (appDetails as any)?.productKey;

  // Corrections counter — exposed by GET /applications/:id and admin full endpoint.
  const correctionCount = Number((appDetails as any)?.correctionCount ?? 0);
  const correctionsLimit = Number((appDetails as any)?.correctionsLimit ?? 0);
  const correctionsLimitReached = correctionsLimit > 0 && correctionCount >= correctionsLimit;
  const correctionsLastChance = correctionsLimit > 0 && correctionCount === correctionsLimit - 1;
  const [forceConfirmOpen, setForceConfirmOpen] = useState(false);

  const forceSubmitMutation = useMutation({
    mutationFn: async () => {
      const { data } = await ApplicationsApi.submit(applicationId!, { force: true });
      return data;
    },
    onSuccess: () => {
      setForceConfirmOpen(false);
      queryClient.invalidateQueries({ queryKey: ['applicationDetails', applicationId] });
      queryClient.invalidateQueries({ queryKey: ['submittedState', applicationId] });
      queryClient.invalidateQueries({ queryKey: ['workflowHistory', applicationId] });
      queryClient.invalidateQueries({ queryKey: ['workflowActions', applicationId] });
    },
    onError: (err: any) => {
      setForceConfirmOpen(false);
      showError('Force Resubmit Failed', formatErrorMessage(err));
    },
  });

  // Combine loading states for critical data
  const isPageLoading = answersLoading || detailsLoading;

  // Fetch real offer data — only when application is in OFFERED state (offer data only exists then)
  const { data: offerData, isLoading: offerLoading } = useQuery({
    queryKey: ['applicationOffer', applicationId],
    queryFn: async () => {
      try {
        const { data } = await ApplicationsApi.getOffer(applicationId!);
        return data.offer;
      } catch (err: any) {
        if (err.response?.status === 404) return null;
        throw err;
      }
    },
    enabled: !!applicationId && effectiveStatus === 'OFFERED',
  });

  // Fetch form definition based on product key
  useEffect(() => {
    if (productKey) {
      getFormDefinition(productKey).then(def => {
        setFormDef(def);
      });
    }
  }, [productKey]);

  // Redirect to correct URL if status doesn't match
  useEffect(() => {
    if (appDetails?.status && urlStatus && urlStatus.toUpperCase() !== appDetails.status) {
      navigate(`/applications/${applicationId}/${appDetails.status.toLowerCase()}`, { replace: true });
    }
  }, [appDetails, urlStatus, applicationId, navigate]);

  // Group answers by section prefix
  const sectionToFields: Record<string, Array<{ key: string; fullKey: string; value: any }>> = {};
  Object.entries(answers).forEach(([k, v]) => {
    const dotIndex = k.indexOf('.');
    if (dotIndex > 0) {
      const sectionKey = k.substring(0, dotIndex);
      const fieldKey = k.substring(dotIndex + 1);
      if (!sectionToFields[sectionKey]) sectionToFields[sectionKey] = [];
      sectionToFields[sectionKey].push({ key: fieldKey, fullKey: k, value: v });
    } else {
      if (!sectionToFields['other']) sectionToFields['other'] = [];
      sectionToFields['other'].push({ key: k, fullKey: k, value: v });
    }
  });

  return (
    <Container maxWidth="lg" sx={{ py: 3 }}>
      {/* Header */}
      <Box sx={{ mb: 3 }}>
        {isPageLoading ? (
          <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" gap={2}>
            <Box sx={{ flex: 1 }}>
              <Skeleton variant="text" width="60%" height={48} />
            </Box>
            <Skeleton variant="rectangular" width={120} height={36} sx={{ borderRadius: 2 }} />
          </Stack>
        ) : (
          <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" gap={2}>
            <Typography variant="h4" sx={{ fontWeight: 700 }}>
              {(appDetails as any)?.product_name || (appDetails as any)?.productName || 'Application'} #{applicationId}
            </Typography>
            <Stack direction="row" spacing={1} alignItems="center">
              {correctionsLimit > 0 && correctionCount > 0 && (
                <Tooltip title={`Application has been sent back for corrections ${correctionCount} of ${correctionsLimit} allowed times`}>
                  <Chip
                    label={`Corrections ${correctionCount}/${correctionsLimit}`}
                    color={correctionsLimitReached ? 'error' : (correctionsLastChance ? 'warning' : 'default')}
                    variant={correctionsLimitReached ? 'filled' : 'outlined'}
                    sx={{ fontWeight: 600, fontSize: '0.8125rem', px: 1, height: 32 }}
                  />
                </Tooltip>
              )}
              <Chip
                label={getStatusLabel(effectiveStatus)}
                color={getStatusColor(effectiveStatus)}
                sx={{ fontWeight: 600, fontSize: '0.875rem', px: 1.5, height: 36 }}
              />
              <RefreshButton
                tooltip="Refresh application data"
                size="medium"
                onRefresh={async () => {
                  await Promise.all([
                    queryClient.invalidateQueries({ queryKey: ['applicationDetails', applicationId] }),
                    queryClient.invalidateQueries({ queryKey: ['submittedState', applicationId] }),
                    queryClient.invalidateQueries({ queryKey: ['submittedDocs', applicationId] }),
                    queryClient.invalidateQueries({ queryKey: ['applicationOffer', applicationId] }),
                    queryClient.invalidateQueries({ queryKey: ['workflowHistory', applicationId] }),
                    queryClient.invalidateQueries({ queryKey: ['workflowActions', applicationId] }),
                  ]);
                }}
              />
            </Stack>
          </Stack>
        )}
      </Box>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '2fr 1fr' }, gap: 3 }}>
        {/* Main Content - Application Details */}
        <Stack spacing={2}>
          {isPageLoading ? (
            <>
              {/* Offer Card Skeleton */}
              <Card>
                <CardContent>
                  <Stack spacing={2}>
                    <Skeleton variant="rectangular" height={40} />
                    <Skeleton variant="rectangular" height={120} />
                    <Stack direction="row" spacing={2}>
                      <Skeleton variant="rectangular" height={48} sx={{ flex: 1, borderRadius: 1 }} />
                      <Skeleton variant="rectangular" height={48} sx={{ flex: 1, borderRadius: 1 }} />
                    </Stack>
                  </Stack>
                </CardContent>
              </Card>
              
              {/* Application Details Skeleton */}
              <Skeleton variant="text" width={200} height={36} sx={{ mt: 2 }} />
              <Card variant="outlined">
                <CardContent>
                  <Stack spacing={2}>
                    {Array.from({ length: 3 }).map((_, i) => (
                      <Box key={i}>
                        <Skeleton variant="text" width={150} height={32} sx={{ mb: 1 }} />
                        {Array.from({ length: 5 }).map((_, j) => (
                          <Stack key={j} direction="row" spacing={2} sx={{ mb: 1 }}>
                            <Skeleton variant="text" width="40%" height={24} />
                            <Skeleton variant="text" width="60%" height={24} />
                          </Stack>
                        ))}
                      </Box>
                    ))}
                  </Stack>
                </CardContent>
              </Card>
            </>
          ) : (
            <>
              {/* Correction Required Banner */}
              {effectiveStatus === 'PENDING_CORRECTION' && (
                <Alert
                  severity={correctionsLimitReached ? 'error' : 'warning'}
                  sx={{ mb: 3 }}
                  icon={<WarningAmberIcon />}
                >
                  <AlertTitle sx={{ fontWeight: 700 }}>
                    {correctionsLimitReached ? 'Corrections Limit Reached' : 'Corrections Required'}
                  </AlertTitle>
                  <Typography variant="body2" paragraph sx={{ mb: 2 }}>
                    {correctionsLimitReached
                      ? `This application has been sent back for corrections ${correctionCount} times — the maximum allowed (${correctionsLimit}). Resubmissions are blocked. Please contact support or cancel and start a new application.`
                      : correctionsLastChance
                        ? `Your application requires corrections based on income verification. This is your last attempt — corrections used ${correctionCount} of ${correctionsLimit}.`
                        : `Your application requires corrections based on income verification${correctionsLimit > 0 ? ` (corrections used ${correctionCount} of ${correctionsLimit})` : ''}:`}
                  </Typography>
                  {(() => {
                    try {
                      const flagsAnswer = answers?.['verification.flags'];
                      const verificationFlags = flagsAnswer ? JSON.parse(flagsAnswer) : [];
                      if (verificationFlags && verificationFlags.length > 0) {
                        return (
                          <Box component="ul" sx={{ mt: 1, mb: 2, pl: 2, color: correctionsLimitReached ? 'error.dark' : 'warning.dark' }}>
                            {verificationFlags.map((flag: string, idx: number) => (
                              <Typography component="li" variant="body2" key={idx} sx={{ mb: 0.5 }}>
                                {flag}
                              </Typography>
                            ))}
                          </Box>
                        );
                      }
                    } catch (err) {
                      console.error('Error parsing verification flags:', err);
                    }
                    return null;
                  })()}
                  <Stack direction="row" spacing={1} sx={{ mt: 1 }} flexWrap="wrap">
                    <Button
                      variant="contained"
                      color={correctionsLimitReached ? 'inherit' : 'warning'}
                      onClick={() => navigate(`/applications/${applicationId}`)}
                      disabled={correctionsLimitReached && !isAdminOrOps}
                    >
                      {correctionsLimitReached ? 'View Application' : 'Edit Application'}
                    </Button>
                    {isAdminOrOps && correctionsLimitReached && (
                      <Button
                        variant="outlined"
                        color="error"
                        onClick={() => setForceConfirmOpen(true)}
                      >
                        Force Resubmit (Override)
                      </Button>
                    )}
                  </Stack>
                </Alert>
              )}

              {/* Admin force-resubmit confirmation */}
              <Dialog open={forceConfirmOpen} onClose={() => setForceConfirmOpen(false)}>
                <DialogTitle>Override corrections limit?</DialogTitle>
                <DialogContent>
                  <DialogContentText>
                    Application <strong>#{applicationId}</strong> has reached the configured corrections
                    limit ({correctionCount}/{correctionsLimit}). Forcing a resubmit will be audit-logged
                    against your account and bypass the global guard for this attempt only.
                  </DialogContentText>
                </DialogContent>
                <DialogActions>
                  <Button onClick={() => setForceConfirmOpen(false)} disabled={forceSubmitMutation.isPending}>
                    Cancel
                  </Button>
                  <Button
                    onClick={() => forceSubmitMutation.mutate()}
                    color="error"
                    variant="contained"
                    disabled={forceSubmitMutation.isPending}
                  >
                    {forceSubmitMutation.isPending ? 'Submitting…' : 'Force Resubmit'}
                  </Button>
                </DialogActions>
              </Dialog>

              {/* Offer Card - Show when application is in OFFERED state and awaiting decision */}
              {offerData && effectiveStatus === 'OFFERED' && (
            <Card sx={{ 
              background: (t) => `linear-gradient(135deg, ${t.palette.success.light} 0%, ${t.palette.success.main} 100%)`,
              color: 'white',
              border: '3px solid',
              borderColor: 'success.dark'
            }}>
              <CardContent>
                <Stack direction="row" alignItems="center" spacing={1.5} sx={{ mb: 2 }}>
                  <LocalOfferIcon sx={{ fontSize: 32 }} />
                  <Box>
                    <Typography variant="h6" sx={{ fontWeight: 700 }}>
                      Loan Offer Available!
                    </Typography>
                    <Typography variant="body2" sx={{ opacity: 0.9 }}>
                      Review and respond to your personalized loan offer
                    </Typography>
                  </Box>
                </Stack>
                
                <Box sx={{ bgcolor: 'rgba(255,255,255,0.2)', p: 2, borderRadius: 2, mb: 2 }}>
                  <Stack spacing={1.5}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                      <Typography variant="body2" sx={{ opacity: 0.9 }}>{productKey === 'overdraft' ? 'Approved Limit:' : 'Approved Amount:'}</Typography>
                      <Typography variant="h6" sx={{ fontWeight: 700 }}>
                        N$ {Number(offerData.approved_amount).toLocaleString('en-NA', { minimumFractionDigits: 2 })}
                      </Typography>
                    </Box>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                      <Typography variant="body2" sx={{ opacity: 0.9 }}>Interest Rate:</Typography>
                      <Typography variant="body1" sx={{ fontWeight: 600 }}>{offerData.interest_rate}% per annum</Typography>
                    </Box>
                    {offerData.loan_term_months != null && (
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                      <Typography variant="body2" sx={{ opacity: 0.9 }}>Loan Term:</Typography>
                      <Typography variant="body1" sx={{ fontWeight: 600 }}>{offerData.loan_term_months} months</Typography>
                    </Box>
                    )}
                    {offerData.monthly_payment != null && (
                    <>
                    <Divider sx={{ borderColor: 'rgba(255,255,255,0.3)', my: 1 }} />
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                      <Typography variant="body2" sx={{ opacity: 0.9 }}>Monthly Payment:</Typography>
                      <Typography variant="h5" sx={{ fontWeight: 800 }}>
                        N$ {Number(offerData.monthly_payment).toLocaleString('en-NA', { minimumFractionDigits: 2 })}
                      </Typography>
                    </Box>
                    </>
                    )}
                  </Stack>
                </Box>
                
                {offerData.notes && (
                  <Alert severity="info" sx={{ bgcolor: 'rgba(255,255,255,0.9)', mb: 2 }}>
                    <AlertTitle sx={{ color: 'text.primary', fontWeight: 700 }}>
                      Credit Team Notes
                    </AlertTitle>
                    <Typography variant="body2" color="text.primary">
                      {offerData.notes}
                    </Typography>
                  </Alert>
                )}
                
                {offerData.is_expired ? (
                  <Typography variant="body2" sx={{ fontWeight: 600, opacity: 0.9 }}>
                    This offer has expired
                  </Typography>
                ) : (
                  <>
                    <Typography variant="caption" sx={{ display: 'block', mb: 2, opacity: 0.9 }}>
                      Offer expires: {formatDateTimeDMY(offerData.expires_at)}
                    </Typography>
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
                      <Button 
                        variant="contained" 
                        size="large"
                        fullWidth
                        startIcon={<CheckCircleIcon />}
                        onClick={async () => {
                          try {
                            await ApplicationsApi.respondToOffer(numericId, 'ACCEPT');
                            queryClient.invalidateQueries({ queryKey: ['applicationOffer', applicationId] });
                            queryClient.invalidateQueries({ queryKey: ['submittedState', applicationId] });
                            queryClient.invalidateQueries({ queryKey: ['applicationDetails', applicationId] });
                            queryClient.invalidateQueries({ queryKey: ['workflowHistory', applicationId] });
                            queryClient.invalidateQueries({ queryKey: ['workflowActions', applicationId] });
                          } catch (err: any) {
                            showError('Accept Offer Failed', err.response?.data?.message || 'Failed to accept offer');
                          }
                        }}
                        sx={{
                          bgcolor: 'rgba(255,255,255,0.9)',
                          color: 'success.dark',
                          '&:hover': { bgcolor: 'white' }
                        }}
                      >
                        Accept Offer
                      </Button>
                      <Button 
                        variant="outlined" 
                        size="large"
                        fullWidth
                        onClick={async () => {
                          if (!confirm('Are you sure you want to decline this offer?')) return;
                          try {
                            await ApplicationsApi.respondToOffer(numericId, 'REJECT');
                            queryClient.invalidateQueries({ queryKey: ['applicationOffer', applicationId] });
                            queryClient.invalidateQueries({ queryKey: ['submittedState', applicationId] });
                            queryClient.invalidateQueries({ queryKey: ['applicationDetails', applicationId] });
                            queryClient.invalidateQueries({ queryKey: ['workflowHistory', applicationId] });
                            queryClient.invalidateQueries({ queryKey: ['workflowActions', applicationId] });
                          } catch (err: any) {
                            showError('Decline Offer Failed', err.response?.data?.message || 'Failed to decline offer');
                          }
                        }}
                        sx={{
                          borderColor: 'rgba(255,255,255,0.5)',
                          color: 'white',
                          '&:hover': { 
                            borderColor: 'white',
                            bgcolor: 'rgba(255,255,255,0.1)'
                          }
                        }}
                      >
                        Decline
                      </Button>
                    </Stack>
                  </>
                )}
              </CardContent>
            </Card>
          )}

          {/* Offer Decision Made — shown once workflow has moved past OFFERED */}
          {(effectiveStatus === 'ACCEPTED' || effectiveStatus === 'OFFER_REJECTED' || effectiveStatus === 'OFFER_EXPIRED') && (
            <Card>
              <CardContent>
                <Stack direction="row" alignItems="center" spacing={1.5}>
                  <CheckCircleIcon color={effectiveStatus === 'ACCEPTED' ? 'success' : 'error'} sx={{ fontSize: 32 }} />
                  <Box>
                    <Typography variant="h6" sx={{ fontWeight: 700 }}>
                      {effectiveStatus === 'ACCEPTED' ? 'Offer Accepted' : effectiveStatus === 'OFFER_EXPIRED' ? 'Offer Expired' : 'Offer Rejected'}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      {effectiveStatus === 'ACCEPTED'
                        ? 'The loan offer has been accepted.'
                        : effectiveStatus === 'OFFER_EXPIRED'
                        ? 'This offer has expired and the application is closed. Please submit a new application if you still require the loan.'
                        : 'The loan offer has been rejected.'}
                    </Typography>
                  </Box>
                </Stack>
              </CardContent>
            </Card>
          )}

          {/* Application Details by Section */}
          <Typography variant="h6" sx={{ fontWeight: 700, mt: 2 }}>
            Application Details
          </Typography>

          {Object.keys(answers).length === 0 ? (
            <Card variant="outlined">
              <CardContent>
                <Typography color="text.secondary">No application answers recorded.</Typography>
              </CardContent>
            </Card>
          ) : (
            <Card variant="outlined">
              <CardContent>
                {Object.entries(groupAnswersBySection(answers)).map(([section, fields]) => (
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
                          const field = findFieldInForm(formDef, fullKey);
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
                                {formattedValue || 'N/A'}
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

          {/* Array Sections (like assets, liabilities) */}
          {Object.keys(sections).length > 0 && (
            <Card variant="outlined" sx={{ mt: 2 }}>
              <CardContent>
                <Typography variant="h6" sx={{ mb: 2 }}>Additional Information</Typography>
                {(() => {
                  // Group sections by parent (multi_group) for visual nesting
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

                  return grouped.map((group, gIdx) => (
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
                                        {itemLabel
                                          ? `${itemLabel} ${itemIndex + 1}`
                                          : sectionKey === 'debt_obligations'
                                          ? `Debt Obligation ${itemIndex + 1}`
                                          : sectionKey === 'assets'
                                          ? `Asset ${itemIndex + 1}`
                                          : `Item ${itemIndex + 1}`}
                                      </Typography>
                                      <Table size="small">
                                        <TableBody>
                                          {Object.entries(item).map(([key, val]) => {
                                            const fieldDef = fieldDefs.find((f: any) => f.key === key);
                                            const label = fieldDef?.label || key?.replace(/_/g, ' ') || 'N/A';

                                            const isNestedObjectArray =
                                              Array.isArray(val) &&
                                              val.length > 0 &&
                                              typeof val[0] === 'object' &&
                                              val[0] !== null;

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
                                                <TableCell sx={{ fontWeight: 600, width: '40%', pl: 2 }}>
                                                  {label}
                                                </TableCell>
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
                  ));
                })()}
              </CardContent>
            </Card>
          )}
            </>
          )}
        </Stack>

        {/* Sidebar - Documents and Status */}
        <Stack spacing={2}>
          {isPageLoading || docsLoading ? (
            <>
              {/* Status Card Skeleton */}
              <Card>
                <CardContent>
                  <Skeleton variant="text" width={150} height={28} sx={{ mb: 2 }} />
                  <Stack spacing={2}>
                    <Skeleton variant="rectangular" height={32} sx={{ borderRadius: 1 }} />
                    <Skeleton variant="text" width="80%" height={24} />
                  </Stack>
                </CardContent>
              </Card>
              
              {/* Documents Skeleton */}
              <Card>
                <CardContent>
                  <Skeleton variant="text" width={120} height={28} sx={{ mb: 2 }} />
                  <Stack spacing={1.5}>
                    {Array.from({ length: 3 }).map((_, i) => (
                      <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                        <Skeleton variant="circular" width={40} height={40} />
                        <Box sx={{ flex: 1 }}>
                          <Skeleton variant="text" width="80%" height={20} />
                          <Skeleton variant="text" width="50%" height={16} />
                        </Box>
                      </Box>
                    ))}
                  </Stack>
                </CardContent>
              </Card>
            </>
          ) : (
            <>
              {/* Status Summary Card */}
              {!offerData && (
                <Card>
                  <CardContent>
                    <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}>
                      Application Status
                    </Typography>
                <Stack spacing={2}>
                  <Box>
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>
                      Current Status
                    </Typography>
                    <Chip 
                      label={getStatusLabel(effectiveStatus)} 
                      color={getStatusColor(effectiveStatus)} 
                      sx={{ fontWeight: 600 }}
                    />
                  </Box>
                  <Box>
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>
                      Last Updated
                    </Typography>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>
                      {appDetails?.updatedAt ? formatDateTimeDMY(appDetails.updatedAt) : '-'}
                    </Typography>
                  </Box>
                  {effectiveStatus === 'OFFERED' && !offerData && (
                    <Typography variant="body2" color="text.secondary" sx={{ fontStyle: 'italic' }}>
                      Your offer is being prepared. Check back soon!
                    </Typography>
                  )}
                  {(effectiveStatus === 'SUBMITTED' || effectiveStatus === 'UNDER_REVIEW') && (
                    <Typography variant="body2" color="text.secondary" sx={{ fontStyle: 'italic' }}>
                      Your application is being reviewed. We'll notify you once a decision is made.
                    </Typography>
                  )}
                </Stack>
              </CardContent>
            </Card>
          )}

          {/* Documents Card */}
          <Card>
            <CardContent>
              <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}>
                Documents
              </Typography>
              <Stack spacing={1.5}>
                {(docsData?.items || []).map((d) => {
                  const sizeKb = Math.round((Number(d.size_bytes || 0) / 1024) * 10) / 10;
                  return (
                    <Stack key={d.id} direction="row" alignItems="center" spacing={1.5} sx={{ 
                      border: '1px solid', 
                      borderColor: 'divider', 
                      borderRadius: 1, 
                      p: 1.5,
                      transition: 'all 0.2s',
                      '&:hover': {
                        borderColor: 'primary.main',
                        bgcolor: 'action.hover'
                      }
                    }}>
                      <Avatar variant="rounded" sx={{ bgcolor: (t) => t.palette.primary.light }}>
                        <DescriptionIcon fontSize="small" sx={{ color: 'primary.main' }} />
                      </Avatar>
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography variant="body2" sx={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {formatFieldKey(d.doc_key)}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {sizeKb} KB • {formatDateTimeDMY(d.created_at)}
                        </Typography>
                      </Box>
                      {isAdminOrOps ? (
                        <Tooltip title="View Document">
                          <Button 
                            size="small" 
                            variant="outlined" 
                            endIcon={<OpenInNewIcon />} 
                            onClick={async () => {
                              try {
                                const { data } = await AdminApi.issueApplicationDocumentDownload({ applicationId: Number(applicationId), documentId: d.id });
                                const url = (data as any)?.url;
                                if (url) window.open(url, '_blank');
                              } catch (e) {
                                console.error(e);
                                showError('Download Failed', 'Failed to issue download link');
                              }
                            }}
                          >
                            View
                          </Button>
                        </Tooltip>
                      ) : (
                        <Tooltip title="Viewing requires admin/ops access">
                          <span>
                            <Button size="small" variant="outlined" disabled endIcon={<OpenInNewIcon />}>
                              View
                            </Button>
                          </span>
                        </Tooltip>
                      )}
                    </Stack>
                  );
                })}
                {(!docsData?.items || docsData.items.length === 0) && (
                  <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', py: 2 }}>
                    No documents uploaded
                  </Typography>
                )}
              </Stack>
            </CardContent>
          </Card>
            </>
          )}
        </Stack>
      </Box>
    </Container>
  );
}
