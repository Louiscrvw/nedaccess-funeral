import { useState, useEffect } from 'react';
import { Alert, AlertTitle, Button, Stack, Box } from '@mui/material';
import { setSessionWarningCallback, manualRefresh } from '../lib/authRefresh';
import logger from '../lib/logger';

/**
 * SessionWarning Component
 * 
 * Shows a warning notification when the session is about to expire
 * Allows user to manually refresh their session
 */
export function SessionWarning() {
  const [showWarning, setShowWarning] = useState(false);

  useEffect(() => {
    // Register callback to show/hide warning
    setSessionWarningCallback((show: boolean) => {
      setShowWarning(show);
      if (show) {
        logger.auth('Session warning displayed');
      }
    });

    // Cleanup on unmount
    return () => {
      setSessionWarningCallback(() => {});
    };
  }, []);

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleStaySignedIn = async () => {
    logger.auth('User clicked "Stay Signed In"');
    setIsRefreshing(true);
    setError(null);
    
    try {
      const success = await manualRefresh();
      if (success) {
        logger.auth('Manual refresh successful, hiding warning');
        setShowWarning(false);
        setIsRefreshing(false);
      } else {
        logger.warn('SESSION_WARNING', 'Manual refresh returned false');
        setError('Failed to refresh session. Your session may have expired. Please log in again.');
        setIsRefreshing(false);
        // Hide warning after showing error for a bit, then redirect
        setTimeout(() => {
          setShowWarning(false);
          setTimeout(() => {
            window.location.href = '/login?session_expired=true';
          }, 500);
        }, 2000);
      }
    } catch (err: any) {
      logger.error('SESSION_WARNING', 'Manual refresh error', { 
        error: err,
        status: err?.response?.status,
        errorData: err?.response?.data
      });
      const errorMsg = err?.response?.data?.message || 'Failed to refresh session. Please log in again.';
      setError(errorMsg);
      setIsRefreshing(false);
      // Redirect after showing error
      setTimeout(() => {
        setShowWarning(false);
        setTimeout(() => {
          window.location.href = '/login?session_expired=true';
        }, 500);
      }, 2000);
    }
  };

  if (!showWarning) return null;

  return (
    <Box
      sx={{
        position: 'fixed',
        top: 16,
        right: 16,
        zIndex: 9999,
        maxWidth: 400,
        boxShadow: 3,
      }}
    >
      <Alert 
        severity="warning" 
        sx={{ 
          '& .MuiAlert-message': {
            width: '100%'
          }
        }}
      >
        <AlertTitle sx={{ fontWeight: 600, mb: 1 }}>
          Session Expiring Soon
        </AlertTitle>
        <Stack spacing={1}>
          <Box sx={{ fontSize: '0.875rem', color: 'text.secondary' }}>
            Your session will expire in a few minutes. Click below to stay signed in.
          </Box>
          {error && (
            <Box sx={{ fontSize: '0.875rem', color: 'error.main', fontWeight: 500 }}>
              {error}
            </Box>
          )}
          <Button
            variant="contained"
            size="small"
            onClick={handleStaySignedIn}
            disabled={isRefreshing}
            sx={{ alignSelf: 'flex-start', mt: 1 }}
          >
            {isRefreshing ? 'Refreshing...' : 'Stay Signed In'}
          </Button>
        </Stack>
      </Alert>
    </Box>
  );
}

