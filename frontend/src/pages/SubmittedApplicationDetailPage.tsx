import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ApplicationsApi, AdminApi } from '../lib/api';
import { Box, Typography, Stack, Divider, Chip, Card, CardContent, Button, Avatar, Tooltip, Container } from '@mui/material';
import DescriptionIcon from '@mui/icons-material/Description';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { useAuthStore } from '../app/auth';
import { formatDateTimeDMY } from '../lib/date';
import { getDemoStatus, setDemoStatus } from '../lib/demoState';
import { useNotificationHelpers } from '../contexts/NotificationContext';
import { useMemo, useState } from 'react';

function renderValue(val: any) {
  if (val === null || val === undefined) return '—';
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (Array.isArray(val)) return val.join(', ');
  return String(val);
}

export default function SubmittedApplicationDetailPage() {
  const { applicationId } = useParams();
  const user = useAuthStore((s) => s.user);
  const { showError } = useNotificationHelpers();
  const roles = user?.roles || [];
  const isAdminOrOps = roles.includes('admin') || roles.includes('ops');
  const numericId = Number(applicationId);
  const [localStatus, setLocalStatus] = useState<string | undefined>(() => getDemoStatus(numericId));

  const { data } = useQuery({
    queryKey: ['submittedState', applicationId],
    queryFn: async () => {
      const [{ data: state }] = await Promise.all([
        ApplicationsApi.getState(applicationId!),
      ]);
      return state as any as { answers: Record<string, any>; sections: Record<string, any> };
    },
    enabled: !!applicationId,
  });

  const { data: docsData } = useQuery({
    queryKey: ['submittedDocs', applicationId],
    queryFn: async () => {
      const { data } = await ApplicationsApi.listDocuments(applicationId!);
      return data as any as { items: Array<{ id: number; doc_key: string; mime_type: string; size_bytes: number; created_at: string }> };
    },
    enabled: !!applicationId,
  });

  const answers = data?.answers ?? {};
  const sections = data?.sections ?? {};
  const effectiveStatus = localStatus || 'SUBMITTED';

  const primeRate = 11; // demo prime
  const offerRate = useMemo(() => primeRate + 2, [primeRate]);

  // Group answers by section prefix
  const sectionToFields: Record<string, Array<{ key: string; value: any }>> = {};
  Object.entries(answers).forEach(([k, v]) => {
    const [sectionKey, fieldKey] = k.split('.');
    if (!sectionToFields[sectionKey]) sectionToFields[sectionKey] = [];
    sectionToFields[sectionKey].push({ key: fieldKey ?? k, value: v });
  });

  return (
    <Container maxWidth="md" sx={{ py: 2 }}>
      <Typography variant="h5" sx={{ fontWeight: 800, mb: 2 }}>Application #{applicationId}</Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 2 }}>
        <Card>
          <CardContent>
            <Typography variant="subtitle1" sx={{ fontWeight: 800, mb: 1 }}>Answers</Typography>
            <Stack spacing={1}>
              {Object.entries(sectionToFields).map(([sectionKey, fields]) => (
                <Box key={sectionKey}>
                  <Typography variant="overline" sx={{ color: 'text.secondary' }}>{sectionKey}</Typography>
                  <Stack spacing={0.5} sx={{ mt: 0.5 }}>
                    {fields.map((f) => (
                      <Box key={`${sectionKey}.${f.key}`} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                        <Typography sx={{ color: 'text.secondary' }}>{f.key}</Typography>
                        <Typography sx={{ fontWeight: 600 }}>{renderValue(f.value)}</Typography>
                      </Box>
                    ))}
                  </Stack>
                  <Divider sx={{ my: 1.5 }} />
                </Box>
              ))}
            </Stack>
          </CardContent>
        </Card>

        <Stack spacing={2}>
          {/* Offer / Status Card (Demo) */}
          <Card>
            <CardContent>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>Offer</Typography>
                <Chip size="small" label={effectiveStatus} color={effectiveStatus === 'PROCESSING' ? 'info' : 'success'} variant="outlined" />
              </Stack>
              {effectiveStatus === 'SUBMITTED' ? (
                <Stack spacing={1.5}>
                  <Typography variant="body2" color="text.secondary">Interest Rate</Typography>
                  <Typography variant="h6" sx={{ fontWeight: 800 }}>{offerRate}% (Prime + 2%)</Typography>
                  <Typography variant="caption" color="text.secondary">Prime assumed {primeRate}% for demo</Typography>
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mt: 1 }}>
                    <Button variant="contained" onClick={() => {
                      setDemoStatus(numericId, 'PROCESSING');
                      setLocalStatus('PROCESSING');
                    }}>Accept Offer</Button>
                    <Button variant="outlined" color="inherit">Decline</Button>
                  </Stack>
                </Stack>
              ) : (
                <Stack spacing={1}>
                  <Typography variant="body2" color="text.secondary">Status</Typography>
                  <Typography variant="h6" sx={{ fontWeight: 800 }}>Processing</Typography>
                  <Typography variant="caption" color="text.secondary">Your application is now being processed.</Typography>
                </Stack>
              )}
            </CardContent>
          </Card>

          {Object.entries(sections).map(([sectionKey, value]) => (
            <Card key={sectionKey}>
              <CardContent>
                <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1 }}>
                  <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>{sectionKey}</Typography>
                  {Array.isArray(value) ? <Chip size="small" label={`${value.length} item(s)`} /> : null}
                </Stack>
                <Stack spacing={1}>
                  {Array.isArray(value) ? (
                    value.map((item: any, idx: number) => (
                      <Box key={idx} sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1, p: 1.5 }}>
                        {Object.entries(item).map(([k, v]) => (
                          <Box key={k} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                            <Typography sx={{ color: 'text.secondary' }}>{k}</Typography>
                            <Typography sx={{ fontWeight: 600 }}>{renderValue(v)}</Typography>
                          </Box>
                        ))}
                      </Box>
                    ))
                  ) : (
                    Object.entries(value || {}).map(([k, v]) => (
                      <Box key={k} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                        <Typography sx={{ color: 'text.secondary' }}>{k}</Typography>
                        <Typography sx={{ fontWeight: 600 }}>{renderValue(v)}</Typography>
                      </Box>
                    ))
                  )}
                </Stack>
              </CardContent>
            </Card>
          ))}

          {/* Documents */}
          <Card>
            <CardContent>
              <Typography variant="subtitle1" sx={{ fontWeight: 800, mb: 1 }}>Documents</Typography>
              <Stack spacing={1}>
                {(docsData?.items || []).map((d) => {
                  const sizeKb = Math.round((Number(d.size_bytes || 0) / 1024) * 10) / 10;
                  return (
                    <Stack key={d.id} direction="row" alignItems="center" spacing={1.5} sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1, p: 1 }}>
                      <Avatar variant="rounded" sx={{ bgcolor: (t) => t.palette.grey[200] }}>
                        <DescriptionIcon fontSize="small" />
                      </Avatar>
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography variant="body2" sx={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {d.doc_key}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">{d.mime_type} • {sizeKb} KB • {formatDateTimeDMY(d.created_at)}</Typography>
                      </Box>
                      {isAdminOrOps ? (
                        <Tooltip title="View">
                          <Button size="small" variant="outlined" endIcon={<OpenInNewIcon />} onClick={async () => {
                            try {
                              const { data } = await AdminApi.issueApplicationDocumentDownload({ applicationId: Number(applicationId), documentId: d.id });
                              const url = (data as any)?.url;
                            if (url) window.open(url, '_blank');
                          } catch (e) {
                            console.error(e);
                            showError('Download Failed', 'Failed to issue download link');
                          }
                          }}>View</Button>
                        </Tooltip>
                      ) : (
                        <Tooltip title="Viewing requires admin/ops access">
                          <span>
                            <Button size="small" variant="outlined" disabled endIcon={<OpenInNewIcon />}>View</Button>
                          </span>
                        </Tooltip>
                      )}
                    </Stack>
                  );
                })}
                {(!docsData?.items || docsData.items.length === 0) && (
                  <Typography variant="body2" color="text.secondary">No documents were uploaded for this application.</Typography>
                )}
              </Stack>
            </CardContent>
          </Card>
        </Stack>
      </Box>
    </Container>
  );
}


