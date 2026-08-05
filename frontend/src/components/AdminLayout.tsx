import type { PropsWithChildren } from 'react';
import { useState } from 'react';
import { Box, Paper, List, ListItemButton, ListItemText, Typography, Drawer, IconButton } from '@mui/material';
import MenuIcon from '@mui/icons-material/Menu';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '../app/auth';
import { useIsMobile } from '../hooks/useResponsive';
import { canManageAWS, canManageAPIKeys, canManageUsers, canViewReports, canViewSftpExports, canViewIncomeVerifications, canViewClientMaintenance, isAdmin } from '../lib/permissions';

export function AdminLayout({ children }: PropsWithChildren) {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore(s => s.user);
  const isMobile = useIsMobile();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  
  // Determine which items to show based on permissions
  const showAWSConfig = canManageAWS(user);
  const showAPIKeys = canManageAPIKeys(user);
  const showUsers = canManageUsers(user);
  const showReports = canViewReports(user);
  const showSftpExports = canViewSftpExports(user);
  const showIncomeVerifications = canViewIncomeVerifications(user);
  const showGroups = isAdmin(user);
  const showClients = canViewClientMaintenance(user);

  const adminNav = [
    { label: 'Dashboard', path: '/admin/dashboard' },
    { label: 'Submitted Apps', path: '/admin/applications/submitted' },
    ...(showIncomeVerifications ? [{ label: 'Income Verifications', path: '/admin/income-verifications' }] : []),
    { label: 'KYC Reviews', path: '/admin/kyc-reviews' },
    ...(showReports ? [{ label: 'Reports', path: '/admin/reports' }] : []),
    ...(showUsers ? [{ label: 'Users', path: '/admin/users' }] : []),
    ...(showUsers ? [{ label: 'Deleted Users', path: '/admin/deleted-users' }] : []),
    ...(showClients ? [{ label: 'Clients', path: '/admin/clients' }] : []),
    ...(showUsers ? [{ label: 'Agent Profile Fields', path: '/admin/agent-profile-fields' }] : []),
    ...(showGroups ? [{ label: 'Dropdown Values', path: '/admin/dropdown-values' }] : []),
    ...(showUsers ? [{ label: 'Product Configuration', path: '/admin/product-configuration' }] : []),
    ...(showGroups ? [{ label: 'Groups', path: '/admin/groups' }] : []),
    { label: 'Notifications', path: '/admin/notifications' },
    ...(showSftpExports ? [{ label: 'SFTP Exports', path: '/admin/sftp-exports' }] : []),
    ...(showAWSConfig ? [{ label: 'SFTP Config', path: '/admin/sftp-configurations' }] : []),
    ...(showAWSConfig ? [{ label: 'AWS Credentials', path: '/admin/aws-credentials' }] : []),
    ...(showAWSConfig ? [{ label: 'Email Credentials', path: '/admin/email-credentials' }] : []),
    ...(showAWSConfig ? [{ label: 'Notifications Config', path: '/admin/notifications-config' }] : []),
    ...(showAWSConfig ? [{ label: 'Email Testing', path: '/admin/email-testing' }] : []),
    ...(showAWSConfig ? [{ label: 'AWS Configuration', path: '/admin/aws-config' }] : []),
    ...(showAWSConfig ? [{ label: 'System Settings', path: '/admin/system-settings' }] : []),
    ...(showAPIKeys ? [{ label: 'API Keys', path: '/admin/api-keys' }] : []),
    ...(showAWSConfig ? [{ label: 'API Integrations', path: '/admin/api-integrations' }] : []),
    ...(showAWSConfig ? [{ label: 'Credit Bureau Testing', path: '/admin/credit-check-testing' }] : []),
  ];
  
  const sidebarContent = (
    <>
      <Typography variant="subtitle1" sx={{ fontWeight: 700, px: 1, py: 1 }}>Admin</Typography>
      <List>
        {adminNav.map((item) => (
          <ListItemButton
            key={item.path}
            selected={location.pathname === item.path}
            onClick={() => {
              navigate(item.path);
              if (isMobile) setSidebarOpen(false);
            }}
            sx={{
              borderRadius: 1,
              '&.Mui-selected': { backgroundColor: 'action.selected' },
            }}
          >
            <ListItemText primary={item.label} />
          </ListItemButton>
        ))}
      </List>
    </>
  );
  
  return (
    <Box sx={{ display: 'flex', width: '100%' }}>
      {/* Desktop: Permanent sidebar */}
      {!isMobile && (
        <Paper sx={{ p: 1, width: 280, flexShrink: 0 }}>
          {sidebarContent}
        </Paper>
      )}
      
      {/* Mobile: Drawer sidebar */}
      {isMobile && (
        <Drawer
          anchor="left"
          open={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          sx={{
            '& .MuiDrawer-paper': {
              width: 280,
              boxSizing: 'border-box',
            },
          }}
        >
          <Box sx={{ p: 1 }}>
            {sidebarContent}
          </Box>
        </Drawer>
      )}
      
      {/* Main content */}
      <Box sx={{ flex: 1, minWidth: 0, p: { xs: 2, sm: 3 } }}>
        {/* Mobile: Menu button */}
        {isMobile && (
          <IconButton 
            onClick={() => setSidebarOpen(true)} 
            sx={{ mb: 2 }}
            aria-label="Open admin menu"
          >
            <MenuIcon />
          </IconButton>
        )}
        {children}
      </Box>
    </Box>
  );
}

export default AdminLayout;


