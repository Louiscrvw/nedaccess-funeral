import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore, isAgent } from '../app/auth';
import { Box, CircularProgress, Typography } from '@mui/material';

export function AgentRedirect() {
  const navigate = useNavigate();
  const { user, initialized } = useAuthStore();
  const isAgentUser = isAgent(user);

  useEffect(() => {
    if (initialized && user && isAgentUser) {
      // Redirect agents to their dedicated portal.
      // OPS users never reach this component because RequireUser already
      // redirects them to /admin/dashboard.
      navigate('/agent', { replace: true });
    }
  }, [initialized, user, isAgentUser, navigate]);

  if (!initialized || (user && isAgentUser)) {
    return (
      <Box sx={{ 
        display: 'flex', 
        flexDirection: 'column', 
        alignItems: 'center', 
        justifyContent: 'center', 
        minHeight: '100vh',
        gap: 2
      }}>
        <CircularProgress />
        <Typography variant="body1" color="text.secondary">
          Redirecting to your portal...
        </Typography>
      </Box>
    );
  }

  // If user is not an agent, don't show anything (let the dashboard render)
  return null;
}
