import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AdminApi } from '../../lib/api';
import AdminLayout from '../../components/AdminLayout';
import { getStatusColor, getStatusLabel } from '../../lib/statusHelpers';
import { Box, Typography, Paper, Skeleton, Divider, Stack, Button, Chip, CircularProgress } from '@mui/material';
import DownloadIcon from '@mui/icons-material/Download';
import { useState } from 'react';

export function ApplicationFullPage() {
  const { applicationId } = useParams();
  const { data, isLoading, error } = useQuery({ queryKey: ['adminFull', applicationId], queryFn: () => AdminApi.getApplicationFull(applicationId!).then(r => r.data), enabled: !!applicationId });
  const app = data || {};
  const [exportingStandard, setExportingStandard] = useState(false);
  const [exportingExtended, setExportingExtended] = useState(false);
  
  async function setStatus(next: string) {
    if (!applicationId) return;
    try {
      await AdminApi.updateApplicationStatus(applicationId, { status: next });
      window.location.reload();
    } catch {}
  }

  async function handleExportFuneralCoverCSV(planType: 'standard' | 'extended') {
    if (!applicationId) return;
    const setSaving = planType === 'standard' ? setExportingStandard : setExportingExtended;
    setSaving(true);
    try {
      const response = await fetch(
        `/api/admin/applications/${applicationId}/export/funeral-cover-csv?planType=${planType}`,
        { method: 'GET', credentials: 'include' }
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.message || 'Export failed');
      }

      // Use filename from Content-Disposition if available, otherwise fall back
      const disposition = response.headers.get('content-disposition');
      const filenameMatch = disposition?.match(/filename="(.+?)"/);
      const filename = filenameMatch
        ? filenameMatch[1]
        : `funeral_cover_${applicationId}_${planType === 'standard' ? 'Standard' : 'Extended'}.csv`;

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch (error: any) {
      console.error('Failed to export CSV:', error);
      alert('Failed to export CSV: ' + (error.message || 'Unknown error'));
    } finally {
      setSaving(false);
    }
  }

  const isFuneralCover = app?.application?.product_key === 'funeral_cover';

  return (
    <AdminLayout>
      <Box>
        <Typography variant="h5" sx={{ fontWeight: 600, mb: 2 }}>Application #{applicationId}</Typography>
        <Paper sx={{ p: 2 }}>
          {isLoading ? (
            <Skeleton variant="text" width="40%" />
          ) : error ? (
            <Typography color="error">Failed to load application.</Typography>
          ) : (
            <Stack spacing={2}>
              <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
                <Box display="flex" alignItems="center" gap={2}>
                  <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>Status</Typography>
                  <Chip label={getStatusLabel(app?.application?.status || 'SUBMITTED')} color={getStatusColor(app?.application?.status || 'SUBMITTED')} />
                </Box>
                <Stack direction="row" spacing={1} flexWrap="wrap">
                  {isFuneralCover && (
                    <>
                      <Button
                        size="small"
                        variant="outlined"
                        color="primary"
                        startIcon={exportingStandard ? <CircularProgress size={16} /> : <DownloadIcon />}
                        onClick={() => handleExportFuneralCoverCSV('standard')}
                        disabled={exportingStandard || exportingExtended}
                      >
                        {exportingStandard ? 'Exporting...' : 'Export Standard CSV'}
                      </Button>
                      <Button
                        size="small"
                        variant="outlined"
                        color="secondary"
                        startIcon={exportingExtended ? <CircularProgress size={16} /> : <DownloadIcon />}
                        onClick={() => handleExportFuneralCoverCSV('extended')}
                        disabled={exportingStandard || exportingExtended}
                      >
                        {exportingExtended ? 'Exporting...' : 'Export Extended CSV'}
                      </Button>
                    </>
                  )}
                  <Button size="small" variant="outlined" onClick={() => setStatus('REVIEW')}>Move to Review</Button>
                  <Button size="small" variant="outlined" color="success" onClick={() => setStatus('APPROVED')}>Approve</Button>
                  <Button size="small" variant="outlined" color="error" onClick={() => setStatus('CREDIT_DECLINED')}>Decline</Button>
                </Stack>
              </Stack>
              <Divider />
              <Box>
                <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>Applicant</Typography>
                <Typography variant="body2" color="text.secondary">{app?.application?.user_email || app?.application?.user_id}</Typography>
              </Box>
              <Divider />
              <Box>
                <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>Answers</Typography>
                <pre style={{ margin: 0 }}>{JSON.stringify(app?.answers, null, 2)}</pre>
              </Box>
              <Divider />
              <Box>
                <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>Sections</Typography>
                <pre style={{ margin: 0 }}>{JSON.stringify(app?.sections, null, 2)}</pre>
              </Box>
              <Divider />
              <Box>
                <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>Documents</Typography>
                <pre style={{ margin: 0 }}>{JSON.stringify(app?.documents, null, 2)}</pre>
              </Box>
              <Divider />
              <Box>
                <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>KYC</Typography>
                <pre style={{ margin: 0 }}>{JSON.stringify({ session: app?.kyc?.session, identity: app?.kyc?.identity, comparisons: app?.kyc?.comparisons }, null, 2)}</pre>
              </Box>
            </Stack>
          )}
        </Paper>
      </Box>
    </AdminLayout>
  );
}

export default ApplicationFullPage;


