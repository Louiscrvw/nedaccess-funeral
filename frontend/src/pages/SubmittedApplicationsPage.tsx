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
  IconButton,
  CircularProgress,
  Tabs,
  Tab,
} from '@mui/material';
import type { Theme } from '@mui/material/styles';
import VisibilityIcon from '@mui/icons-material/Visibility';
import DescriptionIcon from '@mui/icons-material/Description';
import RefreshIcon from '@mui/icons-material/Refresh';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useState, useEffect } from 'react';
import { formatDateTimeDMY } from '../lib/date';
import { getDemoStatus } from '../lib/demoState';
import { getStatusColor, getStatusLabel } from '../lib/statusHelpers';

/** Maps the MUI color name from `getStatusColor` to the Access pill token pair (PRD 05 §4.3) — visual mapping only, status logic is untouched. */
const STATUS_PILL_TOKENS = {
  success: ['successPillBg', 'successPillText'],
  primary: ['successPillBg', 'successPillText'],
  warning: ['warningPillBg', 'warningPillText'],
  info: ['infoPillBg', 'infoPillText'],
  error: ['errorPillBg', 'errorPillText'],
  secondary: ['neutralPillBg', 'neutralPillText'],
  default: ['neutralPillBg', 'neutralPillText'],
} as const satisfies Record<ReturnType<typeof getStatusColor>, readonly [keyof Theme['palette']['surfaces'], keyof Theme['palette']['surfaces']]>;

function getStatusPillSx(theme: Theme, status: string | null | undefined) {
  const [bgToken, textToken] = STATUS_PILL_TOKENS[getStatusColor(status)];
  return { bgcolor: theme.palette.surfaces[bgToken], color: theme.palette.surfaces[textToken] };
}

/** Shared card-shell look (rounded corners + soft shadow) used by the empty state, loading skeletons, and item cards. */
const cardShellSx = { borderRadius: '18px', boxShadow: (t: Theme) => t.palette.surfaces.cardShadowSoft };

/** Shared min-height for large CTA buttons on this page (44px touch target + breathing room). */
const ctaButtonMinHeight = 46;

/** Centered icon tile + heading + copy + optional CTA, matching the mockup's empty-state pattern (PRD 05 §4.4). */
function EmptyState({
  title,
  copy,
  actionLabel,
  onAction,
}: {
  title: string;
  copy: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <Card elevation={0} sx={cardShellSx}>
      <Box sx={{ textAlign: 'center', py: { xs: 5, sm: 6 }, px: 3 }}>
        <Box
          sx={{
            width: 52,
            height: 52,
            borderRadius: '14px',
            bgcolor: (t) => t.palette.surfaces.tintBg,
            border: '1px solid',
            borderColor: (t) => t.palette.surfaces.cardBorder,
            mx: 'auto',
            mb: 1.75,
            display: 'grid',
            placeItems: 'center',
            color: 'text.secondary',
          }}
        >
          <DescriptionIcon />
        </Box>
        <Typography sx={{ fontWeight: 800, fontSize: 16, mb: 0.75 }}>{title}</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ maxWidth: '34ch', mx: 'auto', mb: actionLabel ? 2.25 : 0, lineHeight: 1.55 }}>
          {copy}
        </Typography>
        {actionLabel && (
          <Button variant="contained" onClick={onAction} sx={{ minHeight: ctaButtonMinHeight, px: 2.5 }}>
            {actionLabel}
          </Button>
        )}
      </Box>
    </Card>
  );
}

