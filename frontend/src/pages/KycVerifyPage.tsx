import { useNavigate, useLocation } from 'react-router-dom';
import KycFlow from '../components/kyc/KycFlow';
import { Box, Container } from '@mui/material';

export function KycVerifyPage() {
  const navigate = useNavigate();
  const location = useLocation();

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', py: { xs: 2, sm: 4 } }}>
      <Container maxWidth="sm">
        <KycFlow
          key={location.key}
          onComplete={() => navigate('/dashboard')}
          onCancel={() => navigate('/dashboard')}
        />
      </Container>
    </Box>
  );
}
