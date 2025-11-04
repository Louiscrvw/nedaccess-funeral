import { Box } from '@mui/material';
import { HeroSection } from '../components/landing/HeroSection';
import { AppFooter } from '../components/AppFooter';

export function LandingPage() {
  return (
    <Box
      sx={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <HeroSection />
      <Box sx={{ mt: 'auto' }}>
        <AppFooter />
      </Box>
    </Box>
  );
}
