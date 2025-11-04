import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AdminApi } from '../../lib/api';
import AdminLayout from '../../components/AdminLayout';
import { Box, Typography, Paper, Skeleton, Divider, Stack, Button, Chip } from '@mui/material';

export function ApplicationFullPage() {
  const { applicationId } = useParams();
  const { data, isLoading, error } = useQuery({ queryKey: ['adminFull', applicationId], queryFn: () => AdminApi.getApplicationFull(applicationId!).then(r => r.data), enabled: !!applicationId });
  const app = data || {};
  async function setStatus(next: string) {
    if (!applicationId) return;
    try {
      await AdminApi.updateApplicationStatus(applicationId, { status: next });
      window.location.reload();
    } catch {}
  }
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
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>Status</Typography>
                <Chip label={app?.application?.status || 'SUBMITTED'} color="info" />
                <Stack direction="row" spacing={1}>
                  <Button size="small" variant="outlined" onClick={() => setStatus('REVIEW')}>Move to Review</Button>
                  <Button size="small" variant="outlined" color="success" onClick={() => setStatus('APPROVED')}>Approve</Button>
                  <Button size="small" variant="outlined" color="error" onClick={() => setStatus('REJECTED')}>Reject</Button>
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


