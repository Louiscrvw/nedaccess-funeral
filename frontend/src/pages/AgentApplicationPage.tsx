/**
 * @deprecated This page is no longer used for agent application editing.
 * AgentApplicationWizardPage now handles both creation and editing.
 * This file is kept temporarily for reference but should be removed after migration is complete.
 */

import { useEffect, useMemo, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation } from '@tanstack/react-query';
import { Box, Card, CardContent, Stack, Typography, Button, Divider, Alert } from '@mui/material';
import { FormProvider, useForm } from 'react-hook-form';
import FieldRenderer from '../components/FieldRenderer';
import type { FieldBase } from '../types/form';
import { AgentApi } from '../lib/api';
import { useAuthStore } from '../app/auth';
import StepProgress from '../components/StepProgress';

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

function flattenToDot(obj: any, prefix = ''): Record<string, any> {
  const res: Record<string, any> = {};
  if (obj == null) return res;
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      Object.assign(res, flattenToDot(v, path));
    } else {
      res[path] = v;
    }
  }
  return res;
}

export default function AgentApplicationPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const userRoles = (useAuthStore((s) => s.user)?.roles || ['agent']) as string[];
  const appQuery = useQuery({
    queryKey: ['agentApp', id],
    queryFn: async () => {
      const { data } = await AgentApi.getApplication(id!);
      // Backend returns { application: {...} }
      return data.application || data;
    },
    enabled: !!id,
  });

  const methods = useForm<Record<string, any>>({ defaultValues: {} });
  const { reset, handleSubmit, getValues } = methods;

  useEffect(() => {
    if (appQuery.data) {
      const answers = appQuery.data.answers || {};
      const nested = nestFromDot(answers);
      reset(nested);
    }
  }, [appQuery.data, reset]);

  const saveMutation = useMutation({
    mutationFn: async (values: any) => {
      const flat = flattenToDot(values);
      return AgentApi.updateApplication(id!, { answers: flat });
    },
  });

  const submitMutation = useMutation({
    mutationFn: async () => AgentApi.updateApplication(id!, { status: 'SUBMITTED' }),
  });

  // Fetch the form schema separately based on product_key
  const formQuery = useQuery({
    queryKey: ['agentForm', appQuery.data?.product_key],
    queryFn: async () => {
      if (!appQuery.data?.product_key) return null;
      const { data } = await AgentApi.getForm(appQuery.data.product_key);
      return data;
    },
    enabled: !!appQuery.data?.product_key,
  });

  const schema = useMemo(() => {
    // First try to get schema from application data (if backend includes it)
    let raw = appQuery.data?.json_schema || appQuery.data?.schema;
    
    // If not in application, get from form query
    if (!raw && formQuery.data) {
      // Form endpoint returns { schema: {...} }, extract the nested schema
      raw = formQuery.data.schema || formQuery.data;
    }
    
    try {
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : (raw || {});
      console.log('Parsed schema:', parsed);
      return parsed;
    } catch (error) {
      console.error('Failed to parse schema:', error);
      return {};
    }
  }, [appQuery.data, formQuery.data]);

  const fields: FieldBase[] = Array.isArray(schema?.fields) ? schema.fields : [];
  const sections: any[] = Array.isArray(schema?.sections) ? schema.sections : [];
  const [activeSectionIdx, setActiveSectionIdx] = useState(0);
  
  useEffect(() => {
    if (sections.length > 0 && (activeSectionIdx < 0 || activeSectionIdx >= sections.length)) {
      setActiveSectionIdx(0);
    }
  }, [sections.length]);

  // Debug logging
  useEffect(() => {
    if (appQuery.data) {
      console.log('============================================');
      console.log('Application data:', appQuery.data);
      console.log('Product key:', appQuery.data.product_key);
      console.log('Form data:', formQuery.data);
      console.log('Schema:', schema);
      console.log('Sections:', sections);
      console.log('Fields:', fields);
      console.log('Answers:', appQuery.data.answers);
      console.log('============================================');
    }
  }, [appQuery.data, formQuery.data, schema, sections, fields]);

  return (
    <Box>
      <Box sx={{ mb: 2, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Typography variant="h5" sx={{ fontWeight: 700 }}>Agent Application #{id}</Typography>
        <Stack direction="row" spacing={1}>
          <Button variant="outlined" onClick={() => navigate('/agent')}>Back</Button>
          <Button variant="outlined" disabled={saveMutation.isPending} onClick={handleSubmit((v) => saveMutation.mutateAsync(v))}>Save</Button>
          <Button variant="contained" color="primary" disabled={submitMutation.isPending} onClick={() => submitMutation.mutateAsync().then(() => navigate('/agent'))}>Submit</Button>
        </Stack>
      </Box>

      {(appQuery.isLoading || formQuery.isLoading) ? (
        <Card><CardContent><Typography>Loading application and form...</Typography></CardContent></Card>
      ) : appQuery.error ? (
        <Alert severity="error">
          Failed to load application. {appQuery.error?.message || 'Please try again.'}
        </Alert>
      ) : !appQuery.data ? (
        <Alert severity="warning">No application data found.</Alert>
      ) : formQuery.isError ? (
        <Alert severity="error">
          Failed to load form schema. Showing raw application data instead.
          <Card sx={{ mt: 2 }}>
            <CardContent>
              <Typography variant="h6" gutterBottom>Application Details</Typography>
              <Stack spacing={2}>
                <Box>
                  <Typography variant="caption" color="text.secondary">Product</Typography>
                  <Typography variant="body1">{appQuery.data.product_name}</Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary">Status</Typography>
                  <Typography variant="body1">{appQuery.data.status}</Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary">Answers</Typography>
                  <pre style={{ fontSize: '12px', background: '#f5f5f5', padding: '12px', borderRadius: '4px', overflow: 'auto' }}>
                    {JSON.stringify(appQuery.data.answers, null, 2)}
                  </pre>
                </Box>
              </Stack>
            </CardContent>
          </Card>
        </Alert>
      ) : sections.length === 0 && fields.length === 0 ? (
        <Box>
          <Alert severity="warning" sx={{ mb: 2 }}>
            Form schema not available. Showing raw application data.
          </Alert>
          <Card>
            <CardContent>
              <Typography variant="h6" gutterBottom>Application Details</Typography>
              <Stack spacing={2}>
                <Box>
                  <Typography variant="caption" color="text.secondary">Product</Typography>
                  <Typography variant="body1">{appQuery.data.product_name}</Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary">Product Key</Typography>
                  <Typography variant="body1">{appQuery.data.product_key}</Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary">Status</Typography>
                  <Typography variant="body1">{appQuery.data.status}</Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary">Client</Typography>
                  <Typography variant="body1">{appQuery.data.client_email || 'N/A'}</Typography>
                  {appQuery.data.client_phone && (
                    <Typography variant="body2" color="text.secondary">{appQuery.data.client_phone}</Typography>
                  )}
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary">Created</Typography>
                  <Typography variant="body1">
                    {new Date(appQuery.data.created_at).toLocaleString()}
                  </Typography>
                </Box>
                {appQuery.data.submitted_at && (
                  <Box>
                    <Typography variant="caption" color="text.secondary">Submitted</Typography>
                    <Typography variant="body1">
                      {new Date(appQuery.data.submitted_at).toLocaleString()}
                    </Typography>
                  </Box>
                )}
                <Box>
                  <Typography variant="caption" color="text.secondary">Answers</Typography>
                  <pre style={{ fontSize: '12px', background: '#f5f5f5', padding: '12px', borderRadius: '4px', overflow: 'auto' }}>
                    {JSON.stringify(appQuery.data.answers, null, 2)}
                  </pre>
                </Box>
              </Stack>
            </CardContent>
          </Card>
        </Box>
      ) : (
        <FormProvider {...methods}>
          <Stack spacing={2}>
            {sections.length > 0 ? (
              <>
                <StepProgress
                  steps={sections.map((s: any) => s.title as string)}
                  activeIndex={activeSectionIdx}
                  onStepClick={(idx) => setActiveSectionIdx(idx)}
                />
                <Card>
                  <CardContent>
                    <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}>
                      {sections[activeSectionIdx]?.title}
                    </Typography>
                    <Stack spacing={2}>
                      {(sections[activeSectionIdx]?.fields || []).map((f: any) => (
                        <FieldRenderer 
                          key={f.key} 
                          field={f as FieldBase} 
                          pathPrefix={sections[activeSectionIdx].key}
                          formData={getValues()}
                          userRoles={userRoles}
                        />
                      ))}
                    </Stack>
                  </CardContent>
                </Card>
              </>
            ) : (
              <Card>
                <CardContent>
                  <Stack spacing={2}>
                    {fields.map((f) => (
                      <FieldRenderer 
                        key={f.key} 
                        field={f as any}
                        formData={getValues()}
                        userRoles={userRoles}
                      />
                    ))}
                  </Stack>
                </CardContent>
              </Card>
            )}
          </Stack>
        </FormProvider>
      )}

      {(saveMutation.isError || submitMutation.isError) && (
        <>
          <Divider sx={{ my: 2 }} />
          <Alert severity="error">Save/submit failed. Please try again.</Alert>
        </>
      )}
    </Box>
  );
}


