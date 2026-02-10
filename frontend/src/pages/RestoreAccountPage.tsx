import React from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  Box,
  Card,
  CardContent,
  Typography,
  TextField,
  Button,
  Alert,
  Container,
} from '@mui/material';
import { useMutation } from '@tanstack/react-query';
import axios from 'axios';

export default function RestoreAccountPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = searchParams.get('token');
  const [password, setPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [error, setError] = React.useState('');
  
  const setupMutation = useMutation({
    mutationFn: async (data: { token: string; password: string }) => {
      const response = await axios.post('/api/auth/restore-account', data);
      return response.data;
    },
    onSuccess: () => {
      navigate('/login?restored=true');
    },
    onError: (err: any) => {
      setError(err?.response?.data?.message || 'Failed to restore account');
    },
  });
  
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    
    if (password !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    
    if (password.length < 8) {
      setError('Password must be at least 8 characters');
      return;
    }
    
    if (!token) {
      setError('Invalid restoration link');
      return;
    }
    
    setupMutation.mutate({ token, password });
  };
  
  if (!token) {
    return (
      <Container maxWidth="sm" sx={{ mt: 8 }}>
        <Alert severity="error">
          Invalid restoration link. Please contact support.
        </Alert>
      </Container>
    );
  }
  
  return (
    <Container maxWidth="sm" sx={{ mt: 8 }}>
      <Card>
        <CardContent>
          <Typography variant="h5" gutterBottom>
            Restore Your Account
          </Typography>
          
          <Typography color="text.secondary" sx={{ mb: 3 }}>
            Your account has been restored. Please set a new password to continue.
          </Typography>
          
          {error && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {error}
            </Alert>
          )}
          
          <form onSubmit={handleSubmit}>
            <TextField
              fullWidth
              type="password"
              label="New Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              sx={{ mb: 2 }}
              helperText="Must be at least 8 characters"
            />
            
            <TextField
              fullWidth
              type="password"
              label="Confirm Password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              sx={{ mb: 3 }}
            />
            
            <Button
              fullWidth
              type="submit"
              variant="contained"
              disabled={setupMutation.isPending}
            >
              {setupMutation.isPending ? 'Setting Password...' : 'Set Password & Activate Account'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </Container>
  );
}
