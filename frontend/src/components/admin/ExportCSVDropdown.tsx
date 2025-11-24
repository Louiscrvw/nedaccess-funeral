import { useState, type FC, type ReactNode, type ChangeEvent, type FormEvent, type MouseEvent, type KeyboardEvent, type ChangeEventHandler } from 'react';
import { 
  Button, 
  Menu, 
  MenuItem, 
  CircularProgress, 
  Snackbar, 
  Alert,
  Divider,
  ListItemIcon,
  ListItemText
} from '@mui/material';
import { Download, ExpandMore, FolderZip, Description } from '@mui/icons-material';
import { AdminApi } from '../../lib/api';
import { useQuery } from '@tanstack/react-query';

export const ExportCSVDropdown: FC = () => {
  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);
  const [loading, setLoading] = useState(false);
  const [snackbar, setSnackbar] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({
    open: false,
    message: '',
    severity: 'success'
  });

  // Fetch products with applications
  const { data: productsData, isLoading: productsLoading } = useQuery({
    queryKey: ['adminProductsForExport'],
    queryFn: async () => {
      const response = await AdminApi.getProductsForExport();
      return response.data;
    }
  });

  const handleExport = async (productKey?: string, isZip: boolean = false) => {
    setAnchorEl(null);
    setLoading(true);

    try {
      let response;
      if (isZip) {
        response = await AdminApi.exportApplicationsZip();
      } else {
        response = await AdminApi.exportApplicationsCSV(productKey);
      }

      const contentDisposition = response.headers['content-disposition'];
      const filenameMatch = contentDisposition?.match(/filename="(.+)"/);
      const filename = filenameMatch ? filenameMatch[1] : 
        isZip ? `applications_${Date.now()}.zip` : `applications_${Date.now()}.csv`;

      const blob = new Blob([response.data], { 
        type: isZip ? 'application/zip' : 'text/csv;charset=utf-8;' 
      });
      const link = document.createElement('a');
      const blobUrl = URL.createObjectURL(blob);
      
      link.setAttribute('href', blobUrl);
      link.setAttribute('download', filename);
      link.style.visibility = 'hidden';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(blobUrl);

      setSnackbar({
        open: true,
        message: isZip ? 'Successfully exported all products as ZIP' : 'Successfully exported CSV',
        severity: 'success'
      });
    } catch (err: any) {
      console.error('Export error:', err);
      setSnackbar({
        open: true,
        message: err.response?.data?.message || 'Export failed',
        severity: 'error'
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Button
        variant="contained"
        onClick={(e) => setAnchorEl(e.currentTarget)}
        disabled={loading || productsLoading}
        endIcon={loading ? <CircularProgress size={16} /> : <ExpandMore />}
        startIcon={<Download />}
        sx={{
          textTransform: 'none',
          fontWeight: 600,
          background: (t) => t.palette.gradients?.primary || 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
          '&:hover': {
            background: (t) => t.palette.gradients?.primary || 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
            transform: 'translateY(-1px)',
            boxShadow: 4
          }
        }}
      >
        {loading ? 'Exporting...' : 'Export to CSV'}
      </Button>

      <Menu
        anchorEl={anchorEl}
        open={Boolean(anchorEl)}
        onClose={() => setAnchorEl(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        <MenuItem onClick={() => handleExport(undefined, true)}>
          <ListItemIcon>
            <FolderZip fontSize="small" />
          </ListItemIcon>
          <ListItemText>Export All Products (ZIP)</ListItemText>
        </MenuItem>
        <Divider />
        {productsData?.products?.map((product: any) => (
          <MenuItem key={product.key_slug} onClick={() => handleExport(product.key_slug, false)}>
            <ListItemIcon>
              <Description fontSize="small" />
            </ListItemIcon>
            <ListItemText 
              primary={product.name}
              secondary={`${product.application_count} application${product.application_count !== 1 ? 's' : ''}`}
            />
          </MenuItem>
        ))}
      </Menu>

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

