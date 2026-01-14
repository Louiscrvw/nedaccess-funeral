import { Box, Button, Stack, Typography } from '@mui/material';
import { PictureAsPdf, OpenInNew } from '@mui/icons-material';

interface DocumentPreviewProps {
  preview: string;
  mimeType: string;
  alt: string;
  maxHeight?: number;
}

export function DocumentPreview({ preview, mimeType, alt, maxHeight = 300 }: DocumentPreviewProps) {
  // Safety check for missing preview
  if (!preview) {
    return null;
  }
  
  const isPdf = mimeType === 'application/pdf';

  if (isPdf) {
    return (
      <Box sx={{ mb: 2, borderRadius: 2, overflow: 'hidden', boxShadow: 2 }}>
        <Stack spacing={2} alignItems="center" sx={{ p: 3, bgcolor: 'grey.50' }}>
          <PictureAsPdf sx={{ fontSize: 60, color: 'error.main' }} />
          <Typography variant="body1" fontWeight={600}>
            PDF Document
          </Typography>
          <Stack direction="row" spacing={1}>
            <Button
              variant="contained"
              startIcon={<OpenInNew />}
              onClick={() => window.open(preview, '_blank')}
              size="small"
            >
              Open PDF
            </Button>
            <Button
              variant="outlined"
              href={preview}
              download={`${alt}.pdf`}
              size="small"
            >
              Download
            </Button>
          </Stack>
        </Stack>
        
        {/* Embedded PDF viewer for desktop */}
        <Box 
          sx={{ 
            display: { xs: 'none', md: 'block' },
            width: '100%',
            height: maxHeight,
            border: '1px solid',
            borderColor: 'divider'
          }}
        >
          <embed
            src={preview}
            type="application/pdf"
            width="100%"
            height="100%"
            style={{ border: 'none' }}
          />
        </Box>
      </Box>
    );
  }

  // Image preview (existing behavior)
  return (
    <Box sx={{ mb: 2, borderRadius: 2, overflow: 'hidden', boxShadow: 2 }}>
      <img
        src={preview}
        alt={alt}
        style={{
          width: '100%',
          maxHeight: maxHeight,
          objectFit: 'contain',
          display: 'block'
        }}
        onError={(e) => {
          console.error('DocumentPreview: Failed to load image', { preview, mimeType, alt });
          // Show broken image indicator
          const target = e.target as HTMLImageElement;
          target.style.display = 'none';
        }}
      />
    </Box>
  );
}

