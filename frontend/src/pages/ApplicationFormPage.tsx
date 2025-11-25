import { useParams } from 'react-router-dom';
import { useRef, useState, useEffect, forwardRef, useImperativeHandle, useMemo, useCallback, createRef, type RefObject, type Ref, type ChangeEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FormsApi } from '../lib/api';
import { useAuthStore } from '../app/auth';
// import ProtectedLayout from '../components/ProtectedLayout'; // Now provided by router
import { Box, Card, CardContent, Divider, Stack, Typography, Button, Chip, Container, Alert, Table, TableHead, TableRow, TableCell, TableBody, IconButton } from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import { FormProvider, useForm, useFieldArray } from 'react-hook-form';
import FieldRenderer from '../components/FieldRenderer';
import { ApplicationsApi, UploadsApi, DocumentsApi } from '../lib/api';
import { ErrorDisplay } from '../components/ErrorDisplay';
import logger from '../lib/logger';
import { convertFormValuesToCorrectTypes, mapAnswersToFormStructure } from '../lib/formSchemaUtils';
import StepProgress from '../components/StepProgress';
import { OcrSuggestionsPanel, type OcrSuggestion } from '../components/OcrSuggestionsPanel';
import { OcrStatusCard } from '../components/OcrStatusCard';
import { mapOcrToFormFields, isOcrSupported } from '../lib/ocrFieldMappings';
import { useNotificationHelpers } from '../contexts/NotificationContext';
import { useOcrStatus } from '../hooks/useOcrStatus';
import { useFormVisibility } from '../hooks/useFormVisibility';
import { useWorkflow } from '../hooks/useWorkflow';
import { useWorkflowHistory } from '../hooks/useWorkflowHistory';
import type { FormJson, FieldBase } from '../types/form';
import { FormTemplatePreview } from '../components/FormTemplatePreview';

