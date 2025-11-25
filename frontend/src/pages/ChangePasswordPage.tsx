import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Box, Paper, Typography, TextField, Button, Alert, Container } from '@mui/material';
import { AuthApi } from '../lib/api';
import { useAuthStore } from '../app/auth';
import logger from '../lib/logger';

export default function ChangePasswordPage() {
  const [searchParams] = useSearchParams();
  const isRequired = searchParams.get('required') === 'true';
  const navigate = useNavigate();
  const { user, setUser } = useAuthStore();
  
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!user) {
      logger.warn('CHANGE_PASSWORD', 'No user found, redirecting to login');
      navigate('/login');
    }
  }, [user, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    // Validation
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters');
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('New passwords do not match');
      return;
    }

    if (currentPassword === newPassword) {
      setError('New password must be different from current password');
      return;
    }

    setLoading(true);

    try {
      await AuthApi.changePassword({
        currentPassword,
        newPassword
      });

      logger.info('CHANGE_PASSWORD', 'Password changed successfully');
      setSuccess('Password changed successfully!');
      
      // Update user state to clear passwordResetRequired flag
      if (user) {
        setUser({ ...user, passwordResetRequired: false });
      }

      // Redirect after 2 seconds
      setTimeout(() => {
        logger.navigation('Redirecting to dashboard after password change');
        navigate('/dashboard');
      }, 2000);
    } catch (err: any) {
      const errorMsg = err?.response?.data?.error;
      logger.error('CHANGE_PASSWORD', 'Password change failed', { error: errorMsg });
      
      if (errorMsg === 'invalid_credentials') {
        setError('Current password is incorrect');
      } else if (errorMsg === 'password_change_not_supported_for_external_auth') {
        setError('Password change is not supported for external authentication');
      } else {
        setError('Failed to change password. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  if (!user) {
    return null; // Will redirect via useEffect
  }

  return (
    <Container maxWidth="sm">
      <Box sx={{ mt: 8, mb: 4 }}>
        <Paper sx={{ p: 4 }}>
          <Typography variant="h5" sx={{ mb: 2, fontWeight: 600 }}>
            {isRequired ? 'Password Change Required' : 'Change Password'}
          </Typography>

          {isRequired && (
            <Alert severity="warning" sx={{ mb: 3 }}>
              Your password was reset by an administrator. You must create a new password before continuing.
            </Alert>
          )}

          <Box component="form" onSubmit={handleSubmit}>
            {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
            {success && <Alert severity="success" sx={{ mb: 2 }}>{success}</Alert>}

            <TextField
              label="Current Password"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              fullWidth
              required
              sx={{ mb: 2 }}
              disabled={loading || !!success}
              autoComplete="current-password"
            />

            <TextField
              label="New Password"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              fullWidth
              required
              helperText="Must be at least 8 characters"
              sx={{ mb: 2 }}
              disabled={loading || !!success}
              autoComplete="new-password"
            />

            <TextField
              label="Confirm New Password"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              fullWidth
              required
              sx={{ mb: 3 }}
              disabled={loading || !!success}
              autoComplete="new-password"
            />

            <Button
              type="submit"
              variant="contained"
              fullWidth
              size="large"
              disabled={loading || !!success}
            >
              {loading ? 'Changing Password...' : 'Change Password'}
            </Button>

            {!isRequired && (
              <Button
                onClick={() => navigate(-1)}
                fullWidth
                sx={{ mt: 1 }}
                disabled={loading || !!success}
              >
                Cancel
              </Button>
            )}
          </Box>
        </Paper>
      </Box>
    </Container>
  );
}

