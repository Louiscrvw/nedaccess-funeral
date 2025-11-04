import { Chip } from '@mui/material';

interface OcrConfidenceIndicatorProps {
  confidence?: number;
}

export function OcrConfidenceIndicator({ confidence }: OcrConfidenceIndicatorProps) {
  if (!confidence) return null;

  const percentage = (confidence * 100).toFixed(0);
  const color = confidence >= 0.9 ? 'success' : confidence >= 0.7 ? 'warning' : 'error';

  return (
    <Chip 
      size="small"
      color={color}
      label={`${percentage}% confident`}
      variant="outlined"
    />
  );
}