export function ApplicationFormPage() {
  const { applicationId } = useParams();
  const user = useAuthStore((s) => s.user);
  const userRoles = (user?.roles || ['user']) as string[];
  const { showSuccess, showInfo, showError } = useNotificationHelpers();
  
  // OCR Suggestions state
  const [ocrSuggestions, setOcrSuggestions] = useState<Record<string, OcrSuggestion>>({});
  
  // Form preview modal state
  const [showPreview, setShowPreview] = useState(false);
  const [isSubmittingAfterPreview, setIsSubmittingAfterPreview] = useState(false);

  const formQuery = useQuery({
    queryKey: ['applicationForm', applicationId],
    queryFn: async () => {
      if (!applicationId) throw new Error('No application ID');
      const { data } = await FormsApi.byApplication(applicationId);
      return data as any;
    },
    enabled: !!applicationId,
    staleTime: 300000,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
  });

  useEffect(() => {
    logger.application('Application form page loaded', { applicationId });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Workflow state management using centralized hook
  const workflow = useWorkflow({
    applicationId: applicationId!,
    autoRefresh: false
  });

  const workflowHistory = useWorkflowHistory(applicationId!);

  // Fetch combined application state (answers + sections)
  const applicationStateQuery = useQuery<{ answers: Record<string, any>; sections: Record<string, any>}>({
    queryKey: ['applicationState', applicationId],
    queryFn: async () => {
      if (!applicationId) throw new Error('No application ID');
      const { data } = await ApplicationsApi.getState(applicationId);
      return data as any;
    },
    enabled: !!applicationId,
    staleTime: 300000,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
  });

  // Saved answers from combined state
  const savedAnswers = applicationStateQuery.data?.answers || {};
  const savedSections = applicationStateQuery.data?.sections || {};
  
  // Map the saved answers to the form structure
  const mappedAnswers = useMemo(() => {
    if (savedAnswers && formQuery.data?.sections) {
      return mapAnswersToFormStructure(savedAnswers, formQuery.data.sections);
    }
    return {};
  }, [savedAnswers, formQuery.data?.sections]);
  
  const methods = useForm<Record<string, any>>({ 
    defaultValues: {} // Start with empty defaults, schema will be dynamic
  });
  const { handleSubmit, reset, setValue, getValues, watch } = methods;
  
  // Watch ALL form values to make conditional logic reactive
  const formValues = watch();
  
  // Evaluate visibility and requirements based on current form data
  const { visibleSections, fieldVisibility, fieldsToClear } = useFormVisibility({
    form: formQuery.data as FormJson | null,
    formData: formValues || {},
    userRoles
  });

  // DEBUG: Log visibility state
  useEffect(() => {
    console.log('ðŸ” VISIBILITY DEBUG:', {
      formValuesKeys: Object.keys(formValues || {}),
      formValues,
      visibleSectionsCount: visibleSections.length,
      visibleSectionKeys: visibleSections.map(s => s.key),
      totalSections: formQuery.data?.sections?.length,
      fieldVisibilitySize: fieldVisibility.size,
      fieldVisibilityEntries: Array.from(fieldVisibility.entries()),
      fieldsToClearCount: fieldsToClear.length,
      fieldsToClear
    });
  }, [formValues, visibleSections, fieldVisibility, fieldsToClear, formQuery.data?.sections]);

  // Clear values for fields that became hidden
  useEffect(() => {
    if (fieldsToClear.length > 0) {
      logger.info('FORM_VISIBILITY', `Clearing ${fieldsToClear.length} hidden field(s)`, { fieldsToClear });

      // Clear from form state
      for (const fieldKey of fieldsToClear) {
        setValue(fieldKey, undefined, { shouldValidate: false, shouldDirty: false });
      }

      // Send null values to backend to delete from database
      if (applicationId) {
        const fieldsToDelete: Record<string, null> = {};
        for (const fieldKey of fieldsToClear) {
          fieldsToDelete[fieldKey] = null;
        }

        ApplicationsApi.patchAnswers(applicationId, fieldsToDelete)
          .catch((err) => {
            logger.warn('FORM_VISIBILITY', 'Failed to clear hidden field values from database', {
              error: err,
              fields: fieldsToClear
            });
            // Don't block UI - this is non-critical
          });
      }
    }
  }, [fieldsToClear, applicationId, setValue]);

  // Convert flat dot-path object into nested object for RHF reset
  function nestFromDot(flat: Record<string, any>): Record<string, any> {
    const out: Record<string, any> = {};
    for (const [path, value] of Object.entries(flat || {})) {
      const parts = path.split('.');
      let cur: any = out;
      for (let i = 0; i < parts.length; i++) {
        const key = parts[i]!;
        if (i === parts.length - 1) {
          cur[key] = value;
        } else {
          cur[key] = cur[key] ?? {};
          cur = cur[key];
        }
      }
    }
    return out;
  }

  // Reset form when application answers are loaded
  useEffect(() => {
    if (mappedAnswers && Object.keys(mappedAnswers).length > 0) {
      const nested = nestFromDot(mappedAnswers);
      reset(nested);
    }
  }, [mappedAnswers, reset]);

  // Also set individual values as a fallback
  useEffect(() => {
    if (mappedAnswers && Object.keys(mappedAnswers).length > 0) {
      Object.entries(mappedAnswers).forEach(([key, value]) => {
        setValue(key, value);
      });
    }
  }, [mappedAnswers, setValue]);

  // Use visibleSections from the visibility hook instead of all sections
  const [activeSectionIdx, setActiveSectionIdx] = useState(0);
  const isLast = activeSectionIdx === Math.max(0, visibleSections.length - 1);
  const isFirst = activeSectionIdx === 0;

  // Repeater refs for global draft save
  type RepeaterHandle = { save: () => Promise<void> };
  const repeaterRefs = useRef<Record<string, RefObject<RepeaterHandle>>>({});
  const queryClient = useQueryClient();
  
  // OCR Suggestion Handlers
  const handleApplySingleSuggestion = useCallback((fieldKey: string, value: any) => {
    setValue(fieldKey, value, { shouldValidate: true, shouldDirty: true });
    setOcrSuggestions(prev => {
      const next = { ...prev };
      delete next[fieldKey];
      return next;
    });
    showSuccess('Field Updated', `Applied suggestion for ${fieldKey.split('.').pop()}`);
  }, [setValue, showSuccess]);
  
  const handleApplyAllSuggestions = useCallback(() => {
    const count = Object.keys(ocrSuggestions).length;
    Object.entries(ocrSuggestions).forEach(([fieldKey, suggestion]) => {
      setValue(fieldKey, suggestion.value, { shouldValidate: true, shouldDirty: true });
    });
    setOcrSuggestions({});
    showSuccess('Fields Updated', `Applied all ${count} suggestions`);
  }, [ocrSuggestions, setValue, showSuccess]);
  
  const handleDismissAllSuggestions = useCallback(() => {
    setOcrSuggestions({});
  }, []);
  
  // Handler for when OCR completes
  const handleOcrComplete = useCallback((docKey: string, ocrResults: Record<string, { text: string; confidence?: number }>) => {
    if (!isOcrSupported(docKey)) {
      logger.debug('OCR', 'Document type not supported for auto-fill', { docKey });
      return;
    }
    
    const mappedFields = mapOcrToFormFields(docKey, ocrResults);
    const suggestionCount = Object.keys(mappedFields).length;
    
    if (suggestionCount > 0) {
      // Convert mapped fields to OcrSuggestion format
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

  // Workflow definition and edit guards
  const workflowDef = (formQuery.data?.workflow || { states: [] }) as any;
  const currentStateKey = workflow.state?.key;
  const currentState = (workflowDef?.states || []).find((s: any) => s.key === currentStateKey) || null;
  // roleAllowed is computed inline where needed to avoid unused variable

  
  const onSubmit = handleSubmit(async (values: any) => {
    if (!applicationId) return;
    logger.application('Form submission started', { applicationId, fieldCount: Object.keys(values).length });
    try {
      // Check application state before saving
      logger.application('Checking application state before save', { applicationId });
      
      // Convert values to correct types based on form schema
      const convertedValues = convertFormValuesToCorrectTypes(values, formQuery.data?.sections || []);
      logger.application('Form values converted', { applicationId, convertedFieldCount: Object.keys(convertedValues).length });
      
      // Debug: Log the exact data being sent
      logger.application('Sending data to API', { 
        applicationId, 
        data: { answers: convertedValues },
        dataString: JSON.stringify({ answers: convertedValues })
      });
      
      await ApplicationsApi.patchAnswers(applicationId, convertedValues);
      logger.application('Form answers saved successfully', { applicationId });
    } catch (err: any) {
      logger.error('APP', 'Form submission failed', { applicationId, error: err?.response?.data || err?.message });
      const details = err?.response?.data?.errors || err?.response?.data?.details || {};
      
      // Handle specific error types
      if (err?.response?.status === 403) {
        const errorData = err?.response?.data;
        if (errorData?.error === 'forbidden_state_edit') {
          logger.error('APP', 'Application is not in editable state', { 
            applicationId, 
            currentStatus: errorData?.currentStatus,
            allowedStates: errorData?.allowedStates 
          });
          // Show user-friendly error message
          methods.setError('root', { 
            type: 'server', 
            message: 'This application cannot be edited in its current state. Please contact support if you need to make changes.' 
          });
          return;
        }
      }
      
      // Map server field errors to RHF
      Object.entries(details).forEach(([path, message]) => {
        methods.setError(path as any, { type: 'server', message: String(message) });
      });
    }
  });

  // Manual section saving - no automatic saving on field changes

  // removed per-section saves; using Save as Draft instead



  // removed save-all; using Save as Draft instead

  // Open preview modal before submission
  const handleSubmitClick = useCallback(async () => {
    if (!applicationId) return;
    
    // First, save current form data
    try {
      const values = getValues();
      const convertedValues = convertFormValuesToCorrectTypes(values, formQuery.data?.sections || []);
      await ApplicationsApi.patchAnswers(applicationId, convertedValues);
      logger.application('Form saved before preview', { applicationId });
    } catch (err: any) {
      logger.error('APP', 'Failed to save before preview', { error: err });
      showError('Save Failed', 'Please save your form before submitting.');
      return;
    }
    
    // Open preview modal
    setShowPreview(true);
  }, [applicationId, getValues, formQuery.data?.sections, showError]);

  // Actual submission after preview confirmation
  const submitApplication = useCallback(async () => {
    if (!applicationId) return;
    
    setIsSubmittingAfterPreview(true);
    try {
      logger.application('Final application submission started', { applicationId });
      const response = await ApplicationsApi.submit(applicationId);
      logger.application('Application submitted successfully', { applicationId, status: response.data?.status });
      
      setShowPreview(false);
      showSuccess('Application Submitted', 'Your application has been submitted successfully!');
    } catch (err: any) {
      logger.error('APP', 'Application submission failed', { applicationId, error: err?.response?.data || err?.message });
      setShowPreview(false);
      
      if (err?.response?.status === 422) {
        // Handle validation failures
        const failures = err.response.data.failures || [];
        logger.warn('APP', 'Application validation failures', { applicationId, failures });
        
        // Set errors on individual fields
        failures.forEach((failure: any) => {
          methods.setError(failure.path as any, { 
            type: 'server', 
            message: failure.message 
          });
        });
        
        // Show summary error message
        const errorMessage = failures.length > 0
          ? `Please fill in all required fields:\n${failures.map((f: any) => `• ${f.path}: ${f.message}`).join('\n')}`
          : 'Please fill in all required fields';
        
        showError('Validation Failed', errorMessage);
        
        // Scroll to first error
        const firstErrorPath = failures[0]?.path;
        if (firstErrorPath) {
          const firstErrorElement = document.querySelector(`[name="${firstErrorPath}"]`);
          if (firstErrorElement) {
            firstErrorElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }
      } else {
        const { formatErrorMessage } = await import('../lib/errorUtils');
        const msg = formatErrorMessage(err);
        showError('Submission Error', msg);
      }
    } finally {
      setIsSubmittingAfterPreview(false);
    }
  }, [applicationId, methods, showSuccess, showError]);

  // No automatic saving - only manual saves
  // Remove noisy per-change handlers; form state only

  const saveDraft = useCallback(async () => {
    if (!applicationId) return;
    try {
      const currentSection = visibleSections[activeSectionIdx];
      if (!currentSection) return;
      let savedAny = false;

      // 1) Save scalar/group for the CURRENT section only
      if (currentSection.type === 'repeater') {
        // handled below
      } else if (currentSection.type === 'group') {
        // Build a single object for the group (read via dot-path getter)
        const obj: Record<string, any> = {};
        (currentSection.fields || []).forEach((f: any) => {
          const k = `${currentSection.key}.${f.key}`;
          const v = getValues(k);
          if (v === undefined || v === null || v === '') return;
          // Coerce by type
          if (f.type === 'numeric') {
            const n = typeof v === 'number' ? v : Number(String(v).trim());
            if (Number.isFinite(n)) obj[f.key] = n;
          } else if (f.type === 'boolean') {
            obj[f.key] = typeof v === 'boolean' ? v : String(v).toLowerCase() === 'true';
          } else {
            obj[f.key] = String(v);
          }
        });
        if (Object.keys(obj).length > 0) {
          await ApplicationsApi.putSection(applicationId, currentSection.key, obj);
          savedAny = true;
        }
      } else {
        // Regular scalar fields in this section → PATCH answers with dot-keys limited to this section
        const sectionScoped: Record<string, any> = {};
        (currentSection.fields || []).forEach((f: any) => {
          const k = `${currentSection.key}.${f.key}`;
          const v = getValues(k);
          if (v !== undefined && v !== null && v !== '') {
            sectionScoped[k] = v;
          }
        });
        if (Object.keys(sectionScoped).length > 0) {
          const converted = convertFormValuesToCorrectTypes(sectionScoped, formQuery.data?.sections || []);
          if (Object.keys(converted).length > 0) {
            await ApplicationsApi.patchAnswers(applicationId, converted);
            savedAny = true;
          }
        }
      }

      // 2) Save current repeater section (only if current is repeater)
      if (currentSection.type === 'repeater') {
        const ref = repeaterRefs.current[currentSection.key];
        if (ref?.current?.save) {
          await ref.current.save();
          savedAny = true;
        }
      }

      // Refresh cached answers
      if (savedAny) {
        await queryClient.invalidateQueries({ queryKey: ['applicationAnswers', applicationId] });
        showSuccess('Draft Saved', 'Your progress has been saved');
      } else {
        showInfo('No Changes', 'No changes to save in this section');
      }
    } catch (err) {
      console.error('Save draft failed', err);
      showError('Save Failed', 'Failed to save draft');
    }
  }, [applicationId, getValues, formQuery.data?.sections, visibleSections, activeSectionIdx]);

  const handleNext = useCallback(async () => {
    // Auto-save current section before navigating
    await saveDraft();
    setActiveSectionIdx((i) => Math.min(visibleSections.length - 1, i + 1));
  }, [saveDraft, visibleSections.length]);

  const handleBack = useCallback(async () => {
    // Auto-save current section before navigating
    await saveDraft();
    setActiveSectionIdx((i) => Math.max(0, i - 1));
  }, [saveDraft]);

  return (
    <Container maxWidth="md" sx={{ px: { xs: 2, sm: 3 }, py: { xs: 2, sm: 3 } }}>
      <Stack spacing={2}>
        <Box>
          <Typography 
            variant="h4"
            sx={{ 
              fontWeight: 700,
              background: (t) => t.palette.gradients.primary,
              backgroundClip: 'text',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent'
            }}
          >
            {formQuery.data?.title || 'Application'}
          </Typography>
          <Typography variant="body2" color="text.secondary">Application ID: {applicationId}</Typography>
        </Box>

        {visibleSections.length > 0 && (
          <StepProgress
            steps={visibleSections.map((s) => s.title as string)}
            activeIndex={activeSectionIdx}
            onStepClick={async (idx) => {
              await saveDraft();
              setActiveSectionIdx(idx);
            }}
          />
        )}

        {/* OCR Suggestions Panel */}
        {Object.keys(ocrSuggestions).length > 0 && (
          <OcrSuggestionsPanel
            suggestions={ocrSuggestions}
            currentValues={getValues()}
            onApplySingle={handleApplySingleSuggestion}
            onApplyAll={handleApplyAllSuggestions}
            onDismissAll={handleDismissAllSuggestions}
          />
        )}

        <FormProvider {...methods}>
          <form onSubmit={onSubmit}>
            <Stack spacing={2}>
              {visibleSections.length > 0 && (
                <Card key={visibleSections[activeSectionIdx].key} elevation={0} sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 3 }}>
                  <CardContent>
                    <Typography variant="h6" gutterBottom>{visibleSections[activeSectionIdx].title}</Typography>
                    {visibleSections[activeSectionIdx].description && (
                      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                        {visibleSections[activeSectionIdx].description}
                      </Typography>
                    )}
                    {visibleSections[activeSectionIdx].type === 'repeater' ? (
                      <RepeaterSection 
                        ref={(repeaterRefs.current[visibleSections[activeSectionIdx].key] ||= createRef() as RefObject<RepeaterHandle>)}
                        applicationId={applicationId!} 
                        sectionKey={visibleSections[activeSectionIdx].key} 
                        itemLabel={visibleSections[activeSectionIdx].itemLabel || 'Item'}
                        fields={visibleSections[activeSectionIdx].fields || []} 
                        initialItems={savedSections?.[visibleSections[activeSectionIdx].key] || []}
                        formData={formValues || {}}
                        userRoles={userRoles}
                      />
                    ) : (
                      <Stack spacing={2}>
                        {(visibleSections[activeSectionIdx].fields || []).map((field: any) => {
                          const fieldPath = `${visibleSections[activeSectionIdx].key}.${field.key}`;
                          const isVisible = fieldVisibility.get(fieldPath);
                          
                          console.log('ðŸŽ¯ Field render check:', {
                            fieldPath,
                            fieldKey: field.key,
                            isVisible,
                            hasVisibleWhen: !!field.visibleWhen,
                            visibleWhen: field.visibleWhen,
                            shouldRender: isVisible !== false
                          });
                          
                          // Skip hidden fields
                          if (isVisible === false) return null;
                          
                          return (
                            <FieldRenderer 
                              key={field.key} 
                              field={field} 
                              pathPrefix={visibleSections[activeSectionIdx].key} 
                              readOnly={!(!currentState?.editableBy || currentState.editableBy.length === 0 || userRoles.some((r) => currentState?.editableBy?.includes(r)))} 
                              ocrMetadata={ocrSuggestions[fieldPath]}
                              formData={formValues || {}}
                              userRoles={userRoles}
                            />
                          );
                        })}
                      </Stack>
                    )}
                    {!(!currentState?.editableBy || currentState.editableBy.length === 0 || userRoles.some((r) => currentState?.editableBy?.includes(r))) && (
                      <Alert severity="info" sx={{ mt: 2 }}>
                        Editing is disabled for your role in state {currentStateKey || '-'}.
                      </Alert>
                    )}
                  </CardContent>
                </Card>
              )}

              {/* Documents Section - Always visible if defined */}
              {(Array.isArray(formQuery.data?.documents) && formQuery.data.documents.length > 0) && (
                <Card elevation={0} sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 3 }}>
                  <CardContent>
                    <Typography variant="h6" gutterBottom>Required Documents</Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                      Please upload the following documents. Documents can be analyzed to auto-fill form fields.
                    </Typography>
                    <Stack spacing={1}>
                      {formQuery.data.documents.map((doc: any) => (
                        <DocumentRow 
                          key={doc.key} 
                          applicationId={applicationId!} 
                          doc={doc}
                          onOcrComplete={handleOcrComplete}
                        />
                      ))}
                    </Stack>
                  </CardContent>
                </Card>
              )}

              {/* Navigation buttons */}
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} justifyContent="space-between">
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                  <Button variant="outlined" disabled={isFirst} onClick={handleBack}>Back</Button>
                  <Button variant="outlined" disabled={isLast} onClick={handleNext}>Next</Button>
                </Stack>
                <Stack direction="row" spacing={1}>
                  <Button 
                    variant="outlined" 
                    onClick={saveDraft}
                    disabled={!(!currentState?.editableBy || currentState.editableBy.length === 0 || userRoles.some((r) => currentState?.editableBy?.includes(r)))}
                  >
                    Save as Draft
                  </Button>
                  {isLast && (
                    <Button 
                      variant="contained" 
                      color="primary"
                      onClick={handleSubmitClick}
                      disabled={!(!currentState?.editableBy || currentState.editableBy.length === 0 || userRoles.some((r) => currentState?.editableBy?.includes(r)))}
                      sx={{
                        background: (t) => t.palette.gradients.primary,
                        '&:hover': {
                          background: (t) => t.palette.gradients.primary,
                          transform: 'translateY(-1px)',
                          boxShadow: 4
                        },
                        borderRadius: 2,
                        textTransform: 'none',
                        fontWeight: 600,
                        px: 2
                      }}
                    >
                      Submit Application
                    </Button>
                  )}
                </Stack>
              </Stack>

              {/* Workflow actions */}
              <Box>
                <Typography variant="subtitle2" sx={{ mt: 2, mb: 1 }}>Available actions</Typography>
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                  {workflow.actions.map((action) => (
                    <Button 
                      key={action.action} 
                      variant="contained" 
                      onClick={() => workflow.transition({ action: action.action, to: action.to })}
                      disabled={workflow.loading}
                    >
                      {action.action?.replace(/_/g, ' ') ?? `Move to ${action.to}`}
                    </Button>
                  ))}
                  {workflow.actions.length === 0 && !workflow.state?.isTerminal && (
                    <Typography variant="body2" color="text.secondary">No actions available</Typography>
                  )}
                  {workflow.state?.isTerminal && (
                    <Typography variant="body2" color="text.secondary">Application is complete</Typography>
                  )}
                </Stack>
                {workflow.error && (
                  <Alert severity="error" sx={{ mt: 1 }}>
                    {workflow.error}
                  </Alert>
                )}
              </Box>

              {/* Workflow timeline */}
              <Box>
                <Typography variant="subtitle2" sx={{ mt: 2, mb: 1 }}>Workflow history</Typography>
                <Stack spacing={0.5}>
                  {workflowHistory.events.map((e) => (
                    <Typography key={e.id} variant="body2">
                      {new Date(e.created_at).toLocaleString()}: {e.from_state ?? '-'} → {e.to_state} {e.action ? `(${e.action})` : ''}
                    </Typography>
                  ))}
                  {workflowHistory.events.length === 0 && !workflowHistory.loading && (
                    <Typography variant="body2" color="text.secondary">No events yet.</Typography>
                  )}
                  {workflowHistory.loading && (
                    <Typography variant="body2" color="text.secondary">Loading history...</Typography>
                  )}
                </Stack>
              </Box>
            </Stack>
          </form>
        </FormProvider>

        {(!formQuery.data || applicationStateQuery.isLoading) && (
          <Card>
            <CardContent>
              <Typography>
                {!formQuery.data ? 'Loading form…' : 'Loading saved answers…'}
              </Typography>
            </CardContent>
          </Card>
        )}

        {applicationStateQuery.error && (
          <Card>
            <CardContent>
              <Typography color="error">
                Failed to load saved answers: {applicationStateQuery.error.message}
              </Typography>
            </CardContent>
          </Card>
        )}
        <Divider />
        <Typography variant="body2" color="text.secondary">Form editing to be implemented: this view reads the live form from the backend and displays sections/fields so the user can proceed after KYC.</Typography>
      </Stack>

      {/* Form Template Preview Modal */}
      {formQuery.data && (
        <FormTemplatePreview
          open={showPreview}
          onClose={() => setShowPreview(false)}
          onConfirmSubmit={submitApplication}
          isSubmitting={isSubmittingAfterPreview}
          formDefinition={formQuery.data}
          formData={formValues}
          applicationInfo={{
            id: applicationId || '',
            applicantName: user ? `${user.kyc?.first_names || ''} ${user.kyc?.surname || ''}`.trim() || user.email : '',
            applicantEmail: user?.email || '',
          }}
        />
      )}
    </Container>
  );
}

export default ApplicationFormPage;


const RepeaterSection = forwardRef(function RepeaterSection(
  { applicationId, sectionKey, itemLabel, fields, initialItems, formData, userRoles }: { 
    applicationId: string; 
    sectionKey: string; 
    itemLabel?: string;
    fields: FieldBase[]; 
    initialItems?: any[];
    formData: Record<string, any>;
    userRoles?: string[];
  },
  ref: Ref<{ save: () => Promise<void> }>
) {
  const methods = useForm();

  const { control, reset, getValues, setValue } = methods as any;
  const { fields: items, append, replace, update } = useFieldArray({ control, name: `${sectionKey}Items` });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveOk, setSaveOk] = useState<string | null>(null);
  const [savedRows, setSavedRows] = useState<any[] | null>(Array.isArray(initialItems) ? initialItems : null);
  // no per-row refs needed with single editor
  const editorRef = useRef<HTMLDivElement | null>(null);
  const [editIndex, setEditIndex] = useState<number | null>(null);

  // Load existing section data from initialItems (supplied by GET /applications/:id/state)
  useEffect(() => {
    const existing = Array.isArray(initialItems) ? initialItems : [];
    reset({ [`${sectionKey}Items`]: existing, [`${sectionKey}Editor`]: {} });
    replace(existing.map((row: any, idx: number) => ({ id: `${idx}`, ...row })));
  }, [initialItems, sectionKey, reset, replace]);

  function coerceRow(row: any): any {
    const out: any = {};
    for (const f of fields) {
      const v = row?.[f.key];
      if (v === undefined) continue;
      if (f.type === 'numeric') {
        const n = typeof v === 'number' ? v : Number(v);
        out[f.key] = Number.isFinite(n) ? n : undefined;
      } else {
        out[f.key] = v;
      }
    }
    return out;
  }

  const saveImpl = async () => {
    setSaving(true);
    setSaveError(null);
    setSaveOk(null);
    try {
      const values = getValues();
      const rows = (values?.[`${sectionKey}Items`] || []) as any[];
      const data = rows
        .map(coerceRow)
        .filter((r: any) => {
          // keep only rows that have at least one defined (non-empty) value among configured fields
          return (fields || []).some((f) => {
            const v = r?.[f.key];
            return v !== undefined && v !== null && String(v) !== '';
          });
        });
      await ApplicationsApi.updateSection(applicationId, sectionKey, data);
      setSavedRows(data);
      setSaveOk(`Saved ${data.length} row${data.length === 1 ? '' : 's'}`);
    } catch (e: any) {
      const msg = e?.response?.data?.message || e?.response?.data?.error || e?.message || 'Failed to save rows';
      setSaveError(msg);
    } finally {
      setSaving(false);
    }
  };

  useImperativeHandle(ref, () => ({
    save: async () => {
      await saveImpl();
    }
  }), [saveImpl]);

  return (
    <FormProvider {...methods}>
      <Stack spacing={2}>
        {saveError && (
          <Alert severity="error">{saveError}</Alert>
        )}
        {saveOk && (
          <Alert severity="success">{saveOk}</Alert>
        )}
          <Card ref={editorRef}>
            <CardContent>
              <Stack spacing={2}>
                <Typography variant="subtitle2" color="text.secondary">
                  {editIndex === null ? `Add ${itemLabel || 'Item'}` : `Edit ${itemLabel || 'Item'} #${(editIndex ?? 0) + 1}`}
                </Typography>
                {fields.map((f) => (
                  <FieldRenderer 
                    key={f.key} 
                    field={f as any} 
                    pathPrefix={`${sectionKey}Editor`}
                    formData={formData}
                    userRoles={userRoles}
                  />
                ))}
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                  <Button type="button" variant="contained" onClick={() => {
                    const draft = getValues(`${sectionKey}Editor`) || {};
                    const coerced = coerceRow(draft);
                    const hasAny = (fields || []).some((f) => {
                      const v = coerced?.[f.key];
                      return v !== undefined && v !== null && String(v) !== '';
                    });
                    if (!hasAny) return;
                    if (editIndex !== null) {
                      update(editIndex, coerced);
                      const next = [...(savedRows || items.map((x: any) => x))];
                      next[editIndex] = coerced;
                      setSavedRows(next);
                    } else {
                      append(coerced);
                      setSavedRows([...(savedRows || items.map((x: any) => x)), coerced]);
                    }
                    setValue(`${sectionKey}Editor`, {});
                    setEditIndex(null);
                  }}>{editIndex === null ? `Add ${itemLabel || 'Row'}` : `Update ${itemLabel || 'Row'}`}</Button>
                  <Button type="button" variant="outlined" onClick={saveImpl} disabled={saving}>
                    {saving ? 'Saving…' : 'Save rows'}
                  </Button>
                  <Button type="button" variant="outlined" color="inherit" onClick={() => { setValue(`${sectionKey}Editor`, {}); setEditIndex(null); }}>Clear</Button>
                </Stack>
              </Stack>
            </CardContent>
          </Card>

          {(savedRows && savedRows.length > 0) && (
            <Box sx={{ mt: 2 }}>
              <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1 }}>
                Saved items
              </Typography>
              <Stack spacing={1} sx={{ display: { xs: 'flex', sm: 'none' } }}>
                {savedRows.map((row, idx) => (
                  <Card key={`saved-${idx}`} variant="outlined">
                    <CardContent>
                      <Stack spacing={1}>
                        {(fields || []).map((f) => (
                          <Box key={f.key} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                            <Typography component="span" variant="caption" color="text.secondary">{f.label}</Typography>
                            <Typography component="span" variant="body2">{row?.[f.key] ?? ''}</Typography>
                          </Box>
                        ))}
                        <Box sx={{ textAlign: 'right' }}>
                          <Button size="small" variant="text" startIcon={<EditIcon />} onClick={() => {
                            setEditIndex(idx);
                            setValue(`${sectionKey}Editor`, savedRows[idx] || {});
                            const el = editorRef.current;
                            if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                          }}>Edit</Button>
                        </Box>
                      </Stack>
                    </CardContent>
                  </Card>
                ))}
              </Stack>
              <Box sx={{ display: { xs: 'none', sm: 'block' } }}>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      {(fields || []).map((f) => (
                        <TableCell key={f.key}>{f.label}</TableCell>
                      ))}
                      <TableCell align="right">Actions</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {savedRows.map((row, idx) => (
                      <TableRow key={`row-${idx}`}>
                        {(fields || []).map((f) => (
                          <TableCell key={f.key}>{row?.[f.key] ?? ''}</TableCell>
                        ))}
                        <TableCell align="right">
                          <IconButton size="small" onClick={() => {
                            setEditIndex(idx);
                            setValue(`${sectionKey}Editor`, savedRows[idx] || {});
                            const el = editorRef.current;
                            if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                          }}>
                            <EditIcon fontSize="small" />
                          </IconButton>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Box>
            </Box>
          )}
      </Stack>
    </FormProvider>
  );
});


function prettyAccept(accept?: string[]) {
  if (!accept || accept.length === 0) return 'Any';
  return accept.map((a) => (a.startsWith('image/') ? a.replace('image/', '').toUpperCase() : a.split('/')[1]?.toUpperCase() || a)).join(', ');
}

function DocumentRow({ 
  applicationId, 
  doc, 
  onOcrComplete 
}: { 
  applicationId: string; 
  doc: any;
  onOcrComplete?: (docKey: string, ocrResults: Record<string, { text: string; confidence?: number }>) => void;
}) {
  const [uploadStatus, setUploadStatus] = useState<'idle' | 'uploading' | 'success' | 'error'>('idle');
  const [errorDetails, setErrorDetails] = useState<any>(null);
  const [documentId, setDocumentId] = useState<number | null>(null);
  const { showInfo, showError: showNotificationError, showSuccess } = useNotificationHelpers();
  const queryClient = useQueryClient();
  
  // OCR status tracking
  const [ocrPhase, setOcrPhase] = useState<'idle' | 'processing' | 'ready' | 'failed'>('idle');
  const [extractedFieldCount, setExtractedFieldCount] = useState(0);
  const [needsReview, setNeedsReview] = useState(false);
  
  // Query existing documents for this application
  const { data: existingDocs } = useQuery({
    queryKey: ['applicationDocuments', applicationId],
    queryFn: async () => {
      const { data } = await ApplicationsApi.listDocuments(applicationId);
      return data.items || [];
    },
    enabled: !!applicationId,
    staleTime: 30000, // 30 seconds
  });
  
  // Find matching document for this doc key
  const existingDoc = useMemo(() => {
    return existingDocs?.find((d: any) => d.doc_key === doc.key);
  }, [existingDocs, doc.key]);
  
  // Initialize state from existing document
  useEffect(() => {
    if (existingDoc && !documentId) {
      setUploadStatus('success');
      setDocumentId(existingDoc.id);
      console.log(`${doc.label} already uploaded (ID ${existingDoc.id})`);
    }
  }, [existingDoc, documentId, doc.label]);
  
  // OCR polling - only start if document is uploaded and OCR is supported
  const ocrEnabled = documentId !== null && isOcrSupported(doc.key);
  const { retry: retryOcr } = useOcrStatus(
    applicationId,
    documentId || 0,
    {
      autoStart: ocrEnabled,
      stopOnComplete: true,
      onComplete: (result) => {
        setOcrPhase('ready');
        const fieldCount = Object.keys(result.queryResults || {}).length;
        setExtractedFieldCount(fieldCount);
        
        // Check if any fields have confidence < 90%
        const lowConfidence = Object.values(result.queryResults || {})
          .some((r: any) => r.confidence && r.confidence < 90);
        setNeedsReview(lowConfidence);
        
        logger.info('OCR', 'Document analysis complete', { 
          docKey: doc.key, 
          fieldCount,
          needsReview: lowConfidence 
        });
        
        showSuccess(
          'Data Extracted Successfully',
          `Found ${fieldCount} field${fieldCount !== 1 ? 's' : ''} in your document.`
        );
        
        // Trigger parent callback
        if (result.queryResults && onOcrComplete) {
          onOcrComplete(doc.key, result.queryResults);
        }
      },
      onError: (error) => {
        setOcrPhase('failed');
        logger.error('OCR', 'OCR processing failed', { docKey: doc.key, error: error.message });
        showNotificationError(
          'Document Analysis Failed',
          error.message
        );
      }
    }
  );
  
  // Update OCR phase when polling starts
  useEffect(() => {
    if (ocrEnabled && ocrPhase === 'idle') {
      setOcrPhase('processing');
    }
  }, [ocrEnabled, ocrPhase]);

  const handleViewDocument = () => {
    if (!documentId) return;
    // Open document in new tab
    const baseUrl = import.meta.env.VITE_API_BASE_URL || '';
    const url = `${baseUrl}/applications/${applicationId}/documents/${documentId}/content`;
    window.open(url, '_blank');
  };
  
  async function handleFile(e: ChangeEvent<HTMLInputElement>) {
    if (!e.target.files || e.target.files.length === 0) return;
    const file = e.target.files[0];
    
    // Reset status
    setUploadStatus('uploading');
    setErrorDetails(null);
    setDocumentId(null);
    
    try {
      // size/type gating (basic)
      if (doc.maxSizeMB && file.size > doc.maxSizeMB * 1024 * 1024) {
        throw new Error(`File too large. Max ${doc.maxSizeMB}MB`);
      }
      if (Array.isArray(doc.accept) && doc.accept.length > 0 && !doc.accept.includes(file.type)) {
        // allow common JPEG aliases
        const ok = doc.accept.includes('image/jpeg') && (file.type === 'image/jpg' || file.type === 'image/jpeg');
        if (!ok) {
          throw new Error(`Invalid type. Allowed: ${prettyAccept(doc.accept)}`);
        }
      }
      
      const up = await UploadsApi.uploadLocal(file);
      const { tempId, mimeType, sizeBytes } = up;
      // Convert tempId to number (backend validation expects number)
      const tempIdNum = typeof tempId === 'string' ? parseInt(tempId, 10) : tempId;
      const reg = await DocumentsApi.register(applicationId, { docKey: doc.key, tempId: tempIdNum, mimeType, sizeBytes });
      
      // Get document ID for OCR polling
      const id = reg?.data?.applicationDocumentId;
      setUploadStatus('success');
      
      if (id) {
        setDocumentId(id);
        console.log(`${doc.label} uploaded (ID ${id})`);
        
        // Invalidate documents cache to trigger refetch
        queryClient.invalidateQueries({ queryKey: ['applicationDocuments', applicationId] });
        
        // Show notification if OCR is supported
        if (isOcrSupported(doc.key)) {
          showInfo(
            'Document Uploaded',
            'Analyzing document for auto-fill...'
          );
        }
      }
    } catch (err: any) {
      setUploadStatus('error');
      setErrorDetails(err);
    }
  }

  return (
    <Stack spacing={2} sx={{ border: '1px solid', borderColor: uploadStatus === 'error' ? 'error.main' : uploadStatus === 'success' ? 'success.main' : 'divider', p: 1.5, borderRadius: 1 }}>
      <Stack direction={{ xs: 'column', sm: 'row' }} alignItems={{ xs: 'stretch', sm: 'center' }} spacing={2}>
        <Box sx={{ flex: 1 }}>
          <Typography variant="body1">{doc.label}</Typography>
          <Stack direction="row" flexWrap="wrap" spacing={1} sx={{ mt: 0.5 }}>
            {doc.required && <Chip size="small" color="error" label="Required" />}
            {doc.accept && <Chip size="small" variant="outlined" label={prettyAccept(doc.accept)} />}
            {doc.maxSizeMB && <Chip size="small" variant="outlined" label={`≤ ${doc.maxSizeMB}MB`} />}
            {uploadStatus === 'uploading' && <Chip size="small" color="info" label="Uploading..." />}
            {uploadStatus === 'success' && <Chip size="small" color="success" label="Uploaded ✓" />}
            {uploadStatus === 'error' && <Chip size="small" color="error" label="Failed" />}
          </Stack>
          {existingDoc && uploadStatus === 'success' && (
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
              {existingDoc.mimeType} • {(existingDoc.sizeBytes / 1024).toFixed(1)} KB
              {existingDoc.createdAt && ` • Uploaded ${new Date(existingDoc.createdAt).toLocaleDateString()}`}
            </Typography>
          )}
        </Box>
        <Stack direction="row" spacing={1} sx={{ width: { xs: '100%', sm: 'auto' } }}>
          {uploadStatus === 'success' && documentId && (
            <Button 
              variant="outlined"
              onClick={handleViewDocument}
              sx={{ minWidth: { xs: 'auto', sm: '100px' } }}
            >
              View
            </Button>
          )}
          <Button 
            fullWidth={uploadStatus !== 'success'}
            variant={uploadStatus === 'success' ? 'outlined' : 'contained'}
            component="label"
            disabled={uploadStatus === 'uploading'}
            color={uploadStatus === 'error' ? 'error' : 'primary'}
            sx={{ minWidth: { xs: 'auto', sm: '100px' } }}
          >
            {uploadStatus === 'uploading' ? 'Uploading...' : uploadStatus === 'success' ? 'Replace' : 'Upload'}
            <input 
              type="file" 
              hidden 
              onChange={handleFile} 
              accept={Array.isArray(doc.accept) ? doc.accept.join(',') : undefined} 
            />
          </Button>
        </Stack>
      </Stack>
      
      {/* OCR Status Card */}
      {uploadStatus === 'success' && isOcrSupported(doc.key) && ocrPhase !== 'idle' && (
        <OcrStatusCard
          status={ocrPhase}
          fieldCount={extractedFieldCount}
          needsReview={needsReview}
          onRetry={ocrPhase === 'failed' ? retryOcr : undefined}
          onSkip={() => {
            setOcrPhase('idle');
            logger.info('OCR', 'User skipped OCR review', { docKey: doc.key });
          }}
        />
      )}
      
      {errorDetails && <ErrorDisplay error={errorDetails} />}
    </Stack>
  );
}


