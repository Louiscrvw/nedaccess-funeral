import { useState, useEffect } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  Typography,
  Box,
  Stack,
  Checkbox,
  FormControlLabel,
  Alert,
  Tabs,
  Tab,
  CircularProgress,
  Divider,
  IconButton,
  Chip,
} from '@mui/material';
import {
  Close,
  Check,
  CheckCircle,
  Warning,
  SelectAll,
  DeselectOutlined,
} from '@mui/icons-material';
import { OcrApi, type OcrPreviewResponse } from '../lib/api';
import { getFieldLabel } from '../lib/ocrFieldMappings';
import { OcrConfidenceIndicator } from './OcrConfidenceIndicator';
import { useNotificationHelpers } from '../contexts/NotificationContext';
import logger from '../lib/logger';

interface OcrReviewModalProps {
  open: boolean;
  applicationId: number | string;
  onClose: () => void;
  onApply: () => void;
  initialSelectedFields?: Set<string>;
}

type FilterTab = 'all' | 'high' | 'needs_review';

export function OcrReviewModal({
  open,
  applicationId,
  onClose,
  onApply,
  initialSelectedFields,
}: OcrReviewModalProps) {
  const [preview, setPreview] = useState<OcrPreviewResponse | null>(null);
  const [selectedFields, setSelectedFields] = useState<Set<string>>(initialSelectedFields || new Set());
  const [loading, setLoading] = useState(true);
  const [applying, setApplying] = useState(false);
  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const { showSuccess, showError } = useNotificationHelpers();

  // Handle Escape key to close modal
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !applying) {
        onClose();
      }
    };

    if (open) {
      document.addEventListener('keydown', handleEscape);
      return () => document.removeEventListener('keydown', handleEscape);
    }
  }, [open, applying, onClose]);

  useEffect(() => {
    if (open) {
      loadPreview();
    }
  }, [open, applicationId]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadPreview = async () => {
    setLoading(true);
    try {
      const { data } = await OcrApi.getPreview(applicationId);
      setPreview(data);

      // Auto-select high-confidence fields (>= 90%)
      const highConfidenceFields = Object.entries(data.confidence || {})
        .filter(([_, conf]) => (conf as number) >= 90)
        .map(([field]) => field);

      setSelectedFields(new Set(highConfidenceFields));
      logger.debug('OCR_MODAL', 'Preview loaded', {
        totalFields: Object.keys(data.fields).length,
        highConfidenceFields: highConfidenceFields.length,
        warnings: data.warnings.length
      });
    } catch (err: any) {
      logger.error('OCR_MODAL', 'Failed to load preview', { error: err.message });
      showError('Failed to load extracted data', 'Please try again or contact support.');
      onClose();
    } finally {
      setLoading(false);
    }
  };

  const toggleField = (fieldPath: string) => {
    setSelectedFields(prev => {
      const next = new Set(prev);
      if (next.has(fieldPath)) {
        next.delete(fieldPath);
      } else {
        next.add(fieldPath);
      }
      return next;
    });
  };

  const selectAll = () => {
    const visibleFields = getFilteredFields();
    setSelectedFields(prev => {
      const next = new Set(prev);
      visibleFields.forEach(([field]) => next.add(field));
      return next;
    });
  };

  const deselectAll = () => {
    const visibleFields = getFilteredFields();
    setSelectedFields(prev => {
      const next = new Set(prev);
      visibleFields.forEach(([field]) => next.delete(field));
      return next;
    });
  };

  const handleApply = async (useAll: boolean) => {
    if (!preview) return;

    setApplying(true);
    try {
      const fieldsToApply = useAll ? undefined : Array.from(selectedFields);

      logger.info('OCR_MODAL', 'Applying OCR data', {
        useAll,
        fieldCount: fieldsToApply?.length || Object.keys(preview.fields).length
      });

      const { data } = await OcrApi.applyData(applicationId, {
        fields: fieldsToApply
      });

      showSuccess(
        'Data Applied Successfully',
        `${data.appliedCount} field${data.appliedCount !== 1 ? 's' : ''} updated${data.skippedCount > 0 ? `, ${data.skippedCount} skipped` : ''}.`
      );

      onApply();
      onClose();
    } catch (err: any) {
      logger.error('OCR_MODAL', 'Failed to apply OCR data', { error: err.message });
      showError('Failed to apply extracted data', 'Please try again.');
    } finally {
      setApplying(false);
    }
  };

  const getFilteredFields = (): Array<[string, any]> => {
    if (!preview) return [];

    const entries = Object.entries(preview.fields);

    switch (activeTab) {
      case 'high':
        return entries.filter(([field]) => {
          const confidence = preview.confidence[field] || 0;
          return confidence >= 90;
        });
      case 'needs_review':
        return entries.filter(([field]) => {
          const confidence = preview.confidence[field] || 0;
          return confidence < 90;
        });
      default:
        return entries;
    }
  };

  const filteredFields = getFilteredFields();
  const highConfidenceCount = Object.entries(preview?.confidence || {}).filter(([_, conf]) => conf >= 90).length;
  const needsReviewCount = Object.entries(preview?.confidence || {}).filter(([_, conf]) => conf < 90).length;

  return (
    <Dialog
      open={open}
      onClose={applying ? undefined : onClose}
      maxWidth="md"
      fullWidth
      fullScreen={window.innerWidth < 600} // Full screen on mobile
      PaperProps={{
        sx: {
          maxHeight: '90vh'
        }
      }}
      aria-labelledby="ocr-review-dialog-title"
      aria-describedby="ocr-review-dialog-description"
    >
      <DialogTitle id="ocr-review-dialog-title">
        <Stack direction="row" justifyContent="space-between" alignItems="center">
          <Typography variant="h6" fontWeight={600}>
            Review Extracted Data
          </Typography>
          <IconButton 
            onClick={onClose} 
            disabled={applying} 
            size="small"
            aria-label="Close dialog"
          >
            <Close />
          </IconButton>
        </Stack>
      </DialogTitle>

      <DialogContent dividers id="ocr-review-dialog-description">
        {loading ? (
          <Box 
            sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 200 }}
            role="status"
            aria-live="polite"
            aria-label="Loading extracted data"
          >
            <CircularProgress aria-label="Loading" />
          </Box>
        ) : preview ? (
          <Stack spacing={2}>
            {/* Header Info */}
            <Alert 
              severity="info" 
              icon={<CheckCircle aria-label="Information" />}
              role="status"
            >
              <Typography variant="body2">
                We extracted {Object.keys(preview.fields).length} field{Object.keys(preview.fields).length !== 1 ? 's' : ''} from your documents.
                Review the data below and select which fields to use.
              </Typography>
            </Alert>

            {/* Warnings */}
            {preview.warnings.length > 0 && (
              <Alert severity="warning" icon={<Warning />}>
                <Stack spacing={0.5}>
                  {preview.warnings.map((warning, i) => (
                    <Typography key={i} variant="body2">
                      {warning}
                    </Typography>
                  ))}
                </Stack>
              </Alert>
            )}

            {/* Filter Tabs */}
            <Box>
              <Tabs value={activeTab} onChange={(_, v) => setActiveTab(v)}>
                <Tab 
                  label={`All (${Object.keys(preview.fields).length})`} 
                  value="all" 
                />
                <Tab 
                  label={
                    <Stack direction="row" spacing={0.5} alignItems="center">
                      <span>High Confidence</span>
                      <Chip label={highConfidenceCount} size="small" color="success" />
                    </Stack>
                  } 
                  value="high" 
                />
                <Tab 
                  label={
                    <Stack direction="row" spacing={0.5} alignItems="center">
                      <span>Needs Review</span>
                      <Chip label={needsReviewCount} size="small" color="warning" />
                    </Stack>
                  } 
                  value="needs_review" 
                />
              </Tabs>
            </Box>

            {/* Selection Actions */}
            <Stack direction="row" spacing={1} justifyContent="flex-end">
              <Button
                size="small"
                startIcon={<SelectAll />}
                onClick={selectAll}
                disabled={applying}
              >
                Select All
              </Button>
              <Button
                size="small"
                startIcon={<DeselectOutlined />}
                onClick={deselectAll}
                disabled={applying}
              >
                Deselect All
              </Button>
            </Stack>

            <Divider />

            {/* Fields List */}
            <Stack spacing={1.5} sx={{ maxHeight: 400, overflowY: 'auto', pr: 1 }}>
              {filteredFields.length === 0 ? (
                <Alert severity="info">
                  No fields match this filter.
                </Alert>
              ) : (
                filteredFields.map(([fieldPath, value]) => {
                  const confidence = preview.confidence[fieldPath] || 0;
                  const isLowConfidence = confidence < 90;
                  const isSelected = selectedFields.has(fieldPath);

                  return (
                    <Box
                      key={fieldPath}
                      sx={{
                        p: 2,
                        border: '1px solid',
                        borderColor: isSelected ? 'primary.main' : 'divider',
                        borderRadius: 1,
                        bgcolor: isSelected ? 'action.selected' : 'background.paper',
                        cursor: 'pointer',
                        transition: 'all 0.2s',
                        '&:hover': {
                          borderColor: 'primary.main',
                          bgcolor: 'action.hover',
                        },
                      }}
                      onClick={() => toggleField(fieldPath)}
                    >
                      <Stack direction="row" spacing={2} alignItems="flex-start">
                        <FormControlLabel
                          control={
                            <Checkbox
                              checked={isSelected}
                              onChange={() => toggleField(fieldPath)}
                              disabled={applying}
                            />
                          }
                          label=""
                          sx={{ m: 0 }}
                        />
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.5 }}>
                            <Typography variant="subtitle2" fontWeight={600}>
                              {getFieldLabel(fieldPath)}
                            </Typography>
                            <OcrConfidenceIndicator confidence={confidence} />
                            {isLowConfidence && (
                              <Chip
                                icon={<Warning fontSize="small" />}
                                label="Low Confidence"
                                size="small"
                                color="warning"
                                variant="outlined"
                              />
                            )}
                          </Stack>
                          <Typography 
                            variant="body2" 
                            sx={{ 
                              wordBreak: 'break-word',
                              color: isLowConfidence ? 'warning.main' : 'text.primary'
                            }}
                          >
                            {String(value)}
                          </Typography>
                          <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5, display: 'block' }}>
                            Field: {fieldPath}
                          </Typography>
                        </Box>
                      </Stack>
                    </Box>
                  );
                })
              )}
            </Stack>
          </Stack>
        ) : null}
      </DialogContent>

      <DialogActions sx={{ px: 3, py: 2, gap: 1, flexWrap: 'wrap' }}>
        <Button 
          onClick={onClose} 
          disabled={applying}
          aria-label="Cancel and close dialog"
          sx={{ 
            minHeight: 44,
            px: { xs: 2, sm: 1.5 }
          }}
        >
          Cancel
        </Button>
        <Button
          variant="outlined"
          onClick={() => handleApply(false)}
          disabled={applying || selectedFields.size === 0}
          startIcon={applying ? <CircularProgress size={16} /> : <Check />}
          aria-label={`Apply ${selectedFields.size} selected field${selectedFields.size !== 1 ? 's' : ''}`}
          sx={{ 
            minHeight: 44,
            px: { xs: 2, sm: 1.5 }
          }}
        >
          Use Selected ({selectedFields.size})
        </Button>
        <Button
          variant="contained"
          onClick={() => handleApply(true)}
          disabled={applying}
          startIcon={applying ? <CircularProgress size={16} /> : <CheckCircle />}
          aria-label={`Apply all ${Object.keys(preview?.fields || {}).length} fields`}
          sx={{ 
            minHeight: 44,
            px: { xs: 2, sm: 1.5 }
          }}
        >
          {applying ? 'Applying...' : 'Use All'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

