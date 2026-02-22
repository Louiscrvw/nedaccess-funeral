import { Box, Typography } from '@mui/material';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';

const STAGING_HOSTNAMES = ['nedaccess.today-ww.net', '102.218.213.61'];

export const STAGING_BANNER_HEIGHT = 30;

export function isStaging(): boolean {
  return STAGING_HOSTNAMES.includes(window.location.hostname);
}

export function StagingBanner() {
  if (!isStaging()) return null;

  return (
    <>
      {/* Spacer so sticky/relative content is pushed below the fixed banner */}
      <Box sx={{ height: STAGING_BANNER_HEIGHT, flexShrink: 0 }} />

      <Box
        sx={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          height: STAGING_BANNER_HEIGHT,
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 1,
          px: 2,
          background: 'repeating-linear-gradient(45deg, #f59e0b, #f59e0b 10px, #fbbf24 10px, #fbbf24 20px)',
          boxShadow: '0 2px 8px rgba(0,0,0,0.25)',
          userSelect: 'none',
        }}
      >
        <WarningAmberIcon sx={{ fontSize: 16, color: '#78350f' }} />
        <Typography
          variant="caption"
          sx={{
            fontWeight: 800,
            color: '#78350f',
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            fontSize: '0.72rem',
          }}
        >
          Staging Environment — Not for production use
        </Typography>
        <WarningAmberIcon sx={{ fontSize: 16, color: '#78350f' }} />
      </Box>
    </>
  );
}
