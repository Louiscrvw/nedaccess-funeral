import React from 'react';
import { Box, Typography, Fade, Backdrop } from '@mui/material';
import { useTheme } from '@mui/material/styles';

export interface PayTodayLoadingScreenProps {
  open: boolean;
  message?: string;
  variant?: 'fullscreen' | 'overlay' | 'inline';
  size?: 'small' | 'medium' | 'large';
  showBackdrop?: boolean;
}

export default function PayTodayLoadingScreen({
  open,
  message = 'Loading...',
  variant = 'fullscreen',
  size = 'medium',
  showBackdrop = true
}: PayTodayLoadingScreenProps) {
  const theme = useTheme();

  const getSizeStyles = () => {
    switch (size) {
      case 'small':
        return { width: 80, height: 80 };
      case 'large':
        return { width: 200, height: 200 };
      default: // medium
        return { width: 120, height: 120 };
    }
  };

  const getContainerStyles = () => {
    switch (variant) {
      case 'overlay':
        return {
          position: 'absolute' as const,
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: 'rgba(255, 255, 255, 0.8)',
          backdropFilter: 'blur(4px)',
        };
      case 'inline':
        return {
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'column' as const,
          py: 4,
        };
      default: // fullscreen
        return {
          position: 'fixed' as const,
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'column' as const,
          backgroundColor: theme.palette.background.default,
        };
    }
  };

  if (!open) return null;

  const containerStyles = getContainerStyles();
  const sizeStyles = getSizeStyles();

  const content = (
    <Box sx={containerStyles}>
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 2,
        }}
      >
        {/* PayToday Animation GIF */}
        <Box
          sx={{
            position: 'relative',
            ...sizeStyles,
            '& img': {
              width: '100%',
              height: '100%',
              objectFit: 'contain',
            }
          }}
        >
          <img
            src="/paytoday_animation.gif"
            alt="PayToday Loading Animation"
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'contain',
            }}
          />
        </Box>

        {/* Loading Message */}
        {message && (
          <Typography
            variant="body1"
            sx={{
              color: theme.palette.text.secondary,
              fontWeight: 500,
              textAlign: 'center',
              maxWidth: 300,
            }}
          >
            {message}
          </Typography>
        )}

        {/* Optional Progress Indicator */}
        <Box
          sx={{
            width: 200,
            height: 4,
            backgroundColor: theme.palette.grey[200],
            borderRadius: 2,
            overflow: 'hidden',
            mt: 1,
          }}
        >
          <Box
            sx={{
              width: '100%',
              height: '100%',
              background: `linear-gradient(90deg, ${theme.palette.paytoday?.primary || theme.palette.primary.main} 0%, ${theme.palette.paytoday?.secondary || theme.palette.secondary.main} 100%)`,
              borderRadius: 2,
              animation: 'loadingProgress 2s ease-in-out infinite',
            }}
          />
        </Box>
      </Box>
    </Box>
  );

  if (variant === 'fullscreen' && showBackdrop) {
    return (
      <Backdrop
        open={open}
        sx={{
          zIndex: 9999,
          backgroundColor: 'rgba(255, 255, 255, 0.9)',
          backdropFilter: 'blur(4px)',
        }}
      >
        <Fade in={open}>
          {content}
        </Fade>
      </Backdrop>
    );
  }

  return (
    <Fade in={open}>
      {content}
    </Fade>
  );
}

// Hook for easy loading state management
export function useLoadingScreen() {
  const [isLoading, setIsLoading] = React.useState(false);
  const [loadingMessage, setLoadingMessage] = React.useState('Loading...');

  const showLoading = (message?: string) => {
    if (message) setLoadingMessage(message);
    setIsLoading(true);
  };

  const hideLoading = () => {
    setIsLoading(false);
  };

  const LoadingScreen = (props: Omit<PayTodayLoadingScreenProps, 'open' | 'message'>) => (
    <PayTodayLoadingScreen
      open={isLoading}
      message={loadingMessage}
      {...props}
    />
  );

  return {
    isLoading,
    loadingMessage,
    showLoading,
    hideLoading,
    LoadingScreen,
  };
}
