import { Box, Container, Typography, Paper, Stack, Button, CircularProgress } from '@mui/material';
import { Construction as ConstructionIcon, CheckCircle as CheckCircleIcon } from '@mui/icons-material';
import { useState } from 'react';
import { api } from '../lib/api';

/**
 * MaintenancePage Component
 * 
 * Displayed when the backend is in maintenance mode (MAINTENANCE_MODE=true)
 * Shows a friendly message to users and suggests when to return
 */
export function MaintenancePage() {
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const handleCheckStatus = async () => {
    setChecking(true);
    setMessage(null);

    try {
      // Try to call a protected endpoint that would be blocked by maintenance mode
      // Use /products as it's a simple, fast endpoint that requires the backend to be working
      await api.get('/products');
      
      // If we get here, maintenance mode is off!
      setMessage('✓ System is back online! Redirecting...');
      
      // Redirect to home page after a brief delay
      setTimeout(() => {
        window.location.href = '/';
      }, 1500);
      
    } catch (error: any) {
      const status = error?.response?.status;
      const errorData = error?.response?.data;
      
      // Check if still in maintenance mode
      if (status === 503 && errorData?.maintenanceMode === true) {
        setMessage('System is still under maintenance. Please try again in a few minutes.');
      } else if (status === 503) {
        setMessage('System is still under maintenance. Please try again shortly.');
      } else {
        // Some other error - might be back online but with issues, or network error
        setMessage('Unable to check status. Please try refreshing the page or check your connection.');
      }
      
      setChecking(false);
    }
  };

  return (
    <Box
      sx={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: (t) => t.palette.gradients.neutral,
        p: 2
      }}
    >
      <Container maxWidth="sm">
        <Paper
          elevation={3}
          sx={{
            p: { xs: 3, sm: 5 },
            textAlign: 'center',
            borderRadius: 3
          }}
        >
          <Stack spacing={3} alignItems="center">
            {/* Icon */}
            <Box
              sx={{
                width: 80,
                height: 80,
                borderRadius: '50%',
                background: (t) => t.palette.gradients.warning,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: 2
              }}
            >
              <ConstructionIcon sx={{ fontSize: 48, color: 'white' }} />
            </Box>

            {/* Title */}
            <Typography variant="h4" fontWeight={700} color="text.primary">
              Under Maintenance
            </Typography>

            {/* Message */}
            <Typography variant="body1" color="text.secondary" sx={{ maxWidth: 400 }}>
              We're currently performing scheduled maintenance to improve your experience.
              We'll be back online shortly.
            </Typography>

            {/* Details */}
            <Box
              sx={{
                width: '100%',
                p: 2,
                bgcolor: 'background.default',
                borderRadius: 2,
                border: 1,
                borderColor: 'divider'
              }}
            >
              <Typography variant="body2" color="text.secondary">
                <strong>What's happening?</strong>
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                Our team is making updates and improvements to the system. 
                This usually takes 15-30 minutes.
              </Typography>
            </Box>

            {/* Status Message */}
            {message && (
              <Box
                sx={{
                  width: '100%',
                  p: 2,
                  bgcolor: message.includes('✓') ? 'success.light' : 'warning.light',
                  borderRadius: 2,
                  border: 1,
                  borderColor: message.includes('✓') ? 'success.main' : 'warning.main',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1
                }}
              >
                {message.includes('✓') && <CheckCircleIcon sx={{ color: 'success.dark' }} />}
                <Typography variant="body2" color={message.includes('✓') ? 'success.dark' : 'warning.dark'}>
                  {message}
                </Typography>
              </Box>
            )}

            {/* Actions */}
            <Stack direction="row" spacing={2} sx={{ mt: 2 }}>
              <Button
                variant="contained"
                onClick={handleCheckStatus}
                disabled={checking}
                startIcon={checking ? <CircularProgress size={20} color="inherit" /> : undefined}
                sx={{
                  background: (t) => t.palette.gradients.primary,
                  '&:hover': {
                    background: (t) => t.palette.gradients.primary,
                    opacity: 0.9
                  },
                  '&:disabled': {
                    background: (t) => t.palette.action.disabledBackground
                  }
                }}
              >
                {checking ? 'Checking...' : 'Check Status'}
              </Button>
            </Stack>

            {/* Contact info */}
            <Typography variant="caption" color="text.secondary" sx={{ mt: 2 }}>
              If this issue persists, please contact support.
            </Typography>
          </Stack>
        </Paper>
      </Container>
    </Box>
  );
}

