import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Box,
  Container,
  Typography,
  Button,
  Card,
  CardContent,
  Stack,
  Alert,
  CircularProgress,
  Link,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  Divider,
} from '@mui/material';
import { Download, Refresh, FileDownload, CheckCircle } from '@mui/icons-material';
import { useAuthStore } from '../app/auth';
import { DataSubjectRightsApi } from '../lib/api';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

interface ExportRequest {
  exportId: string;
  expiresAt: string;
  requestedAt: string;
}

export function DataExportPage() {
  const user = useAuthStore((s) => s.user);
  const { exportId: urlExportId } = useParams<{ exportId?: string }>();
  const navigate = useNavigate();
  const [exporting, setExporting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const requestExportMutation = useMutation({
    mutationFn: async () => {
      const response = await DataSubjectRightsApi.requestDataExport();
      return response.data;
    },
    onSuccess: (data) => {
      setSuccess('Data export requested successfully. You will receive an email when it is ready.');
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['dataExports'] });
    },
    onError: (err: any) => {
      setError(err.response?.data?.message || 'Failed to request data export. Please try again.');
      setSuccess(null);
    },
  });

  const handleRequestExport = async () => {
    setExporting(true);
    setError(null);
    setSuccess(null);
    try {
      await requestExportMutation.mutateAsync();
    } finally {
      setExporting(false);
    }
  };

  const handleDownload = async (exportId: string) => {
    setDownloading(true);
    setError(null);
    try {
      const response = await DataSubjectRightsApi.downloadExport(exportId);
      const blob = new Blob([response.data], { type: 'application/json' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nedaccess_data_export_${exportId}.json`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
      setSuccess('Your data export has been downloaded successfully!');
      // Clear URL parameter after successful download
      setTimeout(() => {
        navigate('/data-export', { replace: true });
      }, 2000);
    } catch (error: any) {
      const errorMsg = error.response?.data?.message || 'Failed to download export. It may have expired. Please request a new export.';
      setError(errorMsg);
    } finally {
      setDownloading(false);
    }
  };

  // Auto-trigger download when exportId is in URL
  useEffect(() => {
    if (urlExportId && !downloading && !success) {
      handleDownload(urlExportId);
    }
  }, [urlExportId]);

  return (
    <Container maxWidth="lg" sx={{ py: 4 }}>
        <Card>
          <CardContent sx={{ p: 4 }}>
            <Typography variant="h4" sx={{ fontWeight: 600, mb: 1 }}>
              Export My Data
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 4 }}>
              Request a copy of all your personal data stored in our system. This includes your profile, 
              identity information, contact details, addresses, employment information, KYC sessions, 
              applications, and consent history.
            </Typography>

            {downloading && (
              <Alert severity="info" sx={{ mb: 3 }} icon={<CircularProgress size={20} />}>
                Downloading your data export... Please wait.
              </Alert>
            )}

            {error && (
              <Alert severity="error" sx={{ mb: 3 }} onClose={() => setError(null)}>
                {error}
              </Alert>
            )}

            {success && (
              <Alert severity="success" sx={{ mb: 3 }} icon={<CheckCircle />} onClose={() => setSuccess(null)}>
                {success}
              </Alert>
            )}

            <Stack spacing={3}>
              <Box>
                <Typography variant="h6" sx={{ fontWeight: 600, mb: 2 }}>
                  What's Included
                </Typography>
                <Box component="ul" sx={{ pl: 3, '& li': { mb: 1 } }}>
                  <li>User account information (email, phone, roles)</li>
                  <li>Identity information (name, DOB, ID number, nationality)</li>
                  <li>Contact details and preferences</li>
                  <li>Addresses (residential and postal)</li>
                  <li>Employment information</li>
                  <li>KYC session history (metadata only)</li>
                  <li>Application history and answers</li>
                  <li>Consent history</li>
                  <li>Audit log of your actions</li>
                </Box>
              </Box>

              <Box>
                <Typography variant="h6" sx={{ fontWeight: 600, mb: 2 }}>
                  What's Excluded
                </Typography>
                <Box component="ul" sx={{ pl: 3, '& li': { mb: 1 } }}>
                  <li>Password hashes (for security)</li>
                  <li>Document file contents (for security - metadata only)</li>
                  <li>Biometric templates</li>
                  <li>Internal admin notes</li>
                  <li>Other users' data</li>
                </Box>
              </Box>

              <Divider />

              <Box>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  <strong>Note:</strong> Exports are available for download for 24 hours after generation. 
                  You will receive an email notification when your export is ready.
                </Typography>

                <Button
                  variant="contained"
                  startIcon={exporting ? <CircularProgress size={20} /> : <FileDownload />}
                  onClick={handleRequestExport}
                  disabled={exporting}
                  size="large"
                >
                  {exporting ? 'Generating Export...' : 'Request Data Export'}
                </Button>
              </Box>

              <Box sx={{ mt: 4 }}>
                <Typography variant="h6" sx={{ fontWeight: 600, mb: 2 }}>
                  Export History
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  Recent exports will appear here once generated.
                </Typography>
                <Alert severity="info">
                  Export history feature coming soon. Check your email for download links.
                </Alert>
              </Box>
            </Stack>
          </CardContent>
        </Card>
      </Container>
  );
}

export default DataExportPage;
