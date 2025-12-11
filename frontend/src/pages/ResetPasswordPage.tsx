import { useState, useEffect } from 'react';
import { Box, Button, Container, Link, Stack, TextField, Typography, Card, CardContent, InputAdornment, Alert, CircularProgress } from '@mui/material';
import { Lock, LockReset, ArrowBack, CheckCircle, Error as ErrorIcon } from '@mui/icons-material';
import { AuthApi } from '../lib/api';
import { Link as RouterLink, useSearchParams, useNavigate } from 'react-router-dom';
import { AppFooter } from '../components/AppFooter';
import { useForm, Controller } from 'react-hook-form';

interface ResetPasswordFormData {
  newPassword: string;
  confirmPassword: string;
}

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = searchParams.get('token');
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  
  const { control, handleSubmit, watch } = useForm<ResetPasswordFormData>({
    defaultValues: {
      newPassword: '',
      confirmPassword: ''
    }
  });

  const newPassword = watch('newPassword');

  // Redirect to forgot-password if no token
  useEffect(() => {
    if (!token) {
      navigate('/forgot-password');
    }
  }, [token, navigate]);

  const onSubmit = async (data: ResetPasswordFormData) => {
    if (!token) return;
    
    setError(null);
    setLoading(true);
    
    try {
      await AuthApi.confirmPasswordReset(token, data.newPassword);
      setSuccess(true);
      // Redirect to login after 3 seconds
      setTimeout(() => {
        navigate('/login');
      }, 3000);
    } catch (err: any) {
      const errorCode = err?.response?.data?.error;
      if (errorCode === 'invalid_token' || errorCode === 'token_expired') {
        setError('This password reset link is invalid or has expired. Please request a new one.');
      } else if (errorCode === 'password_validation_failed') {
        setError(err?.response?.data?.reason || 'Password does not meet security requirements.');
      } else if (errorCode === 'password_reset_not_supported_for_external_auth') {
        setError('Password reset is not supported for PayToday accounts. Please use PayToday to reset your password.');
      } else {
        setError('Failed to reset password. Please try again or request a new reset link.');
      }
    } finally {
      setLoading(false);
    }
  };

  // Show loading or redirect if no token
  if (!token) {
    return (
      <Box sx={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <CircularProgress />
      </Box>
    );
  }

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
              {/* Header Section */}
              <Box 
                sx={{ 
                  background: (theme) => theme.palette.gradients.primary,
                  p: 4,
                  textAlign: 'center',
                  position: 'relative',
                  overflow: 'hidden'
                }}
              >
                <Box
                  sx={{
                    position: 'absolute',
                    top: -50,
                    right: -50,
                    width: 100,
                    height: 100,
                    borderRadius: '50%',
                    background: 'rgba(255,255,255,0.1)',
                  }}
                />
                <Box
                  sx={{
                    position: 'absolute',
                    bottom: -30,
                    left: -30,
                    width: 60,
                    height: 60,
                    borderRadius: '50%',
                    background: 'rgba(255,255,255,0.1)',
                  }}
                />
                {success ? (
                  <CheckCircle sx={{ fontSize: 48, color: 'white', mb: 2 }} />
                ) : error?.includes('invalid') || error?.includes('expired') ? (
                  <ErrorIcon sx={{ fontSize: 48, color: 'white', mb: 2 }} />
                ) : (
                  <LockReset sx={{ fontSize: 48, color: 'white', mb: 2 }} />
                )}
                <Typography variant="h4" sx={{ color: 'white', fontWeight: 700, mb: 1 }}>
                  {success ? 'Password Reset' : 'Create New Password'}
                </Typography>
                <Typography variant="body1" sx={{ color: 'rgba(255,255,255,0.9)' }}>
                  {success ? 'Your password has been updated' : 'Enter your new password below'}
                </Typography>
              </Box>

              <CardContent sx={{ p: 4 }}>
                {success ? (
                  <Box>
                    <Alert severity="success" sx={{ mb: 3 }}>
                      Your password has been successfully reset!
                    </Alert>
                    
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
                      You will be redirected to the login page in a few seconds...
                    </Typography>
                    
                    <Button 
                      component={RouterLink}
                      to="/login"
                      variant="contained" 
                      fullWidth
                      size="large"
                      startIcon={<ArrowBack />}
                      sx={{ 
                        py: 1.5,
                        borderRadius: 2,
                        background: (theme) => theme.palette.gradients.primary,
                      }}
                    >
                      Go to Login Now
                    </Button>
                  </Box>
                ) : (
                  <>
                    <Box sx={{ mb: 3, textAlign: 'center' }}>
                      <Typography variant="h6" sx={{ fontWeight: 600, color: 'text.primary', mb: 1 }}>
                        Set New Password
                      </Typography>
                      <Typography variant="body2" color="text.secondary">
                        Your new password must be at least 8 characters long.
                      </Typography>
                    </Box>
                    
                    <Box component="form" onSubmit={handleSubmit(onSubmit)}>
                      <Stack spacing={3}>
                        {/* New Password Field */}
                        <Box>
                          <Controller
                            name="newPassword"
                            control={control}
                            rules={{ 
                              required: 'New password is required',
                              minLength: {
                                value: 8,
                                message: 'Password must be at least 8 characters'
                              }
                            }}
                            render={({ field, fieldState }) => (
                              <TextField 
                                {...field}
                                label="New Password" 
                                type="password" 
                                required 
                                fullWidth 
                                variant="outlined"
                                error={!!fieldState.error}
                                helperText={fieldState.error?.message}
                                slotProps={{
                                  input: {
                                    startAdornment: (
                                      <InputAdornment position="start">
                                        <Lock color="action" />
                                      </InputAdornment>
                                    ),
                                  }
                                }}
                                sx={{
                                  '& .MuiOutlinedInput-root': {
                                    borderRadius: 2,
                                    '&:hover .MuiOutlinedInput-notchedOutline': {
                                      borderColor: 'primary.main',
                                    },
                                  }
                                }}
                              />
                            )}
                          />
                        </Box>

                        {/* Confirm Password Field */}
                        <Box>
                          <Controller
                            name="confirmPassword"
                            control={control}
                            rules={{ 
                              required: 'Please confirm your password',
                              validate: value => value === newPassword || 'Passwords do not match'
                            }}
                            render={({ field, fieldState }) => (
                              <TextField 
                                {...field}
                                label="Confirm Password" 
                                type="password" 
                                required 
                                fullWidth 
                                variant="outlined"
                                error={!!fieldState.error}
                                helperText={fieldState.error?.message}
                                slotProps={{
                                  input: {
                                    startAdornment: (
                                      <InputAdornment position="start">
                                        <Lock color="action" />
                                      </InputAdornment>
                                    ),
                                  }
                                }}
                                sx={{
                                  '& .MuiOutlinedInput-root': {
                                    borderRadius: 2,
                                    '&:hover .MuiOutlinedInput-notchedOutline': {
                                      borderColor: 'primary.main',
                                    },
                                  }
                                }}
                              />
                            )}
                          />
                        </Box>

                        {/* Error Messages */}
                        {error && (
                          <Alert severity="error">
                            {error}
                          </Alert>
                        )}

                        {/* Action Buttons */}
                        <Stack direction="row" spacing={2}>
                          <Button 
                            variant="outlined" 
                            fullWidth
                            component={RouterLink}
                            to="/forgot-password"
                            sx={{
                              py: 1.5,
                              borderRadius: 2,
                              borderColor: 'secondary.main',
                              color: 'secondary.main',
                              '&:hover': {
                                backgroundColor: 'secondary.light',
                                borderColor: 'secondary.main',
                              },
                            }}
                          >
                            Request New Link
                          </Button>
                          <Button 
                            type="submit" 
                            variant="contained" 
                            fullWidth 
                            disabled={loading}
                            size="large"
                            sx={{ 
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
                            {loading ? 'Resetting...' : 'Reset Password'}
                          </Button>
                        </Stack>

                        {/* Login Link */}
                        <Box sx={{ textAlign: 'center', mt: 2 }}>
                          <Typography variant="body2" color="text.secondary">
                            Remember your password?{' '}
                            <Link 
                              component={RouterLink} 
                              to="/login"
                              sx={{ 
                                fontWeight: 600,
                                textDecoration: 'none',
                                '&:hover': {
                                  textDecoration: 'underline'
                                }
                              }}
                            >
                              Sign in
                            </Link>
                          </Typography>
                        </Box>
                      </Stack>
                    </Box>
                  </>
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

