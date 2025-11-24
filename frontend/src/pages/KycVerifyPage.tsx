import { useNavigate } from 'react-router-dom';
import KycFlow from '../components/kyc/KycFlow';
import { Box } from '@mui/material';

export function KycVerifyPage() {
  const navigate = useNavigate();
  
  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default' }}>
      <KycFlow 
        onComplete={() => navigate('/kyc')}
        onCancel={() => navigate('/dashboard')}
      />
    </Box>
  );
}

