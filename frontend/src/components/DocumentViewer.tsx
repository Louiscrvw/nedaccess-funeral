import { 
  Dialog, 
  DialogContent, 
  DialogTitle, 
  IconButton, 
  Box, 
  Typography, 
  CircularProgress,
  Alert,
  Button,
  Stack
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import DownloadIcon from '@mui/icons-material/Download';
import { useState } from 'react';

interface DocumentViewerProps {
  open: boolean;
  onClose: () => void;
  documentId: number;
  documentName: string;
  mimeType: string;
  onViewDocument: (documentId: number) => Promise<Blob>;
}

export function DocumentViewer({ 
  open, 
  onClose, 
  documentId, 
  documentName, 
  mimeType, 
  onViewDocument 
}: DocumentViewerProps) {
  const [documentUrl, setDocumentUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleView = async () => {
    setLoading(true);
    setError(null);
    
    try {
      const blob = await onViewDocument(documentId);
      const url = URL.createObjectURL(blob);
      setDocumentUrl(url);
    } catch (err) {
      setError('Failed to load document. Please try again.');
      console.error('Document loading error:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    if (documentUrl) {
      URL.revokeObjectURL(documentUrl);
      setDocumentUrl(null);
    }
    setError(null);
    onClose();
  };

  const handleDownload = () => {
    if (documentUrl) {
      const link = document.createElement('a');
      link.href = documentUrl;
      link.download = documentName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  };

  const isImage = mimeType.startsWith('image/');
  const isPdf = mimeType === 'application/pdf';

  return (
    <Dialog 
      open={open} 
      onClose={handleClose}
      maxWidth="lg"
      fullWidth
      PaperProps={{
        sx: {
          maxHeight: '90vh',
          height: '90vh'
        }
      }}
    >
      <DialogTitle sx={{ 
        display: 'flex', 
        justifyContent: 'space-between', 
        alignItems: 'center',
        pb: 1
      }}>
        <Typography variant="h6" sx={{ fontWeight: 600 }}>
          {documentName}
        </Typography>
        <Box sx={{ display: 'flex', gap: 1 }}>
          {documentUrl && (
            <Button
              startIcon={<DownloadIcon />}
              onClick={handleDownload}
              size="small"
              variant="outlined"
            >
              Download
            </Button>
          )}
          <IconButton onClick={handleClose} size="small">
            <CloseIcon />
          </IconButton>
        </Box>
      </DialogTitle>
      
      <DialogContent sx={{ p: 0, display: 'flex', flexDirection: 'column' }}>
        {loading && (
          <Box sx={{ 
            display: 'flex', 
            justifyContent: 'center', 
            alignItems: 'center', 
            height: '100%',
            flexDirection: 'column',
            gap: 2
          }}>
            <CircularProgress />
            <Typography variant="body2" color="text.secondary">
              Loading document...
            </Typography>
          </Box>
        )}
        
        {error && (
          <Box sx={{ p: 3 }}>
            <Alert severity="error" sx={{ mb: 2 }}>
              {error}
            </Alert>
            <Button variant="contained" onClick={handleView}>
              Try Again
            </Button>
          </Box>
        )}
        
        {!loading && !error && !documentUrl && (
          <Box sx={{ 
            display: 'flex', 
            justifyContent: 'center', 
            alignItems: 'center', 
            height: '100%',
            flexDirection: 'column',
            gap: 2,
            p: 3
          }}>
            <Typography variant="h6" color="text.secondary">
              Ready to view document
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', mb: 2 }}>
              Click the button below to load and view your document
            </Typography>
            <Button 
              variant="contained" 
              onClick={handleView}
              size="large"
              sx={{
                background: (t) => t.palette.gradients.primary,
                '&:hover': {
                  background: (t) => t.palette.gradients.primary,
                }
              }}
            >
              View Document
            </Button>
          </Box>
        )}
        
        {documentUrl && (
          <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            {isImage ? (
              <Box sx={{ 
                flex: 1, 
                display: 'flex', 
                justifyContent: 'center', 
                alignItems: 'center',
                p: 2,
                bgcolor: 'grey.50'
              }}>
                <img 
                  src={documentUrl} 
                  alt={documentName}
                  style={{ 
                    maxWidth: '100%', 
                    maxHeight: '100%', 
                    objectFit: 'contain',
                    borderRadius: 8
                  }}
                />
              </Box>
            ) : isPdf ? (
              <Box sx={{ flex: 1, height: '100%' }}>
                <iframe
                  src={documentUrl}
                  style={{ 
                    width: '100%', 
                    height: '100%', 
                    border: 'none',
                    borderRadius: 8
                  }}
                  title={documentName}
                />
              </Box>
            ) : (
              <Box sx={{ 
                flex: 1, 
                display: 'flex', 
                justifyContent: 'center', 
                alignItems: 'center',
                p: 3,
                flexDirection: 'column',
                gap: 2
              }}>
                <Typography variant="h6" color="text.secondary">
                  Document Preview Not Available
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center' }}>
                  This document type cannot be previewed in the browser.
                </Typography>
                <Stack direction="row" spacing={2}>
                  <Button 
                    variant="outlined" 
                    onClick={handleDownload}
                    startIcon={<DownloadIcon />}
                  >
                    Download to View
                  </Button>
                  <Button 
                    variant="contained" 
                    onClick={() => window.open(documentUrl, '_blank')}
                  >
                    Open in New Tab
                  </Button>
                </Stack>
              </Box>
            )}
          </Box>
        )}
      </DialogContent>
    </Dialog>
  );
}
