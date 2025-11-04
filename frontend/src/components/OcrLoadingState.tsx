import { Box, CircularProgress, LinearProgress, Typography } from '@mui/material';

interface OcrLoadingStateProps {
  message?: string;
  showProgress?: boolean;
  progress?: number;
  size?: 'small' | 'medium' | 'large';
}

export function OcrLoadingState({ 
  message = 'Analyzing document...',
  showProgress = false,
  progress = 0,
  size = 'medium'
}: OcrLoadingStateProps) {
  const sizeMap = {
    small: { spinner: 24, py: 2 },
    medium: { spinner: 40, py: 3 },
    large: { spinner: 56, py: 4 },
  };

  const { spinner, py } = sizeMap[size];

  return (
    <Box 
      sx={{ 
        textAlign: 'center', 
        py 
      }}
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <CircularProgress 
        size={spinner} 
        thickness={4} 
        aria-label="Loading"
      />
      <Typography 
        variant="body2" 
        sx={{ mt: 2 }}
        color="text.secondary"
      >
        {message}
      </Typography>
      {showProgress && (
        <Box sx={{ mt: 2, maxWidth: 200, mx: 'auto' }}>
          <LinearProgress 
            variant="determinate" 
            value={progress} 
            sx={{ 
              borderRadius: 1,
              height: 6
            }}
            aria-label={`Progress: ${Math.round(progress)}%`}
          />
          <Typography 
            variant="caption" 
            color="text.secondary" 
            sx={{ mt: 0.5, display: 'block' }}
          >
            {Math.round(progress)}% complete
          </Typography>
        </Box>
      )}
      {/* Screen reader announcement */}
      <Box className="sr-only" aria-live="polite" aria-atomic="true">
        {showProgress ? `${message} ${Math.round(progress)}% complete` : message}
      </Box>
    </Box>
  );
}

