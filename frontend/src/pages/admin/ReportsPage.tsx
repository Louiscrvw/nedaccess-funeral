import { useQuery } from '@tanstack/react-query';
import { AdminApi } from '../../lib/api';
import AdminLayout from '../../components/AdminLayout';
import { Box, Typography, Skeleton, Card, CardContent, Chip, Table, TableHead, TableRow, TableCell, TableBody, TableContainer, Stack } from '@mui/material';
import AssessmentIcon from '@mui/icons-material/Assessment';
import FactCheckIcon from '@mui/icons-material/FactCheck';
import PeopleIcon from '@mui/icons-material/People';
import TimelineIcon from '@mui/icons-material/Timeline';
import HistoryIcon from '@mui/icons-material/History';
import { formatDateDMY } from '../../lib/date';

export function ReportsPage() {
  const summary = useQuery({ queryKey: ['adminSummary'], queryFn: () => AdminApi.getSummaryReport().then(r => r.data) });
  const byDay = useQuery({ queryKey: ['adminAppsByDay'], queryFn: () => AdminApi.getApplicationsByDay().then(r => r.data) });
  const recentAudit = useQuery({ queryKey: ['adminAuditRecent'], queryFn: () => AdminApi.listAuditRecent({ limit: 10 }).then(r => r.data) });
  return (
    <AdminLayout>
      <Box>
        <Typography variant="h5" sx={{ fontWeight: 700, mb: 3, letterSpacing: 0.2 }}>Reports</Typography>

        {/* KPI Row */}
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'repeat(3, 1fr)' }, gap: 3, mb: 3 }}>
          <Card sx={{ p: 1, borderRadius: 2, boxShadow: 2 }}>
            <CardContent>
              <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1.5 }}>
                <AssessmentIcon color="primary" />
                <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>Applications by Status</Typography>
              </Stack>
              {summary.isLoading ? (
                <Skeleton variant="rectangular" height={72} />
              ) : (
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                  {Object.entries(summary.data?.applicationsByStatus || {}).map(([k, v]: any) => (
                    <Chip key={k} label={`${k}: ${v}`} />
                  ))}
                </Box>
              )}
            </CardContent>
          </Card>

          <Card sx={{ p: 1, borderRadius: 2, boxShadow: 2 }}>
            <CardContent>
              <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1.5 }}>
                <FactCheckIcon color="success" />
                <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>KYC by Status</Typography>
              </Stack>
              {summary.isLoading ? (
                <Skeleton variant="rectangular" height={72} />
              ) : (
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                  {Object.entries(summary.data?.kycByStatus || {}).map(([k, v]: any) => (
                    <Chip key={k} label={`${k}: ${v}`} color="success" variant="outlined" />
                  ))}
                </Box>
              )}
            </CardContent>
          </Card>

          <Card sx={{ p: 1, borderRadius: 2, boxShadow: 2 }}>
            <CardContent>
              <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1.5 }}>
                <PeopleIcon color="info" />
                <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>Users</Typography>
              </Stack>
              {summary.isLoading ? (
                <Skeleton variant="rectangular" height={72} />
              ) : (
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                  {Object.entries(summary.data?.users || {}).map(([k, v]: any) => (
                    <Chip key={k} label={`${k}: ${v}`} color="info" />
                  ))}
                </Box>
              )}
            </CardContent>
          </Card>
        </Box>

        {/* Trend + Audit Row */}
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', xl: '2fr 1fr' }, gap: 3 }}>
          <Card sx={{ p: 1, borderRadius: 2, boxShadow: 2 }}>
            <CardContent>
              <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1.5 }}>
                <TimelineIcon color="primary" />
                <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>Applications by Day</Typography>
              </Stack>
              {byDay.isLoading ? (
                <Skeleton variant="rectangular" height={200} />
              ) : (
                <>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                    Range: {byDay.data?.from ? formatDateDMY(byDay.data.from) : '-'} to {byDay.data?.to ? formatDateDMY(byDay.data.to) : '-'}
                  </Typography>
                  <TableContainer sx={{ borderRadius: 1, border: '1px solid', borderColor: 'divider' }}>
                    <Table size="small" stickyHeader>
                      <TableHead>
                        <TableRow sx={{ '& th': { bgcolor: 'action.hover', fontWeight: 700 } }}>
                          <TableCell>Date</TableCell>
                          <TableCell align="right">DRAFT</TableCell>
                          <TableCell align="right">SUBMITTED</TableCell>
                          <TableCell align="right">APPROVED</TableCell>
                          <TableCell align="right">CREDIT DECLINED</TableCell>
                          <TableCell align="right">COMPLETED</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {(
                          Array.isArray((byDay.data as any)?.items) ? (byDay.data as any).items : []
                        ).map((row: any) => (
                          <TableRow key={row.day} sx={{ '&:nth-of-type(odd)': { bgcolor: 'action.hover' } }}>
                            <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDateDMY(row.day)}</TableCell>
                            <TableCell align="right">{row.DRAFT ?? 0}</TableCell>
                            <TableCell align="right">{row.SUBMITTED ?? 0}</TableCell>
                            <TableCell align="right">{row.APPROVED ?? 0}</TableCell>
                            <TableCell align="right">{row.CREDIT_DECLINED ?? 0}</TableCell>
                            <TableCell align="right">{row.COMPLETED ?? 0}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                </>
              )}
            </CardContent>
          </Card>

          <Card sx={{ p: 1, borderRadius: 2, boxShadow: 2 }}>
            <CardContent>
              <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1.5 }}>
                <HistoryIcon color="secondary" />
                <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>Recent Audit Events</Typography>
              </Stack>
              {recentAudit.isLoading ? (
                <Skeleton variant="rectangular" height={200} />
              ) : (
                <Box sx={{ maxHeight: 280, overflow: 'auto', pr: 1 }}>
                  {(
                    Array.isArray((recentAudit.data as any)?.items)
                      ? (recentAudit.data as any).items
                      : Array.isArray(recentAudit.data)
                        ? (recentAudit.data as any)
                        : []
                  ).map((e: any, idx: number) => (
                    <Box key={`${e.id}-${idx}`} sx={{ py: 1.25, borderBottom: '1px solid', borderColor: 'divider' }}>
                      <Typography variant="caption" color="text.secondary">{e.created_at}</Typography>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>{e.action}</Typography>
                      <Typography variant="caption">{e.resource_type}#{e.resource_id}</Typography>
                    </Box>
                  ))}
                </Box>
              )}
            </CardContent>
          </Card>
        </Box>
      </Box>
    </AdminLayout>
  );
}

export default ReportsPage;


