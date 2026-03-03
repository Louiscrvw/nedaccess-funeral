import { useState } from 'react';
import { 
  Box, 
  Typography, 
  Tabs, 
  Tab, 
  Card, 
  CardContent, 
  Stack,
  Table,
  TableBody,
  TableRow,
  TableCell,
  Alert,
  CircularProgress,
  Button
} from '@mui/material';
import type { OcrResult } from '../lib/api';
import { formatDateTimeDMY } from '../lib/date';
import { OcrStatusBadge } from './OcrStatusBadge';
import { OcrConfidenceIndicator } from './OcrConfidenceIndicator';
import { useFeatureFlag } from '../hooks/useFeatureFlags';

interface OcrResultsPanelProps {
  ocr: OcrResult;
  onRetry?: () => void;
}

export function OcrResultsPanel({ ocr, onRetry }: OcrResultsPanelProps) {
  const ocrEnabled = useFeatureFlag('ocr_enabled', true);
  const [activeTab, setActiveTab] = useState(0);

  if (!ocrEnabled) {
    return (
      <Alert severity="warning" sx={{ mb: 2 }}>
        OCR processing is currently disabled. Documents require manual review.
      </Alert>
    );
  }

  if (ocr.status === 'PENDING') {
    return (
      <Alert severity="info">
        OCR processing has been queued and will start soon.
      </Alert>
    );
  }

  if (ocr.status === 'PROCESSING') {
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, p: 3 }}>
        <CircularProgress size={24} />
        <Typography>Processing document with AWS Textract...</Typography>
      </Box>
    );
  }

  if (ocr.status === 'FAILED') {
    return (
      <Alert 
        severity="error" 
        action={onRetry && (
          <Button onClick={onRetry} size="small">Retry</Button>
        )}
      >
        OCR processing failed: {ocr.errorMessage}
      </Alert>
    );
  }

  // COMPLETED status
  const hasQueryResults = ocr.queryResults && Object.keys(ocr.queryResults).length > 0;
  const hasKvPairs = ocr.kvPairs && Object.keys(ocr.kvPairs).length > 0;
  const hasText = !!ocr.text;

  return (
    <Card>
      <CardContent>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
          <Typography variant="h6">OCR Results</Typography>
          <OcrStatusBadge status={ocr.status} />
        </Stack>

        {(hasQueryResults || hasKvPairs || hasText) && (
          <>
            <Tabs value={activeTab} onChange={(_, v) => setActiveTab(v)} sx={{ mb: 2 }}>
              {hasQueryResults && <Tab label="Extracted Data" />}
              {hasKvPairs && <Tab label="Form Fields" />}
              {hasText && <Tab label="Full Text" />}
            </Tabs>

            {/* Query Results Tab */}
            {hasQueryResults && activeTab === 0 && (
              <Box>
                {Object.entries(ocr.queryResults!).map(([key, value]) => (
                  <Box key={key} sx={{ mb: 2, pb: 2, borderBottom: '1px solid', borderColor: 'divider' }}>
                    <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
                      {formatLabel(key)}
                    </Typography>
                    <Stack direction="row" alignItems="center" gap={1} sx={{ mt: 0.5 }}>
                      <Typography variant="body1">{value.text}</Typography>
                      <OcrConfidenceIndicator confidence={value.confidence} />
                    </Stack>
                  </Box>
                ))}
              </Box>
            )}

            {/* Key-Value Pairs Tab */}
            {hasKvPairs && activeTab === (hasQueryResults ? 1 : 0) && (
              <Table size="small">
                <TableBody>
                  {Object.entries(ocr.kvPairs!).map(([key, value]) => {
                    // Handle both object format { text, confidence } and plain values
                    const isObject = typeof value === 'object' && value !== null;
                    const displayValue: string = isObject && 'text' in value ? String(value.text) : String(value);
                    const confidence: number | undefined = isObject && 'confidence' in value && typeof value.confidence === 'number' ? value.confidence : undefined;
                    
                    return (
                      <TableRow key={key}>
                        <TableCell sx={{ fontWeight: 600 }}>{formatLabel(key)}</TableCell>
                        <TableCell>
                          <Stack direction="row" alignItems="center" gap={1}>
                            <Typography variant="body2">{displayValue}</Typography>
                            {confidence !== undefined && <OcrConfidenceIndicator confidence={confidence} />}
                          </Stack>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}

            {/* Full Text Tab */}
            {hasText && activeTab === (hasQueryResults && hasKvPairs ? 2 : hasQueryResults || hasKvPairs ? 1 : 0) && (
              <Box sx={{ 
                bgcolor: 'grey.50', 
                p: 2, 
                borderRadius: 1, 
                maxHeight: 400, 
                overflow: 'auto' 
              }}>
                <Typography 
                  component="pre" 
                  variant="body2" 
                  sx={{ whiteSpace: 'pre-wrap', fontFamily: 'monospace', m: 0 }}
                >
                  {ocr.text}
                </Typography>
              </Box>
            )}
          </>
        )}

        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 2 }}>
          Processed: {ocr.processedAt ? formatDateTimeDMY(ocr.processedAt) : 'N/A'} • Mode: {ocr.mode}
        </Typography>
      </CardContent>
    </Card>
  );
}

function formatLabel(key: string): string {
  return key.split('_').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

