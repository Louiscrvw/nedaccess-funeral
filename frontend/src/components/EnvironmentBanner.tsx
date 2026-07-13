import { Box, Typography } from '@mui/material';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';

const STAGING_HOSTNAMES = ['nedaccess.today-ww.net', '102.218.213.61'];
const DEV_HOSTNAMES = ['192.168.1.84'];

export const ENV_BANNER_HEIGHT = 30;

type BannerEnvironment = 'staging' | 'dev' | null;

function getBannerEnvironment(): BannerEnvironment {
  const hostname = window.location.hostname;
  if (STAGING_HOSTNAMES.includes(hostname)) return 'staging';
  if (DEV_HOSTNAMES.includes(hostname)) return 'dev';
  return null;
}

const BANNER_CONFIG: Record<Exclude<BannerEnvironment, null>, { label: string; stripeColors: [string, string]; textColor: string }> = {
  staging: {
    label: 'Staging Environment — Not for production use',
    stripeColors: ['#f59e0b', '#fbbf24'],
    textColor: '#78350f',
  },
  dev: {
    label: 'Dev Environment — Not for production use',
    stripeColors: ['#3b82f6', '#60a5fa'],
    textColor: '#1e3a8a',
  },
};

export function EnvironmentBanner() {
  const environment = getBannerEnvironment();
  if (!environment) return null;

  const { label, stripeColors, textColor } = BANNER_CONFIG[environment];

  return (
    <>
      {/* Spacer so sticky/relative content is pushed below the fixed banner */}
      <Box sx={{ height: ENV_BANNER_HEIGHT, flexShrink: 0 }} />

      <Box
        sx={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          height: ENV_BANNER_HEIGHT,
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 1,
          px: 2,
          background: `repeating-linear-gradient(45deg, ${stripeColors[0]}, ${stripeColors[0]} 10px, ${stripeColors[1]} 10px, ${stripeColors[1]} 20px)`,
          boxShadow: '0 2px 8px rgba(0,0,0,0.25)',
          userSelect: 'none',
        }}
      >
        <WarningAmberIcon sx={{ fontSize: 16, color: textColor }} />
        <Typography
          variant="caption"
          sx={{
            fontWeight: 800,
            color: textColor,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            fontSize: '0.72rem',
          }}
        >
          {label}
        </Typography>
        <WarningAmberIcon sx={{ fontSize: 16, color: textColor }} />
      </Box>
    </>
  );
}
