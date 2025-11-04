import { useQuery } from '@tanstack/react-query';
import { AdminApi } from '../../lib/api';
import { Box, Typography, Skeleton, Card, CardContent, Chip, IconButton, Tooltip, Stack } from '@mui/material';
import VisibilityIcon from '@mui/icons-material/Visibility';
import AdminLayout from '../../components/AdminLayout';
import { useNavigate } from 'react-router-dom';
import { formatDateTimeDMY } from '../../lib/date';
import { ExportCSVButton } from '../../components/admin/ExportCSVButton';

export function SubmittedApplicationsPage() {
  const navigate = useNavigate();
  const { data, isLoading, error } = useQuery({ queryKey: ['adminSubmitted'], queryFn: () => AdminApi.listSubmittedApplications().then(r => r.data) });
  const items = data?.items ?? [];
  return (
    <AdminLayout>
      <Box>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
          <Typography variant="h5" sx={{ fontWeight: 600 }}>Submitted Applications</Typography>
          <ExportCSVButton variant="outlined" size="medium" />
        </Stack>
        {isLoading ? (
          <Box sx={{ p: 2 }}>
            <Skeleton variant="text" width="40%" />
            <Skeleton variant="rectangular" height={160} sx={{ mt: 1 }} />
          </Box>
        ) : error ? (
          <Box sx={{ p: 2 }}>
            <Typography color="error">Failed to load submitted applications.</Typography>
          </Box>
        ) : (
          <Box sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: '1fr 1fr 1fr' },
            gap: 2,
          }}>
            {items.map((it: any) => (
              <Card key={it.id} sx={{ height: '100%' }}>
                <CardContent>
                  <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                    <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                      {it.product_name ?? `Application #${it.id}`}
                    </Typography>
                    <Chip size="small" label={it.status || 'SUBMITTED'} color="success" />
                  </Stack>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                    Submitted {formatDateTimeDMY(it.updated_at || it.created_at)}
                  </Typography>
                  <Stack direction="row" spacing={1}>
                    <Tooltip title="Review Application">
                      <IconButton color="primary" onClick={() => navigate(`/admin/applications/${it.id}/review`)}>
                        <VisibilityIcon />
                      </IconButton>
                    </Tooltip>
                  </Stack>
                </CardContent>
              </Card>
            ))}
          </Box>
        )}
      </Box>
    </AdminLayout>
  );
}

export default SubmittedApplicationsPage;


