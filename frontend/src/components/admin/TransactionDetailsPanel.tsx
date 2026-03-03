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

  if (isLoading) return <CircularProgress />;
  if (error || !data) return <Alert severity="error">Failed to load transaction data</Alert>;

  const { rawTableData, allTransactions, calculationBreakdown, detectedBank } = data;

  const formatCurrency = (val: number) => `N$ ${val.toLocaleString('en-NA', { minimumFractionDigits: 2 })}`;
  const formatDate = (date: string) => formatDateDMY(date);

  return (
    <Stack spacing={3}>
      {/* Bank Info */}
      <Alert severity="info">
        <strong>Bank Detected:</strong> {detectedBank.toUpperCase()} | 
        <strong> Parser:</strong> {detectedBank === 'generic' ? 'Generic (Fallback)' : `${detectedBank} (Specific)`}
      </Alert>

      {/* 1. Calculation Breakdown - Universal for all banks */}
      <Card variant="outlined">
        <CardHeader title="Income Calculation Breakdown" />
        <CardContent>
          <Typography><strong>Total Transactions:</strong> {calculationBreakdown.totalTransactions}</Typography>
          <Typography><strong>Credits Found:</strong> {calculationBreakdown.totalCredits}</Typography>
          <Typography><strong>Debits Found:</strong> {calculationBreakdown.totalDebits}</Typography>
          <Typography><strong>Months with Credits:</strong> {calculationBreakdown.monthsFound}</Typography>
          <Divider sx={{ my: 2 }} />
          <Typography variant="subtitle2" gutterBottom>Income Calculation Formula:</Typography>
          <Typography>Average = (Sum of Largest Monthly Credits) Ã· (Number of Months)</Typography>
          <Typography>
            Average = {formatCurrency(calculationBreakdown.averageCalculation.sum)} Ã· {calculationBreakdown.averageCalculation.count}
          </Typography>
          <Typography fontWeight={700}>
            Average = {formatCurrency(calculationBreakdown.averageCalculation.average)}
          </Typography>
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
                    {allTransactions.map((t: any, idx: number) => (
                      <TableRow 
                        key={idx} 
                        sx={{ 
                          backgroundColor: t.type === 'credit' 
                            ? 'success.light' 
                            : t.type === 'debit' 
                            ? 'error.light' 
                            : 'inherit',
                          opacity: 0.9
                        }}
                      >
                        <TableCell>{formatDate(t.date)}</TableCell>
                        <TableCell>{t.description || '-'}</TableCell>
                        <TableCell align="right">{formatCurrency(t.amount)}</TableCell>
                        <TableCell>
                          <Chip 
                            label={t.type.toUpperCase()} 
                            size="small" 
                            color={t.type === 'credit' ? 'success' : 'secondary' } 
                          />
                        </TableCell>
                        <TableCell align="right">
                          {t.balance !== undefined ? formatCurrency(t.balance) : '-'}
                        </TableCell>
                      </TableRow>
                    ))}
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
            {rawTableData ? (
              <RawTableBlocksView tableBlocks={rawTableData} />
            ) : (
              <Alert severity="warning">No raw table data available</Alert>
            )}
          </CardContent>
        </Collapse>
      </Card>
    </Stack>
  );
}

