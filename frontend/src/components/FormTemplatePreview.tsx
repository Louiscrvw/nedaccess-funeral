/**
 * FormTemplatePreview - Modal for previewing form before submission
 * Includes print/download functionality
 */

import { Dialog, DialogContent, DialogActions, Button, Box, IconButton, AppBar, Toolbar, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import PrintIcon from '@mui/icons-material/Print';
import { FormDocument, type FormDocumentProps } from './FormDocument';

export interface FormTemplatePreviewProps extends FormDocumentProps {
  open: boolean;
  onClose: () => void;
  onConfirmSubmit: () => void;
  isSubmitting?: boolean;
}

export function FormTemplatePreview({
  open,
  onClose,
  onConfirmSubmit,
  isSubmitting,
  ...documentProps
}: FormTemplatePreviewProps) {

  const handlePrint = () => {
    window.print();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="md"
      fullWidth
      fullScreen
      PaperProps={{
        sx: {
          bgcolor: '#f5f5f5',
        },
      }}
    >
      {/* App Bar with Actions */}
      <AppBar
        position="sticky"
        color="inherit"
        elevation={1}
        sx={{
          '@media print': {
            display: 'none',
          },
        }}
      >
        <Toolbar>
          <Typography variant="h6" sx={{ flex: 1 }}>
            Review Your Application
          </Typography>
          <Button
            startIcon={<PrintIcon />}
            onClick={handlePrint}
            sx={{ mr: 2 }}
          >
            Print / Save as PDF
          </Button>
          <IconButton edge="end" color="inherit" onClick={onClose} aria-label="close">
            <CloseIcon />
          </IconButton>
        </Toolbar>
      </AppBar>

      {/* Document Content */}
      <DialogContent
        sx={{
          p: 4,
          '@media print': {
            p: 0,
          },
        }}
      >
        <Box
          sx={{
            bgcolor: 'white',
            boxShadow: '0 2px 8px rgba(0,0,0,0.1)',
            p: 4,
            borderRadius: 1,
            '@media print': {
              boxShadow: 'none',
              p: 0,
              borderRadius: 0,
            },
          }}
        >
          <FormDocument {...documentProps} hidePrintButton />
        </Box>
      </DialogContent>

      {/* Action Buttons */}
      <DialogActions
        sx={{
          p: 2,
          gap: 2,
          borderTop: '1px solid #e0e0e0',
          '@media print': {
            display: 'none',
          },
        }}
      >
        <Box sx={{ flex: 1 }}>
          <Typography variant="body2" color="text.secondary" sx={{ px: 2 }}>
            Please review your information carefully before submitting.
          </Typography>
        </Box>
        <Button onClick={onClose} disabled={isSubmitting}>
          Go Back
        </Button>
        <Button
          variant="contained"
          onClick={onConfirmSubmit}
          disabled={isSubmitting}
          size="large"
        >
          {isSubmitting ? 'Submitting...' : 'Confirm and Submit'}
        </Button>
      </DialogActions>

      {/* Print Styles */}
      <style>{`
        @media print {
          @page {
            size: A4;
            margin: 20mm;
          }
          
          body {
            print-color-adjust: exact;
            -webkit-print-color-adjust: exact;
          }
        }
      `}</style>
    </Dialog>
  );
}

