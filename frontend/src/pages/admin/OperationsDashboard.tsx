import { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Box, Card, CardContent, CardHeader, Chip, Grid, Paper,
  Skeleton, Stack, Tab, Tabs, Typography, Alert, Button,
  Accordion, AccordionSummary, AccordionDetails, Divider,
  ToggleButton, ToggleButtonGroup, useTheme, alpha
} from '@mui/material';
import { BarChart, LineChart, PieChart, SparkLineChart } from '@mui/x-charts';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import TrendingDownIcon from '@mui/icons-material/TrendingDown';
import AssessmentIcon from '@mui/icons-material/Assessment';
import TimelineIcon from '@mui/icons-material/Timeline';
import AccountBalanceWalletIcon from '@mui/icons-material/AccountBalanceWallet';
import GroupIcon from '@mui/icons-material/Group';
import dayjs, { Dayjs } from 'dayjs';
import { AdminApi, ProductsApi, type ProductSummary } from '../../lib/api';

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

const fmtInt = new Intl.NumberFormat('en-NA');
const fmtNAD = new Intl.NumberFormat('en-NA', { style: 'currency', currency: 'NAD', maximumFractionDigits: 0 });

function formatNAD(n: number) {
  if (n >= 1_000_000) return `N$${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `N$${(n / 1_000).toFixed(0)}k`;
  return fmtNAD.format(n);
}

const STATE_COLOURS: Record<string, string> = {
  APPLICATION: '#9e9e9e',
  SUBMITTED: '#1976d2',
  PENDING_CORRECTION: '#ff9800',
  UNDER_REVIEW: '#f57c00',
  PENDING_CREDIT_APPROVAL: '#e65100',
  APPROVED: '#00897b',
  OFFERED: '#00bcd4',
  ACCEPTED: '#3f51b5',
  FULFILLMENT: '#7b1fa2',
  COMPLETED: '#2e7d32',
  CREDIT_DECLINED: '#c62828',
  OFFER_REJECTED: '#ad1457',
  OFFER_EXPIRED: '#ad1457',
  REFERRED: '#6d4c41',
  CANCELLED: '#546e7a',
};

function stateColour(state: string) {
  return STATE_COLOURS[state] ?? '#757575';
}

function ptColour(avgHours: number) {
  if (avgHours < 24) return '#2e7d32';
  if (avgHours < 72) return '#f57c00';
  return '#c62828';
}

// ─────────────────────────────────────────────────────────────────────────────
// Sub-components
// ─────────────────────────────────────────────────────────────────────────────

function SectionSkeleton({ height = 200 }: { height?: number }) {
  return <Skeleton variant="rectangular" width="100%" height={height} sx={{ borderRadius: 1 }} />;
}

function SectionError({ onRetry }: { onRetry: () => void }) {
  return (
    <Alert severity="error" action={<Button size="small" onClick={onRetry}>Retry</Button>}>
      Failed to load data for this section.
    </Alert>
  );
}

function EmptyState({ message = 'No data for the selected period.' }: { message?: string }) {
  return (
    <Box sx={{ py: 6, textAlign: 'center' }}>
      <Typography color="text.secondary">{message}</Typography>
    </Box>
  );
}

interface KpiCardProps {
  label: string;
  value: string | number;
  sub?: string;
  trend?: 'up' | 'down' | 'neutral';
  loading?: boolean;
  sparkData?: number[];
  icon?: React.ReactNode;
}

function KpiCard({ label, value, sub, trend, loading, sparkData, icon }: KpiCardProps) {
  const theme = useTheme();
  const trendColour =
    trend === 'up' ? theme.palette.success.main
    : trend === 'down' ? theme.palette.error.main
    : theme.palette.text.secondary;

  if (loading) {
    return (
      <Card variant="outlined" sx={{ height: '100%' }}>
        <CardContent>
          <Skeleton width="60%" />
          <Skeleton width="40%" height={40} />
          <Skeleton width="80%" height={50} />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card variant="outlined" sx={{ height: '100%', position: 'relative', overflow: 'hidden' }}>
      <Box
        sx={{
          position: 'absolute', top: 0, left: 0, bottom: 0, width: 4,
          bgcolor: trend === 'up' ? 'success.main' : trend === 'down' ? 'error.main' : 'primary.main',
        }}
      />
      <CardContent sx={{ pl: 2.5 }}>
        <Stack direction="row" alignItems="center" spacing={1} mb={0.5}>
          {icon && <Box sx={{ color: 'primary.main', display: 'flex' }}>{icon}</Box>}
          <Typography variant="caption" color="text.secondary" fontWeight={600} textTransform="uppercase" letterSpacing={0.5}>
            {label}
          </Typography>
        </Stack>
        <Typography variant="h4" fontWeight={700} lineHeight={1.1} mb={0.5}>
          {value}
        </Typography>
        {sub && (
          <Stack direction="row" spacing={0.5} alignItems="center">
            {trend === 'up' && <TrendingUpIcon sx={{ fontSize: 16, color: trendColour }} />}
            {trend === 'down' && <TrendingDownIcon sx={{ fontSize: 16, color: trendColour }} />}
            <Typography variant="caption" sx={{ color: trendColour }}>{sub}</Typography>
          </Stack>
        )}
        {sparkData && sparkData.length > 2 && (
          <Box mt={1} sx={{ height: 40 }}>
            <SparkLineChart data={sparkData} height={40} curve="natural" color={theme.palette.primary.main} area />
          </Box>
        )}
      </CardContent>
    </Card>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Main Component
// ─────────────────────────────────────────────────────────────────────────────

export default function OpsDashboard() {
  const theme = useTheme();

  const [dateFrom, setDateFrom] = useState<Dayjs | null>(dayjs().subtract(30, 'day'));
  const [dateTo, setDateTo] = useState<Dayjs | null>(dayjs());
  const [productKey, setProductKey] = useState<string>('all');
  const [source, setSource] = useState<string>('all');
  const [trendPeriod, setTrendPeriod] = useState<'30' | '60' | '90'>('30');
  const [portfolioTab, setPortfolioTab] = useState(0);

  // Fetch all products dynamically for filter chips
  const { data: allProducts = [] } = useQuery<ProductSummary[]>({
    queryKey: ['products', 'all'],
    queryFn: () => ProductsApi.listAll(),
    staleTime: 5 * 60 * 1000,
  });

  // Determine if selected product is credit-type (drives KPI set)
  const selectedProduct = allProducts.find(p => p.key === productKey) ?? null;
  const isCreditProduct = selectedProduct?.category === 'credit';
  // When 'all' is selected show credit financial KPIs; when a specific non-credit product is selected hide them
  const showCreditKpis = productKey === 'all' || isCreditProduct;

  const filters = useMemo(() => ({
    from: dateFrom?.isValid() ? dateFrom.toISOString() : '',
    to: dateTo?.isValid() ? dateTo.toISOString() : '',
    productKey: productKey === 'all' ? '' : productKey,
    source: source === 'all' ? '' : source,
  }), [dateFrom, dateTo, productKey, source]);

  const trendFilters = useMemo(() => {
    const now = dayjs();
    return {
      from: now.subtract(Number(trendPeriod), 'day').toISOString(),
      to: now.toISOString(),
      productKey: productKey === 'all' ? '' : productKey,
      source: source === 'all' ? '' : source,
    };
  }, [trendPeriod, productKey, source]);

  const overviewQ = useQuery({
    queryKey: ['dashboard', 'overview', filters],
    queryFn: () => AdminApi.getDashboardOverview({
      from: filters.from || undefined,
      to: filters.to || undefined,
      productKey: filters.productKey || undefined,
      source: filters.source || undefined,
    }).then(r => r.data),
  });

  const trendQ = useQuery({
    queryKey: ['dashboard', 'trend', trendFilters],
    queryFn: () => AdminApi.getDashboardTrend({
      from: trendFilters.from, to: trendFilters.to,
      productKey: trendFilters.productKey || undefined,
      source: trendFilters.source || undefined,
    }).then(r => r.data),
  });

  const processingQ = useQuery({
    queryKey: ['dashboard', 'processing', filters],
    queryFn: () => AdminApi.getDashboardProcessingTimes({
      from: filters.from || undefined,
      to: filters.to || undefined,
      productKey: filters.productKey || undefined,
    }).then(r => r.data),
  });

  const portfolioQ = useQuery({
    queryKey: ['dashboard', 'portfolio', filters],
    queryFn: () => AdminApi.getDashboardPortfolio({
      from: filters.from || undefined,
      to: filters.to || undefined,
      productKey: filters.productKey || undefined,
      source: filters.source || undefined,
    }).then(r => r.data),
  });

  const agentsQ = useQuery({
    queryKey: ['dashboard', 'agents', filters],
    queryFn: () => AdminApi.getDashboardAgentPerf({
      from: filters.from || undefined,
      to: filters.to || undefined,
      productKey: filters.productKey || undefined,
    }).then(r => r.data),
  });

  const overview = overviewQ.data;
  const trend = trendQ.data?.items ?? [];
  const processing = processingQ.data;
  const portfolio = portfolioQ.data;
  const agentsData = agentsQ.data?.items ?? [];

  const trendSparkData = trend.map((d: any) => d.submitted);

  // Success rate: COMPLETED / (COMPLETED + credit declines). CANCELLED excluded per design.
  const completionDecided = overview ? (overview.totals.completed + overview.totals.rejected) : 0;
  const completionRate = completionDecided > 0 ? Math.round((overview!.totals.completed / completionDecided) * 100) : null;
  // Label adapts: credit products say "Approval Rate", others say "Completion Rate"
  const rateLabel = isCreditProduct ? 'Approval Rate' : 'Completion Rate';

  const approvalDonutData = overview ? [
    { label: 'Completed', value: overview.totals.completed, color: '#2e7d32' },
    { label: 'Declined', value: overview.totals.rejected, color: '#c62828' },
    { label: 'In Progress', value: overview.totals.in_pipeline ?? 0, color: '#1976d2' },
  ].filter(d => d.value > 0) : [];

  const statusBarData = overview?.byStatus ?? [];
  const statusLabels = statusBarData.map((s: any) => s.status);
  const statusCounts = statusBarData.map((s: any) => s.count);
  const statusColors = statusLabels.map(stateColour);

  const ptItems = processing?.times ?? [];
  const ptLabels = ptItems.map((t: any) => `${t.from_state} → ${t.to_state}`);
  const ptAvgHours = ptItems.map((t: any) => t.avg_hours);
  const ptColors = ptAvgHours.map(ptColour);

  const funnelItems = processing?.funnel ?? [];
  const funnelLabels = funnelItems.map((f: any) => `${f.product_key}: ${f.state}`);
  const funnelCounts = funnelItems.map((f: any) => f.count);
  const funnelColors = funnelItems.map((f: any) => stateColour(f.state));

  return (
    <LocalizationProvider dateAdapter={AdapterDayjs}>
      <Box sx={{ minHeight: '100vh', bgcolor: alpha(theme.palette.primary.main, 0.02) }}>

        {/* Page Header */}
        <Box sx={{ px: { xs: 2, md: 3 }, py: 2.5 }}>
          <Stack direction="row" alignItems="center" spacing={1.5}>
            <AssessmentIcon color="primary" sx={{ fontSize: 28 }} />
            <Box>
              <Typography variant="h5" fontWeight={700}>Operations Dashboard</Typography>
              <Typography variant="body2" color="text.secondary">
                Real-time application pipeline, portfolio, and processing-time analytics
              </Typography>
            </Box>
          </Stack>
        </Box>

        {/* Sticky Filter Bar */}
        <Paper
          elevation={0}
          sx={{
            position: 'sticky', top: 0, zIndex: 100,
            borderTop: `1px solid ${theme.palette.divider}`,
            borderBottom: `1px solid ${theme.palette.divider}`,
            bgcolor: 'background.paper',
            px: { xs: 2, md: 3 }, py: 1.5,
          }}
        >
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} alignItems={{ xs: 'stretch', md: 'center' }} flexWrap="wrap">
            <DatePicker
              label="From"
              value={dateFrom}
              onChange={setDateFrom}
              format="DD/MM/YYYY"
              slotProps={{ textField: { size: 'small', sx: { width: 150 } } }}
            />
            <DatePicker
              label="To"
              value={dateTo}
              onChange={setDateTo}
              format="DD/MM/YYYY"
              slotProps={{ textField: { size: 'small', sx: { width: 150 } } }}
            />
            <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
              <Chip
                key="all"
                label="All Products"
                size="small"
                variant={productKey === 'all' ? 'filled' : 'outlined'}
                color={productKey === 'all' ? 'primary' : 'default'}
                onClick={() => setProductKey('all')}
                sx={{ cursor: 'pointer' }}
              />
              {allProducts.map(p => (
                <Chip
                  key={p.key}
                  label={p.name}
                  size="small"
                  variant={productKey === p.key ? 'filled' : 'outlined'}
                  color={productKey === p.key ? 'primary' : 'default'}
                  onClick={() => setProductKey(p.key)}
                  sx={{ cursor: 'pointer' }}
                />
              ))}
            </Box>
            <Box sx={{ display: 'flex', gap: 0.5 }}>
              {['all', 'AGENT', 'USER'].map(s => (
                <Chip
                  key={s}
                  label={s === 'all' ? 'All Sources' : s}
                  size="small"
                  variant={source === s ? 'filled' : 'outlined'}
                  color={source === s ? 'secondary' : 'default'}
                  onClick={() => setSource(s)}
                  sx={{ cursor: 'pointer' }}
                />
              ))}
            </Box>
          </Stack>
        </Paper>

        {/* Content */}
        <Box sx={{ px: { xs: 2, md: 3 }, py: 3 }}>
          <Stack spacing={4}>

            {/* 1. KPI Cards */}
            <Grid container spacing={2}>
              {[
                {
                  label: 'Total Submitted',
                  value: overview ? fmtInt.format(overview.totals.submitted) : '—',
                  sub: overview ? `${fmtInt.format(overview.totals.total)} total` : undefined,
                  trend: 'neutral' as const,
                  loading: overviewQ.isLoading,
                  sparkData: trendSparkData,
                  icon: <TimelineIcon fontSize="small" />,
                },
                {
                  label: rateLabel,
                  value: overview
                    ? (completionRate !== null ? `${completionRate}%` : '—')
                    : '—',
                  sub: overview && completionRate !== null
                    ? `${fmtInt.format(overview.totals.completed)} completed / ${fmtInt.format(overview.totals.rejected)} declined`
                    : undefined,
                  trend: (completionRate !== null && completionRate > 50 ? 'up' : 'down') as 'up' | 'down',
                  loading: overviewQ.isLoading,
                  icon: <TrendingUpIcon fontSize="small" />,
                },
                {
                  label: 'In Pipeline',
                  value: overview ? fmtInt.format(overview.totals.in_pipeline ?? 0) : '—',
                  sub: overview ? `${fmtInt.format(overview.totals.completed)} completed` : undefined,
                  trend: 'neutral' as const,
                  loading: overviewQ.isLoading,
                  icon: <AssessmentIcon fontSize="small" />,
                },
                ...(showCreditKpis ? [
                  {
                    label: 'Credit Requested',
                    value: portfolio ? formatNAD(portfolio.personalLoan.requested.total + portfolio.vehicleFinance.cashPrice.total) : '—',
                    sub: 'Personal Loan + Vehicle Finance',
                    trend: 'neutral' as const,
                    loading: portfolioQ.isLoading,
                    icon: <AccountBalanceWalletIcon fontSize="small" />,
                  },
                  {
                    label: 'Credit Approved Value',
                    value: portfolio ? formatNAD(portfolio.personalLoan.approved.total) : '—',
                    sub: 'Personal Loan approved amounts',
                    trend: 'up' as const,
                    loading: portfolioQ.isLoading,
                    icon: <AccountBalanceWalletIcon fontSize="small" />,
                  },
                ] : [
                  {
                    label: 'Avg Days to Close',
                    value: overview
                      ? (overview.totals.avg_days_to_close !== null ? `${overview.totals.avg_days_to_close}d` : '—')
                      : '—',
                    sub: 'Application to terminal state',
                    trend: 'neutral' as const,
                    loading: overviewQ.isLoading,
                    icon: <AccountBalanceWalletIcon fontSize="small" />,
                  },
                  {
                    label: 'Cancelled',
                    value: overview
                      ? fmtInt.format(overview.byStatus?.find((s: any) => s.status === 'CANCELLED')?.count ?? 0)
                      : '—',
                    sub: 'Client-initiated cancellations',
                    trend: 'neutral' as const,
                    loading: overviewQ.isLoading,
                    icon: <AssessmentIcon fontSize="small" />,
                  },
                ]),
              ].map(kpi => (
                <Grid key={kpi.label} size={{ xs: 12, sm: 6, lg: 2.4 }}>
                  <KpiCard {...kpi} />
                </Grid>
              ))}
            </Grid>

            {/* 2. Submissions Over Time */}
            <Card variant="outlined">
              <CardHeader
                title="Submissions Over Time"
                subheader="Daily volume across all application stages"
                action={
                  <ToggleButtonGroup size="small" value={trendPeriod} exclusive onChange={(_, v) => v && setTrendPeriod(v)}>
                    <ToggleButton value="30">30d</ToggleButton>
                    <ToggleButton value="60">60d</ToggleButton>
                    <ToggleButton value="90">90d</ToggleButton>
                  </ToggleButtonGroup>
                }
              />
              <CardContent>
                {trendQ.isLoading && <SectionSkeleton height={280} />}
                {trendQ.isError && <SectionError onRetry={() => trendQ.refetch()} />}
                {!trendQ.isLoading && !trendQ.isError && trend.length === 0 && <EmptyState />}
                {!trendQ.isLoading && !trendQ.isError && trend.length > 0 && (
                  <LineChart
                    height={280}
                    series={[
                      { data: trend.map((d: any) => d.submitted), label: 'Submitted', color: '#1976d2', curve: 'natural' },
                      { data: trend.map((d: any) => d.approved), label: 'Approved', color: '#2e7d32', curve: 'natural' },
                      { data: trend.map((d: any) => d.rejected), label: 'Rejected', color: '#c62828', curve: 'natural' },
                      { data: trend.map((d: any) => d.completed), label: 'Completed', color: '#7b1fa2', curve: 'natural' },
                    ]}
                    xAxis={[{ data: trend.map((d: any) => d.day), scaleType: 'point', tickLabelStyle: { fontSize: 11 } }]}
                  />
                )}
              </CardContent>
            </Card>

            {/* 3. Status Distribution + Donut */}
            <Grid container spacing={2}>
              <Grid size={{ xs: 12, md: 8 }}>
                <Card variant="outlined" sx={{ height: '100%' }}>
                  <CardHeader title="Applications by Status" subheader="Current count at each workflow state" />
                  <CardContent>
                    {overviewQ.isLoading && <SectionSkeleton height={240} />}
                    {overviewQ.isError && <SectionError onRetry={() => overviewQ.refetch()} />}
                    {!overviewQ.isLoading && !overviewQ.isError && statusLabels.length === 0 && <EmptyState />}
                    {!overviewQ.isLoading && !overviewQ.isError && statusLabels.length > 0 && (
                      <BarChart
                        height={240}
                        series={[{ data: statusCounts, label: 'Applications' }]}
                        xAxis={[{
                          data: statusLabels,
                          scaleType: 'band',
                          tickLabelStyle: { fontSize: 10, angle: -20 },
                          colorMap: { type: 'ordinal', values: statusLabels, colors: statusColors },
                        }]}
                        sx={{ '& .MuiBarElement-root': { rx: 4 } }}
                      />
                    )}
                  </CardContent>
                </Card>
              </Grid>
              <Grid size={{ xs: 12, md: 4 }}>
                <Card variant="outlined" sx={{ height: '100%' }}>
                  <CardHeader title="Decision Breakdown" subheader="Approved vs Rejected vs In Progress" />
                  <CardContent>
                    {overviewQ.isLoading && <SectionSkeleton height={200} />}
                    {overviewQ.isError && <SectionError onRetry={() => overviewQ.refetch()} />}
                    {!overviewQ.isLoading && !overviewQ.isError && approvalDonutData.length === 0 && <EmptyState />}
                    {!overviewQ.isLoading && !overviewQ.isError && approvalDonutData.length > 0 && (
                      <PieChart
                        height={200}
                        series={[{ data: approvalDonutData, innerRadius: 55, outerRadius: 95, paddingAngle: 2, cornerRadius: 4 }]}
                      />
                    )}
                    {!overviewQ.isLoading && overview && completionRate !== null && (
                      <Typography variant="h5" textAlign="center" fontWeight={700} color="success.main" mt={1}>
                        {completionRate}% {rateLabel.toLowerCase()}
                      </Typography>
                    )}
                  </CardContent>
                </Card>
              </Grid>
            </Grid>

            {/* 4. Processing Times */}
            <Card variant="outlined">
              <CardHeader
                title="Processing Time by State Transition"
                subheader="Average hours between workflow state changes — green < 24h, amber 24–72h, red > 72h"
                avatar={<TimelineIcon color="primary" />}
              />
              <CardContent>
                {processingQ.isLoading && <SectionSkeleton height={320} />}
                {processingQ.isError && <SectionError onRetry={() => processingQ.refetch()} />}
                {!processingQ.isLoading && !processingQ.isError && ptItems.length === 0 && <EmptyState />}
                {!processingQ.isLoading && !processingQ.isError && ptItems.length > 0 && (
                  <BarChart
                    height={Math.max(320, ptItems.length * 42)}
                    layout="horizontal"
                    series={[{ data: ptAvgHours, label: 'Avg Hours' }]}
                    yAxis={[{
                      data: ptLabels,
                      scaleType: 'band',
                      tickLabelStyle: { fontSize: 11 },
                      colorMap: { type: 'ordinal', values: ptLabels, colors: ptColors },
                    }]}
                    xAxis={[{ label: 'Average hours' }]}
                    sx={{ '& .MuiBarElement-root': { rx: 4 } }}
                  />
                )}
              </CardContent>
            </Card>

            {/* 4b. State Funnel */}
            <Card variant="outlined">
              <CardHeader title="Application State Funnel" subheader="Current applications at each workflow state" />
              <CardContent>
                {processingQ.isLoading && <SectionSkeleton height={240} />}
                {processingQ.isError && <SectionError onRetry={() => processingQ.refetch()} />}
                {!processingQ.isLoading && !processingQ.isError && funnelItems.length === 0 && <EmptyState />}
                {!processingQ.isLoading && !processingQ.isError && funnelItems.length > 0 && (
                  <BarChart
                    height={240}
                    series={[{ data: funnelCounts, label: 'Applications' }]}
                    xAxis={[{
                      data: funnelLabels,
                      scaleType: 'band',
                      tickLabelStyle: { fontSize: 10, angle: -20 },
                      colorMap: { type: 'ordinal', values: funnelLabels, colors: funnelColors },
                    }]}
                    sx={{ '& .MuiBarElement-root': { rx: 4 } }}
                  />
                )}
              </CardContent>
            </Card>

            {/* 5. Product Analytics */}
            <Card variant="outlined">
              <CardHeader
                title="Product Analytics"
                subheader="Financial analytics by product"
                avatar={<AccountBalanceWalletIcon color="primary" />}
              />
              <CardContent sx={{ pb: 0 }}>
                <Tabs value={portfolioTab} onChange={(_, v) => setPortfolioTab(v)} sx={{ borderBottom: 1, borderColor: 'divider', mb: 2 }}>
                  <Tab label="Personal Loan" />
                  <Tab label="Vehicle Finance" />
                  <Tab label="Funeral Cover" />
                </Tabs>

                {portfolioQ.isLoading && <SectionSkeleton height={300} />}
                {portfolioQ.isError && <SectionError onRetry={() => portfolioQ.refetch()} />}

                {/* Personal Loan */}
                {!portfolioQ.isLoading && !portfolioQ.isError && portfolioTab === 0 && (
                  portfolio?.personalLoan ? (
                    <Stack spacing={3}>
                      <Grid container spacing={2}>
                        {[
                          { label: 'Total Requested', value: formatNAD(portfolio.personalLoan.requested.total), sub: `${fmtInt.format(portfolio.personalLoan.requested.count)} applications` },
                          { label: 'Total Approved', value: formatNAD(portfolio.personalLoan.approved.total), color: 'success.main', sub: `${fmtInt.format(portfolio.personalLoan.approved.count)} offers` },
                          { label: 'Avg Loan Amount', value: formatNAD(portfolio.personalLoan.requested.avg), sub: `${formatNAD(portfolio.personalLoan.requested.min)} – ${formatNAD(portfolio.personalLoan.requested.max)}` },
                        ].map(kpi => (
                          <Grid key={kpi.label} size={{ xs: 12, sm: 4 }}>
                            <Paper variant="outlined" sx={{ p: 2, textAlign: 'center' }}>
                              <Typography variant="caption" color="text.secondary">{kpi.label}</Typography>
                              <Typography variant="h6" fontWeight={700} color={kpi.color ?? 'text.primary'}>{kpi.value}</Typography>
                              <Typography variant="caption" color="text.secondary">{kpi.sub}</Typography>
                            </Paper>
                          </Grid>
                        ))}
                      </Grid>
                      <Grid container spacing={2}>
                        <Grid size={{ xs: 12, md: 6 }}>
                          <Typography variant="subtitle2" mb={1} fontWeight={600}>Loan Purpose Distribution</Typography>
                          {portfolio.personalLoan.byPurpose.length === 0 ? <EmptyState /> : (
                            <BarChart
                              height={220}
                              series={[{ data: portfolio.personalLoan.byPurpose.map((d: any) => d.count), label: 'Count', color: theme.palette.primary.main }]}
                              xAxis={[{ data: portfolio.personalLoan.byPurpose.map((d: any) => d.value), scaleType: 'band', tickLabelStyle: { fontSize: 10, angle: -20 } }]}
                              sx={{ '& .MuiBarElement-root': { rx: 4 } }}
                            />
                          )}
                        </Grid>
                        <Grid size={{ xs: 12, md: 6 }}>
                          <Typography variant="subtitle2" mb={1} fontWeight={600}>Loan Term Distribution</Typography>
                          {portfolio.personalLoan.byTerm.length === 0 ? <EmptyState /> : (
                            <BarChart
                              height={220}
                              series={[{ data: portfolio.personalLoan.byTerm.map((d: any) => d.count), label: 'Count', color: theme.palette.secondary.main }]}
                              xAxis={[{ data: portfolio.personalLoan.byTerm.map((d: any) => `${d.value}m`), scaleType: 'band', tickLabelStyle: { fontSize: 10 } }]}
                              sx={{ '& .MuiBarElement-root': { rx: 4 } }}
                            />
                          )}
                        </Grid>
                        <Grid size={{ xs: 12, md: 6 }}>
                          <Typography variant="subtitle2" mb={1} fontWeight={600}>Cover Type</Typography>
                          {portfolio.personalLoan.byCoverType.length === 0 ? <EmptyState /> : (
                            <PieChart
                              height={200}
                              series={[{
                                data: portfolio.personalLoan.byCoverType.map((d: any, i: number) => ({
                                  id: i, value: d.count, label: d.value,
                                  color: i === 0 ? theme.palette.primary.main : theme.palette.secondary.main,
                                })),
                                innerRadius: 40, paddingAngle: 2, cornerRadius: 4,
                              }]}
                            />
                          )}
                        </Grid>
                        <Grid size={{ xs: 12, md: 6 }}>
                          <Typography variant="subtitle2" mb={1} fontWeight={600}>Amount Buckets</Typography>
                          {portfolio.personalLoan.byAmountBucket.length === 0 ? <EmptyState /> : (
                            <BarChart
                              height={200}
                              series={[{ data: portfolio.personalLoan.byAmountBucket.map((d: any) => d.count), label: 'Count', color: '#00897b' }]}
                              xAxis={[{ data: portfolio.personalLoan.byAmountBucket.map((d: any) => d.bucket), scaleType: 'band', tickLabelStyle: { fontSize: 10 } }]}
                              sx={{ '& .MuiBarElement-root': { rx: 4 } }}
                            />
                          )}
                        </Grid>
                      </Grid>
                    </Stack>
                  ) : <EmptyState />
                )}

                {/* Vehicle Finance */}
                {!portfolioQ.isLoading && !portfolioQ.isError && portfolioTab === 1 && (
                  portfolio?.vehicleFinance ? (
                    <Stack spacing={3}>
                      <Grid container spacing={2}>
                        {[
                          { label: 'Total Finance Value', value: formatNAD(portfolio.vehicleFinance.cashPrice.total), sub: `${fmtInt.format(portfolio.vehicleFinance.cashPrice.count)} applications` },
                          { label: 'Avg Retail Value', value: formatNAD(portfolio.vehicleFinance.retailValue.avg) },
                          { label: 'Avg Trade-In Value', value: formatNAD(portfolio.vehicleFinance.tradeValue.avg) },
                        ].map(kpi => (
                          <Grid key={kpi.label} size={{ xs: 12, sm: 4 }}>
                            <Paper variant="outlined" sx={{ p: 2, textAlign: 'center' }}>
                              <Typography variant="caption" color="text.secondary">{kpi.label}</Typography>
                              <Typography variant="h6" fontWeight={700}>{kpi.value}</Typography>
                              {kpi.sub && <Typography variant="caption" color="text.secondary">{kpi.sub}</Typography>}
                            </Paper>
                          </Grid>
                        ))}
                      </Grid>
                      <Grid container spacing={2}>
                        <Grid size={{ xs: 12, md: 5 }}>
                          <Typography variant="subtitle2" mb={1} fontWeight={600}>Vehicle Condition</Typography>
                          {portfolio.vehicleFinance.byCondition.length === 0 ? <EmptyState /> : (
                            <PieChart
                              height={200}
                              series={[{
                                data: portfolio.vehicleFinance.byCondition.map((d: any, i: number) => ({
                                  id: i, value: d.count, label: d.value,
                                  color: i === 0 ? '#1976d2' : '#2e7d32',
                                })),
                                innerRadius: 40, paddingAngle: 2, cornerRadius: 4,
                              }]}
                            />
                          )}
                        </Grid>
                        <Grid size={{ xs: 12, md: 7 }}>
                          <Typography variant="subtitle2" mb={1} fontWeight={600}>Cash Price Distribution</Typography>
                          {portfolio.vehicleFinance.byCashPriceBucket.length === 0 ? <EmptyState /> : (
                            <BarChart
                              height={200}
                              series={[{ data: portfolio.vehicleFinance.byCashPriceBucket.map((d: any) => d.count), label: 'Count', color: theme.palette.primary.main }]}
                              xAxis={[{ data: portfolio.vehicleFinance.byCashPriceBucket.map((d: any) => d.bucket), scaleType: 'band', tickLabelStyle: { fontSize: 10 } }]}
                              sx={{ '& .MuiBarElement-root': { rx: 4 } }}
                            />
                          )}
                        </Grid>
                      </Grid>
                    </Stack>
                  ) : <EmptyState />
                )}

                {/* Funeral Cover */}
                {!portfolioQ.isLoading && !portfolioQ.isError && portfolioTab === 2 && (
                  portfolio?.funeralCover ? (
                    <Stack spacing={3}>
                      <Grid container spacing={2}>
                        {[
                          { label: 'Total Cover in Force', value: formatNAD(portfolio.funeralCover.totalCoverInForce), sub: `${fmtInt.format(portfolio.funeralCover.coverCount)} policies` },
                          { label: 'Avg Cover Amount', value: formatNAD(portfolio.funeralCover.avgCoverAmount) },
                        ].map(kpi => (
                          <Grid key={kpi.label} size={{ xs: 12, sm: 4 }}>
                            <Paper variant="outlined" sx={{ p: 2, textAlign: 'center' }}>
                              <Typography variant="caption" color="text.secondary">{kpi.label}</Typography>
                              <Typography variant="h6" fontWeight={700}>{kpi.value}</Typography>
                              {kpi.sub && <Typography variant="caption" color="text.secondary">{kpi.sub}</Typography>}
                            </Paper>
                          </Grid>
                        ))}
                      </Grid>
                      <Grid container spacing={2}>
                        <Grid size={{ xs: 12, md: 5 }}>
                          <Typography variant="subtitle2" mb={1} fontWeight={600}>Plan Type</Typography>
                          {portfolio.funeralCover.byPlanType.length === 0 ? <EmptyState /> : (
                            <PieChart
                              height={200}
                              series={[{
                                data: portfolio.funeralCover.byPlanType.map((d: any, i: number) => ({
                                  id: i, value: d.count, label: d.value,
                                  color: [theme.palette.primary.main, theme.palette.secondary.main, '#2e7d32', '#f57c00'][i % 4],
                                })),
                                innerRadius: 40, paddingAngle: 2, cornerRadius: 4,
                              }]}
                            />
                          )}
                        </Grid>
                        <Grid size={{ xs: 12, md: 7 }}>
                          <Typography variant="subtitle2" mb={1} fontWeight={600}>Plan Options Selected</Typography>
                          {portfolio.funeralCover.byPlanOption.length === 0 ? <EmptyState /> : (
                            <BarChart
                              height={200}
                              series={[{ data: portfolio.funeralCover.byPlanOption.map((d: any) => d.count), label: 'Applications', color: '#ad1457' }]}
                              xAxis={[{ data: portfolio.funeralCover.byPlanOption.map((d: any) => d.plan), scaleType: 'band', tickLabelStyle: { fontSize: 11 } }]}
                              sx={{ '& .MuiBarElement-root': { rx: 4 } }}
                            />
                          )}
                        </Grid>
                        <Grid size={{ xs: 12 }}>
                          <Typography variant="subtitle2" mb={1} fontWeight={600}>Cover Amount Buckets</Typography>
                          {portfolio.funeralCover.byCoverBucket.length === 0 ? <EmptyState /> : (
                            <BarChart
                              height={200}
                              series={[{ data: portfolio.funeralCover.byCoverBucket.map((d: any) => d.count), label: 'Policies', color: '#7b1fa2' }]}
                              xAxis={[{ data: portfolio.funeralCover.byCoverBucket.map((d: any) => d.bucket), scaleType: 'band', tickLabelStyle: { fontSize: 11 } }]}
                              sx={{ '& .MuiBarElement-root': { rx: 4 } }}
                            />
                          )}
                        </Grid>
                      </Grid>
                    </Stack>
                  ) : <EmptyState />
                )}
              </CardContent>
            </Card>

            {/* 6. Agent Performance */}
            <Accordion variant="outlined" defaultExpanded>
              <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                <Stack direction="row" spacing={1} alignItems="center">
                  <GroupIcon color="primary" />
                  <Box>
                    <Typography variant="subtitle1" fontWeight={600}>Agent Performance</Typography>
                    <Typography variant="caption" color="text.secondary">
                      Aggregated stats per agent for the selected date range
                    </Typography>
                  </Box>
                </Stack>
              </AccordionSummary>
              <AccordionDetails>
                {agentsQ.isLoading && <SectionSkeleton height={280} />}
                {agentsQ.isError && <SectionError onRetry={() => agentsQ.refetch()} />}
                {!agentsQ.isLoading && !agentsQ.isError && agentsData.length === 0 && <EmptyState />}
                {!agentsQ.isLoading && !agentsQ.isError && agentsData.length > 0 && (
                  <Stack spacing={3}>
                    <Grid container spacing={2}>
                      <Grid size={{ xs: 12, md: 6 }}>
                        <Typography variant="subtitle2" mb={1} fontWeight={600}>Applications Submitted per Agent</Typography>
                        <BarChart
                          height={Math.max(240, agentsData.length * 36)}
                          layout="horizontal"
                          series={[{ data: agentsData.map((a: any) => a.submitted), label: 'Submitted', color: theme.palette.primary.main }]}
                          yAxis={[{ data: agentsData.map((a: any) => a.agent_name ?? `Agent #${a.agent_id}`), scaleType: 'band', tickLabelStyle: { fontSize: 11 } }]}
                          xAxis={[{ label: 'Applications' }]}
                          sx={{ '& .MuiBarElement-root': { rx: 4 } }}
                        />
                      </Grid>
                      <Grid size={{ xs: 12, md: 6 }}>
                        <Typography variant="subtitle2" mb={1} fontWeight={600}>Approval Rate per Agent (%)</Typography>
                        <BarChart
                          height={Math.max(240, agentsData.length * 36)}
                          layout="horizontal"
                          series={[{ data: agentsData.map((a: any) => a.approval_rate), label: 'Approval %', color: '#2e7d32' }]}
                          yAxis={[{ data: agentsData.map((a: any) => a.agent_name ?? `Agent #${a.agent_id}`), scaleType: 'band', tickLabelStyle: { fontSize: 11 } }]}
                          xAxis={[{ label: 'Approval %', max: 100 }]}
                          sx={{ '& .MuiBarElement-root': { rx: 4 } }}
                        />
                      </Grid>
                    </Grid>
                    <Divider />
                    <Typography variant="subtitle2" fontWeight={600}>Avg Time to Decision per Agent (hours)</Typography>
                    <BarChart
                      height={Math.max(200, agentsData.length * 36)}
                      layout="horizontal"
                      series={[{ data: agentsData.map((a: any) => Number((a.avg_hours_to_decision ?? 0).toFixed(1))), label: 'Avg Hours', color: '#f57c00' }]}
                      yAxis={[{ data: agentsData.map((a: any) => a.agent_name ?? `Agent #${a.agent_id}`), scaleType: 'band', tickLabelStyle: { fontSize: 11 } }]}
                      xAxis={[{ label: 'Hours' }]}
                      sx={{ '& .MuiBarElement-root': { rx: 4 } }}
                    />
                    <Divider />
                    <Stack direction="row" justifyContent="space-between" alignItems="center">
                      <Typography variant="subtitle2" fontWeight={600}>Agent Details</Typography>
                      <Button component={Link} to="/admin/reports?tab=0" size="small" variant="outlined">
                        View Full Report →
                      </Button>
                    </Stack>
                    <Box sx={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                        <thead>
                          <tr style={{ backgroundColor: 'rgba(0,0,0,0.04)' }}>
                            <th style={{ textAlign: 'left', padding: '6px 10px', fontWeight: 700 }}>Agent</th>
                            <th style={{ textAlign: 'left', padding: '6px 10px', fontWeight: 700 }}>Email</th>
                            <th style={{ textAlign: 'right', padding: '6px 10px', fontWeight: 700 }}>Submitted</th>
                            <th style={{ textAlign: 'right', padding: '6px 10px', fontWeight: 700 }}>Approved</th>
                            <th style={{ textAlign: 'right', padding: '6px 10px', fontWeight: 700 }}>Rate %</th>
                            <th style={{ textAlign: 'right', padding: '6px 10px', fontWeight: 700 }}>Avg Hours</th>
                            <th style={{ textAlign: 'center', padding: '6px 10px', fontWeight: 700 }}></th>
                          </tr>
                        </thead>
                        <tbody>
                          {agentsData.map((a: any, i: number) => (
                            <tr key={a.agent_id} style={{ backgroundColor: i % 2 === 0 ? 'transparent' : 'rgba(0,0,0,0.02)', borderTop: '1px solid rgba(0,0,0,0.08)' }}>
                              <td style={{ padding: '6px 10px', fontWeight: 600 }}>{a.agent_name ?? `Agent #${a.agent_id}`}</td>
                              <td style={{ padding: '6px 10px', color: 'rgba(0,0,0,0.6)' }}>{a.agent_email ?? '—'}</td>
                              <td style={{ padding: '6px 10px', textAlign: 'right' }}>{a.submitted}</td>
                              <td style={{ padding: '6px 10px', textAlign: 'right' }}>{a.approved}</td>
                              <td style={{ padding: '6px 10px', textAlign: 'right' }}>{a.approval_rate}%</td>
                              <td style={{ padding: '6px 10px', textAlign: 'right' }}>{a.avg_hours_to_decision != null ? `${Number(a.avg_hours_to_decision).toFixed(1)}h` : '—'}</td>
                              <td style={{ padding: '6px 10px', textAlign: 'center' }}>
                                <Button
                                  component={Link}
                                  to={`/admin/reports?tab=0&agentId=${a.agent_id}`}
                                  size="small"
                                  variant="text"
                                  sx={{ fontSize: 11, py: 0.25, px: 1 }}
                                >
                                  Details →
                                </Button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </Box>
                  </Stack>
                )}
              </AccordionDetails>
            </Accordion>

          </Stack>
        </Box>
      </Box>
    </LocalizationProvider>
  );
}
