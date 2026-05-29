import { useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AdminApi, type SftpExportDetails } from '../../lib/api';
import AdminLayout from '../../components/AdminLayout';
import {
  Box,
  Typography,
  Paper,
  Stack,
  Button,
  Alert,
  Chip,
  CircularProgress,
  Grid,
  Divider,
  Link as MuiLink,
} from '@mui/material';
import {
  ArrowBack as ArrowBackIcon,
  Refresh as RefreshIcon,
  CloudUpload as CloudUploadIcon,
} from '@mui/icons-material';
import { formatDateTimeDMY } from '../../lib/date';

const STATUS_COLORS: Record<string, 'default' | 'primary' | 'secondary' | 'error' | 'warning' | 'info' | 'success'> = {
  PENDING: 'warning',
  UPLOADING: 'info',
  SUCCESS: 'success',
  FAILED: 'error',
  RETRYING: 'warning',
};

export function SftpExportDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const queryClient = useQueryClient();

  const exportQuery = useQuery({
    queryKey: ['sftpExportDetails', id],
    queryFn: async () => {
      if (!id) throw new Error('Export ID is required');
      const { data } = await AdminApi.getSftpExportDetails(id);
      return data;
    },
    enabled: !!id,
  });

  const retryMutation = useMutation({
    mutationFn: (exportId: string) => AdminApi.retrySftpExport(exportId),
    onSuccess: () => {
      setSuccess('Export retry initiated successfully');
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['sftpExportDetails', id] });
      queryClient.invalidateQueries({ queryKey: ['sftpExports'] });
    },
    onError: (error: any) => {
      setError(error.response?.data?.message || 'Failed to retry export');
      setSuccess(null);
    },
  });

  const handleRetry = () => {
    if (id) {
      retryMutation.mutate(id);
    }
  };

  const exportDetails: SftpExportDetails | undefined = exportQuery.data;

  if (exportQuery.isLoading) {
    return (
      <AdminLayout>
        <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 400 }}>
          <CircularProgress />
        </Box>
      </AdminLayout>
    );
  }

  if (exportQuery.isError || !exportDetails) {
    return (
      <AdminLayout>
        <Box>
          <Alert severity="error">Failed to load export details</Alert>
          <Button
            startIcon={<ArrowBackIcon />}
            onClick={() => navigate('/admin/sftp-exports')}
            sx={{ mt: 2 }}
          >
            Back to List
          </Button>
        </Box>
      </AdminLayout>
    );
  }

  return (
    <AdminLayout>
      <Box>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 3 }}>
          <Stack direction="row" spacing={2} alignItems="center">
            <Button
              startIcon={<ArrowBackIcon />}
              onClick={() => navigate('/admin/sftp-exports')}
            >
              Back to List
            </Button>
            <Typography variant="h5" sx={{ fontWeight: 600 }}>
              Export Details
            </Typography>
          </Stack>
          <Stack direction="row" spacing={2}>
            {(exportDetails.status === 'FAILED' || exportDetails.status === 'RETRYING') && !exportDetails.isBatch && (
              <Button
                variant="contained"
                startIcon={<CloudUploadIcon />}
                onClick={handleRetry}
                disabled={retryMutation.isPending}
                sx={{ background: (t) => t.palette.gradients.primary }}
              >
                {retryMutation.isPending ? 'Retrying...' : 'Retry Export'}
              </Button>
            )}
            <Button
              variant="outlined"
              startIcon={<RefreshIcon />}
              onClick={() => queryClient.invalidateQueries({ queryKey: ['sftpExportDetails', id] })}
            >
              Refresh
            </Button>
          </Stack>
        </Stack>

        {error && (
          <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
            {error}
          </Alert>
        )}

        {success && (
          <Alert severity="success" sx={{ mb: 2 }} onClose={() => setSuccess(null)}>
            {success}
          </Alert>
        )}

        <Paper sx={{ p: 3 }}>
          <Grid container spacing={3}>
            <Grid size={{ xs: 12 }}>
              <Stack direction="row" spacing={2} alignItems="center">
                <Typography variant="h6">Status:</Typography>
                <Chip
                  label={exportDetails.status}
                  color={STATUS_COLORS[exportDetails.status] || 'default'}
                  size="medium"
                />
              </Stack>
            </Grid>

            <Grid size={{ xs: 12 }}>
              <Divider />
            </Grid>

            <Grid size={{ xs: 12, md: 6 }}>
              <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                Export ID
              </Typography>
              <Typography variant="body1" fontFamily="monospace">
                {exportDetails.id}
              </Typography>
            </Grid>

            <Grid size={{ xs: 12, md: 6 }}>
              <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                {exportDetails.isBatch ? 'Source' : 'Application ID'}
              </Typography>
              {exportDetails.applicationId ? (
                <MuiLink
                  component={Link}
                  to={`/admin/applications/${exportDetails.applicationId}`}
                  underline="hover"
                  variant="body1"
                >
                  {exportDetails.applicationId}
                </MuiLink>
              ) : (
                <Typography variant="body1">
                  Scheduled batch export
                  {typeof exportDetails.rowCount === 'number'
                    ? ` (${exportDetails.rowCount} rows)`
                    : ''}
                </Typography>
              )}
            </Grid>

            <Grid size={{ xs: 12, md: 6 }}>
              <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                Product
              </Typography>
              <Typography variant="body1">
                {(exportDetails.productKey ?? '')
                  .replace(/_/g, ' ')
                  .replace(/\b\w/g, (l) => l.toUpperCase()) || '—'}
              </Typography>
            </Grid>

            <Grid size={{ xs: 12, md: 6 }}>
              <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                SFTP Config ID
              </Typography>
              <Typography variant="body1" fontFamily="monospace">
                {exportDetails.sftpConfigId || '-'}
              </Typography>
            </Grid>

            <Grid size={{ xs: 12 }}>
              <Divider />
            </Grid>

            <Grid size={{ xs: 12, md: 6 }}>
              <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                CSV Filename
              </Typography>
              <Typography variant="body1" fontFamily="monospace">
                {exportDetails.csvFilename}
              </Typography>
            </Grid>

            <Grid size={{ xs: 12, md: 6 }}>
              <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                ZIP Filename
              </Typography>
              <Typography variant="body1" fontFamily="monospace">
                {exportDetails.zipFilename}
              </Typography>
            </Grid>

            <Grid size={{ xs: 12, md: 6 }}>
              <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                Remote CSV Path
              </Typography>
              <Typography variant="body1" fontFamily="monospace" sx={{ wordBreak: 'break-all' }}>
                {exportDetails.remoteCsvPath}
              </Typography>
            </Grid>

            <Grid size={{ xs: 12, md: 6 }}>
              <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                Remote ZIP Path
              </Typography>
              <Typography variant="body1" fontFamily="monospace" sx={{ wordBreak: 'break-all' }}>
                {exportDetails.remoteZipPath}
              </Typography>
            </Grid>

            <Grid size={{ xs: 12, md: 6 }}>
              <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                File Size
              </Typography>
              <Typography variant="body1">
                {exportDetails.fileSizeBytes != null
                  ? `${(exportDetails.fileSizeBytes / 1024 / 1024).toFixed(2)} MB`
                  : '—'}
              </Typography>
            </Grid>

            <Grid size={{ xs: 12 }}>
              <Divider />
            </Grid>

            <Grid size={{ xs: 12, md: 4 }}>
              <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                Attempts
              </Typography>
              <Typography variant="body1">
                {exportDetails.attemptCount} / {exportDetails.maxAttempts}
              </Typography>
            </Grid>

            <Grid size={{ xs: 12, md: 4 }}>
              <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                Last Attempt
              </Typography>
              <Typography variant="body1">
                {formatDateTimeDMY(exportDetails.lastAttemptAt)}
              </Typography>
            </Grid>

            {exportDetails.nextRetryAt && (
              <Grid size={{ xs: 12, md: 4 }}>
                <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                  Next Retry
                </Typography>
                <Typography variant="body1">
                  {formatDateTimeDMY(exportDetails.nextRetryAt)}
                </Typography>
              </Grid>
            )}

            {exportDetails.exportedAt && (
              <Grid size={{ xs: 12, md: 4 }}>
                <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                  Exported At
                </Typography>
                <Typography variant="body1">
                  {formatDateTimeDMY(exportDetails.exportedAt)}
                </Typography>
              </Grid>
            )}

            <Grid size={{ xs: 12, md: 4 }}>
              <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                Notification Sent
              </Typography>
              <Chip
                label={exportDetails.notificationSent ? 'Yes' : 'No'}
                color={exportDetails.notificationSent ? 'success' : 'secondary' }
                size="small"
              />
            </Grid>

            {exportDetails.errorMessage && (
              <>
                <Grid size={{ xs: 12 }}>
                  <Divider />
                </Grid>
                <Grid size={{ xs: 12 }}>
                  <Typography variant="subtitle2" color="error" gutterBottom>
                    Error Message
                  </Typography>
                  <Alert severity="error">
                    <Typography
                      variant="body2"
                      fontFamily="monospace"
                      sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}
                    >
                      {exportDetails.errorMessage}
                    </Typography>
                  </Alert>
                </Grid>
              </>
            )}

            <Grid size={{ xs: 12 }}>
              <Divider />
            </Grid>

            <Grid size={{ xs: 12, md: 6 }}>
              <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                Created At
              </Typography>
              <Typography variant="body1">
                {formatDateTimeDMY(exportDetails.createdAt)}
              </Typography>
            </Grid>

            <Grid size={{ xs: 12, md: 6 }}>
              <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                Updated At
              </Typography>
              <Typography variant="body1">
                {formatDateTimeDMY(exportDetails.updatedAt)}
              </Typography>
            </Grid>
          </Grid>
        </Paper>
      </Box>
    </AdminLayout>
  );
}

export default SftpExportDetailsPage;
