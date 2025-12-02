import { Box, Container, Typography, Paper } from '@mui/material';
import { AppHeader } from '../components/AppHeader';
import { AppFooter } from '../components/AppFooter';

export function PrivacyPolicyPage() {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
      <AppHeader />
      <Box component="main" sx={{ flex: 1, py: 8 }}>
        <Container maxWidth="md">
          <Paper
            elevation={0}
            sx={{
              p: { xs: 3, md: 5 },
              borderRadius: 2,
              backgroundColor: 'background.paper',
            }}
          >
            <Typography
              variant="h3"
              component="h1"
              sx={{
                fontWeight: 700,
                mb: 4,
                color: 'text.primary',
              }}
            >
              Privacy Policy
            </Typography>
            <Typography
              variant="body1"
              sx={{
                color: 'text.secondary',
                fontSize: '1.125rem',
                lineHeight: 1.8,
              }}
            >
              TO BE COMPLETED
            </Typography>
          </Paper>
        </Container>
      </Box>
      <AppFooter />
    </Box>
  );
}

export default PrivacyPolicyPage;

