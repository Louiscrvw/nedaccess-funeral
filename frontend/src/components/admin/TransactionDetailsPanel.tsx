import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { 
  Stack, Card, CardHeader, CardContent, Typography, 
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow,
  Chip, Alert, CircularProgress, Divider, Paper, Collapse, IconButton
} from '@mui/material';
import { ExpandMore as ExpandMoreIcon, ExpandLess as ExpandLessIcon } from '@mui/icons-material';
import { AdminIncomeVerificationApi } from '../../lib/api';
import { formatDateDMY } from '../../lib/date';
import { RawTableBlocksView } from './RawTableBlocksView';

interface Props {
  verificationId: number;
}

export function TransactionDetailsPanel({ verificationId }: Props) {
  const [transactionsExpanded, setTransactionsExpanded] = useState(true);
  const [rawDataExpanded, setRawDataExpanded] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ['incomeVerification', 'transactions', verificationId],
    queryFn: () => AdminIncomeVerificationApi.getTransactionData(verificationId).then(r => r.data)
  });

  // Raw Textract blocks are large; only fetch them once the admin expands the card.
  const { data: rawData, isLoading: rawDataLoading, error: rawDataError } = useQuery({
    queryKey: ['incomeVerification', 'rawTableData', verificationId],
    queryFn: () => AdminIncomeVerificationApi.getRawTableData(verificationId).then(r => r.data),
    enabled: rawDataExpanded,
  });

  if (isLoading) return <CircularProgress />;
  if (error || !data) return <Alert severity="error">Failed to load transaction data</Alert>;

  const { allTransactions, calculationBreakdown, detectedBank, unpaidDebitOrders = [], unpaidDebitOrderThreshold } = data;

  // Build a Set of "date|description" keys for O(1) lookup when rendering the transactions table
  const unpaidKeys = new Set(
    unpaidDebitOrders.map(u => `${new Date(u.date).toISOString().slice(0, 10)}|${u.description.trim().toLowerCase()}`)
  );
  const isUnpaidRow = (t: any) =>
    unpaidKeys.has(`${new Date(t.date).toISOString().slice(0, 10)}|${(t.description || '').trim().toLowerCase()}`);

  const formatCurrency = (val: number) => `N$ ${val.toLocaleString('en-NA', { minimumFractionDigits: 2 })}`;
  const formatDate = (date: string) => formatDateDMY(date);

  return (
    <Stack spacing={3}>
      {/* Bank Info */}
      <Alert severity="info">
        <strong>Bank Detected:</strong> {detectedBank.toUpperCase()} | 
        <strong> Parser:</strong> {detectedBank === 'generic' ? 'Generic (Fallback)' : `${detectedBank} (Specific)`}
      </Alert>

      {/* Unpaid debit orders banner */}
      {unpaidDebitOrders.length > 0 && (
        <Alert severity={unpaidDebitOrders.length >= unpaidDebitOrderThreshold ? 'error' : 'warning'}>
          <strong>{unpaidDebitOrders.length} unpaid/dishonored debit order{unpaidDebitOrders.length !== 1 ? 's' : ''} detected</strong>
          {unpaidDebitOrders.length < unpaidDebitOrderThreshold
            ? ` — below the flag threshold of ${unpaidDebitOrderThreshold}. Highlighted in the transactions table below.`
            : ` — reaches or exceeds the flag threshold of ${unpaidDebitOrderThreshold}. Highlighted in the transactions table below.`}
        </Alert>
      )}

      {/* 1. Calculation Breakdown - Universal for all banks */}
      <Card variant="outlined">
        <CardHeader title="Income Calculation Breakdown" />
        <CardContent>
          <Typography><strong>Total Transactions:</strong> {calculationBreakdown.totalTransactions}</Typography>
          <Typography><strong>Credits Found:</strong> {calculationBreakdown.totalCredits}</Typography>
          <Typography><strong>Debits Found:</strong> {calculationBreakdown.totalDebits}</Typography>
          <Typography><strong>Months Detected:</strong> {calculationBreakdown.monthsFound}</Typography>
          <Divider sx={{ my: 2 }} />

          {calculationBreakdown.hasDetailedBreakdown && calculationBreakdown.streams ? (
            <>
              {calculationBreakdown.streams.map((stream) => {
                const streamLabel = calculationBreakdown.streams!.length > 1
                  ? `Income Stream ${stream.streamIndex + 1}`
                  : 'Monthly Credits Used in Average';
                return (
                  <Stack key={stream.streamIndex} spacing={1} sx={{ mb: 3 }}>
                    <Typography variant="subtitle2">{streamLabel}</Typography>
                    <TableContainer component={Paper} variant="outlined">
                      <Table size="small">
                        <TableHead>
                          <TableRow>
                            <TableCell>Month</TableCell>
                            <TableCell align="right">Amount</TableCell>
                            <TableCell align="right">Weight</TableCell>
                            <TableCell>Status</TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {stream.months.map((m) => (
                            <TableRow key={m.month}>
                              <TableCell>{m.month}</TableCell>
                              <TableCell
                                align="right"
                                sx={m.status === 'hard_excluded' ? { textDecoration: 'line-through', color: 'text.disabled' } : undefined}
                              >
                                {formatCurrency(m.amount)}
                              </TableCell>
                              <TableCell align="right">{m.weight === 1 ? '1×' : m.weight === 0 ? '0×' : `${m.weight}×`}</TableCell>
                              <TableCell>
                                {m.status === 'full' && <Chip label="Full weight" size="small" />}
                                {m.status === 'soft_weighted' && (
                                  <Chip label={`Soft-weighted${m.reason ? ` — ${m.reason}` : ''}`} size="small" color="warning" />
                                )}
                                {m.status === 'hard_excluded' && (
                                  <Chip label={`Excluded${m.reason ? ` — ${m.reason}` : ''}`} size="small" color="error" />
                                )}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </TableContainer>
                    <Typography variant="body2" color="text.secondary">
                      Median: {formatCurrency(stream.medianValue)} · Stream average: {formatCurrency(stream.streamAverage)}
                    </Typography>
                  </Stack>
                );
              })}
              {calculationBreakdown.streams.length > 1 && (
                <Typography fontWeight={700}>
                  Total average (sum of streams) = {formatCurrency(calculationBreakdown.averageCalculation.average)}
                </Typography>
              )}
              {calculationBreakdown.streams.length === 1 && (
                <Typography fontWeight={700}>
                  Average = {formatCurrency(calculationBreakdown.averageCalculation.average)}
                </Typography>
              )}
            </>
          ) : (
            <>
              <Alert severity="warning" sx={{ mb: 2 }}>
                Per-month weighting detail is unavailable for this record (it was saved before weight tracking was added).
                {' '}{calculationBreakdown.averageCalculation.count} month(s) totalling {formatCurrency(calculationBreakdown.averageCalculation.sum)} were
                detected, but the average below reflects whatever soft-weighting or exclusion was applied at verification
                time and cannot be reconstructed exactly here. Retry verification to get a full per-month breakdown.
              </Alert>
              <Typography fontWeight={700}>
                Average used = {formatCurrency(calculationBreakdown.averageCalculation.average)}
              </Typography>
            </>
          )}
        </CardContent>
      </Card>

      {/* 2. Parsed Transactions - Works for all banks */}
      <Card variant="outlined">
        <CardHeader 
          title={`All Parsed Transactions (${detectedBank.toUpperCase()})`}
          action={
            <IconButton 
              onClick={() => setTransactionsExpanded(!transactionsExpanded)}
              aria-label="expand"
              size="small"
            >
              {transactionsExpanded ? <ExpandLessIcon /> : <ExpandMoreIcon />}
            </IconButton>
          }
        />
        <Collapse in={transactionsExpanded} timeout="auto" unmountOnExit>
          <CardContent>
            {allTransactions.length === 0 ? (
              <Alert severity="warning">No transactions parsed</Alert>
            ) : (
              <TableContainer component={Paper} variant="outlined">
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Date</TableCell>
                      <TableCell>Description</TableCell>
                      <TableCell align="right">Amount</TableCell>
                      <TableCell>Type</TableCell>
                      <TableCell align="right">Balance</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {allTransactions.map((t: any, idx: number) => {
                      const unpaid = isUnpaidRow(t);
                      return (
                        <TableRow
                          key={idx}
                          sx={{
                            backgroundColor: unpaid
                              ? 'warning.light'
                              : t.type === 'credit'
                              ? 'success.light'
                              : t.type === 'debit'
                              ? 'error.light'
                              : 'inherit',
                            opacity: 0.9,
                          }}
                        >
                          <TableCell>{formatDate(t.date)}</TableCell>
                          <TableCell>
                            {t.description || '-'}
                            {unpaid && (
                              <Chip label="UNPAID" size="small" color="warning" sx={{ ml: 1 }} />
                            )}
                          </TableCell>
                          <TableCell align="right">{formatCurrency(t.amount)}</TableCell>
                          <TableCell>
                            <Chip
                              label={t.type.toUpperCase()}
                              size="small"
                              color={t.type === 'credit' ? 'success' : 'secondary'}
                            />
                          </TableCell>
                          <TableCell align="right">
                            {t.balance !== undefined ? formatCurrency(t.balance) : '-'}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </CardContent>
        </Collapse>
      </Card>

      {/* 3. Raw Textract Table - Universal for all banks */}
      <Card variant="outlined">
        <CardHeader 
          title="Raw AWS Textract Table Data"
          action={
            <IconButton 
              onClick={() => setRawDataExpanded(!rawDataExpanded)}
              aria-label="expand"
              size="small"
            >
              {rawDataExpanded ? <ExpandLessIcon /> : <ExpandMoreIcon />}
            </IconButton>
          }
        />
        <Collapse in={rawDataExpanded} timeout="auto" unmountOnExit>
          <CardContent>
            <Alert severity="info" sx={{ mb: 2 }}>
              This shows the raw table structure extracted by AWS Textract before any bank-specific parsing.
              This data is identical regardless of which parser was used.
            </Alert>
            {rawDataLoading ? (
              <CircularProgress size={24} />
            ) : rawDataError ? (
              <Alert severity="error">Failed to load raw table data</Alert>
            ) : rawData?.rawTableData ? (
              <RawTableBlocksView tableBlocks={rawData.rawTableData} />
            ) : (
              <Alert severity="warning">No raw table data available</Alert>
            )}
          </CardContent>
        </Collapse>
      </Card>
    </Stack>
  );
}

