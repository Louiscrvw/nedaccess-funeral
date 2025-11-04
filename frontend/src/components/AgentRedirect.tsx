import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore, isAgent } from '../app/auth';
import { Box, CircularProgress, Typography } from '@mui/material';

export function AgentRedirect() {
  const navigate = useNavigate();
  const { user, initialized } = useAuthStore();
  const isOpsUser = (user?.roles || []).includes('ops');
  const isAgentUser = isAgent(user);

  useEffect(() => {
    if (initialized && user) {
      if (isOpsUser) {
        // Redirect ops users to ops dashboard
        navigate('/ops', { replace: true });
      } else if (isAgentUser) {
        // Redirect agents to their dedicated portal
        navigate('/agent', { replace: true });
      }
    }
  }, [initialized, user, isOpsUser, isAgentUser, navigate]);

  // Only show loading if auth is initialized and user is an agent/ops
  if (!initialized || (user && (isAgentUser || isOpsUser))) {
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
