import React, { useEffect } from 'react';
import {
  Card,
  CardContent,
  Typography,
  Box,
  Button,
  Stack,
  Chip,
  Divider,
  Alert,
  Tooltip,
} from '@mui/material';
import {
  AutoAwesome,
  Check,
  Close,
  Info,
} from '@mui/icons-material';
import { getFieldLabel } from '../lib/ocrFieldMappings';
import { OcrConfidenceIndicator } from './OcrConfidenceIndicator';

export interface OcrSuggestion {
  formFieldKey: string;
  value: any;
  confidence?: number;
  source: string;
}

interface OcrSuggestionsPanelProps {
  suggestions: Record<string, OcrSuggestion>;
  currentValues: Record<string, any>;
  onApplySingle: (fieldKey: string, value: any) => void;
  onApplyAll: () => void;
  onDismissAll: () => void;
  showDetailedReview?: boolean; // New prop for detailed review option
  onOpenDetailedReview?: () => void; // New callback to open modal
}

export function OcrSuggestionsPanel({
  suggestions,
  currentValues,
  onApplySingle,
  onApplyAll,
  onDismissAll,
  showDetailedReview = false,
  onOpenDetailedReview,
}: OcrSuggestionsPanelProps) {
  const suggestionCount = Object.keys(suggestions).length;
  const suggestionKeys = Object.keys(suggestions);

  // Handle Escape key to dismiss
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onDismissAll();
      }
    };

    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [onDismissAll]);

  const handleKeyNavigation = (e: KeyboardEvent, index: number) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const nextIndex = Math.min(index + 1, suggestionKeys.length - 1);
      const nextElement = document.querySelector(`[data-suggestion-index="${nextIndex}"]`) as HTMLElement;
      nextElement?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prevIndex = Math.max(index - 1, 0);
      const prevElement = document.querySelector(`[data-suggestion-index="${prevIndex}"]`) as HTMLElement;
      prevElement?.focus();
    }
  };

  if (suggestionCount === 0) {
    return null;
  }

  return (
    <Card
      sx={{
        mb: 3,
        border: '2px solid',
        borderColor: 'info.main',
        boxShadow: 3,
        position: { xs: 'relative', md: 'sticky' },
        top: { md: 16 },
        maxHeight: { xs: 'none', md: 'calc(100vh - 100px)' },
        overflow: { xs: 'visible', md: 'auto' },
      }}
      role="region"
      aria-label="OCR Suggestions"
      aria-live="polite"
    >
      <CardContent>
        <Stack spacing={2}>
          {/* Header */}
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Stack direction="row" spacing={1.5} alignItems="center">
              <AutoAwesome color="info" sx={{ fontSize: 28 }} />
              <Box>
                <Typography variant="h6" fontWeight={600}>
                  OCR Suggestions Available
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {suggestionCount} field{suggestionCount !== 1 ? 's' : ''} extracted from your document
                </Typography>
              </Box>
            </Stack>
            <Chip
              icon={<Info />}
              label={`${suggestionCount} suggestion${suggestionCount !== 1 ? 's' : ''}`}
              color="info"
              variant="outlined"
            />
          </Stack>

          <Alert severity="info" sx={{ py: 0.5 }}>
            Review the suggested values below. You can apply them individually or all at once.
          </Alert>

          <Divider />

          {/* Suggestions List */}
          <Stack 
            spacing={{ xs: 1, sm: 1.5 }}
            role="list"
            aria-label="Suggestion list"
          >
            {Object.entries(suggestions).map(([fieldKey, suggestion], index) => (
              <SuggestionRow
                key={fieldKey}
                fieldKey={fieldKey}
                suggestion={suggestion}
                currentValue={currentValues[fieldKey]}
                onApply={(value) => onApplySingle(fieldKey, value)}
                index={index}
                onKeyDown={(e) => handleKeyNavigation(e, index)}
              />
            ))}
          </Stack>
          
          {/* Screen reader announcement */}
          <Box className="sr-only" aria-live="polite" aria-atomic="true">
            {suggestionCount} OCR suggestion{suggestionCount !== 1 ? 's' : ''} available. 
            Use arrow keys to navigate, Enter or Space to apply, Escape to dismiss all.
          </Box>

          <Divider />

          {/* Action Buttons */}
          <Stack 
            direction={{ xs: 'column', sm: 'row' }} 
            spacing={2} 
            sx={{ pt: 1 }}
            role="group"
            aria-label="Suggestion actions"
          >
            <Button
              variant="contained"
              startIcon={<Check />}
              onClick={onApplyAll}
              fullWidth
              sx={{ 
                flex: 1,
                minHeight: 44,
                px: { xs: 2, sm: 1.5 },
                fontSize: { xs: '0.9375rem', sm: '0.875rem' }
              }}
              aria-label={`Apply all ${suggestionCount} suggestions`}
            >
              Apply All Suggestions
            </Button>
            {showDetailedReview && onOpenDetailedReview && (
              <Button
                variant="outlined"
                color="info"
                startIcon={<Info />}
                onClick={onOpenDetailedReview}
                fullWidth
                sx={{ 
                  flex: 1,
                  minHeight: 44,
                  px: { xs: 2, sm: 1.5 },
                  fontSize: { xs: '0.9375rem', sm: '0.875rem' }
                }}
                aria-label="Review all suggestions in detail"
              >
                Review All in Detail
              </Button>
            )}
            <Button
              variant="outlined"
              startIcon={<Close />}
              onClick={onDismissAll}
              fullWidth
              sx={{ 
                flex: 1,
                minHeight: 44,
                px: { xs: 2, sm: 1.5 },
                fontSize: { xs: '0.9375rem', sm: '0.875rem' }
              }}
              aria-label="Dismiss all suggestions"
            >
              Dismiss All
            </Button>
          </Stack>
        </Stack>
      </CardContent>
    </Card>
  );
}

