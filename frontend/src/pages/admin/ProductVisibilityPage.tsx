import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Box,
  Typography,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  Switch,
  FormControl,
  Select,
  MenuItem,
  Chip,
  Alert,
  CircularProgress,
} from '@mui/material';
import { AdminApi } from '../../lib/api';
import { useNotificationHelpers } from '../../contexts/NotificationContext';
import AdminLayout from '../../components/AdminLayout';

export function ProductVisibilityPage() {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useNotificationHelpers();

  const productsQuery = useQuery({
    queryKey: ['admin', 'products', 'visibility'],
    queryFn: async () => {
      // TODO: Implement AdminApi.getProductVisibility()
      return { products: [] };
      // const response = await AdminApi.getProductVisibility();
      // return response.data;
    },
  });

  const updateMutation = useMutation({
    mutationFn: async (params: {
      id: number;
      target_audience: string;
      show_in_listing?: boolean;
      is_active?: boolean;
    }) => {
      // TODO: Implement AdminApi.updateProductVisibility()
      console.log('TODO: Update product visibility', params);
      // await AdminApi.updateProductVisibility(params.id, {
      //   target_audience: params.target_audience,
      //   show_in_listing: params.show_in_listing,
      //   is_active: params.is_active,
      // });
    },
    onSuccess: () => {
      showSuccess('Success', 'Product visibility updated successfully');
      queryClient.invalidateQueries({ queryKey: ['admin', 'products', 'visibility'] });
      queryClient.invalidateQueries({ queryKey: ['products'] }); // Refresh products list
    },
    onError: (error: any) => {
      showError('Error', error?.response?.data?.message || 'Failed to update product visibility');
    },
  });

  const handleAudienceChange = (product: any, audience: string) => {
    updateMutation.mutate({
      id: Number(product.id),
      target_audience: audience,
    });
  };

  const handleListingToggle = (product: any, listed: boolean) => {
    updateMutation.mutate({
      id: Number(product.id),
      target_audience: product.target_audience || 'both',
      show_in_listing: listed,
    });
  };

  const handleActiveToggle = (product: any, active: boolean) => {
    updateMutation.mutate({
      id: Number(product.id),
      target_audience: product.target_audience || 'both',
      is_active: active,
    });
  };

  const products = productsQuery.data?.products || [];

  if (productsQuery.isLoading) {
    return (
      <AdminLayout>
        <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 400 }}>
          <CircularProgress />
        </Box>
      </AdminLayout>
    );
  }

  if (productsQuery.isError) {
    return (
      <AdminLayout>
        <Box sx={{ p: 3 }}>
          <Alert severity="error">Failed to load products. Please try again.</Alert>
        </Box>
      </AdminLayout>
    );
  }

  return (
    <AdminLayout>
      <Box sx={{ p: 3 }}>
      <Typography variant="h4" sx={{ mb: 1 }}>
        Product Visibility Management
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
        Control which products are visible to users, agents, or both. Changes take effect immediately.
      </Typography>

      <Alert severity="info" sx={{ mb: 3 }}>
        <strong>Target Audience:</strong> User Only (visible to all users) | Agent Only (visible to agents/admins/ops only) | Both (visible to everyone)
      </Alert>

      <TableContainer component={Paper}>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell>Product Name</TableCell>
              <TableCell>Product Key</TableCell>
              <TableCell>Target Audience</TableCell>
              <TableCell align="center">Show in Listing</TableCell>
              <TableCell align="center">Active</TableCell>
              <TableCell>Status</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {products.map((product: any) => (
              <TableRow key={product.id} hover>
                <TableCell>
                  <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                    {product.name}
                  </Typography>
                  {product.short_description && (
                    <Typography variant="body2" color="text.secondary" sx={{ fontSize: '0.75rem' }}>
                      {product.short_description}
                    </Typography>
                  )}
                </TableCell>
                <TableCell>
                  <code style={{ 
                    fontSize: '0.75rem', 
                    padding: '2px 6px', 
                    backgroundColor: '#f5f5f5', 
                    borderRadius: 4 
                  }}>
                    {product.product_key}
                  </code>
                </TableCell>
                <TableCell>
                  <FormControl size="small" sx={{ minWidth: 120 }}>
                    <Select
                      value={product.target_audience || 'both'}
                      onChange={(e) => handleAudienceChange(product, e.target.value)}
                      disabled={updateMutation.isPending}
                    >
                      <MenuItem value="user">User Only</MenuItem>
                      <MenuItem value="agent">Agent Only</MenuItem>
                      <MenuItem value="both">Both</MenuItem>
                    </Select>
                  </FormControl>
                </TableCell>
                <TableCell align="center">
                  <Switch
                    checked={Boolean(product.show_in_listing)}
                    onChange={(e) => handleListingToggle(product, e.target.checked)}
                    disabled={updateMutation.isPending}
                    color="primary"
                  />
                </TableCell>
                <TableCell align="center">
                  <Switch
                    checked={Boolean(product.is_active)}
                    onChange={(e) => handleActiveToggle(product, e.target.checked)}
                    disabled={updateMutation.isPending}
                    color="primary"
                  />
                </TableCell>
                <TableCell>
                  {product.is_active && product.show_in_listing ? (
                    <Chip label="Visible" color="success" size="small" />
                  ) : (
                    <Chip label="Hidden" color="secondary" size="small" />
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>

      {products.length === 0 && (
        <Box sx={{ textAlign: 'center', py: 4 }}>
          <Typography color="text.secondary">No products found</Typography>
        </Box>
      )}
    </Box>
    </AdminLayout>
  );
}
