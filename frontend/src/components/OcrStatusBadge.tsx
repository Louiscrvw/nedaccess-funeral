import { Chip } from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import HourglassEmptyIcon from '@mui/icons-material/HourglassEmpty';
import LoopIcon from '@mui/icons-material/Loop';
import ErrorIcon from '@mui/icons-material/Error';

interface OcrStatusBadgeProps {
  status: string;
}

export function OcrStatusBadge({ status }: OcrStatusBadgeProps) {
  const config: Record<string, { color: 'success' | 'warning' | 'info' | 'error' | 'secondary'; icon: React.ReactElement; label: string }> = {
    COMPLETED: { 
      color: 'success' as const, 
      icon: <CheckCircleIcon fontSize="small" />, 
      label: 'Completed' 
    },
    PENDING: { 
      color: 'warning' as const, 
      icon: <HourglassEmptyIcon fontSize="small" />, 
      label: 'Pending' 
    },
    PROCESSING: { 
      color: 'info' as const, 
      icon: <LoopIcon fontSize="small" />, 
      label: 'Processing' 
    },
    FAILED: { 
      color: 'error' as const, 
      icon: <ErrorIcon fontSize="small" />, 
      label: 'Failed' 
    }
  };

  const statusConfig = config[status] || {
    color: 'secondary' as const,
    icon: <ErrorIcon fontSize="small" />,
    label: status || 'Unknown'
  };

  const { color, icon, label } = statusConfig;

  return (
    <Chip 
      size="small"
      color={color}
      icon={icon}
      label={label}
    />
  );
}