interface SuggestionRowProps {
  fieldKey: string;
  suggestion: OcrSuggestion;
  currentValue: any;
  onApply: (value: any) => void;
  index: number;
  onKeyDown: (e: KeyboardEvent) => void;
}

function SuggestionRow({ 
  fieldKey, 
  suggestion, 
  currentValue, 
  onApply,
  index,
  onKeyDown
}: SuggestionRowProps) {
  const hasCurrentValue = currentValue !== undefined && currentValue !== null && currentValue !== '';
  const isDifferent = hasCurrentValue && currentValue !== suggestion.value;
  
  const handleKeyPress = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onApply(suggestion.value);
    } else {
      onKeyDown(e as any);
    }
  };
  
  return (
    <Box
      tabIndex={0}
      role="listitem"
      data-suggestion-index={index}
      onKeyDown={handleKeyPress}
      aria-label={`Suggestion for ${getFieldLabel(fieldKey)}: ${suggestion.value}${suggestion.confidence ? `, ${suggestion.confidence.toFixed(0)}% confidence` : ''}`}
      sx={{
        p: { xs: 1.5, sm: 2 },
        borderRadius: 1,
        bgcolor: 'info.50',
        border: '1px solid',
        borderColor: 'info.200',
        transition: 'all 0.2s',
        cursor: 'pointer',
        '&:hover': {
          bgcolor: 'info.100',
          borderColor: 'info.main',
        },
        '&:focus': {
          outline: '2px solid',
          outlineColor: 'primary.main',
          outlineOffset: 2,
          bgcolor: 'info.100',
        },
      }}
    >
      <Stack 
        direction={{ xs: 'column', sm: 'row' }} 
        spacing={2} 
        alignItems={{ xs: 'stretch', sm: 'center' }}
        justifyContent="space-between"
      >
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.5 }}>
            <Typography variant="subtitle2" fontWeight={600}>
              {getFieldLabel(fieldKey)}
            </Typography>
            {suggestion.confidence !== undefined && (
              <OcrConfidenceIndicator confidence={suggestion.confidence} />
            )}
          </Stack>

          {hasCurrentValue && (
            <Box sx={{ mb: 1 }}>
              <Typography variant="caption" color="text.secondary">
                Current value:
              </Typography>
              <Typography variant="body2" sx={{ 
                fontStyle: isDifferent ? 'italic' : 'normal',
                color: isDifferent ? 'text.secondary' : 'text.primary',
                textDecoration: isDifferent ? 'line-through' : 'none',
              }}>
                {String(currentValue)}
              </Typography>
            </Box>
          )}

          <Box>
            <Typography variant="caption" color="success.dark" fontWeight={600}>
              Suggested value:
            </Typography>
            <Typography variant="body1" fontWeight={500} color="success.dark">
              {String(suggestion.value)}
            </Typography>
          </Box>

          {suggestion.source && (
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
              Source: {suggestion.source}
            </Typography>
          )}
        </Box>

        <Box sx={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
          <Tooltip title="Apply this suggestion">
            <Button
              variant="contained"
              size="small"
              color="success"
              onClick={(e) => {
                e.stopPropagation();
                onApply(suggestion.value);
              }}
              sx={{ 
                minWidth: { xs: '100%', sm: 100 },
                minHeight: 44,
                whiteSpace: 'nowrap',
                px: { xs: 2, sm: 1.5 },
                fontSize: { xs: '0.9375rem', sm: '0.875rem' }
              }}
              aria-label={`Apply suggestion for ${getFieldLabel(fieldKey)}`}
              aria-describedby={`suggestion-confidence-${index}`}
            >
              Apply
            </Button>
          </Tooltip>
        </Box>
      </Stack>
    </Box>
  );
}

