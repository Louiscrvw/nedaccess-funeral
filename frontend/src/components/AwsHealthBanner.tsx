import { useState } from 'react';
import {
  Alert,
  AlertTitle,
  Collapse,
  IconButton,
  Box,
  Typography,
  List,
  ListItem,
  ListItemText,
  Chip,
} from '@mui/material';
import {
  ExpandMore,
  ExpandLess,
  Warning,
  CheckCircle,
  Error as ErrorIcon,
} from '@mui/icons-material';
import { useAwsHealth } from '../hooks/useAwsHealth';
import { formatServiceName } from '../lib/awsHealth';
import { useAuthStore } from '../app/auth';

export function AwsHealthBanner() {
  const { user } = useAuthStore();
  const [expanded, setExpanded] = useState(false);
  
  // Disable AWS health checks for agent and admin users
  // Agent KYC is manual and doesn't use AWS services
  const roles = user?.roles || [];
  const isAgentOrAdmin = roles.includes('agent') || roles.includes('ops') || roles.includes('admin');
  
  const { health, isHealthy, degradedServices, isLoading } = useAwsHealth({
    enabled: !isAgentOrAdmin
  });

  // Don't show banner if healthy or still loading initial check
  if (isHealthy || !health || isLoading) {
    return null;
  }

  const severity = health.status === 'error' ? 'error' : 'warning';

  return (
    <Alert
      severity={severity}
      icon={<Warning />}
      sx={{
        borderRadius: 0,
        '& .MuiAlert-message': {
          width: '100%',
        },
      }}
      action={
        <IconButton
          size="small"
          onClick={() => setExpanded(!expanded)}
          sx={{ color: 'inherit' }}
        >
          {expanded ? <ExpandLess /> : <ExpandMore />}
        </IconButton>
      }
    >
      <AlertTitle sx={{ fontWeight: 600, mb: 0.5 }}>
        {severity === 'error' 
          ? 'AWS Services Unavailable' 
          : 'Some Services Temporarily Degraded'}
      </AlertTitle>
      
      <Typography variant="body2" sx={{ mb: expanded ? 1 : 0 }}>
        {degradedServices.length === 1 
          ? `${formatServiceName(degradedServices[0])} is currently unavailable.`
          : `${degradedServices.length} services are experiencing issues.`}
        {' '}Document processing or identity verification may be delayed.
      </Typography>

      <Collapse in={expanded}>
        <Box sx={{ mt: 2 }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1 }}>
            Service Status:
          </Typography>
          <List dense disablePadding>
            {Object.entries(health.services).map(([serviceName, serviceStatus]) => (
              <ListItem key={serviceName} disableGutters>
                <ListItemText
                  primary={formatServiceName(serviceName)}
                  primaryTypographyProps={{
                    variant: 'body2',
                    sx: { display: 'flex', alignItems: 'center', gap: 1 },
                  }}
                />
                <Chip
                  size="small"
                  icon={
                    serviceStatus.status === 'ok' || serviceStatus.status === 'healthy' 
                      ? <CheckCircle fontSize="small" /> 
                      : <ErrorIcon fontSize="small" />
                  }
                  label={serviceStatus.status === 'ok' || serviceStatus.status === 'healthy' ? 'OK' : serviceStatus.status}
                  color={
                    serviceStatus.status === 'ok' || serviceStatus.status === 'healthy' 
                      ? 'success' 
                      : 'error'
                  }
                  sx={{ minWidth: 80 }}
                />
              </ListItem>
            ))}
          </List>
          
          {health.timestamp && (
            <Typography variant="caption" sx={{ display: 'block', mt: 1, opacity: 0.8 }}>
              Last checked: {new Date(health.timestamp).toLocaleTimeString()}
            </Typography>
          )}
        </Box>
      </Collapse>
    </Alert>
  );
}

