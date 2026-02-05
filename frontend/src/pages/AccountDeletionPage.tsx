import { useState, useEffect } from 'react';
import {
  Box,
  Container,
  Typography,
  Button,
  Card,
  CardContent,
  Stack,
  Alert,
  TextField,
  FormControlLabel,
  Checkbox,
  Divider,
  CircularProgress,
} from '@mui/material';
import { DeleteForever, Warning, Lock } from '@mui/icons-material';
import { useAuthStore } from '../app/auth';
import { DataSubjectRightsApi } from '../lib/api';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';

export function AccountDeletionPage() {
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Check if user can delete
  const { data: canDeleteCheck, isLoading: checking } = useQuery({
    queryKey: ['canDeleteAccount'],
    queryFn: async () => {
      try {
        const response = await DataSubjectRightsApi.checkCanDelete();
        return response.data;
      } catch (error) {
        // If check fails, assume user can delete (will be validated on actual deletion)
        return { canDelete: true };
      }
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (data: { password: string; confirmDelete: boolean }) => {
      const response = await DataSubjectRightsApi.deleteAccount(data);
      return response.data;
    },
    onSuccess: () => {
      // Clear auth state
      useAuthStore.getState().logout();
      // Redirect to login with message
      navigate('/login?deleted=true');
    },
    onError: (err: any) => {
      setError(err.message || 'Failed to delete account. Please try again.');
    },
  });

  const handleDelete = async () => {
    if (!password.trim()) {
      setError('Please enter your password to confirm deletion.');
      return;
    }

    if (!confirmDelete) {
      setError('You must confirm account deletion by checking the box.');
      return;
    }

    setError(null);
    await deleteMutation.mutateAsync({ password, confirmDelete });
  };

  return (
    <Container maxWidth="md" sx={{ py: 4 }}>
        <Card>
          <CardContent sx={{ p: 4 }}>
            <Stack spacing={3}>
              <Box sx={{ textAlign: 'center' }}>
                <DeleteForever sx={{ fontSize: 64, color: 'error.main', mb: 2 }} />
                <Typography variant="h4" sx={{ fontWeight: 600, mb: 1 }}>
                  Delete My Account
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Permanently delete your account and all associated data
                </Typography>
              </Box>

              <Alert severity="warning" icon={<Warning />}>
                <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1 }}>
                  Warning: This action cannot be undone
                </Typography>
                <Typography variant="body2">
                  Deleting your account will permanently remove your access and anonymize your personal information.
                </Typography>
              </Alert>

              <Divider />

              <Box>
                <Typography variant="h6" sx={{ fontWeight: 600, mb: 2 }}>
                  What Will Be Deleted
                </Typography>
                <Box component="ul" sx={{ pl: 3, '& li': { mb: 1 } }}>
                  <li>Your account and login access</li>
                  <li>Personal information (name, email, phone) - anonymized</li>
                  <li>Identity information (ID number) - anonymized</li>
                  <li>Contact details</li>
                  <li>Addresses - anonymized</li>
                  <li>Employment information - anonymized</li>
                  <li>Biometric data and KYC documents</li>
                  <li>All consents and preferences</li>
                </Box>
              </Box>

              <Box>
                <Typography variant="h6" sx={{ fontWeight: 600, mb: 2 }}>
                  What Will Be Retained (Anonymized)
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                  For compliance and legal requirements, the following data will be retained in anonymized form:
                </Typography>
                <Box component="ul" sx={{ pl: 3, '& li': { mb: 1 } }}>
                  <li>Application records (for regulatory compliance)</li>
                  <li>Audit trail of your actions (anonymized)</li>
                  <li>Workflow history (anonymized)</li>
                </Box>
              </Box>

              <Divider />

              {error && (
                <Alert severity="error" onClose={() => setError(null)}>
                  {error}
                </Alert>
              )}

              <Box>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  <strong>Note:</strong> You cannot delete your account if you have active applications. 
                  Please complete or cancel all applications first.
                </Typography>
              </Box>

              <TextField
                label="Confirm Password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                fullWidth
                required
                InputProps={{
                  startAdornment: <Lock sx={{ mr: 1, color: 'action.active' }} />,
                }}
                sx={{ mb: 2 }}
              />

              <FormControlLabel
                control={
                  <Checkbox
                    checked={confirmDelete}
                    onChange={(e) => setConfirmDelete(e.target.checked)}
                    sx={{
                      '&.Mui-checked': {
                        color: 'error.main',
                      },
                    }}
                  />
                }
                label={
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    I understand that this action cannot be undone and I want to permanently delete my account.
                  </Typography>
                }
              />

              <Button
                variant="contained"
                color="error"
                fullWidth
                size="large"
                onClick={handleDelete}
                disabled={deleteMutation.isPending || !password.trim() || !confirmDelete}
                startIcon={deleteMutation.isPending ? <CircularProgress size={20} /> : <DeleteForever />}
                sx={{ mt: 2 }}
              >
                {deleteMutation.isPending ? 'Deleting Account...' : 'Permanently Delete My Account'}
              </Button>

              <Button
                variant="outlined"
                fullWidth
                onClick={() => navigate('/profile')}
                disabled={deleteMutation.isPending}
              >
                Cancel
              </Button>
            </Stack>
          </CardContent>
        </Card>
      </Container>
  );
}

export default AccountDeletionPage;
