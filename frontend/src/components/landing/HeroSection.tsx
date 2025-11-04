import { Box, Button, Container, Typography, Stack } from '@mui/material';
import branding from '../../branding';
import { ArrowForward } from '@mui/icons-material';
import { useNavigate } from 'react-router-dom';
import { useAuthStore, isAgent } from '../../app/auth';
import { useEffect } from 'react';

export function HeroSection() {
  const navigate = useNavigate();
  const { user, initialized, hydrate, fetchMe, hasAttemptedAuth } = useAuthStore();

  // Ensure auth state is hydrated when landing page loads
  useEffect(() => {
    if (!initialized) {
      hydrate();
    }
  }, [initialized, hydrate]);

  // Try to fetch user if not already loaded
  useEffect(() => {
    if (initialized && !user && !hasAttemptedAuth) {
      fetchMe();
    }
  }, [initialized, user, hasAttemptedAuth, fetchMe]);

  const handleGetStarted = () => {
    console.log('Get Started clicked - User:', user, 'Initialized:', initialized);
    
    if (user) {
      // User is already logged in, redirect to appropriate dashboard
      console.log('User is authenticated, redirecting to dashboard');
      if (isAgent(user)) {
        navigate('/agent');
      } else {
        navigate('/dashboard');
      }
    } else {
      // User is not logged in, redirect to login
      console.log('User not authenticated, redirecting to login');
      navigate('/login');
    }
  };

  return (
    <Box
      sx={{
        position: 'relative',
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        // Remove background to show animated backgrounds
      }}
    >

      <Container maxWidth="lg" sx={{ 
        position: 'relative', 
        zIndex: 10, 
        textAlign: 'center',
        backgroundColor: 'rgba(255, 255, 255, 0.1)',
        backdropFilter: 'blur(10px)',
        borderRadius: 3,
        p: 4,
        boxShadow: '0 8px 32px rgba(0, 0, 0, 0.1)',
      }}>
        <Stack spacing={4} alignItems="center">
          {/* Logos */}
          <Stack direction="column" alignItems="center" spacing={3} sx={{ mb: 4 }}>
            <Box
              component="img"
              src={branding.assetPaths.landingLogo}
              alt={`${branding.brandName} Logo`}
              sx={{
                height: { xs: 56, md: 72, lg: 88 },
                width: 'auto',
                filter: 'drop-shadow(0 4px 12px rgba(0,0,0,0.15))',
              }}
            />
          </Stack>

          {/* Subtitle */}
          <Typography
            variant="h2"
            sx={{
              fontSize: { xs: '1.25rem', md: '1.5rem', lg: '1.75rem' },
              color: 'text.secondary',
              fontWeight: 400,
              mb: 2,
              maxWidth: '600px',
            }}
          >
            Your Gateway to Banking
          </Typography>

          {/* Description */}
          <Typography
            variant="body1"
            sx={{
              fontSize: { xs: '1rem', md: '1.125rem' },
              color: 'text.secondary',
              mb: 4,
              maxWidth: '800px',
              lineHeight: 1.6,
            }}
          >
            Apply for loans and other banking products from Nedbank Namibia. 
            Complete your identity verification and start your application in minutes with our secure, 
            digital-first platform.
          </Typography>

          {/* CTA Buttons */}
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={3}
            sx={{ mb: 6 }}
          >
            <Button
              variant="contained"
              size="large"
              onClick={handleGetStarted}
              endIcon={<ArrowForward />}
              disabled={!initialized}
              sx={{
                px: 4,
                py: 1.5,
                fontSize: '1.125rem',
                borderRadius: 2,
                background: (theme) => theme.palette.gradients.primary,
                '&:hover': {
                  background: (theme) => theme.palette.gradients.primary,
                  transform: 'translateY(-2px)',
                  boxShadow: 6,
                },
                transition: 'all 0.2s ease-in-out',
              }}
            >
              {!initialized ? 'Loading...' : 'Get Banking Now'}
            </Button>
          </Stack>
        </Stack>
      </Container>

    </Box>
  );
}
