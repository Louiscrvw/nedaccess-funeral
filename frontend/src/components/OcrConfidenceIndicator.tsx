import { Chip } from '@mui/material';

interface OcrConfidenceIndicatorProps {
  confidence?: number;
}

export function OcrConfidenceIndicator({ confidence }: OcrConfidenceIndicatorProps) {
  if (!confidence) return null;

  // Handle both decimal (0.67) and percentage (67) formats
  const percentageValue = confidence > 1 ? confidence : confidence * 100;
  const percentage = percentageValue.toFixed(0);
  
  // Normalize to 0-1 range for color determination
  const normalizedValue = confidence > 1 ? confidence / 100 : confidence;
  const color = normalizedValue >= 0.9 ? 'success' : normalizedValue >= 0.7 ? 'warning' : 'error';

  return (
    <Chip 
      size="small"
      color={color}
      label={`${percentage}% confident`}
      variant="outlined"
    />
  );
}

