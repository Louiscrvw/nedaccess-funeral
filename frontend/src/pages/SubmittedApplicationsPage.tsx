import { useQuery } from '@tanstack/react-query';
import { ApplicationsApi } from '../lib/api';
import {
  Box,
  Typography,
  Card,
  CardContent,
  CardActions,
  Button,
  Chip,
  Avatar,
  Tooltip,
  Pagination,
  Stack,
  Skeleton,
  Tabs,
  Tab,
  IconButton,
  CircularProgress,
} from '@mui/material';
import VisibilityIcon from '@mui/icons-material/Visibility';
import DescriptionIcon from '@mui/icons-material/Description';
import RefreshIcon from '@mui/icons-material/Refresh';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useState, useEffect } from 'react';
import { formatDateTimeDMY } from '../lib/date';
import { getDemoStatus } from '../lib/demoState';
import { getStatusColor, getStatusLabel } from '../lib/statusHelpers';

export default function SubmittedApplicationsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [page, setPage] = useState<number>(Number(searchParams.get('page') || 1));
  const [statusFilter, setStatusFilter] = useState<string>(searchParams.get('status') || 'SUBMITTED');
  const size = 25;

  useEffect(() => {
    setSearchParams((prev) => {
      const p = new URLSearchParams(prev);
      p.set('page', String(page));
      p.set('status', statusFilter);
      return p;
    });
  }, [page, statusFilter]);

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['submitted', statusFilter, page],
    queryFn: async () => {
      const { data } = await ApplicationsApi.list(statusFilter, page, size);
      return data as any as { items: any[]; page: number; size: number; total: number; hasNext: boolean };
    },
  });

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / size));

  return (
    <Box sx={{ 
      px: { xs: 2, sm: 3 }, 
      maxWidth: { xs: '100%', lg: 'lg' }, 
      width: '100%',
      mx: 'auto', 
      py: 2,
      overflow: 'hidden'
    }}>
      <Stack 
        direction={{ xs: 'column', sm: 'row' }} 
        alignItems={{ xs: 'flex-start', sm: 'center' }} 
        justifyContent="space-between" 
        spacing={{ xs: 1, sm: 0 }}
        sx={{ mb: 2 }}
      >
        <Typography variant="h5" sx={{ fontWeight: 800 }}>My Applications</Typography>
        <Stack direction="row" alignItems="center" spacing={1}>
          <Chip label={`Total: ${total}`} color="info" variant="outlined" />
          <Tooltip title="Refresh list">
            <IconButton onClick={() => refetch()} disabled={isFetching} size="small">
              {isFetching ? <CircularProgress size={18} /> : <RefreshIcon />}
            </IconButton>
          </Tooltip>
        </Stack>
      </Stack>

      <Tabs 
        value={statusFilter} 
        onChange={(e, val) => {
          setStatusFilter(val);
          setPage(1);
        }}
        sx={{ 
          mb: 2, 
          borderBottom: 1, 
          borderColor: 'divider',
          width: '100%',
          '& .MuiTabs-flexContainer': {
            width: '100%'
          },
          '& .MuiTabs-scroller': {
            overflow: 'auto !important'
          }
        }}
        variant="scrollable"
        scrollButtons="auto"
        allowScrollButtonsMobile
      >
        <Tab label="Submitted" value="SUBMITTED" />
        <Tab label="Corrections Required" value="PENDING_CORRECTION" />
        <Tab label="Under Review" value="UNDER_REVIEW" />
        <Tab label="Approved / Offered" value="OFFERED" />
        <Tab label="Accepted" value="ACCEPTED" />
        <Tab label="Processing" value="PROCESSING" />
        <Tab label="Fulfillment" value="FULFILLMENT" />
        <Tab label="Disbursed" value="DISBURSEMENT" />
        <Tab label="All" value="" />
      </Tabs>

      {(!isLoading && items.length === 0) ? (
        <Card sx={{ p: { xs: 2, sm: 3 } }}>
          <Stack direction="row" alignItems="center" spacing={2}>
            <Avatar>
              <DescriptionIcon />
            </Avatar>
            <Box>
              <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>No submitted applications yet</Typography>
              <Typography color="text.secondary">When you submit an application, it will appear here.</Typography>
            </Box>
          </Stack>
        </Card>
      ) : null}

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: 'repeat(3, 1fr)' }, gap: 2 }}>
        {isLoading
          ? Array.from({ length: 6 }).map((_, i) => (
              <Card key={`s-${i}`}>
                <CardContent>
                  <Stack direction="row" spacing={2} alignItems="center">
                    <Skeleton variant="circular" width={40} height={40} />
                    <Box sx={{ flex: 1 }}>
                      <Skeleton variant="text" width="70%" />
                      <Skeleton variant="text" width="50%" />
                    </Box>
                  </Stack>
                  <Skeleton variant="rectangular" height={56} sx={{ mt: 2, borderRadius: 1 }} />
                </CardContent>
                <CardActions sx={{ px: 2, pb: 2 }}>
                  <Skeleton variant="rectangular" height={36} width={120} sx={{ borderRadius: 1 }} />
                </CardActions>
              </Card>
            ))
          : items.map((it: any) => {
              const title = it.product_name ?? it.product_key ?? `Application #${it.id}`;
              const sub = it.product_short_description ?? '';
              const submittedAt = formatDateTimeDMY(it.updated_at || it.created_at);
              const demoStatus = getDemoStatus(it.id) || it.status;
              const badgeColor = getStatusColor(demoStatus);
              const badgeLabel = getStatusLabel(demoStatus);
              const initials = (title || '')
                .split(' ')
                .filter(Boolean)
                .slice(0, 2)
                .map((s: string) => s[0]?.toUpperCase())
                .join('');
              return (
                <Card key={it.id} sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
                  <CardContent>
                    <Stack direction="row" spacing={2} alignItems="center" sx={{ mb: 1 }}>
                      <Avatar sx={{ bgcolor: 'primary.main', color: 'primary.contrastText' }}>{initials || 'AP'}</Avatar>
                      <Box sx={{ minWidth: 0, flex: 1 }}>
                        <Typography variant="subtitle1" sx={{ fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {title}
                        </Typography>
                        <Typography variant="body2" color="text.secondary" sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {sub}
                        </Typography>
                      </Box>
                      <Chip size="small" label={badgeLabel} color={badgeColor as any} variant="outlined" />
                    </Stack>

                    <Stack spacing={0.5}>
                      <Typography variant="caption" color="text.secondary">Submitted</Typography>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>{submittedAt}</Typography>
                      {it.product_key ? (
                        <Typography variant="caption" color="text.secondary">Product Key</Typography>
                      ) : null}
                      {it.product_key ? (
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>{it.product_key}</Typography>
                      ) : null}
                    </Stack>
                  </CardContent>
                  <CardActions sx={{ mt: 'auto', px: 2, pb: 2 }}>
                    <Tooltip title="Open application details">
                      <Button variant="contained" onClick={() => navigate(`/applications/${it.id}/${it.status.toLowerCase()}`)} startIcon={<VisibilityIcon />}>Open</Button>
                    </Tooltip>
                  </CardActions>
                </Card>
              );
            })}
      </Box>

      <Stack direction="row" justifyContent="center" sx={{ mt: 2 }}>
        <Pagination page={page} onChange={(_, p) => setPage(p)} count={totalPages} />
      </Stack>
    </Box>
  );
}


