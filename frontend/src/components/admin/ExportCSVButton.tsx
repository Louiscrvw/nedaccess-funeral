import React, { useState } from 'react';
import { Button, CircularProgress, Snackbar, Alert } from '@mui/material';
import { Download } from '@mui/icons-material';
import { AdminApi } from '../../lib/api';

interface ExportCSVButtonProps {
  productKey?: string;
  agentId?: string;
  variant?: 'text' | 'outlined' | 'contained';
  size?: 'small' | 'medium' | 'large';
  fullWidth?: boolean;
}

export const ExportCSVButton: React.FC<ExportCSVButtonProps> = ({ 
  productKey, 
  agentId,
  variant = 'contained',
  size = 'medium',
  fullWidth = false
}) => {
  const [loading, setLoading] = useState(false);
  const [snackbar, setSnackbar] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({
    open: false,
    message: '',
    severity: 'success'
  });

  const handleExport = async () => {
    setLoading(true);

    try {
      const response = await AdminApi.exportApplicationsCSV(productKey, agentId);

      // Get metadata from headers
      const contentDisposition = response.headers['content-disposition'];
      const filenameMatch = contentDisposition?.match(/filename="(.+)"/);
      const filename = filenameMatch ? filenameMatch[1] : `applications_${Date.now()}.csv`;
      
      const productName = response.headers['x-product-name'] || 'Unknown';
      const totalRecords = parseInt(response.headers['x-total-records'] || '0', 10);

      // Create blob and trigger download
      const blob = new Blob([response.data], { type: 'text/csv;charset=utf-8;' });
      const link = document.createElement('a');
      const blobUrl = URL.createObjectURL(blob);
      
      link.setAttribute('href', blobUrl);
      link.setAttribute('download', filename);
      link.style.visibility = 'hidden';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      
      URL.revokeObjectURL(blobUrl);

      // Show success message
      setSnackbar({
        open: true,
        message: `Successfully exported ${totalRecords} application${totalRecords !== 1 ? 's' : ''} from "${productName}"`,
        severity: 'success'
      });
    } catch (err: any) {
      console.error('Export error:', err);
      
      let errorMessage = 'Failed to export CSV';
      
      if (err.response?.status === 404) {
        errorMessage = err.response?.data?.message || 'No applications found to export';
      } else if (err.response?.status === 401) {
        errorMessage = 'Unauthorized. Please log in again.';
      }
      
      setSnackbar({
        open: true,
        message: errorMessage,
        severity: 'error'
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Button
        variant={variant}
        size={size}
        fullWidth={fullWidth}
        onClick={handleExport}
        disabled={loading}
        startIcon={loading ? <CircularProgress size={16} /> : <Download />}
        sx={{
          textTransform: 'none',
          fontWeight: 600,
          ...(variant === 'contained' && {
            background: (t) => t.palette.gradients.primary,
            '&:hover': {
              background: (t) => t.palette.gradients.primary,
              transform: 'translateY(-1px)',
              boxShadow: 4
            }
          })
        }}
      >
        {loading ? 'Exporting...' : 'Export to CSV'}
      </Button>

      <Snackbar
        open={snackbar.open}
        autoHideDuration={6000}
        onClose={() => setSnackbar({ ...snackbar, open: false })}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      >
        <Alert 
          onClose={() => setSnackbar({ ...snackbar, open: false })} 
          severity={snackbar.severity}
          sx={{ width: '100%' }}
        >
          {snackbar.message}
        </Alert>
      </Snackbar>
    </>
  );
};

