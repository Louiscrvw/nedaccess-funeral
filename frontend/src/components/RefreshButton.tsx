import { useState } from 'react';
import { IconButton, Tooltip, CircularProgress } from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';

interface RefreshButtonProps {
  onRefresh: () => Promise<unknown> | void;
  tooltip?: string;
  size?: 'small' | 'medium';
  disabled?: boolean;
}

/**
 * A small icon button that calls `onRefresh` and shows a spinner while the
 * promise is in flight. Designed to be paired with React Query's
 * `queryClient.invalidateQueries(...)` which returns a Promise that resolves
 * once the matching mounted queries have refetched, so the spinner stays
 * visible until the data is actually back.
 */
export function RefreshButton({
  onRefresh,
  tooltip = 'Refresh',
  size = 'small',
  disabled,
}: RefreshButtonProps) {
  const [busy, setBusy] = useState(false);

  const handleClick = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const spinnerSize = size === 'small' ? 16 : 20;

  return (
    <Tooltip title={tooltip}>
      <span>
        <IconButton
          onClick={handleClick}
          size={size}
          disabled={disabled || busy}
          aria-label="Refresh"
        >
          {busy ? (
            <CircularProgress size={spinnerSize} />
          ) : (
            <RefreshIcon fontSize={size} />
          )}
        </IconButton>
      </span>
    </Tooltip>
  );
}

export default RefreshButton;
