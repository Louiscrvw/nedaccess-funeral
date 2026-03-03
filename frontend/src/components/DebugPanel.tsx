import { useState, useEffect } from 'react';
import {
  Box,
  Fab,
  Dialog,
  DialogTitle,
  DialogContent,
  Typography,
  IconButton,
  Stack,
  Card,
  Alert,
  Button,
  Collapse,
} from '@mui/material';
import { BugReport, Close, DeleteSweep, ExpandMore, ExpandLess } from '@mui/icons-material';
import logger from '../lib/logger';
import { formatDateTimeDMY } from '../lib/date';

export function DebugPanel() {
  const [open, setOpen] = useState(false);
  const [errors, setErrors] = useState<any[]>([]);
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);

  useEffect(() => {
    if (open) {
      // Load persisted errors when panel opens
      const persistedErrors = logger.getPersistedErrors();
      setErrors(persistedErrors);
    }
  }, [open]);

  const handleClearErrors = () => {
    logger.clearPersistedErrors();
    setErrors([]);
  };

  const handleExportLogs = () => {
    const logs = logger.exportLogs();
    const blob = new Blob([logs], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `debug-logs-${new Date().toISOString()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Only show in development or if there are errors
  const isDev = import.meta.env.DEV;
  const hasErrors = errors.length > 0;

  if (!isDev && !hasErrors) return null;

  return (
    <>
      {/* Floating Action Button */}
      <Fab
        color="warning"
        aria-label="debug"
        onClick={() => setOpen(true)}
        sx={{
          position: 'fixed',
          bottom: 16,
          right: 16,
          zIndex: 9999,
          opacity: hasErrors ? 1 : 0.6,
        }}
      >
        <BugReport />
      </Fab>

      {/* Debug Dialog */}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        maxWidth="md"
        fullWidth
        PaperProps={{
          sx: {
            maxHeight: '80vh',
          },
        }}
      >
        <DialogTitle
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            pb: 2,
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <BugReport color="warning" />
            <Typography variant="h6">Debug Console</Typography>
          </Box>
          <IconButton onClick={() => setOpen(false)} size="small">
            <Close />
          </IconButton>
        </DialogTitle>

        <DialogContent dividers>
          <Stack spacing={2}>
            {/* Summary */}
            <Card variant="outlined" sx={{ p: 2, bgcolor: 'background.default' }}>
              <Typography variant="body2" color="text.secondary" gutterBottom>
                <strong>Total Errors:</strong> {errors.length}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                <strong>Session:</strong> {typeof window !== 'undefined' ? window.location.pathname : 'unknown'}
              </Typography>
            </Card>

            {/* Actions */}
            <Box sx={{ display: 'flex', gap: 1 }}>
              <Button
                variant="outlined"
                size="small"
                onClick={handleExportLogs}
                startIcon={<BugReport />}
              >
                Export All Logs
              </Button>
              <Button
                variant="outlined"
                color="error"
                size="small"
                onClick={handleClearErrors}
                startIcon={<DeleteSweep />}
                disabled={errors.length === 0}
              >
                Clear Errors
              </Button>
            </Box>

            {/* No Errors Message */}
            {errors.length === 0 && (
              <Alert severity="success">
                No errors recorded. Everything looks good! ðŸŽ‰
              </Alert>
            )}

            {/* Error List */}
            {errors.map((error, index) => {
              const isExpanded = expandedIndex === index;
              let parsedData;
              try {
                parsedData = typeof error.data === 'string' ? JSON.parse(error.data) : error.data;
              } catch {
                parsedData = error.data;
              }

              return (
                <Card key={index} variant="outlined" sx={{ overflow: 'hidden' }}>
                  <Box
                    sx={{
                      p: 2,
                      cursor: 'pointer',
                      '&:hover': { bgcolor: 'action.hover' },
                    }}
                    onClick={() => setExpandedIndex(isExpanded ? null : index)}
                  >
                    <Stack direction="row" spacing={2} alignItems="flex-start">
                      <Box sx={{ flexGrow: 1 }}>
                        <Typography
                          variant="body2"
                          sx={{ fontWeight: 600, color: 'error.main', mb: 0.5 }}
                        >
                          {error.category}
                        </Typography>
                        <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>
                          {error.message}
                        </Typography>
                        <Typography variant="caption" color="text.disabled">
                          {formatDateTimeDMY(error.timestamp)}
                        </Typography>
                      </Box>
                      <IconButton size="small">
                        {isExpanded ? <ExpandLess /> : <ExpandMore />}
                      </IconButton>
                    </Stack>
                  </Box>

                  <Collapse in={isExpanded}>
                    <Box
                      sx={{
                        p: 2,
                        bgcolor: 'background.default',
                        borderTop: '1px solid',
                        borderColor: 'divider',
                      }}
                    >
                      <Typography variant="caption" sx={{ fontWeight: 600, mb: 1, display: 'block' }}>
                        Error Details:
                      </Typography>
                      <Box
                        component="pre"
                        sx={{
                          p: 2,
                          bgcolor: 'grey.900',
                          color: 'grey.100',
                          borderRadius: 1,
                          overflow: 'auto',
                          fontSize: '0.75rem',
                          maxHeight: 300,
                        }}
                      >
                        {JSON.stringify(parsedData, null, 2)}
                      </Box>

                      {error.url && (
                        <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: 'block' }}>
                          <strong>URL:</strong> {error.url}
                        </Typography>
                      )}
                    </Box>
                  </Collapse>
                </Card>
              );
            })}

            {/* Instructions */}
            {errors.length > 0 && (
              <Alert severity="info" sx={{ mt: 2 }}>
                <Typography variant="body2" sx={{ mb: 1 }}>
                  <strong>How to use these errors:</strong>
                </Typography>
                <Typography variant="body2" component="div">
                  <ul style={{ margin: 0, paddingLeft: '1.2rem' }}>
                    <li>Click on an error to see full details</li>
                    <li>Export logs to share with developers</li>
                    <li>Check the Status, URL, and Method fields to identify the issue</li>
                    <li>Look for 401/403 errors (authentication issues)</li>
                    <li>Look for 422 errors (validation issues)</li>
                  </ul>
                </Typography>
              </Alert>
            )}
          </Stack>
        </DialogContent>
      </Dialog>
    </>
  );
}

