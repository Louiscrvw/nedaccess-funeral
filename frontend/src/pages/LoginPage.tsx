import { useState, useRef, useEffect } from 'react';
import { Box, Button, Container, Link, Stack, TextField, Typography, Card, CardContent, InputAdornment, Divider, Switch, Alert, CircularProgress, IconButton } from '@mui/material';
import { Email, Lock, PersonAdd, VpnKey, AccountBalanceWallet, Security, Refresh, Visibility, VisibilityOff } from '@mui/icons-material';
import { AuthApi, KycApi } from '../lib/api';
import { useAuthStore } from '../app/auth';
import { useNavigate, useSearchParams, Link as RouterLink } from 'react-router-dom';
import { AppFooter } from '../components/AppFooter';
import logger from '../lib/logger';
import { useLoading } from '../contexts/LoadingContext';
import { useForm, Controller } from 'react-hook-form';
import { startAutoRefresh } from '../lib/authRefresh';

interface LoginFormData {
  email: string;
  password: string;
}

interface OtpState {
  required: boolean;
  userId: string;
  email: string;
}

export function LoginPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const sessionExpired = searchParams.get('session_expired') === 'true';
  const sessionExpiredReason = searchParams.get('reason');
  const accountDeleted = sessionExpiredReason === 'account_deleted';
  const accountRestored = searchParams.get('restored') === 'true';
  const [loading, setLoading] = useState(false);
  const [authSource, setAuthSource] = useState<'local' | 'paytoday'>('local');
  const [error, setError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const setUser = useAuthStore((s) => s.setUser);
  const setHasAttemptedAuth = useAuthStore((s) => s.setHasAttemptedAuth);
  const navigate = useNavigate();
  const { showLoading, hideLoading } = useLoading();
  
  // OTP state
  const [otpState, setOtpState] = useState<OtpState | null>(null);
  const [otp, setOtp] = useState(['', '', '', '', '', '']);
  const [otpLoading, setOtpLoading] = useState(false);
  const [resendLoading, setResendLoading] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const otpInputRefs = useRef<(HTMLInputElement | null)[]>([]);
  
  // PayToday forgot password URL
  const [paytodayForgotPasswordUrl, setPaytodayForgotPasswordUrl] = useState<string | null>(null);
  
  // Fetch public config on mount
  useEffect(() => {
    const fetchConfig = async () => {
      try {
        const res = await AuthApi.getPublicConfig();
        if (res?.data?.paytodayForgotPasswordUrl) {
          setPaytodayForgotPasswordUrl(res.data.paytodayForgotPasswordUrl);
        }
      } catch {
        // Ignore - PayToday forgot password link will just not show
      }
    };
    fetchConfig();
  }, []);
  
  const { control, handleSubmit, getValues } = useForm<LoginFormData>({
    defaultValues: {
      email: '',
      password: ''
    }
  });

  // Handle OTP input change
  const handleOtpChange = (index: number, value: string) => {
    if (!/^\d*$/.test(value)) return; // Only allow digits
    
    const newOtp = [...otp];
    newOtp[index] = value.slice(-1); // Only keep last digit
    setOtp(newOtp);
    
    // Auto-focus next input
    if (value && index < 5) {
      otpInputRefs.current[index + 1]?.focus();
    }
    
    // Auto-submit when all digits are entered
    if (newOtp.every(d => d !== '') && newOtp.join('').length === 6) {
      setTimeout(() => verifyOtp(newOtp.join('')), 100);
    }
  };
  
  // Handle OTP paste
  const handleOtpPaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const pastedData = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (pastedData.length === 6) {
      const newOtp = pastedData.split('');
      setOtp(newOtp);
      setTimeout(() => verifyOtp(pastedData), 100);
    }
  };
  
  // Handle OTP keydown for backspace
  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent) => {
    if (e.key === 'Backspace' && !otp[index] && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    }
  };
  
  // Complete login after successful OTP or normal login
  const completeLogin = async (userData: any) => {
    let next = userData;
    try {
      const status = await KycApi.status(90);
      if (status?.data?.verified || status?.data?.ok || status?.data?.withinWindow) {
        next = { ...next, kycStatus: 'PASSED', kycPassedAt: status?.data?.passedAt ?? new Date().toISOString() };
        logger.auth('KYC status verified during login', { userId: next.id, kycPassedAt: next.kycPassedAt });
      }
    } catch (kycError) {
      logger.debug('AUTH', 'KYC status check failed during login', { error: kycError });
    }
    
    setUser(next);
    setHasAttemptedAuth(true);
    startAutoRefresh();
    
    await new Promise(resolve => setTimeout(resolve, 200));
    
    if (userData.passwordResetRequired) {
      logger.navigation('Password reset required, redirecting to change password page');
      navigate('/change-password?required=true');
      return;
    }

    try { localStorage.setItem('formsCacheVersion', String(Date.now())); } catch {}

    // Role-based post-login routing.
    // Admins and OPS go to the admin dashboard. OPS users are backoffice
    // only and must NEVER land in the agent portal.
    const roles: string[] = userData?.roles || [];
    let nextRoute = '/dashboard';
    if (roles.includes('admin') || roles.includes('ops')) {
      nextRoute = '/admin/dashboard';
    } else if (roles.includes('agent')) {
      nextRoute = '/agent';
    }
    logger.navigation(`Redirecting to ${nextRoute} after successful login`, { roles });
    navigate(nextRoute);
  };
  
  // Verify OTP
  const verifyOtp = async (otpCode: string) => {
    if (!otpState) return;
    
    setOtpLoading(true);
    setError(null);
    showLoading('Verifying code...', 'overlay', 'medium');
    
    try {
      const res = await AuthApi.verifyOtp({ userId: otpState.userId, otp: otpCode });
      const responseData: any = res?.data;
      
      if (responseData?.success && responseData?.user) {
        logger.auth('OTP verified successfully', { userId: responseData.user.id });
        await completeLogin(responseData.user);
      } else {
        setError('Verification failed. Please try again.');
        setOtp(['', '', '', '', '', '']);
        otpInputRefs.current[0]?.focus();
      }
    } catch (err: any) {
      logger.error('AUTH', 'OTP verification failed', { error: err?.response?.data || err?.message });
      const errorCode = err?.response?.data?.error;
      if (errorCode === 'invalid_or_expired_otp') {
        setError('Invalid or expired code. Please try again or request a new code.');
      } else if (errorCode === 'too_many_attempts') {
        setError('Too many failed attempts. Please request a new code.');
      } else {
        setError('Verification failed. Please try again.');
      }
      setOtp(['', '', '', '', '', '']);
      otpInputRefs.current[0]?.focus();
    } finally {
      setOtpLoading(false);
      hideLoading();
    }
  };
  
  // Resend OTP
  const resendOtp = async () => {
    if (!otpState || resendCooldown > 0) return;
    
    setResendLoading(true);
    setError(null);
    
    try {
      await AuthApi.resendOtp({ userId: otpState.userId, email: otpState.email });
      logger.auth('OTP resent successfully');
      setOtp(['', '', '', '', '', '']);
      otpInputRefs.current[0]?.focus();
      
      // Start cooldown timer (60 seconds)
      setResendCooldown(60);
      const interval = setInterval(() => {
        setResendCooldown(prev => {
          if (prev <= 1) {
            clearInterval(interval);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } catch (err: any) {
      logger.error('AUTH', 'Failed to resend OTP', { error: err?.response?.data || err?.message });
      setError('Failed to send new code. Please try again.');
    } finally {
      setResendLoading(false);
    }
  };
  
  // Go back to login form
  const backToLogin = () => {
    setOtpState(null);
    setOtp(['', '', '', '', '', '']);
    setError(null);
  };

  const onSubmit = async (data: LoginFormData) => {
    logger.auth('Login attempt started', { email: data.email, authSource });
    setError(null);
    setLoading(true);
    
    // Show loading screen with authentication message
    const loadingMessage = authSource === 'paytoday' 
      ? 'Authenticating with PayToday...' 
      : 'Signing you in...';
    showLoading(loadingMessage, 'overlay', 'medium');
    
    try {
      // Get CSRF token before login (required for cookie-based auth)
      try {
        await AuthApi.refreshCsrf();
        logger.auth('CSRF token refreshed before login');
      } catch (csrfError) {
        logger.warn('AUTH', 'Failed to refresh CSRF token before login', { error: csrfError });
        // Continue anyway - the login endpoint might set it
      }
      
      const res = await AuthApi.login({ 
        email: data.email, 
        password: data.password, 
        authSource 
      });
      const responseData: any = res?.data;
      
      // Check if OTP is required (inactive user)
      if (responseData?.requiresOtp) {
        logger.auth('OTP required for inactive user', { userId: responseData.userId, email: responseData.email });
        setOtpState({
          required: true,
          userId: responseData.userId,
          email: responseData.email
        });
        setLoading(false);
        hideLoading();
        // Focus first OTP input after state update
        setTimeout(() => otpInputRefs.current[0]?.focus(), 100);
        return;
      }
      
      logger.auth('Login successful', { userId: responseData?.user?.id, email: responseData?.user?.email, cellPhone: responseData?.user?.cellPhone });
      
      if (responseData?.user) {
        await completeLogin(responseData.user);
      }
    } catch (err: any) {
      logger.error('AUTH', 'Login failed', { email: data.email, authSource, error: err?.response?.data || err?.message });
      
      // Format error messages for better user experience
      const formatErrorMessage = (error: string, errorData?: any) => {
        switch (error) {
          case 'invalid_credentials':
            return 'Invalid email or password. Please check your credentials and try again.';
          case 'user_not_found':
            return 'No account found with this email address. Please check your email or sign up for a new account.';
          case 'account_deleted':
            return 'This account has been deleted. Please contact support if you believe this is an error.';
          case 'account_locked':
            return 'Your account has been temporarily locked. Please contact support for assistance.';
          case 'account_disabled':
            return 'Your account has been disabled. Please contact support for assistance.';
          case 'too_many_attempts':
            return 'Too many failed login attempts. Please wait a few minutes before trying again.';
          case 'paytoday_auth_failed':
            return 'PayToday authentication failed. Please try again or use regular login.';
          case 'paytoday_login_failed':
            // Parse PayToday specific error details
            if (errorData?.message) {
              const message = errorData.message;
              if (message.includes('invalid_grant') && message.includes('Invalid user credentials')) {
                return 'Invalid PayToday credentials. Please check your email and password.';
              }
              if (message.includes('keycloak_token_failed')) {
                return 'PayToday authentication service is currently unavailable. Please try again later or use regular login.';
              }
              // Extract the actual error description if available
              const match = message.match(/error_description":"([^"]+)"/);
              if (match) {
                return `PayToday authentication failed: ${match[1]}`;
              }
            }
            return 'PayToday authentication failed. Please check your credentials and try again.';
          case 'agent_no_group':
            return 'Your account has not been assigned to an agent group. Please contact your administrator.';
          case 'network_error':
            return 'Network connection error. Please check your internet connection and try again.';
          default:
            return error || 'Login failed. Please try again.';
        }
      };
      
      const rawError = err?.response?.data?.error || err?.response?.data?.message || err?.message || 'Login failed';
      const errorData = err?.response?.data;
      const formattedError = formatErrorMessage(rawError, errorData);
      
      setError(formattedError);
    } finally {
      setLoading(false);
      hideLoading();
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
                <PersonAdd sx={{ fontSize: 48, color: 'white', mb: 2 }} />
                <Typography variant="h4" sx={{ color: 'white', fontWeight: 700, mb: 1 }}>
                  Welcome Back
                </Typography>
                <Typography variant="body1" sx={{ color: 'rgba(255,255,255,0.9)' }}>
                  Sign in to your account
                </Typography>
              </Box>

              <CardContent sx={{ p: 4 }}>
                {accountRestored && !otpState && (
                  <Alert severity="success" sx={{ mb: 2 }}>
                    Your account has been restored successfully! You can now log in with your new password.
                  </Alert>
                )}
                
                {accountDeleted && !otpState && (
                  <Alert severity="error" sx={{ mb: 2 }}>
                    This account has been deleted. Please contact support if you believe this is an error.
                  </Alert>
                )}
                
                {(sessionExpired || sessionExpiredReason === 'session_expired') && !accountDeleted && !otpState && (
                  <Alert severity="warning" sx={{ mb: 2 }}>
                    Your session has expired. Please log in again.
                  </Alert>
                )}
                
                {/* OTP Verification Form */}
                {otpState ? (
                  <Box>
                    <Box sx={{ mb: 3, textAlign: 'center' }}>
                      <Security sx={{ fontSize: 48, color: 'primary.main', mb: 2 }} />
                      <Typography variant="h6" sx={{ fontWeight: 600, color: 'text.primary', mb: 1 }}>
                        Verify Your Identity
                      </Typography>
                      <Typography variant="body2" color="text.secondary">
                        For your security, we've sent a verification code to
                      </Typography>
                      <Typography variant="body2" sx={{ fontWeight: 600, color: 'primary.main', mt: 0.5 }}>
                        {otpState.email}
                      </Typography>
                    </Box>
                    
                    {/* OTP Input */}
                    <Box sx={{ display: 'flex', justifyContent: 'center', gap: 1, mb: 3 }}>
                      {otp.map((digit, index) => (
                        <TextField
                          key={index}
                          inputRef={(el) => (otpInputRefs.current[index] = el)}
                          value={digit}
                          onChange={(e) => handleOtpChange(index, e.target.value)}
                          onKeyDown={(e) => handleOtpKeyDown(index, e)}
                          onPaste={index === 0 ? handleOtpPaste : undefined}
                          disabled={otpLoading}
                          slotProps={{
                            input: {
                              style: { textAlign: 'center', fontSize: '1.5rem', fontWeight: 600 }
                            },
                            htmlInput: {
                              maxLength: 1,
                              inputMode: 'numeric',
                              pattern: '[0-9]*',
                              autoComplete: 'one-time-code'
                            }
                          }}
                          sx={{
                            width: 48,
                            '& .MuiOutlinedInput-root': {
                              borderRadius: 2,
                            }
                          }}
                        />
                      ))}
                    </Box>
                    
                    {/* Error Message */}
                    {error && (
                      <Alert severity="error" sx={{ mb: 2 }}>
                        {error}
                      </Alert>
                    )}
                    
                    {/* Verify Button */}
                    <Button
                      fullWidth
                      variant="contained"
                      size="large"
                      disabled={otpLoading || otp.some(d => !d)}
                      onClick={() => verifyOtp(otp.join(''))}
                      sx={{
                        py: 1.5,
                        borderRadius: 2,
                        background: (theme) => theme.palette.gradients.primary,
                        mb: 2
                      }}
                    >
                      {otpLoading ? <CircularProgress size={24} color="inherit" /> : 'Verify Code'}
                    </Button>
                    
                    {/* Resend and Back */}
                    <Stack direction="row" spacing={2} justifyContent="center" alignItems="center">
                      <Button
                        variant="text"
                        size="small"
                        onClick={resendOtp}
                        disabled={resendLoading || resendCooldown > 0}
                        startIcon={resendLoading ? <CircularProgress size={16} /> : <Refresh />}
                      >
                        {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend Code'}
                      </Button>
                      <Divider orientation="vertical" flexItem />
                      <Button
                        variant="text"
                        size="small"
                        onClick={backToLogin}
                        disabled={otpLoading}
                      >
                        Back to Login
                      </Button>
                    </Stack>
                  </Box>
                ) : (
                  /* Regular Login Form */
                  <>
                <Box sx={{ mb: 3, textAlign: 'center' }}>
                  <Typography variant="h6" sx={{ fontWeight: 600, color: 'text.primary', mb: 1 }}>
                    Sign In
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    Enter your credentials to access your account
                  </Typography>
                </Box>
                <Box component="form" onSubmit={handleSubmit(onSubmit)}>
                  <Stack spacing={3}>
                    {/* Auth Source Switch (iOS-like, centered) */}
                    <Box sx={{ width: '100%' }}>
                      <Box sx={{ maxWidth: 480, mx: 'auto', textAlign: 'center' }}>
                        <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 0.5 }}>
                          Choose sign-in method
                        </Typography>
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 2, p: 1.25, borderRadius: 3, bgcolor: 'action.hover' }}>
                          <Stack direction="row" alignItems="center" spacing={0.75} sx={{ color: authSource === 'paytoday' ? 'text.disabled' : 'primary.main' }}>
                            <VpnKey fontSize="small" />
                            <Typography variant="caption" sx={{ fontWeight: 600 }}>NedAccess</Typography>
                          </Stack>
                          <Switch
                            checked={authSource === 'paytoday'}
                            onChange={(e) => setAuthSource(e.target.checked ? 'paytoday' : 'local')}
                            sx={{
                              transform: 'scale(1.1)',
                              '& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track': {
                                background: (t) => t.palette.gradients.primary,
                                opacity: 1,
                              },
                              '& .MuiSwitch-track': {
                                borderRadius: 999,
                              },
                              '& .MuiSwitch-thumb': {
                                width: 18,
                                height: 18,
                              },
                            }}
                          />
                          <Stack direction="row" alignItems="center" spacing={0.75} sx={{ color: authSource === 'paytoday' ? 'secondary.main' : 'text.disabled' }}>
                            <AccountBalanceWallet fontSize="small" />
                            <Typography variant="caption" sx={{ fontWeight: 600 }}>PayToday</Typography>
                          </Stack>
                        </Box>
                        <Typography variant="caption" color="text.secondary" sx={{ mt: 1.25, display: 'block' }}>
                          {authSource === 'paytoday'
                            ? 'Use your PayToday credentials to sign in. We never store your PayToday password.'
                            : 'Sign in here with your NedAccess email and password.'}
                        </Typography>
                      </Box>
                    </Box>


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

                    {/* Password Field */}
                    <Box>
                      <Controller
                        name="password"
                        control={control}
                        rules={{ 
                          required: 'Password is required',
                          minLength: {
                            value: 6,
                            message: 'Password must be at least 6 characters'
                          }
                        }}
                        render={({ field, fieldState }) => (
                          <TextField 
                            {...field}
                            label="Password" 
                            type={showPassword ? 'text' : 'password'}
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
                                endAdornment: (
                                  <InputAdornment position="end">
                                    <IconButton
                                      aria-label="toggle password visibility"
                                      onClick={() => setShowPassword(!showPassword)}
                                      onMouseDown={(e) => e.preventDefault()}
                                      edge="end"
                                      size="small"
                                      sx={{
                                        color: 'action.active',
                                        '&:hover': {
                                          color: 'primary.main',
                                          backgroundColor: 'action.hover',
                                        },
                                      }}
                                    >
                                      {showPassword ? <VisibilityOff /> : <Visibility />}
                                    </IconButton>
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
                      <Box sx={{ p: 2, borderRadius: 2, backgroundColor: 'error.light', color: 'error.contrastText' }}>
                        <Typography variant="body2">{error}</Typography>
                      </Box>
                    )}

                    {/* Action Buttons */}
                    <Stack direction="row" spacing={2}>
                      <Button 
                        variant="outlined" 
                        fullWidth
                        onClick={() => navigate('/')}
                        sx={{
                          px: 4,
                          py: 1.5,
                          fontSize: '1.125rem',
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
                        {loading ? 'Signing in…' : 'Continue'}
                      </Button>
                    </Stack>

                    <Divider sx={{ my: 2 }}>
                      <Typography variant="body2" color="text.secondary">
                        or
                      </Typography>
                    </Divider>

                    {/* Account Links */}
                    <Stack spacing={1.5} alignItems="center">
                      {/* Register Link */}
                      <Typography variant="body2" color="text.secondary">
                        Don't have an account?{' '}
                        <Link 
                          component={RouterLink} 
                          to="/register"
                          sx={{ 
                            fontWeight: 600,
                            textDecoration: 'none',
                            '&:hover': {
                              textDecoration: 'underline'
                            }
                          }}
                        >
                          Sign up here
                        </Link>
                      </Typography>

                      {/* Forgot Password Link */}
                      <Typography variant="body2" color="text.secondary">
                        {authSource === 'paytoday' ? (
                          <Link 
                            href={paytodayForgotPasswordUrl || '#'}
                            target="_blank" 
                            rel="noopener"
                            sx={{ 
                              fontWeight: 600,
                              textDecoration: 'none',
                              '&:hover': { textDecoration: 'underline' }
                            }}
                          >
                            Click here if you forgot your PayToday password?
                          </Link>
                        ) : (
                          <Link 
                            component={RouterLink} 
                            to="/forgot-password"
                            sx={{ 
                              fontWeight: 600,
                              textDecoration: 'none',
                              '&:hover': { textDecoration: 'underline' }
                            }}
                          >
                            Forgot your password?
                          </Link>
                        )}
                      </Typography>
                    </Stack>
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


