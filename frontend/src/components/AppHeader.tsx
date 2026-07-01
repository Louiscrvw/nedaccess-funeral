import { AppBar, Box, Container, Tab, Tabs, Toolbar, Typography, Avatar, IconButton, Drawer, List, ListItemButton, ListItemText, Divider, Menu, MenuItem, ListItemIcon } from '@mui/material';
import PersonIcon from '@mui/icons-material/Person';
import MenuIcon from '@mui/icons-material/Menu';
import LogoutIcon from '@mui/icons-material/Logout';
import SettingsIcon from '@mui/icons-material/Settings';
import BadgeIcon from '@mui/icons-material/Badge';
import { useState, useEffect, type MouseEvent } from 'react';
import { useLocation, useNavigate, Link as RouterLink } from 'react-router-dom';
import { useAuthStore, isAgent } from '../app/auth';
import branding from '../branding';

const userTabs = [
  { label: 'Dashboard', path: '/dashboard' },
  { label: 'Banking Products', path: '/products' },
  { label: 'Documents Vault', path: '/vault' },
  { label: 'Submitted Applications', path: '/applications/submitted' },
];

const agentTabs = [
  { label: 'Agent Portal', path: '/agent' },
];

export function AppHeader() {
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const isAdmin = (user?.roles || []).includes('admin') || (user?.roles || []).includes('super_admin');
  const isOpsUser = (user?.roles || []).includes('ops');
  const isAgentUser = isAgent(user);
  
  let navTabs = userTabs;
  
  // Admins see NO tabs (AdminLayout has its own sidebar)
  if (isAdmin) {
    navTabs = [];
  } else if (isOpsUser) {
    // Ops users see unified navigation (no access to Users, Reports, SFTP, or Agent Portal).
    // Backoffice only - they land in the admin dashboard, NOT the agent portal.
    navTabs = [
      { label: 'Admin Dashboard', path: '/admin/dashboard' },
      { label: 'Applications', path: '/admin/applications/submitted' },
    ];
  } else if (isAgentUser) {
    // Regular agents see agent tabs
    navTabs = agentTabs;
  }
  // Regular users see user tabs (default)
  
  // Determine logo home link based on user role
  let logoHomeLink = '/';
  if (user) {
    if (isAdmin) {
      logoHomeLink = '/admin';
    } else if (isOpsUser) {
      logoHomeLink = '/admin/dashboard';
    } else if (isAgentUser) {
      logoHomeLink = '/agent';
    } else {
      logoHomeLink = '/dashboard';
    }
  }
  
  const current = navTabs.findIndex(t => {
    // For agent tabs, use more specific matching
    if (isAgentUser && t.path.startsWith('/agent')) {
      // For the main agent portal tab, only match if it's exactly '/agent'
      if (t.path === '/agent') {
        return location.pathname === '/agent';
      }
      // For specific agent tabs, match exactly or sub-paths
      return location.pathname === t.path || location.pathname.startsWith(t.path + '/');
    }
    
    // For other tabs, use the original logic
    return location.pathname === t.path || location.pathname.startsWith(t.path + '/');
  });
  const [open, setOpen] = useState(false);
  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);
  const { logout } = useAuthStore();
  
  const handleAvatarClick = (event: MouseEvent<HTMLElement>) => {
    setAnchorEl(event.currentTarget);
  };

  const handleMenuClose = () => {
    setAnchorEl(null);
  };

  const handleLogout = async () => {
    handleMenuClose();
    try {
      await logout();
      navigate('/login');
    } catch (error) {
      console.error('Logout failed:', error);
      // Still navigate to login even if logout API fails
      navigate('/login');
    }
  };

  const handleProfileSettings = () => {
    handleMenuClose();
    navigate('/profile');
  };

  const handleAgentProfile = () => {
    handleMenuClose();
    navigate('/agent/profile');
  };

  return (
    <AppBar position="sticky" color="transparent" elevation={0} sx={{ backgroundColor: (t) => t.palette.header.bg, borderRadius: 0 }}>
      <Container maxWidth="xl">
        <Toolbar disableGutters sx={{ height: 64 }}>
          <Box
            onClick={() => navigate(logoHomeLink)}
            sx={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-end',
              lineHeight: 1,
              px: { xs: 1, sm: 2, md: 4 },
              textDecoration: 'none',
              cursor: 'pointer',
              transition: 'opacity 200ms',
              '&:hover': { opacity: 0.8 },
            }}
          >
            <Box 
              component="img" 
              src={branding.assetPaths.headerLogo} 
              alt={`${branding.brandName} Logo`} 
              sx={{ 
                height: { xs: 28, md: 32 }, 
                width: 'auto', 
                pt: 0.5,
                display: 'block',
                maxWidth: '100%'
              }} 
            />
            <Typography
              variant="caption"
              sx={{
                mt: 0.25,
                color: (t) => t.palette.header.tabText,
                fontWeight: 700,
                letterSpacing: '0.3em',
                whiteSpace: 'nowrap',
                display: { xs: 'none', sm: 'inline-block' },
                fontSize: { xs: '0.7rem', md: '0.8rem' },
              }}
            >
              {branding.brandShort}
            </Typography>
          </Box>
          <Box sx={{ flex: 1, mx: { xs: 2, md: 4 } }} />
          <Tabs
            value={current === -1 ? 0 : current}
            onChange={(_, i) => navigate(navTabs[i].path)}
            textColor="inherit"
            variant="scrollable"
            scrollButtons="auto"
            slotProps={{ 
              indicator: { sx: { backgroundColor: (t) => t.palette.header.tabIndicator } }
            }}
            sx={{ 
              maxWidth: { xs: '70vw', md: 'unset' }, 
              display: { xs: 'none', md: 'flex' },
              '& .MuiTab-root': {
                fontSize: '1.1rem',
                fontWeight: 700,
                fontFamily: `'Inter', 'Roboto', 'Helvetica', 'Arial', sans-serif`,
                color: (t) => t.palette.header.tabText,
                textTransform: 'none',
                minHeight: 48,
                px: 3,
                '&.Mui-selected': {
                  color: (t) => t.palette.header.tabText,
                  fontWeight: 800,
                },
                '&:hover': {
                  color: (t) => t.palette.header.tabText,
                  opacity: 0.8,
                }
              }
            }}
          >
            {navTabs.map(t => (
              <Tab key={t.path} label={t.label} />
            ))}
          </Tabs>
          <Box sx={{ display: { xs: 'flex', md: 'none' }, mx: { xs: 2, md: 4 } }}>
            <IconButton color="inherit" onClick={() => setOpen(true)} aria-label="open navigation">
              <MenuIcon />
            </IconButton>
          </Box>
          <Box sx={{ flex: 1, display: { xs: 'none', md: 'block' } }} />
          <IconButton
            onClick={handleAvatarClick}
            sx={{ ml: { xs: 2, md: 4 }, p: 0 }}
            aria-label="user menu"
          >
            <Avatar sx={{ width: { xs: 36, md: 48 }, height: { xs: 36, md: 48 } }}>
              <PersonIcon fontSize="small" />
            </Avatar>
          </IconButton>
        </Toolbar>
      </Container>
      <Drawer anchor="left" open={open} onClose={() => setOpen(false)} sx={{ display: { xs: 'block', md: 'none' } }}>
        <Box sx={{ width: 260 }} role="presentation" onClick={() => setOpen(false)} onKeyDown={() => setOpen(false)}>
          <Box sx={{ p: 2, display: 'flex', alignItems: 'center', gap: 1.5 }}>

          </Box>
          <Divider />
          <List>
            {navTabs.map(t => (
              <ListItemButton 
                key={t.path} 
                selected={location.pathname.startsWith(t.path)} 
                onClick={() => navigate(t.path)}
                sx={{
                  '& .MuiListItemText-primary': {
                    fontSize: '1.1rem',
                    fontWeight: 700,
                    fontFamily: `'Inter', 'Roboto', 'Helvetica', 'Arial', sans-serif`,
                    textTransform: 'none',
                  },
                  '&.Mui-selected .MuiListItemText-primary': {
                    fontWeight: 800,
                  }
                }}
              >
                <ListItemText primary={t.label} />
              </ListItemButton>
            ))}
          </List>
        </Box>
      </Drawer>
      
      {/* User Menu Dropdown */}
      <Menu
        anchorEl={anchorEl}
        open={Boolean(anchorEl)}
        onClose={handleMenuClose}
        anchorOrigin={{
          vertical: 'bottom',
          horizontal: 'right',
        }}
        transformOrigin={{
          vertical: 'top',
          horizontal: 'right',
        }}
        slotProps={{
          paper: {
            sx: {
              mt: 1,
              minWidth: 200,
              '& .MuiMenuItem-root': {
                px: 2,
                py: 1.5,
              },
            },
          },
        }}
      >
        {isAgentUser && (
          <MenuItem onClick={handleAgentProfile}>
            <ListItemIcon>
              <BadgeIcon fontSize="small" />
            </ListItemIcon>
            Agent Profile
          </MenuItem>
        )}
        <MenuItem onClick={handleProfileSettings}>
          <ListItemIcon>
            <SettingsIcon fontSize="small" />
          </ListItemIcon>
          Profile Settings
        </MenuItem>
        <Divider />
        <MenuItem onClick={handleLogout}>
          <ListItemIcon>
            <LogoutIcon fontSize="small" />
          </ListItemIcon>
          Logout
        </MenuItem>
      </Menu>
    </AppBar>
  );
}

export default AppHeader;