export default function SubmittedApplicationsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [page, setPage] = useState<number>(Number(searchParams.get('page') || 1));
  const [viewTab, setViewTab] = useState<'active' | 'cancelled'>('active');
  const size = 25;

  useEffect(() => {
    setSearchParams((prev) => {
      const p = new URLSearchParams(prev);
      p.set('page', String(page));
      return p;
    });
  }, [page]);

  const handleTabChange = (_: React.SyntheticEvent, newValue: 'active' | 'cancelled') => {
    setViewTab(newValue);
    setPage(1);
  };

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['submitted', page, viewTab],
    queryFn: async () => {
      const statusParam = viewTab === 'cancelled' ? 'CANCELLED' : '';
      const { data } = await ApplicationsApi.list(statusParam, page, size);
      return data as any as { items: any[]; page: number; size: number; total: number; hasNext: boolean };
    },
  });

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / size));

  return (
    <Box sx={{
      px: { xs: 2, sm: 3 },
      maxWidth: { xs: '100%', lg: 'md' },
      width: '100%',
      mx: 'auto',
      py: { xs: 2.5, sm: 3.5 },
      overflow: 'hidden'
    }}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        alignItems={{ xs: 'flex-start', sm: 'center' }}
        justifyContent="space-between"
        spacing={{ xs: 1.5, sm: 0 }}
        sx={{ mb: 3 }}
      >
        <Box>
          <Typography sx={{ fontSize: { xs: 24, sm: 28 }, fontWeight: 800, letterSpacing: '-0.02em', mb: 0.5 }}>
            My Applications
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Track anything you&apos;ve applied for and what it still needs from you.
          </Typography>
        </Box>
        <Stack direction="row" alignItems="center" spacing={1}>
          <Chip
            label={`Total: ${total}`}
            size="small"
            sx={{
              bgcolor: (t) => t.palette.surfaces.tintBg,
              color: 'primary.main',
              fontWeight: 700,
              fontSize: 12.5,
            }}
          />
          <Tooltip title="Refresh list">
            <IconButton onClick={() => refetch()} disabled={isFetching} size="small">
              {isFetching ? <CircularProgress size={18} /> : <RefreshIcon fontSize="small" />}
            </IconButton>
          </Tooltip>
        </Stack>
      </Stack>

      <Box sx={{ mb: 3, borderBottom: '1px solid', borderColor: (t) => t.palette.surfaces.cardBorder }}>
        <Tabs
          value={viewTab}
          onChange={handleTabChange}
          textColor="primary"
          indicatorColor="primary"
          slotProps={{ indicator: { sx: { height: 3, borderRadius: '3px 3px 0 0' } } }}
        >
          <Tab value="active" label="Active" sx={{ fontWeight: 700, textTransform: 'none', minHeight: 48 }} />
          <Tab value="cancelled" label="Cancelled" sx={{ fontWeight: 700, textTransform: 'none', minHeight: 48 }} />
        </Tabs>
      </Box>

      {(!isLoading && items.length === 0) ? (
        <EmptyState
          title={viewTab === 'cancelled' ? 'No cancelled applications' : 'No applications yet'}
          copy={
            viewTab === 'cancelled'
              ? 'Cancelled applications will appear here.'
              : "Once you apply for a product it'll show up here with its status."
          }
          actionLabel="Browse products"
          onAction={() => navigate('/products')}
        />
      ) : (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: 'repeat(3, 1fr)' }, gap: 2 }}>
          {isLoading
            ? Array.from({ length: 6 }).map((_, i) => (
                <Card key={`s-${i}`} elevation={0} sx={cardShellSx}>
                  <CardContent sx={{ p: { xs: 2.5, sm: 3 } }}>
                    <Stack direction="row" spacing={1.75} alignItems="center">
                      <Skeleton variant="rounded" width={44} height={44} sx={{ borderRadius: '11px' }} />
                      <Box sx={{ flex: 1 }}>
                        <Skeleton variant="text" width="70%" />
                        <Skeleton variant="text" width="50%" />
                      </Box>
                    </Stack>
                    <Skeleton variant="rectangular" height={40} sx={{ mt: 2, borderRadius: 1 }} />
                  </CardContent>
                  <CardActions sx={{ px: { xs: 2.5, sm: 3 }, pb: { xs: 2.5, sm: 3 }, pt: 0 }}>
                    <Skeleton variant="rectangular" height={ctaButtonMinHeight} width="100%" sx={{ borderRadius: '14px' }} />
                  </CardActions>
                </Card>
              ))
            : items.map((it: any) => {
                const title = it.product_name ?? it.product_key ?? `Application #${it.id}`;
                const sub = it.product_short_description ?? '';
                const submittedAt = formatDateTimeDMY(it.updated_at || it.created_at);
                const demoStatus = getDemoStatus(it.id) || it.status;
                const badgeLabel = getStatusLabel(demoStatus);
                const initials = (title || '')
                  .split(' ')
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((s: string) => s[0]?.toUpperCase())
                  .join('');
                return (
                  <Card
                    key={it.id}
                    elevation={0}
                    sx={{
                      ...cardShellSx,
                      height: '100%',
                      display: 'flex',
                      flexDirection: 'column',
                      transition: 'transform 0.2s ease-in-out, box-shadow 0.2s ease-in-out',
                      '&:hover': {
                        transform: 'translateY(-3px)',
                        boxShadow: (t) => t.palette.surfaces.cardShadowMedium,
                      },
                    }}
                  >
                    <CardContent sx={{ flex: 1, p: { xs: 2.5, sm: 3 } }}>
                      <Stack direction="row" spacing={1.75} alignItems="flex-start">
                        <Avatar
                          variant="rounded"
                          sx={{
                            width: 44,
                            height: 44,
                            borderRadius: '11px',
                            bgcolor: 'primary.main',
                            color: 'primary.contrastText',
                            fontWeight: 800,
                            fontSize: 15,
                            flexShrink: 0,
                          }}
                        >
                          {initials || 'AP'}
                        </Avatar>
                        <Box sx={{ minWidth: 0, flex: 1 }}>
                          <Typography sx={{ fontWeight: 800, fontSize: 15.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {title}
                          </Typography>
                          {!!sub && (
                            <Typography sx={{ fontSize: 13, color: 'text.secondary', overflow: 'hidden', textOverflow: 'ellipsis', mt: 0.25 }}>
                              {sub}
                            </Typography>
                          )}
                        </Box>
                      </Stack>

                      <Box sx={{ mt: 2, display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
                        <Box sx={{ minWidth: 0 }}>
                          <Typography sx={{ fontSize: 12.5, color: 'text.secondary' }}>
                            Submitted {submittedAt}
                          </Typography>
                          {!!it.product_key && (
                            <Typography sx={{ fontSize: 12.5, color: 'text.secondary', mt: 0.25 }}>
                              Product: {it.product_key}
                            </Typography>
                          )}
                        </Box>
                        <Chip
                          size="small"
                          label={badgeLabel}
                          sx={(t) => ({
                            ...getStatusPillSx(t, demoStatus),
                            fontWeight: 700,
                            fontSize: 12,
                            borderRadius: '999px',
                          })}
                        />
                      </Box>
                    </CardContent>
                    <CardActions sx={{ mt: 'auto', px: { xs: 2.5, sm: 3 }, pb: { xs: 2.5, sm: 3 }, pt: 0 }}>
                      <Tooltip title="Open application details">
                        <Button
                          variant="contained"
                          fullWidth
                          onClick={() => navigate(`/applications/${it.id}/${it.status.toLowerCase()}`)}
                          startIcon={<VisibilityIcon />}
                          sx={{ minHeight: ctaButtonMinHeight }}
                        >
                          Open
                        </Button>
                      </Tooltip>
                    </CardActions>
                  </Card>
                );
              })}
        </Box>
      )}

      <Stack direction="row" justifyContent="center" sx={{ mt: 3 }}>
        <Pagination page={page} onChange={(_, p) => setPage(p)} count={totalPages} />
      </Stack>
    </Box>
  );
}
