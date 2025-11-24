import { useEffect, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  Box,
  Card,
  CardContent,
  Typography,
  CircularProgress,
  Alert,
  Button,
  Stack
} from '@mui/material';
import { CheckCircle, Error } from '@mui/icons-material';
import { ProfileApi } from '../lib/api';

export default function VerifyEmailChangePage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newEmail, setNewEmail] = useState<string | null>(null);

  useEffect(() => {
    const token = searchParams.get('token');

    if (!token) {
      setError('Invalid verification link. No token provided.');
      setLoading(false);
      return;
    }

    verifyEmailChange(token);
  }, [searchParams]);

  const verifyEmailChange = async (token: string) => {
    try {
      const response = await ProfileApi.verifyEmailChange({ token });
      setSuccess(true);
      setNewEmail(response.data.newEmail);
    } catch (err: any) {
      const errorMessage = err?.response?.data?.message || err?.response?.data?.error || 'Email verification failed';
      setError(errorMessage);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Box
      sx={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        p: { xs: 2, sm: 3 },
        background: (t) => t.palette.gradients.neutral
      }}
    >
      <Card sx={{ maxWidth: 500, width: '100%' }}>
        <CardContent sx={{ p: { xs: 3, sm: 4 } }}>
          <Stack spacing={3} alignItems="center">
            {loading && (
              <>
                <CircularProgress size={60} />
                <Typography variant="h5" sx={{ fontWeight: 600, textAlign: 'center' }}>
                  Verifying Email Address
                </Typography>
                <Typography variant="body2" color="text.secondary" textAlign="center">
                  Please wait while we verify your new email address...
                </Typography>
              </>
            )}

            {!loading && success && (
              <>
                <CheckCircle sx={{ fontSize: 80, color: 'success.main' }} />
                <Typography variant="h5" sx={{ fontWeight: 600, textAlign: 'center' }}>
                  Email Verified Successfully
                </Typography>
                <Alert severity="success" sx={{ width: '100%' }}>
                  Your email address has been successfully changed to <strong>{newEmail}</strong>.
                </Alert>
                <Typography variant="body2" color="text.secondary" textAlign="center">
                  You can now use your new email address to sign in.
                </Typography>
                <Button
                  variant="contained"
                  fullWidth
                  onClick={() => navigate('/profile')}
                >
                  Go to Profile Settings
                </Button>
                <Button
                  variant="outlined"
                  fullWidth
                  onClick={() => navigate('/dashboard')}
                >
                  Go to Dashboard
                </Button>
              </>
            )}

            {!loading && error && (
              <>
                <Error sx={{ fontSize: 80, color: 'error.main' }} />
                <Typography variant="h5" sx={{ fontWeight: 600, textAlign: 'center' }}>
                  Verification Failed
                </Typography>
                <Alert severity="error" sx={{ width: '100%' }}>
                  {error}
                </Alert>
                <Typography variant="body2" color="text.secondary" textAlign="center">
                  The verification link may have expired or is invalid. Please request a new email change from your profile settings.
                </Typography>
                <Button
                  variant="contained"
                  fullWidth
                  onClick={() => navigate('/profile')}
                >
                  Go to Profile Settings
                </Button>
                <Button
                  variant="outlined"
                  fullWidth
                  onClick={() => navigate('/dashboard')}
                >
                  Go to Dashboard
                </Button>
              </>
            )}
          </Stack>
        </CardContent>
      </Card>
    </Box>
  );
}

