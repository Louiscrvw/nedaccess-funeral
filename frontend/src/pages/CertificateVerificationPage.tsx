import { useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { 
  Container, 
  Card, 
  CardContent, 
  Typography, 
  Box, 
  Alert, 
  CircularProgress 
} from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import CancelIcon from '@mui/icons-material/Cancel';
import { CertificatesApi } from '../lib/api';
import { formatDateDMY } from '../lib/date';

export function CertificateVerificationPage() {
  const { certificateId } = useParams();
  const [searchParams] = useSearchParams();
  const signature = searchParams.get('sig');
  
  const verifyQuery = useQuery({
    queryKey: ['certificateVerify', certificateId, signature],
    queryFn: async () => {
      if (!certificateId || !signature) throw new Error('Missing parameters');
      const { data } = await CertificatesApi.verify(certificateId, signature);
      return data;
    },
    enabled: !!certificateId && !!signature,
    retry: false
  });
  
  if (!certificateId || !signature) {
    return (
      <Container maxWidth="sm" sx={{ py: 8 }}>
        <Alert severity="error">Invalid verification URL</Alert>
      </Container>
    );
  }
  
  if (verifyQuery.isLoading) {
    return (
      <Container maxWidth="sm" sx={{ py: 8, textAlign: 'center' }}>
        <CircularProgress />
        <Typography sx={{ mt: 2 }}>Verifying certificate...</Typography>
      </Container>
    );
  }
  
  if (verifyQuery.error) {
    return (
      <Container maxWidth="sm" sx={{ py: 8 }}>
        <Alert severity="error">
          Verification failed: {(verifyQuery.error as Error).message}
        </Alert>
      </Container>
    );
  }
  
  const result = verifyQuery.data;
  
  return (
    <Container maxWidth="sm" sx={{ py: 8 }}>
      <Card>
        <CardContent>
          <Box sx={{ textAlign: 'center', mb: 3 }}>
            {result?.valid ? (
              <>
                <CheckCircleIcon sx={{ fontSize: 80, color: 'success.main', mb: 2 }} />
                <Typography variant="h4" gutterBottom>Valid Certificate</Typography>
                <Typography color="text.secondary">
                  This KYC certificate is authentic and was issued by Nedbank Namibia
                </Typography>
              </>
            ) : (
              <>
                <CancelIcon sx={{ fontSize: 80, color: 'error.main', mb: 2 }} />
                <Typography variant="h4" gutterBottom>Invalid Certificate</Typography>
                <Typography color="text.secondary">
                  {result?.message || 'This certificate could not be verified'}
                </Typography>
              </>
            )}
          </Box>
          
          {result?.valid && (
            <Box sx={{ mt: 3, p: 2, bgcolor: 'grey.50', borderRadius: 1 }}>
              <Typography variant="body2">
                <strong>Issued:</strong> {result.issued_at ? formatDateDMY(result.issued_at) : 'N/A'}
              </Typography>
              {result.expires_at && (
                <Typography variant="body2" sx={{ mt: 1 }}>
                  <strong>Expires:</strong> {formatDateDMY(result.expires_at)}
                </Typography>
              )}
              <Typography variant="body2" sx={{ mt: 1 }}>
                <strong>Issuer:</strong> {result.issuer || 'Nedbank Namibia'}
              </Typography>
            </Box>
          )}
        </CardContent>
      </Card>
    </Container>
  );
}

