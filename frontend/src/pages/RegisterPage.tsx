import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Box, Button, Container, Link, Stack, TextField, Typography, LinearProgress, Card, CardContent, Divider, Chip, IconButton, InputAdornment } from '@mui/material';
import { Visibility, VisibilityOff, PersonAdd, Phone, Email, Lock, Security } from '@mui/icons-material';
import { AuthApi } from '../lib/api';
import { useNavigate, Link as RouterLink } from 'react-router-dom';
import { useAuthStore } from '../app/auth';
import { AppFooter } from '../components/AppFooter';
import logger from '../lib/logger';

export function RegisterPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [cellPhone, setCellPhone] = useState('');

  const handlePhoneChange = (e: ChangeEvent<HTMLInputElement>) => {
    let value = e.target.value;
    
    // Remove all non-digit characters except +
    value = value.replace(/[^\d+]/g, '');
    
    // If it starts with +264, keep it as is
    if (value.startsWith('+264')) {
      // Limit to +264 + 9 digits
      if (value.length > 13) {
        value = value.substring(0, 13);
      }
    } else if (value.startsWith('264')) {
      // Convert 264 to +264
      value = '+' + value;
    } else if (value.startsWith('0')) {
      // Convert 0 to +264
      value = '+264' + value.substring(1);
    } else if (value.length > 0 && !value.startsWith('+')) {
      // If it doesn't start with +, add +264
      value = '+264' + value;
    }
    
    setCellPhone(value);
  };
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [passwordStrength, setPasswordStrength] = useState<{ score: number; feedback: string[] }>({ score: 0, feedback: [] });
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const navigate = useNavigate();
  const setUser = useAuthStore((s) => s.setUser);

  const validatePassword = (password: string) => {
    const errors = [];
    
    if (password.length < 8) {
      errors.push('at least 8 characters');
    }
    
    if (!/[A-Z]/.test(password)) {
      errors.push('one uppercase letter');
    }
    
    if (!/[a-z]/.test(password)) {
      errors.push('one lowercase letter');
    }
    
    if (!/[0-9]/.test(password)) {
      errors.push('one number');
    }
    
    if (!/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password)) {
      errors.push('one special character');
    }
    
    return errors;
  };

  const calculatePasswordStrength = (password: string) => {
    let score = 0;
    const feedback = [];
    
    if (password.length >= 8) {
      score += 1;
    } else {
      feedback.push('At least 8 characters');
    }
    
    if (/[A-Z]/.test(password)) {
      score += 1;
    } else {
      feedback.push('One uppercase letter');
    }
    
    if (/[a-z]/.test(password)) {
      score += 1;
    } else {
      feedback.push('One lowercase letter');
    }
    
    if (/[0-9]/.test(password)) {
      score += 1;
    } else {
      feedback.push('One number');
    }
    
    if (/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password)) {
      score += 1;
    } else {
      feedback.push('One special character');
    }
    
    if (password.length >= 12) {
      score += 1;
    }
    
    return { score, feedback };
  };

  const handlePasswordChange = (e: ChangeEvent<HTMLInputElement>) => {
    const newPassword = e.target.value;
    setPassword(newPassword);
    
    if (newPassword.length > 0) {
      const strength = calculatePasswordStrength(newPassword);
      setPasswordStrength(strength);
    } else {
      setPasswordStrength({ score: 0, feedback: [] });
    }
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    
    // Basic validation
    if (!cellPhone.trim()) {
      setError('Cell phone number is required');
      return;
    }
    
    // Email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      setError('Please enter a valid email address');
      return;
    }
    
    // Password validation
    if (!password.trim()) {
      setError('Password is required');
      return;
    }
    
    const passwordErrors = validatePassword(password);
    if (passwordErrors.length > 0) {
      setError(`Password must contain ${passwordErrors.join(', ')}`);
      return;
    }
    
    // Confirm password validation
    if (password !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    
    // Namibian phone number validation
    const cleanPhone = cellPhone.replace(/\s/g, '');
    const namibianPhoneRegex = /^(\+264|264|0)?[0-9]{9}$/;
    
    if (!namibianPhoneRegex.test(cleanPhone)) {
      setError('Please enter a valid Namibian phone number. Format: +264810000000 or 0810000000');
      return;
    }
    
    // Additional validation: Check if it starts with valid Namibian mobile prefixes
    const mobilePrefixes = ['81', '82', '83', '84', '85', '86', '87', '88', '89'];
    const phoneWithoutCountryCode = cleanPhone.replace(/^(\+264|264|0)/, '');
    const prefix = phoneWithoutCountryCode.substring(0, 2);
    
    if (!mobilePrefixes.includes(prefix)) {
      setError('Please enter a valid Namibian mobile number (prefixes: 81-89)');
      return;
    }
    
    logger.auth('Registration attempt started', { email, cellPhone });
    setError(null);
    setSuccess(null);
    setLoading(true);
    try {
      const { data } = await AuthApi.register({ email, password, cellPhone });
      logger.auth('Registration successful', { userId: data?.user?.id, email: data?.user?.email, cellPhone: data?.user?.cellPhone });
      
      // Handle the new response format
      if (data?.success && data?.user) {
        // Set user in store if token is provided (auto-login)
        if (data.token) {
          // Convert id from number to string to match User type
          const userWithStringId = {
            ...data.user,
            id: String(data.user.id)
          };
          setUser(userWithStringId);
          logger.auth('User auto-logged in after registration', { userId: data.user.id });
          navigate('/');
        } else {
          // Show success message and redirect to login
          setSuccess(data.message || 'Registration successful. Please check your email to verify your account.');
          setTimeout(() => navigate('/login'), 3000);
        }
      } else {
        // Fallback for old response format
        setSuccess('Registration successful. Please check your email to verify your account.');
        setTimeout(() => navigate('/login'), 3000);
      }
    } catch (err: any) {
      logger.error('AUTH', 'Registration failed', { email, error: err?.response?.data || err?.message });
      setError(err?.response?.data?.error || 'Registration failed');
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
          py: 4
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
                  animation: 'float 6s ease-in-out infinite'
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
                  animation: 'float 4s ease-in-out infinite reverse'
                }}
              />
              <PersonAdd sx={{ fontSize: 48, color: 'white', mb: 2 }} />
              <Typography variant="h4" sx={{ color: 'white', fontWeight: 700, mb: 1 }}>
                Join PayToday Verify
              </Typography>
              <Typography variant="body1" sx={{ color: 'rgba(255,255,255,0.9)', mb: 2 }}>
                Create your account below.
              </Typography>
              <Typography variant="body2" sx={{ color: 'rgba(255,255,255,0.8)', fontSize: '0.9rem', lineHeight: 1.4 }}>
                If you already have a PayToday account, you don't need to sign up here. Use your PayToday credentials on the{' '}
                <Link 
                  component={RouterLink} 
                  to="/login"
                  sx={{ 
                    color: 'white',
                    fontWeight: 600,
                    textDecoration: 'underline',
                    '&:hover': {
                      textDecoration: 'none'
                    }
                  }}
                >
                  Sign In page
                </Link>
                . If your email exists in PayToday, that account will be used when you sign in.
              </Typography>
            </Box>

            <CardContent sx={{ p: 4 }}>
              <Box sx={{ mb: 3, textAlign: 'center' }}>
                <Typography variant="h6" sx={{ fontWeight: 600, color: 'text.primary', mb: 1 }}>
                  Create Account
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Enter your details to create a new account
                </Typography>
              </Box>
              <Box component="form" onSubmit={onSubmit}>
                <Stack spacing={3}>
                  {/* Email Field */}
                  <Box>
                    <TextField 
                      label="Email Address" 
                      type="email" 
                      value={email} 
                      onChange={(e) => setEmail(e.target.value)} 
                      required 
                      fullWidth 
                      variant="outlined"
                      InputProps={{
                        startAdornment: (
                          <InputAdornment position="start">
                            <Email color="action" />
                          </InputAdornment>
                        ),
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
                  </Box>

                  {/* Phone Field */}
                  <Box>
                    <TextField 
                      label="Namibian Phone Number" 
                      type="tel" 
                      value={cellPhone} 
                      onChange={handlePhoneChange} 
                      required 
                      fullWidth 
                      placeholder="+264811234567"
                      variant="outlined"
                      InputProps={{
                        startAdornment: (
                          <InputAdornment position="start">
                            <Phone color="action" />
                          </InputAdornment>
                        ),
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
                    <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5, display: 'block' }}>
                      We'll use this for account verification
                    </Typography>
                  </Box>

                  {/* Password Field */}
                  <Box>
                    <TextField 
                      label="Password" 
                      type={showPassword ? "text" : "password"} 
                      value={password} 
                      onChange={handlePasswordChange} 
                      required 
                      fullWidth 
                      variant="outlined"
                      InputProps={{
                        startAdornment: (
                          <InputAdornment position="start">
                            <Lock color="action" />
                          </InputAdornment>
                        ),
                        endAdornment: (
                          <InputAdornment position="end">
                            <IconButton
                              onClick={() => setShowPassword(!showPassword)}
                              edge="end"
                            >
                              {showPassword ? <VisibilityOff /> : <Visibility />}
                            </IconButton>
                          </InputAdornment>
                        ),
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
                    {password.length > 0 && (
                      <Box sx={{ mt: 2 }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                          <Typography variant="caption" color="text.secondary">
                            Password Strength:
                          </Typography>
                          <Chip 
                            label={passwordStrength.score <= 2 ? 'Weak' : passwordStrength.score <= 4 ? 'Medium' : 'Strong'}
                            size="small"
                            color={passwordStrength.score <= 2 ? 'error' : passwordStrength.score <= 4 ? 'warning' : 'success'}
                            icon={<Security />}
                          />
                        </Box>
                        <LinearProgress 
                          variant="determinate" 
                          value={(passwordStrength.score / 6) * 100} 
                          sx={{ 
                            height: 6, 
                            borderRadius: 3,
                            backgroundColor: 'grey.200',
                            '& .MuiLinearProgress-bar': {
                              borderRadius: 3,
                              backgroundColor: passwordStrength.score <= 2 ? 'error.main' : 
                                             passwordStrength.score <= 4 ? 'warning.main' : 'success.main'
                            }
                          }} 
                        />
                        {passwordStrength.feedback.length > 0 && (
                          <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: 'block' }}>
                            Missing: {passwordStrength.feedback.join(', ')}
                          </Typography>
                        )}
                      </Box>
                    )}
                  </Box>

                  {/* Confirm Password Field */}
                  <Box>
                    <TextField 
                      label="Confirm Password" 
                      type={showConfirmPassword ? "text" : "password"} 
                      value={confirmPassword} 
                      onChange={(e) => setConfirmPassword(e.target.value)} 
                      required 
                      fullWidth 
                      variant="outlined"
                      error={confirmPassword.length > 0 && password !== confirmPassword}
                      InputProps={{
                        startAdornment: (
                          <InputAdornment position="start">
                            <Lock color="action" />
                          </InputAdornment>
                        ),
                        endAdornment: (
                          <InputAdornment position="end">
                            <IconButton
                              onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                              edge="end"
                            >
                              {showConfirmPassword ? <VisibilityOff /> : <Visibility />}
                            </IconButton>
                          </InputAdornment>
                        ),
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
                    {confirmPassword.length > 0 && (
                      <Typography 
                        variant="caption" 
                        color={password === confirmPassword ? 'success.main' : 'error.main'} 
                        sx={{ mt: 0.5, display: 'block' }}
                      >
                        {password === confirmPassword ? '✓ Passwords match' : '✗ Passwords do not match'}
                      </Typography>
                    )}
                  </Box>

                  {/* Error/Success Messages */}
                  {error && (
                    <Box sx={{ p: 2, borderRadius: 2, backgroundColor: 'error.light', color: 'error.contrastText' }}>
                      <Typography variant="body2">{error}</Typography>
                    </Box>
                  )}
                  {success && (
                    <Box sx={{ p: 2, borderRadius: 2, backgroundColor: 'success.light', color: 'success.contrastText' }}>
                      <Typography variant="body2">{success}</Typography>
                    </Box>
                  )}

                  {/* Submit Button */}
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
                    {loading ? 'Creating Account...' : 'Create Account'}
                  </Button>

                  <Divider sx={{ my: 2 }}>
                    <Typography variant="body2" color="text.secondary">
                      or
                    </Typography>
                  </Divider>

                  {/* Login Link */}
                  <Box sx={{ textAlign: 'center' }}>
                    <Typography variant="body2" color="text.secondary">
                      Already have an account?{' '}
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
                        Sign in here
                      </Link>
                    </Typography>
                  </Box>
                </Stack>
              </Box>
            </CardContent>
          </Card>
        </Box>
      </Container>

      {/* Floating Animation Keyframes */}
      <style>
        {`
          @keyframes float {
            0%, 100% { transform: translateY(0px) rotate(0deg); }
            50% { transform: translateY(-20px) rotate(180deg); }
          }
        `}
      </style>
      </Box>
      <AppFooter />
    </Box>
  );
}


