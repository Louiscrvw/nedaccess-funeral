import { Alert, AlertTitle, Box, Typography, Chip, Stack, Accordion, AccordionSummary, AccordionDetails } from '@mui/material';
import { parseKycError, formatErrorMessage, getErrorSeverity, isImageIndexingError, getKycDebugInfo } from '../lib/errorUtils';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';

interface ErrorDisplayProps {
  error: any;
  title?: string;
  showDetails?: boolean;
}

export function ErrorDisplay({ error, title, showDetails = true }: ErrorDisplayProps) {
  const kycError = parseKycError(error);
  const severity = getErrorSeverity(error);
  const formattedMessage = formatErrorMessage(error);
  const isImageIndexingIssue = isImageIndexingError(error);
  const debugInfo = getKycDebugInfo(error);

  if (kycError && showDetails) {
    return (
      <Alert severity={severity} sx={{ mb: 2 }}>
                 <AlertTitle>
           {kycError.title}
           {kycError.documentRole && (
             <Chip 
               label={kycError.documentRole.replace('_', ' ').toUpperCase()} 
               size="small" 
               color={kycError.isValid === false ? 'error' : 'primary'} 
               sx={{ ml: 1 }}
             />
           )}
           {isImageIndexingIssue && (
             <Chip 
               label="Image Indexing Issue" 
               size="small" 
               color="error" 
               sx={{ ml: 1 }}
             />
           )}
         </AlertTitle>
        <Typography variant="body2" sx={{ mb: 2 }}>
          {kycError.summary}
        </Typography>

                 <Box sx={{ mb: 2, display: 'flex', gap: 2, flexWrap: 'wrap' }}>
           {kycError.isValid !== undefined && (
             <Box>
               <Typography variant="caption" color="text.secondary">
                 Validation Status:
               </Typography>
               <Chip 
                 label={kycError.isValid ? 'Valid' : 'Invalid'} 
                 size="small" 
                 color={kycError.isValid ? 'success' : 'error'}
                 sx={{ ml: 1 }}
               />
             </Box>
           )}
           {kycError.confidence && (
             <Box>
               <Typography variant="caption" color="text.secondary">
                 Confidence Level:
               </Typography>
               <Chip 
                 label={`${kycError.confidence}%`} 
                 size="small" 
                 color={kycError.confidence > 70 ? 'success' : kycError.confidence > 50 ? 'warning' : 'error'}
                 sx={{ ml: 1 }}
               />
             </Box>
           )}
         </Box>

        {kycError.details.errors && kycError.details.errors.length > 0 && (
          <Box sx={{ mb: 2 }}>
            <Typography variant="subtitle2" color="error" sx={{ mb: 1 }}>
              Issues Found:
            </Typography>
            <Stack spacing={0.5}>
              {kycError.details.errors.map((err, index) => (
                <Typography key={index} variant="body2" color="error">
                  • {err}
                </Typography>
              ))}
            </Stack>
          </Box>
        )}

        {kycError.details.warnings && kycError.details.warnings.length > 0 && (
          <Box sx={{ mb: 2 }}>
            <Typography variant="subtitle2" color="warning.main" sx={{ mb: 1 }}>
              Warnings:
            </Typography>
            <Stack spacing={0.5}>
              {kycError.details.warnings.map((warn, index) => (
                <Typography key={index} variant="body2" color="warning.main">
                  • {warn}
                </Typography>
              ))}
            </Stack>
          </Box>
        )}

        {kycError.details.hints && kycError.details.hints.length > 0 && (
          <Box sx={{ mb: 2 }}>
            <Typography variant="subtitle2" color="info.main" sx={{ mb: 1 }}>
              What we found:
            </Typography>
            <Stack spacing={0.5}>
              {kycError.details.hints.map((hint, index) => (
                <Typography key={index} variant="body2" color="info.main">
                  • {hint}
                </Typography>
              ))}
            </Stack>
          </Box>
        )}

        {/* Debug information for image indexing issues */}
        {isImageIndexingIssue && debugInfo && (
          <Accordion sx={{ mt: 2, bgcolor: 'background.paper' }}>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Typography variant="subtitle2" color="error">
                ðŸ” Debug Information (Image Indexing Issue)
              </Typography>
            </AccordionSummary>
            <AccordionDetails>
              <Stack spacing={1}>
                {debugInfo.sessionId && (
                  <Typography variant="body2">
                    <strong>Session ID:</strong> {debugInfo.sessionId}
                  </Typography>
                )}
                {debugInfo.attachedDocuments && debugInfo.attachedDocuments.length > 0 && (
                  <Box>
                    <Typography variant="body2" sx={{ mb: 1 }}>
                      <strong>Attached Documents:</strong>
                    </Typography>
                                         <Stack spacing={0.5}>
                       {debugInfo.attachedDocuments.map((doc: { role: string; documentId: string }, index: number) => (
                         <Typography key={index} variant="body2" color="text.secondary">
                           • {doc.role}: {doc.documentId}
                         </Typography>
                       ))}
                     </Stack>
                  </Box>
                )}
                <Typography variant="caption" color="text.secondary">
                  This error suggests the system may have confused which image is which. 
                  Please ensure you're uploading the correct images for each step.
                </Typography>
              </Stack>
            </AccordionDetails>
          </Accordion>
        )}
      </Alert>
    );
  }

  // Fallback for non-KYC errors or when details are not shown
  return (
    <Alert severity={severity} sx={{ mb: 2 }}>
      {title && <AlertTitle>{title}</AlertTitle>}
      <Typography variant="body2" sx={{ whiteSpace: 'pre-line' }}>
        {formattedMessage}
      </Typography>
    </Alert>
  );
}
