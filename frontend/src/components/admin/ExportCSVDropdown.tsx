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
  ListItemText,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Stack,
  Typography,
  FormControl,
  FormLabel,
  RadioGroup,
  FormControlLabel,
  Radio
} from '@mui/material';
import { Download, ExpandMore, FolderZip, Description, CalendarMonth } from '@mui/icons-material';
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
  const [dateFilterDialog, setDateFilterDialog] = useState<{
    open: boolean;
    productKey: string;
    productName: string;
  }>({
    open: false,
    productKey: '',
    productName: ''
  });
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [planType, setPlanType] = useState<string>('standard');

  // Fetch products with applications
  const { data: productsData, isLoading: productsLoading } = useQuery({
    queryKey: ['adminProductsForExport'],
    queryFn: async () => {
      const response = await AdminApi.getProductsForExport();
      return response.data;
    }
  });

  const handleProductSelect = (productKey: string, productName: string) => {
    setAnchorEl(null);
    
    // For funeral_cover, show date filter dialog
    if (productKey === 'funeral_cover') {
      setDateFilterDialog({
        open: true,
        productKey,
        productName
      });
    } else {
      // For other products, export directly
      handleExport(productKey);
    }
  };

  const handleExport = async (productKey?: string, isZip: boolean = false, fromDate?: string, toDate?: string, planType?: string) => {
    setAnchorEl(null);
    setLoading(true);

    try {
      let response;
      if (isZip) {
        response = await AdminApi.exportApplicationsZip();
      } else {
        response = await AdminApi.exportApplicationsCSV(productKey, undefined, fromDate, toDate, planType);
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
      
      // Try to parse error message
      let errorMessage = 'Export failed';
      if (err.response?.data) {
        try {
          // If response is text (JSON string), parse it
          const errorData = typeof err.response.data === 'string' 
            ? JSON.parse(err.response.data)
            : err.response.data;
          errorMessage = errorData.message || errorData.error || 'Export failed';
        } catch (parseError) {
          // If parsing fails, use the raw data or status text
          errorMessage = err.response.data || err.response.statusText || 'Export failed';
        }
      } else if (err.message) {
        errorMessage = err.message;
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

  const handleDateFilterExport = () => {
    setDateFilterDialog({ open: false, productKey: '', productName: '' });
    handleExport(dateFilterDialog.productKey, false, fromDate, toDate, planType);
    // Reset date filters and plan type
    setFromDate('');
    setToDate('');
    setPlanType('standard');
  };

  const handleCloseDateDialog = () => {
    setDateFilterDialog({ open: false, productKey: '', productName: '' });
    setFromDate('');
    setToDate('');
    setPlanType('standard');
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
          <MenuItem key={product.key_slug} onClick={() => handleProductSelect(product.key_slug, product.name)}>
            <ListItemIcon>
              {product.key_slug === 'funeral_cover' ? <CalendarMonth fontSize="small" /> : <Description fontSize="small" />}
            </ListItemIcon>
            <ListItemText 
              primary={product.name}
              secondary={`${product.application_count} application${product.application_count !== 1 ? 's' : ''}`}
            />
          </MenuItem>
        ))}
      </Menu>

      <Dialog 
        open={dateFilterDialog.open} 
        onClose={handleCloseDateDialog}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>
          Export {dateFilterDialog.productName}
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
            Filter applications by submission date range (optional)
          </Typography>
          <Stack spacing={3}>
            <FormControl component="fieldset">
              <FormLabel component="legend" sx={{ mb: 1 }}>Plan Type</FormLabel>
              <RadioGroup 
                value={planType} 
                onChange={(e) => setPlanType(e.target.value)}
                row
              >
                <FormControlLabel 
                  value="standard" 
                  control={<Radio />} 
                  label="Standard Plans (Individual/Family/Parents)" 
                />
                <FormControlLabel 
                  value="extended" 
                  control={<Radio />} 
                  label="Extended Plans" 
                />
              </RadioGroup>
            </FormControl>
            <TextField
              label="From Date"
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              slotProps={{ inputLabel: { shrink: true } }}
              fullWidth
              helperText="Leave empty to include all applications from the beginning"
            />
            <TextField
              label="To Date"
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              slotProps={{ inputLabel: { shrink: true } }}
              fullWidth
              helperText="Leave empty to include all applications up to today"
              inputProps={{
                min: fromDate || undefined
              }}
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={handleCloseDateDialog} color="inherit">
            Cancel
          </Button>
          <Button 
            onClick={handleDateFilterExport} 
            variant="contained"
            startIcon={<Download />}
          >
            Export CSV
          </Button>
        </DialogActions>
      </Dialog>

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

