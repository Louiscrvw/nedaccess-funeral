import { useState, useEffect } from 'react';
import {
  Box,
  Typography,
  Container,
  Paper,
  Button,
  Stack,
  TextField,
  Alert,
  Divider,
  Card,
  CardContent,
  CircularProgress,
  Breadcrumbs,
  Link,
  Chip,
} from '@mui/material';
import {
  CheckCircle,
  Cancel,
  Edit,
  ArrowBack,
} from '@mui/icons-material';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AdminApi, type OcrReviewDetail } from '../../lib/api';
import { useNotificationHelpers } from '../../contexts/NotificationContext';
import { OcrConfidenceIndicator } from '../../components/OcrConfidenceIndicator';
import { getFieldLabel } from '../../lib/ocrFieldMappings';
import { getStatusColor, getStatusLabel } from '../../lib/statusHelpers';
import logger from '../../lib/logger';

export function OcrReviewDetailPage() {
  const { applicationId } = useParams<{ applicationId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useNotificationHelpers();

  const [correctedData, setCorrectedData] = useState<Record<string, any>>({});
  const [notes, setNotes] = useState('');

  // Fetch review detail
  const { data: review, isLoading } = useQuery<OcrReviewDetail>({
    queryKey: ['ocr-review-detail', applicationId],
    queryFn: async () => {
      const response = await AdminApi.getOcrReviewDetail(applicationId!);
      return response.data;
    },
    enabled: !!applicationId,
  });

  // Initialize corrected data when review loads
  useEffect(() => {
    if (review?.review?.original_data) {
      setCorrectedData(review.review.original_data);
    }
  }, [review]);

  // Submit review mutation
  const submitMutation = useMutation({
    mutationFn: async (status: 'APPROVED' | 'REJECTED' | 'CORRECTED') => {
      const response = await AdminApi.submitOcrReview(applicationId!, {
        status,
        notes,
        correctedData: status === 'CORRECTED' ? correctedData : undefined,
      });
      return response.data;
    },
    onSuccess: (_data, status) => {
      showSuccess(
        'Review Submitted',
        `OCR data has been ${status.toLowerCase()}.`
      );
      queryClient.invalidateQueries({ queryKey: ['admin-ocr-reviews'] });
      queryClient.invalidateQueries({ queryKey: ['admin-ocr-stats'] });
      navigate('/admin/ocr-reviews');
    },
    onError: (error: any) => {
      logger.error('OCR_REVIEW', 'Failed to submit review', { error: error.message });
      showError('Failed to submit review', 'Please try again.');
    },
  });

  const handleSubmit = (status: 'APPROVED' | 'REJECTED' | 'CORRECTED') => {
    if (status === 'REJECTED' && !notes.trim()) {
      showError('Notes Required', 'Please provide notes for rejection.');
      return;
    }
    submitMutation.mutate(status);
  };

  const handleFieldChange = (fieldPath: string, value: any) => {
    setCorrectedData(prev => ({
      ...prev,
      [fieldPath]: { ...prev[fieldPath], value },
    }));
  };

  if (isLoading) {
    return (
      <Container maxWidth="lg" sx={{ py: 4 }}>
        <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 400 }}>
          <CircularProgress />
        </Box>
      </Container>
    );
  }

  if (!review) {
    return (
      <Container maxWidth="lg" sx={{ py: 4 }}>
        <Alert severity="error">
          Review not found or you don't have permission to view it.
        </Alert>
      </Container>
    );
  }

  return (
    <Container maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        {/* Breadcrumbs */}
        <Breadcrumbs>
          <Link
            component="button"
            variant="body2"
            onClick={() => navigate('/admin/ocr-reviews')}
            sx={{ textDecoration: 'none', cursor: 'pointer' }}
          >
            OCR Reviews
          </Link>
          <Typography variant="body2" color="text.primary">
            Application #{applicationId}
          </Typography>
        </Breadcrumbs>

        <Alert severity="info" sx={{ borderRadius: 2 }}>
          When OCR is disabled, no new OCR data is generated. Existing review data may still be available for manual correction.
        </Alert>

        {/* Header */}
        <Stack direction="row" justifyContent="space-between" alignItems="center">
          <Box>
            <Typography variant="h4" fontWeight={600} gutterBottom>
              Review Application #{applicationId}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Review and approve OCR-extracted data
            </Typography>
          </Box>
          <Button
            variant="outlined"
            startIcon={<ArrowBack />}
            onClick={() => navigate('/admin/ocr-reviews')}
          >
            Back to List
          </Button>
        </Stack>

        {/* Application Info */}
        <Paper sx={{ p: 3 }}>
          <Box sx={{ 
            display: 'grid', 
            gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: 'repeat(4, 1fr)' }, 
            gap: 2 
          }}>
            <Box>
              <Typography variant="caption" color="text.secondary">
                Product
              </Typography>
              <Typography variant="body1" fontWeight={600}>
                {review.application.product_name}
              </Typography>
            </Box>
            <Box>
              <Typography variant="caption" color="text.secondary">
                User Email
              </Typography>
              <Typography variant="body1" fontWeight={600}>
                {review.application.user_email}
              </Typography>
            </Box>
            <Box>
              <Typography variant="caption" color="text.secondary">
                Application Status
              </Typography>
              <Chip label={getStatusLabel(review.application.status)} color={getStatusColor(review.application.status)} size="small" />
            </Box>
            <Box>
              <Typography variant="caption" color="text.secondary">
                Review Status
              </Typography>
              <Chip label={review.review.status} size="small" color="warning" />
            </Box>
          </Box>
        </Paper>

        {/* Extracted Data */}
        <Paper sx={{ p: 3 }}>
          <Typography variant="h6" fontWeight={600} gutterBottom>
            Extracted Data
          </Typography>
          <Divider sx={{ mb: 2 }} />

          <Stack spacing={2}>
            {review.documents.map((doc) => (
              doc.query_results && Object.entries(doc.query_results).length > 0 && (
                <Card key={doc.document_id} variant="outlined">
                  <CardContent>
                    <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                      Document: {doc.doc_key}
                    </Typography>
                    <Box sx={{ 
                      display: 'grid', 
                      gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, 
                      gap: 2 
                    }}>
                      {Object.entries(doc.query_results).map(([key, result]: [string, any]) => (
                        <Box key={key} sx={{ p: 2, bgcolor: 'grey.50', borderRadius: 1 }}>
                          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                            <Typography variant="body2" fontWeight={600}>
                              {getFieldLabel(key)}
                            </Typography>
                            {result.confidence && (
                              <OcrConfidenceIndicator confidence={result.confidence} />
                            )}
                          </Stack>
                          <TextField
                            fullWidth
                            size="small"
                            value={correctedData[key]?.value ?? result.text}
                            onChange={(e) => handleFieldChange(key, e.target.value)}
                            disabled={submitMutation.isPending}
                          />
                          <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5, display: 'block' }}>
                            Original: {result.text}
                          </Typography>
                        </Box>
                      ))}
                    </Box>
                  </CardContent>
                </Card>
              )
            ))}
          </Stack>
        </Paper>

        {/* Review Notes */}
        <Paper sx={{ p: 3 }}>
          <Typography variant="h6" fontWeight={600} gutterBottom>
            Review Notes
          </Typography>
          <TextField
            fullWidth
            multiline
            rows={4}
            placeholder="Add any notes about this review..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            disabled={submitMutation.isPending}
          />
        </Paper>

        {/* Actions */}
        <Paper sx={{ p: 3 }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <Button
              variant="outlined"
              color="error"
              startIcon={<Cancel />}
              onClick={() => handleSubmit('REJECTED')}
              disabled={submitMutation.isPending}
              fullWidth
            >
              Reject
            </Button>
            <Button
              variant="outlined"
              color="warning"
              startIcon={<Edit />}
              onClick={() => handleSubmit('CORRECTED')}
              disabled={submitMutation.isPending}
              fullWidth
            >
              Correct & Approve
            </Button>
            <Button
              variant="contained"
              color="success"
              startIcon={<CheckCircle />}
              onClick={() => handleSubmit('APPROVED')}
              disabled={submitMutation.isPending}
              fullWidth
            >
              {submitMutation.isPending ? 'Submitting...' : 'Approve As-Is'}
            </Button>
          </Stack>
        </Paper>
      </Stack>
    </Container>
  );
}

