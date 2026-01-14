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
import { convertFormValuesToCorrectTypes, mapAnswersToFormStructure, extractSchemaDefaults, mergeDefaultsWithAnswers } from '../lib/formSchemaUtils';
import StepProgress from '../components/StepProgress';
import { useNotificationHelpers } from '../contexts/NotificationContext';
import { useFormVisibility } from '../hooks/useFormVisibility';
import { isFieldVisible } from '../lib/formConditions';
import type { FormJson, FieldBase } from '../types/form';
import { FormTemplatePreview } from '../components/FormTemplatePreview';
import { validateFormSubmission, formatValidationErrors, scrollToFirstError } from '../lib/formValidation';

export function ApplicationFormPage() {
  const { applicationId } = useParams();
  const user = useAuthStore((s) => s.user);
  const userRoles = (user?.roles || ['user']) as string[];
  const { showSuccess, showInfo, showError } = useNotificationHelpers();
  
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
    refetchOnMount: true,
  });

  // Saved answers from combined state
  const savedAnswers = applicationStateQuery.data?.answers || {};
  const savedSections = applicationStateQuery.data?.sections || {};
  
  // Map the saved answers to the form structure and merge with schema defaults
  const mappedAnswers = useMemo(() => {
    const sections = formQuery.data?.sections;
    if (Array.isArray(sections) && sections.length > 0) {
      const schemaDefaults = extractSchemaDefaults(sections);
      const answers = savedAnswers ? mapAnswersToFormStructure(savedAnswers, sections) : {};
      return mergeDefaultsWithAnswers(schemaDefaults, answers);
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

  // Auto-populate signature dates when signatures are captured
  useEffect(() => {
    if (!formQuery.data?.sections) return;
    
    // Get all signature fields from the schema
    const signatureFields: Array<{ sectionKey: string; fieldKey: string }> = [];
    formQuery.data.sections?.forEach((section: any) => {
      section.fields?.forEach((field: any) => {
        if (field.type === 'signature') {
          // Check if corresponding date field exists
          const dateFieldKey = `${field.key}_date`;
          const hasDateField = section.fields.some((f: any) => f.key === dateFieldKey);
          if (hasDateField) {
            signatureFields.push({
              sectionKey: section.key,
              fieldKey: field.key
            });
          }
        }
      });
    });
    
    // Watch signature fields and auto-set date fields
    const subscription = watch((formValues, { name }) => {
      if (!name) return;
      
      signatureFields.forEach(({ sectionKey, fieldKey }) => {
        const fullFieldName = `${sectionKey}.${fieldKey}`;
        if (name === fullFieldName && formValues[name]) {
          const dateFieldName = `${sectionKey}.${fieldKey}_date`;
          const currentDate = new Date().toISOString().split('T')[0];
          
          // Only set if not already set to avoid loops
          if (getValues(dateFieldName) !== currentDate) {
            setValue(dateFieldName, currentDate, { shouldDirty: true });
            logger.info('APPLICATION_FORM', 'Auto-populated signature date', {
              signatureField: fullFieldName,
              dateField: dateFieldName,
              date: currentDate
            });
            console.log(`[SIGNATURE_DATE] Auto-populating ${dateFieldName} with ${currentDate}`);
          }
        }
      });
    });
    
    return () => subscription.unsubscribe();
  }, [formQuery.data?.sections, watch, setValue, getValues]);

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
      // Use reset with keepDefaultValues: false to force update all fields
      reset(nested, { keepDefaultValues: false });

      // Also set individual values to ensure they're registered
      Object.entries(mappedAnswers).forEach(([key, value]) => {
        setValue(key, value, { shouldDirty: false, shouldTouch: false });
      });
    }
  }, [mappedAnswers, reset, setValue]);

  // Use visibleSections from the visibility hook instead of all sections
  const [activeSectionIdx, setActiveSectionIdx] = useState(0);
  const isLast = activeSectionIdx === Math.max(0, visibleSections.length - 1);
  const isFirst = activeSectionIdx === 0;

  // Clamp activeSectionIdx when sections become hidden
  // This prevents the index from pointing beyond visible sections
  useEffect(() => {
    if (activeSectionIdx >= visibleSections.length && visibleSections.length > 0) {
      setActiveSectionIdx(visibleSections.length - 1);
    }
  }, [visibleSections.length, activeSectionIdx]);

  // Repeater refs for global draft save
  type RepeaterHandle = { save: () => Promise<void> };
  const repeaterRefs = useRef<Record<string, RefObject<RepeaterHandle>>>({});
  const queryClient = useQueryClient();

  // For user-facing forms, editing is allowed if the application is in DRAFT state
  // Workflow-based role restrictions are for admin/ops views only
  const isEditable = true; // Users can always edit their own draft applications

  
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
    
    // First, validate the form
    const values = getValues();
    
    // Fetch uploaded documents for validation
    let uploadedDocuments: any[] = [];
    try {
      const { data } = await ApplicationsApi.listDocuments(applicationId);
      uploadedDocuments = Array.isArray(data?.items) ? data.items : [];
    } catch (err) {
      logger.warn('APP', 'Could not fetch documents for validation', { error: err });
    }
    
    const validationErrors = validateFormSubmission(
      formQuery.data,
      values,
      userRoles,
      uploadedDocuments
    );
    
    if (validationErrors.length > 0) {
      logger.warn('APP', 'Form validation failed', { applicationId, errorCount: validationErrors.length, errors: validationErrors });
      const errorMessage = formatValidationErrors(validationErrors);
      showError('Please Complete Required Fields', errorMessage);
      
      // Scroll to first error
      if (validationErrors[0]) {
        scrollToFirstError(validationErrors[0].path);
      }
      
      return; // Block preview
    }
    
    // Save current form data
    try {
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
  }, [applicationId, getValues, formQuery.data, userRoles, showError]);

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
                              readOnly={!isEditable} 
                              formData={formValues || {}}
                              userRoles={userRoles}
                            />
                          );
                        })}
                      </Stack>
                    )}
                    {!isEditable && (
                      <Alert severity="info" sx={{ mt: 2 }}>
                        Editing is disabled. This application may have already been submitted.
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
                      Please upload the following documents.
                    </Typography>
                    <Stack spacing={1}>
                      {formQuery.data.documents.map((doc: any) => (
                        <DocumentRow 
                          key={doc.key} 
                          applicationId={applicationId!} 
                          doc={doc}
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
                    disabled={!isEditable}
                  >
                    Save as Draft
                  </Button>
                  {isLast && (
                    <Button 
                      variant="contained" 
                      color="primary"
                      onClick={handleSubmitClick}
                      disabled={!isEditable}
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

              {/* Workflow actions - HIDDEN: Debug UI, not needed for user-facing forms */}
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
                {fields.map((f) => {
                  // For repeater fields, use the current editor item's data for condition evaluation
                  const editorData = getValues(`${sectionKey}Editor`) || {};
                  
                  // Check if field is visible based on visibleWhen condition and current data
                  const visible = isFieldVisible(f as FieldBase, editorData, userRoles);
                  if (!visible) return null;
                  
                  return (
                    <FieldRenderer 
                      key={f.key} 
                      field={f as any} 
                      pathPrefix={`${sectionKey}Editor`}
                      formData={editorData}
                      userRoles={userRoles}
                    />
                  );
                })}
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                  <Button type="button" variant="contained" onClick={() => {
                    const draft = getValues(`${sectionKey}Editor`) || {};
                    const coerced = coerceRow(draft);
                    
                    // Check if user has entered ANYTHING at all
                    const hasAny = Object.keys(coerced).some(key => {
                      const v = coerced[key];
                      return v !== undefined && v !== null && String(v) !== '';
                    });
                    
                    if (!hasAny) {
                      setSaveError('Please fill in at least one field');
                      return;
                    }
                    
                    // Validate ALL required fields that are currently visible in the editor
                    // We need to check the ACTUAL rendered fields, not the filtered schema
                    const visibleFields = (fields || []).filter((f) => isFieldVisible(f as FieldBase, coerced, userRoles));
                    const missingRequired = visibleFields.filter((f) => {
                      if (!f.required) return false;
                      const v = coerced?.[f.key];
                      return v === undefined || v === null || String(v).trim() === '';
                    });
                    
                    if (missingRequired.length > 0) {
                      setSaveError(`Please fill in required fields: ${missingRequired.map(f => f.label).join(', ')}`);
                      return;
                    }
                    
                    setSaveError(null);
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
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      {/* Hardcoded summary columns - independent of backend filtering */}
                      {[
                        { key: 'type', label: 'Asset Type' },
                        { key: 'outstanding_balance', label: 'Outstanding Balance' },
                        { key: 'monthly_repayments', label: 'Monthly Repayments' },
                        { key: 'total_value_credit', label: 'Total Value of Credit' }
                      ].map((col) => (
                        <TableCell key={col.key}>{col.label}</TableCell>
                      ))}
                      <TableCell align="right">Actions</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {savedRows.map((row, idx) => (
                      <TableRow key={`row-${idx}`}>
                        {[
                          { key: 'type', label: 'Asset Type' },
                          { key: 'outstanding_balance', label: 'Outstanding Balance' },
                          { key: 'monthly_repayments', label: 'Monthly Repayments' },
                          { key: 'total_value_credit', label: 'Total Value of Credit' }
                        ].map((col) => (
                          <TableCell key={col.key}>
                            {row?.[col.key] !== undefined && row?.[col.key] !== null && row?.[col.key] !== '' 
                              ? String(row?.[col.key]) 
                              : <Typography variant="body2" color="text.disabled">—</Typography>
                            }
                          </TableCell>
                        ))}
                        <TableCell align="right">
                          <IconButton size="small" onClick={() => {
                            setSaveError(null);
                            setEditIndex(idx);
                            // Set the editor data as a whole object
                            setValue(`${sectionKey}Editor`, savedRows[idx] || {}, { shouldValidate: true, shouldDirty: true });
                            // Scroll to editor after a short delay to ensure fields have rendered
                            setTimeout(() => {
                            const el = editorRef.current;
                              if (el && typeof el.scrollIntoView === 'function') {
                                el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                              }
                            }, 100);
                          }}>
                            <EditIcon fontSize="small" />
                          </IconButton>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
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
  doc 
}: { 
  applicationId: string; 
  doc: any;
}) {
  const [uploadStatus, setUploadStatus] = useState<'idle' | 'uploading' | 'success' | 'error'>('idle');
  const [errorDetails, setErrorDetails] = useState<any>(null);
  const [documentId, setDocumentId] = useState<number | null>(null);
  const queryClient = useQueryClient();
  
  // Query existing documents for this application
  const { data: existingDocsData } = useQuery({
    queryKey: ['applicationDocuments', applicationId],
    queryFn: async () => {
      const { data } = await ApplicationsApi.listDocuments(applicationId);
      return data;
    },
    enabled: !!applicationId,
    staleTime: 30000,
  });
  const existingDocs = Array.isArray(existingDocsData?.items) ? existingDocsData.items : [];
  
  // Find matching document for this doc key
  const existingDoc = useMemo(() => {
    if (!Array.isArray(existingDocs)) return null;
    return existingDocs.find((d: any) => d.doc_key === doc.key);
  }, [existingDocs, doc.key]);
  
  // Initialize state from existing document
  useEffect(() => {
    if (existingDoc && !documentId) {
      setUploadStatus('success');
      setDocumentId(existingDoc.id);
      console.log(`${doc.label} already uploaded (ID ${existingDoc.id})`);
    }
  }, [existingDoc, documentId, doc.label]);

  const handleViewDocument = () => {
    if (!documentId) return;
    const baseUrl = import.meta.env.VITE_API_BASE_URL || '';
    const url = `${baseUrl}/applications/${applicationId}/documents/${documentId}/content`;
    window.open(url, '_blank');
  };
  
  async function handleFile(e: ChangeEvent<HTMLInputElement>) {
    if (!e.target.files || e.target.files.length === 0) return;
    const file = e.target.files[0];
    
    setUploadStatus('uploading');
    setErrorDetails(null);
    setDocumentId(null);
    
    try {
      // size/type gating
      if (doc.maxSizeMB && file.size > doc.maxSizeMB * 1024 * 1024) {
        throw new Error(`File too large. Max ${doc.maxSizeMB}MB`);
      }
      if (Array.isArray(doc.accept) && doc.accept.length > 0 && !doc.accept.includes(file.type)) {
        const ok = doc.accept.includes('image/jpeg') && (file.type === 'image/jpg' || file.type === 'image/jpeg');
        if (!ok) {
          throw new Error(`Invalid type. Allowed: ${prettyAccept(doc.accept)}`);
        }
      }
      
      const up = await UploadsApi.uploadLocal(file);
      const { tempId, mimeType, sizeBytes } = up;
      const tempIdNum = typeof tempId === 'string' ? parseInt(tempId, 10) : tempId;
      const reg = await DocumentsApi.register(applicationId, { docKey: doc.key, tempId: tempIdNum, mimeType, sizeBytes });
      
      const id = reg?.data?.applicationDocumentId;
      setUploadStatus('success');
      
      if (id) {
        setDocumentId(id);
        console.log(`${doc.label} uploaded (ID ${id})`);
        queryClient.invalidateQueries({ queryKey: ['applicationDocuments', applicationId] });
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
      
      {errorDetails && <ErrorDisplay error={errorDetails} />}
    </Stack>
  );
}


