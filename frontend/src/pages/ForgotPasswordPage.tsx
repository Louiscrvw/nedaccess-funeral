import { useState } from 'react';
import { Box, Button, Container, Link, Stack, TextField, Typography, Card, CardContent, InputAdornment, Alert } from '@mui/material';
import { Email, LockReset, ArrowBack, CheckCircle } from '@mui/icons-material';
import { AuthApi } from '../lib/api';
import { Link as RouterLink } from 'react-router-dom';
import { AppFooter } from '../components/AppFooter';
import { useForm, Controller } from 'react-hook-form';

interface ForgotPasswordFormData {
  email: string;
}

export function ForgotPasswordPage() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  
  const { control, handleSubmit, getValues } = useForm<ForgotPasswordFormData>({
    defaultValues: {
      email: ''
    }
  });

  const onSubmit = async (data: ForgotPasswordFormData) => {
    setError(null);
    setLoading(true);
    
    try {
      await AuthApi.requestPasswordReset(data.email);
      setSuccess(true);
    } catch (err: any) {
      // For security, we show success even on errors (don't reveal if email exists)
      // Only show error for actual network/server errors
      if (err?.response?.status >= 500) {
        setError('An error occurred. Please try again later.');
      } else {
        // Show success anyway - security best practice
        setSuccess(true);
      }
    } finally {
      setLoading(false);
    }
  };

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
                ) : (
                  <LockReset sx={{ fontSize: 48, color: 'white', mb: 2 }} />
                )}
                <Typography variant="h4" sx={{ color: 'white', fontWeight: 700, mb: 1 }}>
                  {success ? 'Check Your Email' : 'Forgot Password'}
                </Typography>
                <Typography variant="body1" sx={{ color: 'rgba(255,255,255,0.9)' }}>
                  {success ? 'We sent you reset instructions' : 'Reset your password via email'}
                </Typography>
              </Box>

              <CardContent sx={{ p: 4 }}>
                {success ? (
                  <Box>
                    <Alert severity="success" sx={{ mb: 3 }}>
                      If an account exists with <strong>{getValues('email')}</strong>, you will receive a password reset link shortly.
                    </Alert>
                    
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
                      Please check your email inbox and spam folder. The link will expire in 1 hour.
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
                      Back to Login
                    </Button>
                  </Box>
                ) : (
                  <>
                    <Box sx={{ mb: 3, textAlign: 'center' }}>
                      <Typography variant="h6" sx={{ fontWeight: 600, color: 'text.primary', mb: 1 }}>
                        Reset Password
                      </Typography>
                      <Typography variant="body2" color="text.secondary">
                        Enter your email address and we'll send you a link to reset your password.
                      </Typography>
                    </Box>
                    
                    <Box component="form" onSubmit={handleSubmit(onSubmit)}>
                      <Stack spacing={3}>
                        {/* Email Field */}
                        <Box>
                          <Controller
                            name="email"
                            control={control}
                            rules={{ 
                              required: 'Email is required',
                              pattern: {
                                value: /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i,
                                message: 'Invalid email address'
                              }
                            }}
                            render={({ field, fieldState }) => (
                              <TextField 
                                {...field}
                                label="Email Address" 
                                type="email" 
                                required 
                                fullWidth 
                                variant="outlined"
                                error={!!fieldState.error}
                                helperText={fieldState.error?.message}
                                slotProps={{
                                  input: {
                                    startAdornment: (
                                      <InputAdornment position="start">
                                        <Email color="action" />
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
                            to="/login"
                            startIcon={<ArrowBack />}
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
                            Back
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
                            {loading ? 'Sending...' : 'Send Reset Link'}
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

