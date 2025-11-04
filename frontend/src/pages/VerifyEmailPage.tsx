import { useEffect, useState } from 'react';
import { Box, Button, Container, Typography, Card, CardContent, CircularProgress } from '@mui/material';
import { CheckCircle, Error as ErrorIcon } from '@mui/icons-material';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AuthApi } from '../lib/api';
import { AppFooter } from '../components/AppFooter';
import logger from '../lib/logger';

type VerificationStatus = 'loading' | 'success' | 'error';

export function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [status, setStatus] = useState<VerificationStatus>('loading');
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');

  useEffect(() => {
    const verifyEmail = async () => {
      const token = searchParams.get('token');
      
      if (!token) {
        logger.error('AUTH', 'Email verification failed: No token provided');
        setStatus('error');
        setMessage('No verification token provided. Please check your email link.');
        return;
      }

      logger.auth('Starting email verification', { tokenLength: token.length });

      try {
        const response = await AuthApi.verifyEmail({ token });
        const data = response.data;

        logger.auth('Email verification successful', { email: data.email });
        setStatus('success');
        setMessage('Your email has been verified successfully!');
        setEmail(data.email || '');
        
        // Redirect to login after 3 seconds
        setTimeout(() => {
          logger.navigation('Redirecting to login after successful email verification');
          navigate('/login');
        }, 3000);
      } catch (err: any) {
        logger.error('AUTH', 'Email verification failed', { 
          error: err?.response?.data || err?.message 
        });

        const errorCode = err?.response?.data?.error;
        const errorMessage = err?.response?.data?.message;
        
        let displayMessage = 'Verification failed. Please try again.';
        
        switch (errorCode) {
          case 'token_required':
            displayMessage = 'No verification token provided. Please check your email link.';
            break;
          case 'invalid_token':
            displayMessage = 'The verification link is invalid or has expired. Please request a new verification email.';
            break;
          case 'user_not_found':
            displayMessage = 'No user account found for this verification token.';
            break;
          case 'verification_failed':
            displayMessage = errorMessage || 'Verification failed due to a server error. Please try again later.';
            break;
          default:
            if (err?.message === 'Network Error') {
              displayMessage = 'Network connection error. Please check your internet connection and try again.';
            } else if (errorMessage) {
              displayMessage = errorMessage;
            }
        }
        
        setStatus('error');
        setMessage(displayMessage);
      }
    };

    verifyEmail();
  }, [searchParams, navigate]);

  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <Box 
        sx={{ 
          flexGrow: 1,
          background: (theme) => `linear-gradient(135deg, ${theme.palette.primary.main}15 0%, ${theme.palette.secondary.main}15 100%)`,
          display: 'flex',
          alignItems: 'center',
          py: 4,
          position: 'relative',
          zIndex: 1
        }}
      >
        <Container maxWidth="md">
          <Box sx={{ display: 'flex', justifyContent: 'center' }}>
            <Card 
              elevation={24} 
              sx={{ 
                width: '100%',
                maxWidth: 500,
                borderRadius: 4,
                overflow: 'hidden',
                background: (theme) => `linear-gradient(145deg, ${theme.palette.background.paper} 0%, ${theme.palette.grey[50]} 100%)`,
                border: (theme) => `1px solid ${theme.palette.divider}20`
              }}
            >
              <CardContent sx={{ p: { xs: 3, sm: 5 }, textAlign: 'center' }}>
                {status === 'loading' && (
                  <Box>
                    <CircularProgress 
                      size={80} 
                      thickness={4}
                      sx={{ 
                        mb: 3,
                        color: (theme) => theme.palette.primary.main
                      }} 
                    />
                    <Typography variant="h5" sx={{ fontWeight: 700, color: 'text.primary', mb: 2 }}>
                      Verifying Your Email
                    </Typography>
                    <Typography variant="body1" color="text.secondary">
                      Please wait while we verify your email address...
                    </Typography>
                  </Box>
                )}
                
                {status === 'success' && (
                  <Box>
                    <Box
                      sx={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: 100,
                        height: 100,
                        borderRadius: '50%',
                        background: (theme) => theme.palette.gradients.success,
                        mb: 3,
                      }}
                    >
                      <CheckCircle sx={{ fontSize: 60, color: 'white' }} />
                    </Box>
                    <Typography variant="h4" sx={{ fontWeight: 700, color: 'text.primary', mb: 2 }}>
                      Email Verified!
                    </Typography>
                    <Typography variant="body1" color="text.secondary" sx={{ mb: 1 }}>
                      {message}
                    </Typography>
                    {email && (
                      <Typography variant="body2" color="text.secondary" sx={{ mb: 3, fontWeight: 600 }}>
                        {email}
                      </Typography>
                    )}
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 4 }}>
                      Redirecting you to login in a moment...
                    </Typography>
                    <Button
                      variant="contained"
                      size="large"
                      onClick={() => navigate('/login')}
                      sx={{ 
                        px: 4,
                        py: 1.5,
                        borderRadius: 2,
                        background: (theme) => theme.palette.gradients.primary,
                        '&:hover': {
                          background: (theme) => theme.palette.gradients.primary,
                          transform: 'translateY(-1px)',
                          boxShadow: 4
                        },
                        transition: 'all 0.2s ease-in-out'
                      }}
                    >
                      Go to Login Now
                    </Button>
                  </Box>
                )}
                
                {status === 'error' && (
                  <Box>
                    <Box
                      sx={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: 100,
                        height: 100,
                        borderRadius: '50%',
                        background: (theme) => theme.palette.gradients.warning,
                        mb: 3,
                      }}
                    >
                      <ErrorIcon sx={{ fontSize: 60, color: 'white' }} />
                    </Box>
                    <Typography variant="h4" sx={{ fontWeight: 700, color: 'text.primary', mb: 2 }}>
                      Verification Failed
                    </Typography>
                    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
                      {message}
                    </Typography>
                    <Box sx={{ display: 'flex', gap: 2, flexDirection: { xs: 'column', sm: 'row' } }}>
                      <Button
                        variant="outlined"
                        size="large"
                        fullWidth
                        onClick={() => navigate('/')}
                        sx={{
                          px: 4,
                          py: 1.5,
                          borderRadius: 2,
                          borderColor: 'secondary.main',
                          color: 'secondary.main',
                          '&:hover': {
                            backgroundColor: 'secondary.light',
                            borderColor: 'secondary.main',
                            transform: 'translateY(-1px)',
                          },
                          transition: 'all 0.2s ease-in-out',
                        }}
                      >
                        Go Home
                      </Button>
                      <Button
                        variant="contained"
                        size="large"
                        fullWidth
                        onClick={() => navigate('/login')}
                        sx={{ 
                          px: 4,
                          py: 1.5,
                          borderRadius: 2,
                          background: (theme) => theme.palette.gradients.primary,
                          '&:hover': {
                            background: (theme) => theme.palette.gradients.primary,
                            transform: 'translateY(-1px)',
                            boxShadow: 4
                          },
                          transition: 'all 0.2s ease-in-out'
                        }}
                      >
                        Go to Login
                      </Button>
                    </Box>
                  </Box>
                )}
              </CardContent>
            </Card>
          </Box>
        </Container>

      </Box>
      
      <AppFooter />
    </Box>
  );
}

