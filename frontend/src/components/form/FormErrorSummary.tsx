import { useState } from 'react';
import {
  Alert,
  AlertTitle,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  Collapse,
  Button,
  Box
} from '@mui/material';
import { ExpandMore, ExpandLess } from '@mui/icons-material';
import { formatFieldName } from '../../lib/validationErrorParser';
import type { ParsedValidationError } from '../../lib/validationErrorParser';

interface FormErrorSummaryProps {
  errors: ParsedValidationError | null;
  onFieldClick?: (fieldName: string) => void;
  collapsible?: boolean;
}

/**
 * Form Error Summary Component
 * 
 * Shows all validation errors at the top of a form
 * - General errors shown first
 * - Field errors listed below
 * - Clickable to jump to field (if onFieldClick provided)
 * - Collapsible for long lists
 */
export function FormErrorSummary({ 
  errors, 
  onFieldClick,
  collapsible = true 
}: FormErrorSummaryProps) {
  const [expanded, setExpanded] = useState(true);

  if (!errors || !errors.hasErrors) {
    return null;
  }

  const fieldErrorCount = errors.fieldErrors.size;
  const totalErrors = errors.generalErrors.length + fieldErrorCount;

  const handleFieldClick = (fieldName: string) => {
    if (onFieldClick) {
      onFieldClick(fieldName);
      
      // Try to scroll to the field
      const element = document.querySelector(`[name="${fieldName}"]`) as HTMLElement;
      if (element) {
        element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        element.focus();
      }
    }
  };

  return (
    <Alert 
      severity="error" 
      sx={{ mb: 2 }}
      action={
        collapsible && totalErrors > 3 ? (
          <Button
            size="small"
            onClick={() => setExpanded(!expanded)}
            endIcon={expanded ? <ExpandLess /> : <ExpandMore />}
          >
            {expanded ? 'Hide' : 'Show'}
          </Button>
        ) : null
      }
    >
      <AlertTitle>
        {totalErrors} {totalErrors === 1 ? 'Error' : 'Errors'} Found
      </AlertTitle>

      <Collapse in={expanded || !collapsible}>
        <Box>
          {/* General Errors */}
          {errors.generalErrors.length > 0 && (
            <List dense disablePadding>
              {errors.generalErrors.map((error, index) => (
                <ListItem key={`general-${index}`} disablePadding>
                  <ListItemText
                    primary={error}
                    primaryTypographyProps={{
                      variant: 'body2',
                      color: 'error.dark'
                    }}
                  />
                </ListItem>
              ))}
            </List>
          )}

          {/* Field Errors */}
          {fieldErrorCount > 0 && (
            <List dense disablePadding>
              {Array.from(errors.fieldErrors.entries()).map(([field, messages]) => (
                <ListItem key={field} disablePadding>
                  {onFieldClick ? (
                    <ListItemButton
                      onClick={() => handleFieldClick(field)}
                      sx={{ py: 0.5, px: 0 }}
                    >
                      <ListItemText
                        primary={`${formatFieldName(field)}: ${messages[0]}`}
                        primaryTypographyProps={{
                          variant: 'body2',
                          color: 'error.dark'
                        }}
                      />
                    </ListItemButton>
                  ) : (
                    <ListItemText
                      primary={`${formatFieldName(field)}: ${messages[0]}`}
                      primaryTypographyProps={{
                        variant: 'body2',
                        color: 'error.dark'
                      }}
                    />
                  )}
                </ListItem>
              ))}
            </List>
          )}
        </Box>
      </Collapse>
    </Alert>
  );
}

