import { Container, Grid, Card, CardContent, Typography, Button, Stack } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../app/auth';
import { useQuery } from '@tanstack/react-query';
import { AgentApi, AdminApi } from '../lib/api';

export function OpsDashboard() {
  const user = useAuthStore(s => s.user);
  const navigate = useNavigate();

  // Load stats
  const { data: clients } = useQuery({
    queryKey: ['agentClients'],
    queryFn: () => AgentApi.listClients()
  });

  const { data: applications } = useQuery({
    queryKey: ['submittedApplications'],
    queryFn: () => AdminApi.listSubmittedApplications()
  });

  return (
    <Container maxWidth="xl" sx={{ py: 4 }}>
      <Typography variant="h4" gutterBottom>
        Operations Dashboard
      </Typography>
      <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
        Welcome back, {user?.email}
      </Typography>

      {/* Stats Cards */}
      <Grid container spacing={3} sx={{ mb: 4 }}>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <Card>
            <CardContent>
              <Typography color="text.secondary" gutterBottom>
                Total Clients
              </Typography>
              <Typography variant="h3">
                {clients?.data?.clients?.length || 0}
              </Typography>
            </CardContent>
          </Card>
        </Grid>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <Card>
            <CardContent>
              <Typography color="text.secondary" gutterBottom>
                Applications
              </Typography>
              <Typography variant="h3">
                {applications?.data?.applications?.length || 0}
              </Typography>
            </CardContent>
          </Card>
        </Grid>
        {/* Add more stat cards as needed */}
      </Grid>

      {/* Quick Actions */}
      <Typography variant="h5" gutterBottom sx={{ mt: 4 }}>
        Quick Actions
      </Typography>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ flexWrap: 'wrap' }}>
        <Button
          variant="outlined"
          onClick={() => navigate('/agent')}
          sx={{ flex: { xs: '1 1 100%', sm: '1 1 calc(50% - 8px)', md: '1 1 calc(33.333% - 11px)' }, minHeight: 100 }}
        >
          Agent Portal
        </Button>
        <Button
          variant="outlined"
          onClick={() => navigate('/admin/applications/submitted')}
          sx={{ flex: { xs: '1 1 100%', sm: '1 1 calc(50% - 8px)', md: '1 1 calc(33.333% - 11px)' }, minHeight: 100 }}
        >
          View Applications
        </Button>
        <Button
          variant="outlined"
          onClick={() => navigate('/admin/users')}
          sx={{ flex: { xs: '1 1 100%', sm: '1 1 calc(50% - 8px)', md: '1 1 calc(33.333% - 11px)' }, minHeight: 100 }}
        >
          Manage Users
        </Button>
      </Stack>
    </Container>
  );
}

