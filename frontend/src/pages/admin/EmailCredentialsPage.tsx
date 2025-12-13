import AdminLayout from '../../components/AdminLayout';
import EmailCredentialsManager from '../../components/admin/EmailCredentialsManager';
import { Box, Typography } from '@mui/material';

export default function EmailCredentialsPage() {
  return (
    <AdminLayout>
      <Box sx={{ p: { xs: 2, sm: 3 }, maxWidth: 1200 }}>
        <Typography variant="h4" gutterBottom>
          Email Configuration
        </Typography>
        <Typography variant="body2" color="text.secondary" paragraph>
          Manage SendGrid API keys and email sender configuration. Changes take effect immediately without requiring server restart.
        </Typography>
        <EmailCredentialsManager />
      </Box>
    </AdminLayout>
  );
}

