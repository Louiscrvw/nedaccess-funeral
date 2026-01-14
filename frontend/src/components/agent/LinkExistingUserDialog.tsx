import { Dialog, DialogTitle, DialogContent, DialogActions, Button, Typography, Alert } from '@mui/material';
import { useState } from 'react';
import { api } from '../../lib/api';

interface LinkExistingUserDialogProps {
  open: boolean;
  onClose: () => void;
  existingUser: {
    userId: string;
    email: string;
    firstName?: string;
    lastName?: string;
    kycStatus: string;
  };
  onLinkSuccess: (data: { clientUserId: string; kycStatus: string }) => void;
}

export function LinkExistingUserDialog({ open, onClose, existingUser, onLinkSuccess }: LinkExistingUserDialogProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLink = async () => {
    setLoading(true);
    setError(null);

    try {
      const response = await api.post('/agent-clients/link', {
        userIdToLink: existingUser.userId
      });

      onLinkSuccess(response.data);
      onClose();
    } catch (err: any) {
      setError(err.response?.data?.message || 'Failed to link user');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>User Already Registered</DialogTitle>
      <DialogContent>
        <Alert severity="info" sx={{ mb: 2 }}>
          This ID number is already registered in the system.
        </Alert>
        
        <Typography variant="body1" gutterBottom>
          <strong>Email:</strong> {existingUser.email}
        </Typography>
        
        {existingUser.firstName && (
          <Typography variant="body1" gutterBottom>
            <strong>Name:</strong> {existingUser.firstName} {existingUser.lastName}
          </Typography>
        )}
        
        <Typography variant="body1" gutterBottom>
          <strong>KYC Status:</strong> {existingUser.kycStatus}
        </Typography>

        <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
          You can link this existing user to your client list. They will appear in your clients,
          and you can create applications on their behalf.
        </Typography>

        {error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {error}
          </Alert>
        )}
      </DialogContent>
      
      <DialogActions>
        <Button onClick={onClose} disabled={loading}>
          Cancel
        </Button>
        <Button 
          onClick={handleLink} 
          variant="contained" 
          disabled={loading}
          color="primary"
        >
          {loading ? 'Linking...' : 'Link User as Client'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
