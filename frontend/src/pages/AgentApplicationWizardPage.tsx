import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, useSearchParams, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Box,
  Typography,
  Paper,
  Stepper,
  Step,
  StepLabel,
  Button,
  Stack,
  Card,
  CardContent,
  Alert,
  CircularProgress,
  TextField,
  Autocomplete,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Divider,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Switch,
  FormControlLabel,
  Tabs,
  Tab,
  LinearProgress,
  Chip
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import SaveIcon from '@mui/icons-material/Save';
import SendIcon from '@mui/icons-material/Send';
import { AgentApi, ProductsApi, LookupsApi, FormsApi, UploadsApi, DocumentsApi } from '../lib/api';
import logger from '../lib/logger';
import SignatureField from '../components/SignatureField';
import { useNotificationHelpers } from '../contexts/NotificationContext';
import { useFormVisibility } from '../hooks/useFormVisibility';
import { validateAnswerKeys } from '../lib/formValidation';
import { evaluateCondition } from '../lib/formConditions';
import type { FormJson } from '../types/form';

// DropdownField component that handles both static options and lookup data
function DropdownField({ field, value, onChange }: { 
  field: any; 
  value: any; 
  onChange: (value: any) => void; 
}) {
  const { data: lookupOptions = [], isLoading: lookupLoading } = useQuery({
    queryKey: ['lookups', field.optionsCategory],
    queryFn: async () => {
      if (!field.optionsCategory) return [];
      const response = await LookupsApi.list(field.optionsCategory);
      return response.data || [];
    },
    enabled: !!field.optionsCategory,
  });

  // Use lookup data if available, otherwise fall back to static options
  const options = field.optionsCategory && lookupOptions.length > 0 
    ? lookupOptions.map((o: any) => ({ 
        value: o.value ?? o.key ?? o.id ?? o.label, 
        label: o.label ?? String(o.value ?? o.key ?? o.id) 
      }))
    : (Array.isArray(field.options) ? field.options : []);

  return (
    <FormControl fullWidth>
      <InputLabel>{field.label}</InputLabel>
      <Select
        value={value || ''}
        onChange={(e) => onChange(e.target.value)}
        label={field.label}
        disabled={lookupLoading}
      >
        {options.map((option: any) => (
          <MenuItem key={option.value || option} value={option.value || option}>
            {option.label || option}
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  );
}

interface Client {
  id: number;
  email: string;
  first_name: string;
  last_name: string;
  cell_phone: string;
}

interface Product {
  id?: number;
  key: string;
  name: string;
  description?: string;
}

// Document upload component for agent applications
function AgentDocumentUpload({ 
  applicationId, 
  docDef,
  formData 
}: { 
  applicationId: string | number; 
  docDef: any;
  formData: Record<string, any>;
}) {
  const [uploadStatus, setUploadStatus] = useState<'idle' | 'uploading' | 'success' | 'error'>('idle');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [documentId, setDocumentId] = useState<number | null>(null);
  const { showSuccess, showError } = useNotificationHelpers();
  const queryClient = useQueryClient();
  
  // Query existing documents for this application
  const { data: existingDocs } = useQuery({
    queryKey: ['applicationDocuments', applicationId],
    queryFn: async () => {
      const { data } = await ApplicationsApi.listDocuments(String(applicationId));
      return data.items || [];
    },
    enabled: !!applicationId,
    staleTime: 30000, // 30 seconds
  });
  
  // Find matching document for this doc key
  const existingDoc = React.useMemo(() => {
    return existingDocs?.find((d: any) => d.doc_key === docDef.key);
  }, [existingDocs, docDef.key]);
  
  // Initialize state from existing document
  React.useEffect(() => {
    if (existingDoc && !documentId) {
      setUploadStatus('success');
      setDocumentId(existingDoc.id);
      console.log(`${docDef.label} already uploaded (ID ${existingDoc.id})`);
    }
  }, [existingDoc, documentId, docDef.label]);
  
  // Evaluate if document is required based on form state
  const isRequired = useMemo(() => {
    if (docDef.required) return true;
    if (docDef.requiredWhen) {
      return evaluateCondition(docDef.requiredWhen, formData);
    }
    return false;
  }, [docDef, formData]);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate file type
    if (docDef.accept && !docDef.accept.includes(file.type)) {
      showError('Invalid File Type', `Please upload: ${docDef.accept.join(', ')}`);
      return;
    }

    // Validate file size
    const maxBytes = (docDef.maxSizeMB || 10) * 1024 * 1024;
    if (file.size > maxBytes) {
      showError('File Too Large', `Maximum size: ${docDef.maxSizeMB || 10}MB`);
      return;
    }

    setUploadStatus('uploading');
    setUploadProgress(0);
    setErrorMessage(null);

    try {
      // Step 1: Upload file to blob storage (get tempId)
      logger.info('AGENT_DOC_UPLOAD', 'Uploading file', {
        fileName: file.name,
        fileSize: file.size,
        fileType: file.type,
        docKey: docDef.key
      });

      const uploadResponse = await UploadsApi.uploadLocal(file);
      const { tempId, mimeType, sizeBytes } = uploadResponse;
      const tempIdNum = Number(tempId); // Convert string to number

      setUploadProgress(50);

      logger.info('AGENT_DOC_UPLOAD', 'File uploaded, registering document', {
        tempId: tempIdNum,
        mimeType,
        sizeBytes,
        applicationId,
        docKey: docDef.key
      });

      // Step 2: Register document with application
      const reg = await DocumentsApi.register(String(applicationId), {
        docKey: docDef.key,
        tempId: tempIdNum, // Use number instead of string
        mimeType,
        sizeBytes
      });

      setUploadProgress(100);
      setUploadStatus('success');
      
      // Get document ID for viewing
      const id = reg?.data?.applicationDocumentId;
      if (id) {
        setDocumentId(id);
        
        // Invalidate documents cache to trigger refetch
        queryClient.invalidateQueries({ queryKey: ['applicationDocuments', applicationId] });
      }
      
      showSuccess('Document Uploaded', `${docDef.label} uploaded successfully`);
      
      logger.info('AGENT_DOC_UPLOAD', 'Document registered successfully', {
        applicationId,
        docKey: docDef.key,
        tempId,
        documentId: id
      });
    } catch (error: any) {
      setUploadStatus('error');
      const errorMsg = error?.response?.data?.message || error.message || 'Upload failed';
      setErrorMessage(errorMsg);
      showError('Upload Failed', errorMsg);
      
      logger.error('AGENT_DOC_UPLOAD', 'Upload failed', {
        error: error,
        errorMessage: errorMsg,
        applicationId,
        docKey: docDef.key
      });
    }
  };

  const handleViewDocument = () => {
    if (!documentId) return;
    // Open document in new tab
    const baseUrl = import.meta.env.VITE_API_BASE_URL || '';
    const url = `${baseUrl}/applications/${applicationId}/documents/${documentId}/content`;
    window.open(url, '_blank');
  };
  
  const prettyAccept = (accept: string[]) => {
    return accept.map(t => {
      if (t === 'application/pdf') return 'PDF';
      if (t === 'image/jpeg' || t === 'image/jpg') return 'JPG';
      if (t === 'image/png') return 'PNG';
      return t;
    }).join(', ');
  };

  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Stack spacing={2}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 2 }}>
          <Box sx={{ flex: 1, minWidth: 200 }}>
            <Typography variant="body1" fontWeight={500}>
              {docDef.label}
            </Typography>
            <Stack direction="row" spacing={1} sx={{ mt: 1, flexWrap: 'wrap', gap: 0.5 }}>
              {isRequired && <Chip size="small" color="error" label="Required" />}
              {docDef.accept && <Chip size="small" variant="outlined" label={prettyAccept(docDef.accept)} />}
              {docDef.maxSizeMB && <Chip size="small" variant="outlined" label={`≤ ${docDef.maxSizeMB}MB`} />}
              {uploadStatus === 'success' && <Chip size="small" color="success" label="Uploaded ✓" />}
              {uploadStatus === 'error' && <Chip size="small" color="error" label="Failed" />}
            </Stack>
            {existingDoc && uploadStatus === 'success' && (
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                {existingDoc.mime_type} • {(existingDoc.size_bytes / 1024).toFixed(1)} KB
                {existingDoc.created_at && ` • Uploaded ${new Date(existingDoc.created_at).toLocaleDateString()}`}
              </Typography>
            )}
          </Box>
          
          <Stack direction="row" spacing={1}>
            {uploadStatus === 'success' && documentId && (
              <Button
                variant="outlined"
                onClick={handleViewDocument}
              >
                View
              </Button>
            )}
            <Button
              variant={uploadStatus === 'success' ? 'outlined' : 'contained'}
              component="label"
              disabled={uploadStatus === 'uploading'}
              color={uploadStatus === 'error' ? 'error' : 'primary'}
            >
              {uploadStatus === 'uploading' ? `Uploading... ${uploadProgress}%` : uploadStatus === 'success' ? 'Replace' : 'Upload'}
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
          <LinearProgress variant="determinate" value={uploadProgress} />
        )}

        {errorMessage && (
          <Alert severity="error">{errorMessage}</Alert>
        )}
      </Stack>
    </Paper>
  );
}

