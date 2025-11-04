import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Stack,
  Typography,
  LinearProgress,
} from '@mui/material';
import {
  CheckCircle,
  Error as ErrorIcon,
  Warning,
  Replay,
  SkipNext,
  Visibility,
} from '@mui/icons-material';

interface OcrStatusCardProps {
  status: 'processing' | 'ready' | 'failed';
  fieldCount?: number;
  needsReview?: boolean;
  onReview?: () => void;
  onRetry?: () => void;
  onSkip?: () => void;
  progress?: number;
}

export function OcrStatusCard({
  status,
  fieldCount = 0,
  needsReview = false,
  onReview,
  onRetry,
  onSkip,
  progress,
}: OcrStatusCardProps) {
  if (status === 'processing') {
    return (
      <Alert 
        severity="info" 
        icon={<CircularProgress size={20} aria-label="Processing" />}
        sx={{ mb: 2 }}
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        <Stack spacing={1}>
          <Typography variant="body2" fontWeight={600}>
            Extracting data from document...
          </Typography>
          <Typography variant="caption" color="text.secondary">
            This may take 30-60 seconds. You can continue working while we process this.
          </Typography>
          {progress !== undefined && (
            <Box sx={{ width: '100%', mt: 1 }}>
              <LinearProgress 
                variant="determinate" 
                value={progress} 
                sx={{ borderRadius: 1 }}
                aria-label={`Processing progress: ${Math.round(progress)}%`}
              />
              <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5, display: 'block' }}>
                {Math.round(progress)}% complete
              </Typography>
            </Box>
          )}
          {/* Screen reader announcement */}
          <Box className="sr-only" aria-live="polite" aria-atomic="true">
            Extracting data from document. {progress !== undefined ? `${Math.round(progress)}% complete.` : 'Please wait.'}
          </Box>
        </Stack>
      </Alert>
    );
  }

  if (status === 'failed') {
    return (
      <Alert 
        severity="error" 
        icon={<ErrorIcon aria-label="Error" />}
        sx={{ mb: 2 }}
        role="alert"
        aria-live="assertive"
        action={
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            {onRetry && (
              <Button 
                size="small" 
                color="inherit" 
                startIcon={<Replay />}
                onClick={onRetry}
                aria-label="Retry document extraction"
                sx={{ 
                  minHeight: 36,
                  px: { xs: 2, sm: 1.5 }
                }}
              >
                Retry
              </Button>
            )}
            {onSkip && (
              <Button 
                size="small" 
                color="inherit" 
                variant="outlined"
                startIcon={<SkipNext />}
                onClick={onSkip}
                aria-label="Skip extraction and continue manually"
                sx={{ 
                  minHeight: 36,
                  px: { xs: 2, sm: 1.5 }
                }}
              >
                Skip
              </Button>
            )}
          </Stack>
        }
      >
        <Typography variant="body2" fontWeight={600}>
          Document extraction failed
        </Typography>
        <Typography variant="caption">
          You can retry the extraction or continue filling the form manually.
        </Typography>
        {/* Screen reader announcement */}
        <Box className="sr-only" aria-live="assertive" aria-atomic="true">
          Document extraction failed. You can retry or continue manually.
        </Box>
      </Alert>
    );
  }

  if (status === 'ready') {
    return (
      <Alert 
        severity="success" 
        icon={<CheckCircle aria-label="Success" />}
        sx={{ mb: 2 }}
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        <Stack spacing={1.5}>
          <Box>
            <Typography variant="body2" fontWeight={600} sx={{ mb: 0.5 }}>
              Data Extracted Successfully!
            </Typography>
            <Typography variant="caption" color="text.secondary">
              We found {fieldCount} field{fieldCount !== 1 ? 's' : ''} in your document.
            </Typography>
          </Box>

          {needsReview && (
            <Alert 
              severity="warning" 
              icon={<Warning fontSize="small" aria-label="Warning" />}
              sx={{ py: 0.5 }}
              role="alert"
            >
              <Typography variant="caption">
                Some extracted data has low confidence and may require manual review by our team.
              </Typography>
            </Alert>
          )}

          <Stack 
            direction={{ xs: 'column', sm: 'row' }} 
            spacing={1}
            role="group"
            aria-label="OCR result actions"
          >
            {onReview && !needsReview && (
              <Button
                size="small"
                variant="contained"
                color="success"
                startIcon={<Visibility />}
                onClick={onReview}
                aria-label={`Review and use ${fieldCount} extracted field${fieldCount !== 1 ? 's' : ''}`}
                sx={{ 
                  minHeight: 36,
                  px: { xs: 2, sm: 1.5 }
                }}
              >
                Review & Use Data
              </Button>
            )}
            {onSkip && (
              <Button
                size="small"
                variant="outlined"
                color="inherit"
                startIcon={<SkipNext />}
                onClick={onSkip}
                aria-label={needsReview ? 'Continue filling form manually' : 'Skip OCR suggestions'}
                sx={{ 
                  minHeight: 36,
                  px: { xs: 2, sm: 1.5 }
                }}
              >
                {needsReview ? 'Continue Manually' : 'Skip'}
              </Button>
            )}
          </Stack>
          
          {/* Screen reader announcement */}
          <Box className="sr-only" aria-live="polite" aria-atomic="true">
            Data extracted successfully. Found {fieldCount} field{fieldCount !== 1 ? 's' : ''}.
            {needsReview && ' Some data has low confidence and may need review.'}
          </Box>
        </Stack>
      </Alert>
    );
  }

  return null;
}

