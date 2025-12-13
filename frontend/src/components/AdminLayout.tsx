import type { PropsWithChildren } from 'react';
import { Box, Paper, List, ListItemButton, ListItemText, Typography } from '@mui/material';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '../app/auth';
import { canManageAWS, canManageAPIKeys, canManageUsers, canViewReports, canViewSftpExports } from '../lib/permissions';

export function AdminLayout({ children }: PropsWithChildren) {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore(s => s.user);
  
  // Determine which items to show based on permissions
  const showAWSConfig = canManageAWS(user);
  const showAPIKeys = canManageAPIKeys(user);
  const showUsers = canManageUsers(user);
  const showReports = canViewReports(user);
  const showSftpExports = canViewSftpExports(user);

  const adminNav = [
    { label: 'Submitted Apps', path: '/admin/applications/submitted' },
    { label: 'Income Verifications', path: '/admin/income-verifications' },
    ...(showReports ? [{ label: 'Reports', path: '/admin/reports' }] : []),
    ...(showUsers ? [{ label: 'Users', path: '/admin/users' }] : []),
    ...(showUsers ? [{ label: 'Agent Profile Fields', path: '/admin/agent-profile-fields' }] : []),
    { label: 'Notifications', path: '/admin/notifications' },
    ...(showSftpExports ? [{ label: 'SFTP Exports', path: '/admin/sftp-exports' }] : []),
    ...(showAWSConfig ? [{ label: 'SFTP Config', path: '/admin/sftp-configurations' }] : []),
    ...(showAWSConfig ? [{ label: 'AWS Credentials', path: '/admin/aws-credentials' }] : []),
    ...(showAWSConfig ? [{ label: 'Email Credentials', path: '/admin/email-credentials' }] : []),
    ...(showAWSConfig ? [{ label: 'AWS Configuration', path: '/admin/aws-config' }] : []),
    ...(showAPIKeys ? [{ label: 'API Keys', path: '/admin/api-keys' }] : []),
  ];
  return (
    <Box sx={{ display: 'flex', flexDirection: { xs: 'column', md: 'row' }, gap: 2, width: '100%' }}>
      <Paper sx={{ p: 1, flexBasis: { xs: 'auto', md: '280px' }, flexShrink: 0, maxWidth: { xs: '100%', md: '280px' } }}>
        <Typography variant="subtitle1" sx={{ fontWeight: 700, px: 1, py: 1 }}>Admin</Typography>
        <List>
          {adminNav.map((item) => (
            <ListItemButton
              key={item.path}
              selected={location.pathname.startsWith(item.path)}
              onClick={() => navigate(item.path)}
              sx={{
                borderRadius: 1,
                '&.Mui-selected': { backgroundColor: 'action.selected' },
              }}
            >
              <ListItemText primary={item.label} />
            </ListItemButton>
          ))}
        </List>
      </Paper>
      <Box sx={{ flex: 1, minWidth: 0, overflow: 'auto' }}>{children}</Box>
    </Box>
  );
}

export default AdminLayout;