export function AgentApplicationWizardPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { showSuccess, showWarning, showError } = useNotificationHelpers();
  const [searchParams] = useSearchParams();
  const { id: applicationIdParam } = useParams<{ id?: string }>();
  
  // Determine if we're in edit mode
  const editMode = !!applicationIdParam;
  const editApplicationId = applicationIdParam ? Number(applicationIdParam) : null;
  
  const [activeStep, setActiveStep] = useState(editMode ? 2 : 0); // Start at form step if editing
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [formData, setFormData] = useState<Record<string, any>>({});
  const [applicationId, setApplicationId] = useState<number | null>(editApplicationId);
  const [submitDialogOpen, setSubmitDialogOpen] = useState(false);
  const [isDraftSaving, setIsDraftSaving] = useState(false);
  const [currentSectionIndex, setCurrentSectionIndex] = useState(0);
  const [duplicateDraftConfirm, setDuplicateDraftConfirm] = useState<{ open: boolean; productName?: string; existingAppId?: number }>({ open: false });
  
  // Prefill state
  const [isPrefilling, setIsPrefilling] = useState(false);
  const [prefillError, setPrefillError] = useState<string | null>(null);
  const [prefilledFields, setPrefilledFields] = useState<string[]>([]);

  // Format a readable label for client options
  const formatClientLabel = useCallback((c: any) => {
    const first = c?.first_name ?? c?.firstName ?? '';
    const last = c?.last_name ?? c?.lastName ?? '';
    const combinedName = `${first} ${last}`.trim();
    const primary = combinedName || c?.name || c?.full_name || c?.email || c?.cell_phone || 'Client';
    const secondaryParts = [c?.email, c?.cell_phone].filter(Boolean);
    return secondaryParts.length ? `${primary} (${secondaryParts.join(' • ')})` : primary;
  }, []);

  // Fetch existing application if editing
  const existingAppQuery = useQuery({
    queryKey: ['existingApp', editApplicationId],
    queryFn: async () => {
      if (!editApplicationId) return null;
      const { data } = await AgentApi.getApplication(String(editApplicationId));
      return data.application || data;
    },
    enabled: !!editApplicationId,
  });

  // Fetch clients
  const { data: clients = [], isLoading: clientsLoading } = useQuery({
    queryKey: ['agentClients'],
    queryFn: async () => {
      const response = await AgentApi.listClients();
      return response.data.clients || [];
    },
  });

  // Pre-populate wizard state from existing application when in edit mode
  useEffect(() => {
    if (existingAppQuery.data && editMode && clients.length > 0) {
      const app = existingAppQuery.data;
      
      logger.info('AGENT_WIZARD', 'Loading existing application for editing', { 
        applicationId: app.id,
        productKey: app.product_key,
        hasAnswers: !!app.answers
      });
      
      // Set client (if we have client data)
      if (app.user_id && !selectedClient) {
        const client = clients.find((c: Client) => String(c.id) === String(app.user_id));
        if (client) {
          setSelectedClient(client);
          logger.info('AGENT_WIZARD', 'Client loaded from application', { clientId: client.id });
        }
      }
      
      // Set product
      if (app.product_key && !selectedProduct) {
        setSelectedProduct({ 
          key: app.product_key, 
          name: app.product_name, 
          id: app.product_id 
        });
        logger.info('AGENT_WIZARD', 'Product loaded from application', { productKey: app.product_key });
      }
      
      // Set application ID
      if (!applicationId) {
        setApplicationId(app.id);
      }
      
      // Set form data from existing answers - answers are already in flat "section.field" format
      // CRITICAL: Only set formData ONCE to avoid overwriting user input
      if (app.answers && Object.keys(app.answers).length > 0 && Object.keys(formData).length === 0) {
        // Don't nest the data - answers are already in the correct format!
        setFormData(app.answers);
        logger.info('AGENT_WIZARD', 'Form data loaded from existing application', { 
          fieldCount: Object.keys(app.answers).length,
          sampleKeys: Object.keys(app.answers).slice(0, 5),
          sampleValues: Object.keys(app.answers).slice(0, 3).map(k => ({ [k]: app.answers[k] }))
        });
      }
      
      // Ensure we're on the form step
      if (activeStep < 2) {
        setActiveStep(2);
      }
    }
  }, [existingAppQuery.data, editMode, clients, selectedClient, selectedProduct, applicationId]);

  // Pre-select client from URL params (only in create mode)
  useEffect(() => {
    if (editMode) return; // Skip in edit mode
    
    const clientIdParam = searchParams.get('clientId');
    if (clientIdParam && clients.length > 0 && !selectedClient) {
      const client = clients.find((c: Client) => String(c.id) === clientIdParam);
      if (client) {
        setSelectedClient(client);
        logger.agent('Client pre-selected from URL', { clientId: client.id });
      }
    }
  }, [searchParams, clients, selectedClient, editMode]);

  // Fetch products (ProductsApi.list returns array directly, not wrapped)
  const { data: products = [] } = useQuery({
    queryKey: ['products'],
    queryFn: () => ProductsApi.list(),
  });

  // Fetch form schema when product is selected
  const { data: formSchema, isLoading: schemaLoading } = useQuery({
    queryKey: ['agentFormSchema', selectedProduct?.key],
    queryFn: async () => {
      if (!selectedProduct?.key) return null;
      const response = await AgentApi.getForm(selectedProduct.key);
      return response.data;
    },
    enabled: !!selectedProduct?.key,
  });

  // Get product key and ID from form schema or selected product
  const productKey = selectedProduct?.key || formSchema?.product_key;
  const productId = formSchema?.product_id || selectedProduct?.id;

  // Conditional visibility logic
  const { visibleSections, fieldVisibility, fieldsToClear } = useFormVisibility({
    form: formSchema?.schema as FormJson | null,
    formData,
    userRoles: ['agent'] // Agent users can see agent-only fields
  });

  // Clear values for fields that became hidden
  useEffect(() => {
    if (fieldsToClear.length > 0 && applicationId) {
      logger.info('FORM_VISIBILITY', `Clearing ${fieldsToClear.length} hidden field(s) from agent wizard`, { fieldsToClear });

      // Clear from form state
      setFormData(prev => {
        const updated = { ...prev };
        for (const fieldKey of fieldsToClear) {
          // Extract just the field name (after the last dot)
          const parts = fieldKey.split('.');
          const fieldName = parts[parts.length - 1];
          delete updated[fieldName];
        }
        return updated;
      });
    }
  }, [fieldsToClear, applicationId]);

  // Create application draft
  const createDraftMutation = useMutation({
    mutationFn: async ({ clientId }: { clientId: number }) => {
      logger.info('AGENT_WIZARD', 'Creating application draft', { 
        clientId, 
        productKey, 
        productId 
      });
      const response = await AgentApi.createApplication(
        String(clientId), 
        { productKey, productId }
      );
      return response.data;
    },
    onSuccess: async (data) => {
      const appId = data.id;
      setApplicationId(appId);
      
      logger.info('AGENT_WIZARD', 'Application draft created, attempting prefill', { 
        applicationId: appId,
        clientId: selectedClient?.id,
        productKey
      });
      
      // Attempt to prefill client data
      if (selectedClient?.id && productKey) {
        setIsPrefilling(true);
        setPrefillError(null);
        
        try {
          logger.info('AGENT_PREFILL', 'Fetching client prefill data', { 
            clientId: selectedClient.id, 
            productKey 
          });
          
          const prefillResponse = await FormsApi.getPrefill(productKey, selectedClient.id);
          const prefilledData = prefillResponse.data.prefilled || {};
          const appliedFields = prefillResponse.data.applied || [];
          
          logger.info('AGENT_PREFILL', 'Client prefill data fetched successfully', { 
            fieldsCount: Object.keys(prefilledData).length,
            appliedFields 
          });
          
          // Save prefilled data to the agent application
          if (Object.keys(prefilledData).length > 0) {
            // Use AgentApi.updateApplication which sends PUT /agent-applications/:id
            // with { answers: {...} } format
            await AgentApi.updateApplication(String(appId), { answers: prefilledData });
            
            // Update local form data with prefilled values
            setFormData(prefilledData);
            setPrefilledFields(appliedFields);
            
            logger.info('AGENT_PREFILL', 'Prefilled data saved to agent application', { 
              applicationId: appId,
              fieldsCount: Object.keys(prefilledData).length 
            });
            
            showSuccess('Data Pre-filled', `${appliedFields.length} field(s) populated from client's verified data`);
          } else {
            logger.info('AGENT_PREFILL', 'No prefill data available for client');
          }
        } catch (prefillError: any) {
          const prefillStatus = prefillError?.response?.status;
          const prefillErrorMsg = prefillError?.response?.data?.message || prefillError?.message;
          
          logger.warn('AGENT_PREFILL', 'Prefill failed, continuing with empty form', { 
            clientId: selectedClient.id,
            productKey,
            status: prefillStatus,
            error: prefillErrorMsg 
          });
          
          // Don't block the flow if prefill fails
          if (prefillStatus === 403 || prefillStatus === 404) {
            setPrefillError(`Unable to prefill: ${prefillErrorMsg}`);
          } else {
            setPrefillError('Could not load client data automatically. Please fill manually.');
          }
        } finally {
          setIsPrefilling(false);
        }
      }
    },
    onError: (error: any) => {
      logger.error('AGENT_WIZARD', 'Failed to create application draft', { error });
      
      // Handle draft exists error - redirect to existing draft
      if (error?.response?.status === 409 && error?.response?.data?.error === 'draft_exists_for_product') {
        const existingAppId = error.response.data.details.applicationId;
        const productName = selectedProduct?.name || 'this product';
        
        setDuplicateDraftConfirm({
          open: true,
          productName,
          existingAppId,
        });
        return;
      }
      
      showError('Draft Creation Failed', error?.response?.data?.message || error.message);
    },
  });

  // Save draft
  const saveDraftMutation = useMutation({
    mutationFn: async () => {
      if (!applicationId) throw new Error('No application ID');
      await AgentApi.updateApplication(String(applicationId), { answers: formData });
    },
    onSuccess: () => {
      logger.info('AGENT_WIZARD', 'Draft saved successfully', { applicationId });
    },
    onError: (error: any) => {
      logger.error('AGENT_WIZARD', 'Failed to save draft', { error });
      showError('Draft Save Failed', error?.response?.data?.message || error.message);
    },
  });

  // Submit application
  const submitMutation = useMutation({
    mutationFn: async () => {
      if (!applicationId) throw new Error('No application ID');
      if (!selectedClient?.id) throw new Error('No client selected');
      // Submit via agent-applications PUT with status SUBMITTED
      await AgentApi.submitApplication(String(selectedClient.id), String(applicationId), {});
    },
    onSuccess: () => {
      logger.info('AGENT_WIZARD', 'Application submitted successfully', { applicationId });
      queryClient.invalidateQueries({ queryKey: ['agentApplications'] });
      navigate('/agent');
    },
    onError: (error: any) => {
      logger.error('AGENT_WIZARD', 'Failed to submit application', { error });
      showError('Submission Failed', error?.response?.data?.message || error.message);
    },
  });

  const handleNext = () => {
    // In edit mode, skip validation for client/product steps
    if (!editMode) {
      if (activeStep === 0 && !selectedClient) {
        showWarning('Client Required', 'Please select a client');
        return;
      }
      if (activeStep === 1 && !selectedProduct) {
        showWarning('Product Required', 'Please select a product');
        return;
      }
      if (activeStep === 1 && selectedClient && selectedProduct) {
        // Create draft when moving to form step
        createDraftMutation.mutate({
          clientId: selectedClient.id
        });
      }
    }
    setActiveStep((prevStep) => prevStep + 1);
  };

  const handleBack = () => {
    // In edit mode, don't allow going back past the form step
    if (editMode && activeStep <= 2) {
      return;
    }
    setActiveStep((prevStep) => prevStep - 1);
  };

  const handleSaveDraft = async () => {
    if (!applicationId) {
      showWarning('Cannot Save', 'Please complete the first two steps before saving');
      return;
    }
    
    // Validate field keys before saving
    if (formSchema?.schema) {
      const validation = validateAnswerKeys(formData, formSchema.schema);
      if (!validation.valid) {
        logger.error('AGENT_WIZARD', 'Invalid field keys detected', {
          invalidKeys: validation.invalidKeys,
          exampleValidKeys: validation.validKeys
        });
        showError(
          'Form Error',
          `Invalid field keys detected: ${validation.invalidKeys.join(', ')}. All keys must use 'section.field' format.`
        );
        return;
      }
      
      // Log key format for debugging
      logger.info('AGENT_WIZARD_SAVE', 'Saving form data', {
        applicationId,
        totalKeys: Object.keys(formData).length,
        sampleKeys: Object.keys(formData).slice(0, 5),
        keysWithoutDot: Object.keys(formData).filter(k => !k.includes('.')),
        keysWithDot: Object.keys(formData).filter(k => k.includes('.')).slice(0, 5)
      });
    }
    
    setIsDraftSaving(true);
    try {
      await saveDraftMutation.mutateAsync();
      showSuccess('Draft Saved', 'Your progress has been saved successfully');
    } catch (error) {
      // Error already handled in mutation
    } finally {
      setIsDraftSaving(false);
    }
  };

  const handleSubmit = () => {
    setSubmitDialogOpen(true);
  };

  const confirmSubmit = async () => {
    // Validate field keys before submitting
    if (formSchema?.schema) {
      const validation = validateAnswerKeys(formData, formSchema.schema);
      if (!validation.valid) {
        logger.error('AGENT_WIZARD', 'Invalid field keys detected at submission', {
          invalidKeys: validation.invalidKeys,
          exampleValidKeys: validation.validKeys
        });
        showError(
          'Form Error',
          `Cannot submit: Invalid field keys detected: ${validation.invalidKeys.join(', ')}. All keys must use 'section.field' format.`
        );
        setSubmitDialogOpen(false);
        return;
      }
      
      // Log key format for debugging
      logger.info('AGENT_WIZARD_SUBMIT', 'Submitting application with validated keys', {
        applicationId,
        totalKeys: Object.keys(formData).length,
        sampleKeys: Object.keys(formData).slice(0, 5),
        allKeysValid: validation.valid
      });
    }
    
    setSubmitDialogOpen(false);
    try {
      await submitMutation.mutateAsync();
    } catch (error) {
      // Error already handled in mutation
    }
  };

  const handleFieldChange = (fieldKey: string, value: any) => {
    setFormData(prev => ({
      ...prev,
      [fieldKey]: value
    }));
  };

  const isStepOptional = (_step: number) => {
    return false;
  };

  const getStepContent = (step: number) => {
    // Skip client/product selection in edit mode
    if (editMode && step < 2) {
      return null;
    }
    
    switch (step) {
      case 0:
        return (
          <Box sx={{ maxWidth: 600, mx: 'auto' }}>
            <Typography variant="h6" sx={{ mb: 3, textAlign: 'center' }}>
              Select Client
            </Typography>
            <Autocomplete
              options={Array.isArray(clients) ? clients : []}
              getOptionLabel={(option) => formatClientLabel(option)}
              value={selectedClient}
              onChange={(_, newValue) => setSelectedClient(newValue)}
              loading={clientsLoading}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Search and select client"
                  placeholder="Type to search clients..."
                />
              )}
              renderOption={(props, option) => (
                <Box component="li" {...props}>
                  <Box>
                    <Typography variant="subtitle1">{formatClientLabel(option)}</Typography>
                    <Typography variant="body2" color="text.secondary">
                      {[option?.email, option?.cell_phone].filter(Boolean).join(' • ')}
                    </Typography>
                  </Box>
                </Box>
              )}
            />
            {selectedClient && (
              <Card sx={{ mt: 2 }}>
                <CardContent>
                  <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                    Selected Client
                  </Typography>
                  <Typography variant="body2">
                    <strong>Name:</strong> {selectedClient.first_name} {selectedClient.last_name}
                  </Typography>
                  <Typography variant="body2">
                    <strong>Email:</strong> {selectedClient.email}
                  </Typography>
                  <Typography variant="body2">
                    <strong>Phone:</strong> {selectedClient.cell_phone}
                  </Typography>
                </CardContent>
              </Card>
            )}
          </Box>
        );

      case 1:
        return (
          <Box sx={{ maxWidth: 600, mx: 'auto' }}>
            <Typography variant="h6" sx={{ mb: 3, textAlign: 'center' }}>
              Select Product
            </Typography>
            <FormControl fullWidth>
              <InputLabel>Product</InputLabel>
              <Select
                value={selectedProduct?.key || ''}
                onChange={(e) => {
                  const product = Array.isArray(products) ? products.find((p: any) => p.key === e.target.value) : null;
                  setSelectedProduct(product || null);
                }}
                label="Product"
              >
                {(Array.isArray(products) ? products : []).map((product: any) => (
                  <MenuItem key={product.key} value={product.key}>
                    <Box>
                      <Typography variant="subtitle1">{product.name}</Typography>
                      <Typography variant="body2" color="text.secondary">
                        {product.description}
                      </Typography>
                    </Box>
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            {selectedProduct && (
              <Card sx={{ mt: 2 }}>
                <CardContent>
                  <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                    Selected Product
                  </Typography>
                  <Typography variant="body2">
                    <strong>Name:</strong> {selectedProduct.name}
                  </Typography>
                  <Typography variant="body2">
                    <strong>Description:</strong> {selectedProduct.description}
                  </Typography>
                </CardContent>
              </Card>
            )}
          </Box>
        );

      case 2:
        return (
          <Box sx={{ maxWidth: 800, mx: 'auto' }}>
            <Typography variant="h6" sx={{ mb: 3, textAlign: 'center' }}>
              Application Form
            </Typography>

            {/* Prefill Status UI */}
            {!editMode && isPrefilling && (
              <Alert 
                severity="info" 
                sx={{ 
                  mb: 2,
                  display: 'flex', 
                  alignItems: 'center',
                  borderLeft: 4,
                  borderColor: 'info.main'
                }}
              >
                <Stack direction="row" spacing={1} alignItems="center">
                  <CircularProgress size={16} />
                  <Typography variant="body2">Loading client's verified data...</Typography>
                </Stack>
              </Alert>
            )}
            
            {!editMode && prefillError && (
              <Alert 
                severity="warning" 
                sx={{ 
                  mb: 2,
                  borderLeft: 4, 
                  borderColor: 'warning.main' 
                }}
              >
                <Typography variant="body2" fontWeight={600}>
                  ⚠️ Auto-fill Unavailable
                </Typography>
                <Typography variant="body2" sx={{ mt: 0.5 }}>
                  {prefillError}
                </Typography>
                <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5, display: 'block' }}>
                  Please enter the client's information manually.
                </Typography>
              </Alert>
            )}
            
            {!editMode && prefilledFields.length > 0 && !isPrefilling && !prefillError && (
              <Alert severity="success" sx={{ mb: 2, borderLeft: 4, borderColor: 'success.main' }}>
                <Typography variant="body2" fontWeight={600}>
                  ✓ {prefilledFields.length} field{prefilledFields.length !== 1 ? 's' : ''} pre-filled from client's verified data
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  Data was populated from the client's KYC profile. You can review and edit if needed.
                </Typography>
              </Alert>
            )}
            
            {editMode && Object.keys(formData).length > 0 && (
              <Alert severity="info" sx={{ mb: 2 }}>
                Editing existing draft application. Form data has been loaded.
              </Alert>
            )}

            {schemaLoading ? (
              <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
                <CircularProgress />
              </Box>
            ) : formSchema ? (
              <Box>
                {/* Section Tabs */}
                <Paper sx={{ mb: 3 }}>
                  <Tabs
                    value={currentSectionIndex}
                    onChange={(_, newValue) => setCurrentSectionIndex(newValue)}
                    variant="scrollable"
                    scrollButtons="auto"
                    sx={{ borderBottom: 1, borderColor: 'divider' }}
                  >
                    {visibleSections.map((section: any) => (
                      <Tab
                        key={section.key}
                        label={section.title}
                        sx={{ minWidth: 120 }}
                      />
                    ))}
                  </Tabs>
                </Paper>

                {/* Current Section Content */}
                {(() => {
                  const currentSection = visibleSections[currentSectionIndex];
                  
                  if (!currentSection) return null;

                  return (
                    <Card>
                      <CardContent>
                        <Typography variant="h6" sx={{ mb: 3 }}>
                          {currentSection.title}
                        </Typography>
                        
                        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          {(Array.isArray(currentSection.fields) ? currentSection.fields : []).map((field: any) => {
                            // Check field visibility
                            const fieldPath = `${currentSection.key}.${field.key}`;
                            const isVisible = fieldVisibility.get(fieldPath);
                            
                            // Skip hidden fields
                            if (isVisible === false) return null;
                            
                            return (
                            <Box key={field.key}>
                              {field.type === 'text' && (
                                <TextField
                                  fullWidth
                                  label={field.label}
                                  value={formData[fieldPath] || ''}
                                  onChange={(e) => handleFieldChange(fieldPath, e.target.value)}
                                  required={field.required}
                                  disabled={field.readonly === true}
                                  sx={field.readonly ? { 
                                    bgcolor: 'action.disabledBackground',
                                    '& .MuiInputBase-input': { cursor: 'not-allowed' }
                                  } : undefined}
                                />
                              )}
                              {field.type === 'numeric' && (
                                <TextField
                                  fullWidth
                                  type="number"
                                  label={field.label}
                                  value={formData[fieldPath] || ''}
                                  onChange={(e) => handleFieldChange(fieldPath, parseFloat(e.target.value) || 0)}
                                  required={field.required}
                                  disabled={field.readonly === true}
                                  sx={field.readonly ? { 
                                    bgcolor: 'action.disabledBackground',
                                    '& .MuiInputBase-input': { cursor: 'not-allowed' }
                                  } : undefined}
                                />
                              )}
                              {field.type === 'date' && (
                                <TextField
                                  fullWidth
                                  type="date"
                                  label={field.label}
                                  value={formData[fieldPath] || ''}
                                  onChange={(e) => handleFieldChange(fieldPath, e.target.value)}
                                  required={field.required}
                                  disabled={field.readonly === true}
                                  sx={field.readonly ? { 
                                    bgcolor: 'action.disabledBackground',
                                    '& .MuiInputBase-input': { cursor: 'not-allowed' }
                                  } : undefined}
                                  slotProps={{ inputLabel: { shrink: true } }}
                                  InputLabelProps={undefined}
                                />
                              )}
                              {field.type === 'boolean' && (
                                <FormControlLabel
                                  control={
                                    <Switch
                                      checked={formData[fieldPath] || false}
                                      onChange={(e) => handleFieldChange(fieldPath, e.target.checked)}
                                      disabled={field.readonly === true}
                                    />
                                  }
                                  label={field.label}
                                  disabled={field.readonly === true}
                                />
                              )}
                              {field.type === 'dropdown' && (
                                <DropdownField
                                  field={field}
                                  value={formData[fieldPath] || ''}
                                  onChange={(value) => handleFieldChange(fieldPath, value)}
                                />
                              )}
                              {field.type === 'alphanumeric' && (
                                <TextField
                                  fullWidth
                                  label={field.label}
                                  value={formData[fieldPath] || ''}
                                  onChange={(e) => handleFieldChange(fieldPath, e.target.value)}
                                  required={field.required}
                                  disabled={field.readonly === true}
                                  sx={field.readonly ? { 
                                    bgcolor: 'action.disabledBackground',
                                    '& .MuiInputBase-input': { cursor: 'not-allowed' }
                                  } : undefined}
                                  inputProps={{ pattern: '[a-zA-Z0-9]*' }}
                                />
                              )}
                              {field.type === 'signature' && (
                                <SignatureField
                                  label={field.label}
                                  value={formData[fieldPath]}
                                  onChange={(value) => handleFieldChange(fieldPath, value)}
                                  required={field.required}
                                  disabled={field.readonly === true}
                                />
                              )}
                            </Box>
                            );
                          })}
                        </Box>
                      </CardContent>
                    </Card>
                  );
                })()}

                {/* Section Navigation */}
                <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 3 }}>
                  <Button
                    variant="outlined"
                    onClick={() => setCurrentSectionIndex(Math.max(0, currentSectionIndex - 1))}
                    disabled={currentSectionIndex === 0}
                  >
                    Previous Section
                  </Button>
                  
                  <Typography variant="body2" color="text.secondary" sx={{ alignSelf: 'center' }}>
                    Section {currentSectionIndex + 1} of {Array.isArray(formSchema.schema?.sections) ? formSchema.schema.sections.length : 0}
                  </Typography>
                  
                  <Button
                    variant="outlined"
                    onClick={async () => {
                      // Auto-save on section advance
                      if (applicationId) {
                        try {
                          await saveDraftMutation.mutateAsync();
                        } catch {}
                      }
                      setCurrentSectionIndex(Math.min(
                        (Array.isArray(formSchema.schema?.sections) ? formSchema.schema.sections.length : 1) - 1,
                        currentSectionIndex + 1
                      ));
                    }}
                    disabled={currentSectionIndex >= (Array.isArray(formSchema.schema?.sections) ? formSchema.schema.sections.length : 1) - 1}
                  >
                    Next Section
                  </Button>
                </Box>

                {/* Document Upload Section */}
                {formSchema?.schema?.documents && formSchema.schema.documents.length > 0 && (
                  <Card sx={{ mt: 3 }}>
                    <CardContent>
                      <Typography variant="h6" sx={{ mb: 2 }}>
                        Required Documents
                      </Typography>
                      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                        Please upload the following documents for this application.
                      </Typography>
                      <Stack spacing={2}>
                        {formSchema.schema.documents.map((doc: any) => (
                          <AgentDocumentUpload
                            key={doc.key}
                            applicationId={applicationId!}
                            docDef={doc}
                            formData={formData}
                          />
                        ))}
                      </Stack>
                    </CardContent>
                  </Card>
                )}
              </Box>
            ) : (
              <Alert severity="error">Failed to load form schema</Alert>
            )}
          </Box>
        );

      case 3:
        return (
          <Box sx={{ maxWidth: 800, mx: 'auto' }}>
            <Typography variant="h6" sx={{ mb: 3, textAlign: 'center' }}>
              Review & Submit
            </Typography>
            <Card sx={{ mb: 3 }}>
              <CardContent>
                <Typography variant="h6" sx={{ mb: 2 }}>
                  Application Summary
                </Typography>
                <Stack spacing={2}>
                  <Box>
                    <Typography variant="subtitle2" color="text.secondary">Client</Typography>
                    <Typography variant="body1">
                      {selectedClient?.first_name} {selectedClient?.last_name} ({selectedClient?.email})
                    </Typography>
                  </Box>
                  <Box>
                    <Typography variant="subtitle2" color="text.secondary">Product</Typography>
                    <Typography variant="body1">{selectedProduct?.name}</Typography>
                  </Box>
                  <Divider />
                  <Box>
                    <Typography variant="subtitle2" color="text.secondary">Form Data</Typography>
                    {Object.entries(formData).map(([key, value]) => (
                      <Box key={key} sx={{ mt: 1 }}>
                        <Typography variant="body2" sx={{ fontWeight: 500 }}>
                          {key.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase())}:
                        </Typography>
                        <Typography variant="body2" color="text.secondary">
                          {typeof value === 'object' ? JSON.stringify(value) : String(value)}
                        </Typography>
                      </Box>
                    ))}
                  </Box>
                </Stack>
              </CardContent>
            </Card>
            <Alert severity="info">
              Please review all information carefully. Once submitted, the application will be sent for admin review.
            </Alert>
          </Box>
        );

      default:
        return 'Unknown step';
    }
  };

  // Dynamic steps based on mode
  const steps = editMode 
    ? ['Fill Application Form', 'Review & Submit']
    : ['Select Client', 'Select Product', 'Fill Application Form', 'Review & Submit'];

  return (
    <Box sx={{ maxWidth: 1000, mx: 'auto', py: 3 }}>
        {/* Header */}
        <Box sx={{ mb: 4 }}>
          <Stack direction="row" alignItems="center" spacing={2} sx={{ mb: 2 }}>
            <Button
              startIcon={<ArrowBackIcon />}
              onClick={() => navigate('/agent')}
              variant="outlined"
            >
              Back to Dashboard
            </Button>
            <Typography variant="h4" sx={{ fontWeight: 600 }}>
              {editMode ? 'Edit Application' : 'Create Application'}
            </Typography>
          </Stack>
          <Typography variant="body1" color="text.secondary">
            {editMode 
              ? `Continue working on application #${editApplicationId}`
              : 'Step-by-step application creation wizard for your client'
            }
          </Typography>
        </Box>

        {/* Stepper */}
        <Paper sx={{ p: 3, mb: 3 }}>
          <Stepper activeStep={editMode ? activeStep - 2 : activeStep} alternativeLabel>
            {steps.map((label, index) => {
              const stepProps: { completed?: boolean } = {};
              const labelProps: {
                optional?: React.ReactNode;
              } = {};
              if (isStepOptional(index)) {
                labelProps.optional = (
                  <Typography variant="caption">Optional</Typography>
                );
              }
              return (
                <Step key={label} {...stepProps}>
                  <StepLabel {...labelProps}>{label}</StepLabel>
                </Step>
              );
            })}
          </Stepper>
        </Paper>

        {/* Step Content */}
        <Paper sx={{ p: 3, mb: 3 }}>
          {getStepContent(activeStep)}
        </Paper>

        {/* Navigation */}
        <Paper sx={{ p: 3 }}>
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Button
              disabled={editMode ? activeStep <= 2 : activeStep === 0}
              onClick={handleBack}
              variant="outlined"
            >
              Back
            </Button>
            
            <Stack direction="row" spacing={2}>
              {activeStep >= 2 && (
                <Button
                  onClick={handleSaveDraft}
                  disabled={isDraftSaving || saveDraftMutation.isPending}
                  startIcon={<SaveIcon />}
                  variant="outlined"
                >
                  {isDraftSaving ? 'Saving...' : 'Save Draft'}
                </Button>
              )}
              
              {activeStep === steps.length - 1 ? (
                <Button
                  onClick={handleSubmit}
                  disabled={submitMutation.isPending}
                  variant="contained"
                  startIcon={<SendIcon />}
                >
                  Submit Application
                </Button>
              ) : (
                <Button
                  onClick={handleNext}
                  variant="contained"
                  disabled={
                    (activeStep === 0 && !selectedClient) ||
                    (activeStep === 1 && !selectedProduct) ||
                    createDraftMutation.isPending
                  }
                >
                  {createDraftMutation.isPending ? 'Creating...' : 'Next'}
                </Button>
              )}
            </Stack>
          </Stack>
        </Paper>

        {/* Submit Confirmation Dialog */}
        <Dialog open={submitDialogOpen} onClose={() => setSubmitDialogOpen(false)}>
          <DialogTitle>Confirm Submission</DialogTitle>
          <DialogContent>
            <Typography>
              Are you sure you want to submit this application? Once submitted, it will be sent for admin review and cannot be edited.
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setSubmitDialogOpen(false)}>Cancel</Button>
            <Button 
              onClick={confirmSubmit} 
              variant="contained"
              disabled={submitMutation.isPending}
            >
              {submitMutation.isPending ? 'Submitting...' : 'Submit'}
            </Button>
          </DialogActions>
        </Dialog>
        {/* Duplicate Draft Confirmation Dialog */}
        <Dialog
          open={duplicateDraftConfirm.open}
          onClose={() => setDuplicateDraftConfirm({ open: false })}
          maxWidth="xs"
          fullWidth
        >
          <DialogTitle>Draft Already Exists</DialogTitle>
          <DialogContent>
            <Typography variant="body2">
              A draft application for {duplicateDraftConfirm.productName || 'this product'} already exists for this client.
              Would you like to continue editing the existing draft?
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDuplicateDraftConfirm({ open: false })}>Cancel</Button>
            <Button
              variant="contained"
              onClick={() => {
                if (duplicateDraftConfirm.existingAppId) {
                  setApplicationId(duplicateDraftConfirm.existingAppId);
                  setActiveStep(2);
                  logger.info('AGENT_WIZARD', 'Redirected to existing draft', { applicationId: duplicateDraftConfirm.existingAppId });
                  AgentApi.getApplication(String(duplicateDraftConfirm.existingAppId))
                    .then((resp: any) => {
                      const answers = resp?.data?.application?.answers ?? resp?.data?.answers ?? {};
                      if (answers && typeof answers === 'object') {
                        setFormData(answers);
                        logger.info('AGENT_WIZARD', 'Prefilled formData from existing draft', { keys: Object.keys(answers || {}) });
                      }
                    })
                    .catch((e: any) => {
                      logger.error('AGENT_WIZARD', 'Failed to load existing draft answers', { e });
                    });
                }
                setDuplicateDraftConfirm({ open: false });
              }}
            >
              Continue
            </Button>
          </DialogActions>
        </Dialog>
    </Box>
  );
}

export default AgentApplicationWizardPage;
