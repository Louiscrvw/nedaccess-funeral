import { useState } from 'react';
import { Box, Typography, Fade, Backdrop } from '@mui/material';
import { useTheme } from '@mui/material/styles';

export interface NedAccessLoadingScreenProps {
  open: boolean;
  message?: string;
  variant?: 'fullscreen' | 'overlay' | 'inline';
  size?: 'small' | 'medium' | 'large';
  showBackdrop?: boolean;
}

export default function NedAccessLoadingScreen({
  open,
  message = 'Loading...',
  variant = 'fullscreen',
  size = 'medium',
  showBackdrop = true
}: NedAccessLoadingScreenProps) {
  const theme = useTheme();

  const getSizeStyles = () => {
    switch (size) {
      case 'small':
        return { width: 60, height: 60 };
      case 'large':
        return { width: 160, height: 160 };
      default: // medium
        return { width: 100, height: 100 };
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
          backgroundColor: 'rgba(255, 255, 255, 0.9)',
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
        {/* Nedbank Pulse Animation GIF */}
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
            src="/nedbank_pulse.gif"
            alt="Loading..."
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

        {/* Progress bar - uses primary Nedbank green */}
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
              background: theme.palette.gradients.primary,
              borderRadius: 2,
              animation: 'loadingProgress 2s ease-in-out infinite',
              '@keyframes loadingProgress': {
                '0%': { transform: 'translateX(-100%)' },
                '50%': { transform: 'translateX(0%)' },
                '100%': { transform: 'translateX(100%)' },
              },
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
          backgroundColor: 'rgba(255, 255, 255, 0.95)',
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
  const [isLoading, setIsLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState('Loading...');

  const showLoading = (message?: string) => {
    if (message) setLoadingMessage(message);
    setIsLoading(true);
  };

  const hideLoading = () => {
    setIsLoading(false);
  };

  const LoadingScreen = (props: Omit<NedAccessLoadingScreenProps, 'open' | 'message'>) => (
    <NedAccessLoadingScreen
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

// Standalone inline spinner component for use in buttons, tables, etc.
export function NedAccessSpinner({ size = 'small' }: { size?: 'small' | 'medium' | 'large' }) {
  const getSizeStyles = () => {
    switch (size) {
      case 'small':
        return { width: 24, height: 24 };
      case 'large':
        return { width: 64, height: 64 };
      default: // medium
        return { width: 40, height: 40 };
    }
  };

  const sizeStyles = getSizeStyles();

  return (
    <Box sx={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', ...sizeStyles }}>
      <img
        src="/nedbank_pulse.gif"
        alt="Loading..."
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'contain',
        }}
      />
    </Box>
  );
}

