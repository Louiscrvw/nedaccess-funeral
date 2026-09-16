import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, useEffect } from 'react';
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
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Stack,
  TextField,
  Tab,
  Tabs,
  List,
  ListItem,
  ListItemText,
  IconButton,
} from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import AddIcon from '@mui/icons-material/Add';
import { AdminApi, api } from '../../lib/api';
import { useNotificationHelpers } from '../../contexts/NotificationContext';
import AdminLayout from '../../components/AdminLayout';
import { formatDateDMY } from '../../lib/date';

// ─── Main Page ──────────────────────────────────────────────────────────────────

export function ProductConfigurationPage() {
  const [activeTab, setActiveTab] = useState(0);

  return (
    <AdminLayout>
      <Box sx={{ p: { xs: 1, sm: 3 } }}>
        <Typography variant="h4" sx={{ mb: 1 }}>
          Product Configuration
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Manage product visibility, access controls, and email notification settings.
        </Typography>

        <Box sx={{ borderBottom: 1, borderColor: 'divider', mb: 3 }}>
          <Tabs value={activeTab} onChange={(_, v) => setActiveTab(v)}>
            <Tab label="Visibility & Access" />
            <Tab label="Email Notifications" />
          </Tabs>
        </Box>

        {activeTab === 0 && <VisibilityTab />}
        {activeTab === 1 && <EmailNotificationsTab />}
      </Box>
    </AdminLayout>
  );
}

// ─── Tab 1: Visibility & Access ─────────────────────────────────────────────────

function VisibilityTab() {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useNotificationHelpers();

  const [accessDialogOpen, setAccessDialogOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<any>(null);

  const productsQuery = useQuery({
    queryKey: ['admin', 'products', 'visibility'],
    queryFn: async () => {
      const response = await AdminApi.getProductVisibility();
      return response.data;
    },
  });

  const updateMutation = useMutation({
    mutationFn: async (params: {
      id: number;
      target_audience: string;
      show_in_listing?: boolean;
      is_active?: boolean;
    }) => {
      await AdminApi.updateProductVisibility(params.id, {
        target_audience: params.target_audience,
        show_in_listing: params.show_in_listing,
        is_active: params.is_active,
      });
    },
    onSuccess: () => {
      showSuccess('Success', 'Product visibility updated successfully');
      queryClient.invalidateQueries({ queryKey: ['admin', 'products', 'visibility'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
    },
    onError: (error: any) => {
      showError('Error', error?.response?.data?.message || 'Failed to update product visibility');
    },
  });

  const handleAudienceChange = (product: any, audience: string) => {
    updateMutation.mutate({ id: Number(product.id), target_audience: audience });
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
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 400 }}>
        <CircularProgress />
      </Box>
    );
  }

  if (productsQuery.isError) {
    return <Alert severity="error">Failed to load products. Please try again.</Alert>;
  }

  return (
    <>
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
              <TableCell align="center">OPS User Access</TableCell>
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
                  <code style={{ fontSize: '0.75rem', padding: '2px 6px', backgroundColor: '#f5f5f5', borderRadius: 4 }}>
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
                <TableCell align="center">
                  <Button
                    size="small"
                    variant="outlined"
                    color="secondary"
                    onClick={() => {
                      setSelectedProduct(product);
                      setAccessDialogOpen(true);
                    }}
                  >
                    Manage OPS Users
                  </Button>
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

      <OpsUserAccessDialog
        open={accessDialogOpen}
        product={selectedProduct}
        onClose={() => {
          setAccessDialogOpen(false);
          setSelectedProduct(null);
        }}
      />
    </>
  );
}

// ─── Tab 2: Email Notifications ─────────────────────────────────────────────────

function EmailNotificationsTab() {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useNotificationHelpers();

  const [emailDialogOpen, setEmailDialogOpen] = useState(false);
  const [emailDialogProduct, setEmailDialogProduct] = useState<any>(null);
  const [emailDialogSettingKey, setEmailDialogSettingKey] = useState<string>('');
  const [emailDialogTitle, setEmailDialogTitle] = useState('');

  const notifQuery = useQuery({
    queryKey: ['admin', 'products', 'notification-settings'],
    queryFn: async () => {
      const response = await AdminApi.getProductNotificationSettings();
      return response.data;
    },
  });

  const toggleMutation = useMutation({
    mutationFn: async (params: { productId: number; enabled: boolean }) => {
      await api.put(`/admin/products/${params.productId}/settings/backoffice_submission_enabled`, {
        value: params.enabled ? 'true' : 'false',
      });
    },
    onSuccess: () => {
      showSuccess('Success', 'Notification setting updated');
      queryClient.invalidateQueries({ queryKey: ['admin', 'products', 'notification-settings'] });
    },
    onError: (error: any) => {
      showError('Error', error?.response?.data?.message || 'Failed to update setting');
    },
  });

  const openEmailDialog = (product: any, settingKey: string, title: string) => {
    setEmailDialogProduct(product);
    setEmailDialogSettingKey(settingKey);
    setEmailDialogTitle(title);
    setEmailDialogOpen(true);
  };

  const products = notifQuery.data?.products || [];

  if (notifQuery.isLoading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 400 }}>
        <CircularProgress />
      </Box>
    );
  }

  if (notifQuery.isError) {
    return <Alert severity="error">Failed to load notification settings. Please try again.</Alert>;
  }

  return (
    <>
      <Alert severity="info" sx={{ mb: 3 }}>
        Configure which email notifications are sent when applications are submitted or enter credit review. Each product can have its own recipient list.
      </Alert>

      <TableContainer component={Paper}>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell>Product</TableCell>
              <TableCell align="center">Submission Notification</TableCell>
              <TableCell>Submission Emails</TableCell>
              <TableCell>Credit Team Emails</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {products.map((product: any) => (
              <TableRow key={product.id} hover>
                <TableCell>
                  <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                    {product.name}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {product.product_key}
                  </Typography>
                </TableCell>
                <TableCell align="center">
                  <Switch
                    checked={Boolean(product.backoffice_submission_enabled)}
                    onChange={(e) =>
                      toggleMutation.mutate({
                        productId: Number(product.id),
                        enabled: e.target.checked,
                      })
                    }
                    disabled={toggleMutation.isPending}
                    color="primary"
                  />
                </TableCell>
                <TableCell>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <Chip
                      label={`${product.backoffice_submission_emails?.length || 0} recipient(s)`}
                      size="small"
                      color={product.backoffice_submission_emails?.length ? 'primary' : 'default'}
                      variant="outlined"
                    />
                    <Button
                      size="small"
                      variant="outlined"
                      onClick={() =>
                        openEmailDialog(product, 'backoffice_submission_emails', 'Submission Notification Emails')
                      }
                    >
                      Configure
                    </Button>
                  </Stack>
                </TableCell>
                <TableCell>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <Chip
                      label={`${product.credit_team_emails?.length || 0} recipient(s)`}
                      size="small"
                      color={product.credit_team_emails?.length ? 'primary' : 'default'}
                      variant="outlined"
                    />
                    <Button
                      size="small"
                      variant="outlined"
                      onClick={() =>
                        openEmailDialog(product, 'credit_team_emails', 'Credit Team Emails')
                      }
                    >
                      Configure
                    </Button>
                  </Stack>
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

      <EmailListDialog
        open={emailDialogOpen}
        title={emailDialogTitle}
        product={emailDialogProduct}
        settingKey={emailDialogSettingKey}
        initialEmails={
          emailDialogProduct
            ? emailDialogSettingKey === 'backoffice_submission_emails'
              ? emailDialogProduct.backoffice_submission_emails || []
              : emailDialogProduct.credit_team_emails || []
            : []
        }
        onClose={() => {
          setEmailDialogOpen(false);
          setEmailDialogProduct(null);
        }}
        onSaved={() => {
          queryClient.invalidateQueries({ queryKey: ['admin', 'products', 'notification-settings'] });
        }}
      />
    </>
  );
}

// ─── Reusable Email List Dialog ─────────────────────────────────────────────────

interface EmailListDialogProps {
  open: boolean;
  title: string;
  product: any;
  settingKey: string;
  initialEmails: string[];
  onClose: () => void;
  onSaved: () => void;
}

function EmailListDialog({ open, title, product, settingKey, initialEmails, onClose, onSaved }: EmailListDialogProps) {
  const { showSuccess, showError } = useNotificationHelpers();
  const [emails, setEmails] = useState<string[]>([]);
  const [newEmail, setNewEmail] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setEmails([...initialEmails]);
      setNewEmail('');
      setValidationError(null);
    }
  }, [open, initialEmails]);

  const saveMutation = useMutation({
    mutationFn: async (emailList: string[]) => {
      await api.put(`/admin/products/${product.id}/settings/${settingKey}`, {
        value: JSON.stringify(emailList),
      });
    },
    onSuccess: () => {
      showSuccess('Success', 'Email list saved successfully');
      onSaved();
      onClose();
    },
    onError: (error: any) => {
      showError('Error', error?.response?.data?.message || 'Failed to save email list');
    },
  });

  const handleAddEmail = () => {
    const trimmed = newEmail.trim().toLowerCase();
    if (!trimmed) {
      setValidationError('Email address cannot be empty');
      return;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(trimmed)) {
      setValidationError('Invalid email format');
      return;
    }
    if (emails.includes(trimmed)) {
      setValidationError('Email already in list');
      return;
    }
    setEmails([...emails, trimmed]);
    setNewEmail('');
    setValidationError(null);
  };

  const handleRemoveEmail = (email: string) => {
    setEmails(emails.filter((e) => e !== email));
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>
        {title}
        {product && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            Product: <strong>{product.name}</strong>
          </Typography>
        )}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <Box>
            <Stack direction="row" spacing={1}>
              <TextField
                fullWidth
                size="small"
                placeholder="email@nedbank.com.na"
                value={newEmail}
                onChange={(e) => {
                  setNewEmail(e.target.value);
                  setValidationError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddEmail();
                  }
                }}
              />
              <Button variant="contained" startIcon={<AddIcon />} onClick={handleAddEmail} sx={{ minWidth: 90 }}>
                Add
              </Button>
            </Stack>
            {validationError && (
              <Alert severity="warning" sx={{ mt: 1 }}>
                {validationError}
              </Alert>
            )}
          </Box>

          {emails.length > 0 ? (
            <List sx={{ bgcolor: 'background.paper', borderRadius: 1, border: 1, borderColor: 'divider' }}>
              {emails.map((email) => (
                <ListItem
                  key={email}
                  secondaryAction={
                    <IconButton edge="end" aria-label="delete" onClick={() => handleRemoveEmail(email)} color="error">
                      <DeleteIcon />
                    </IconButton>
                  }
                >
                  <ListItemText primary={email} />
                </ListItem>
              ))}
            </List>
          ) : (
            <Alert severity="info">No email addresses configured yet.</Alert>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" onClick={() => saveMutation.mutate(emails)} disabled={saveMutation.isPending}>
          {saveMutation.isPending ? 'Saving...' : 'Save'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ─── OPS User Access Dialog (from original ProductVisibilityPage) ───────────────

interface OpsUserAccessDialogProps {
  open: boolean;
  product: any;
  onClose: () => void;
}

function OpsUserAccessDialog({ open, product, onClose }: OpsUserAccessDialogProps) {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useNotificationHelpers();
  const [searchEmail, setSearchEmail] = useState('');
  const [searchedUser, setSearchedUser] = useState<any>(null);
  const [searchError, setSearchError] = useState<string | null>(null);

  const productUsersQuery = useQuery({
    queryKey: ['admin', 'products', product?.id, 'users'],
    queryFn: async () => {
      if (!product?.id) return null;
      const response = await AdminApi.getProductUsers(product.id);
      return response.data;
    },
    enabled: open && !!product?.id,
  });

  const searchUser = async () => {
    if (!searchEmail.trim()) {
      setSearchError('Please enter an email address');
      return;
    }

    try {
      const response = await AdminApi.listUsersReport({
        q: searchEmail.trim(),
        limit: 10,
        offset: 0,
      });

      if (response.data.items && response.data.items.length > 0) {
        const user = response.data.items[0];
        const userRoles = typeof user.roles === 'string' ? JSON.parse(user.roles) : user.roles || [];

        if (userRoles.includes('ops')) {
          setSearchedUser(user);
          setSearchError(null);
        } else {
          setSearchError('User found but is not an OPS user');
          setSearchedUser(null);
        }
      } else {
        setSearchError('No user found with that email');
        setSearchedUser(null);
      }
    } catch {
      setSearchError('Failed to search for user');
      setSearchedUser(null);
    }
  };

  useEffect(() => {
    if (!open) {
      setSearchEmail('');
      setSearchedUser(null);
      setSearchError(null);
    }
  }, [open]);

  const grantAccessMutation = useMutation({
    mutationFn: async (userId: number) => {
      if (!product?.id) throw new Error('No product selected');
      return AdminApi.grantProductAccess(userId, product.id);
    },
    onSuccess: () => {
      showSuccess('Success', 'Product access granted successfully');
      productUsersQuery.refetch();
      setSearchedUser(null);
      setSearchEmail('');
    },
    onError: (error: any) => {
      showError('Error', error?.response?.data?.message || 'Failed to grant product access');
    },
  });

  const revokeAccessMutation = useMutation({
    mutationFn: async (userId: number) => {
      if (!product?.id) throw new Error('No product selected');
      return AdminApi.revokeProductAccess(userId, product.id);
    },
    onSuccess: () => {
      showSuccess('Success', 'Product access revoked successfully');
      productUsersQuery.refetch();
    },
    onError: (error: any) => {
      showError('Error', error?.response?.data?.message || 'Failed to revoke product access');
    },
  });

  const usersWithAccess = productUsersQuery.data?.users || [];
  const userIdsWithAccess = new Set(usersWithAccess.map((u: any) => Number(u.id)));

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="md">
      <DialogTitle>
        Manage OPS User Access
        {product && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            Product: <strong>{product.name}</strong> ({product.product_key || product.key_slug})
          </Typography>
        )}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <Alert severity="info">
            Search for an OPS user by email to grant or revoke access. Admin users always have full access.
          </Alert>

          <Box>
            <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1 }}>
              Search OPS User
            </Typography>
            <Stack direction="row" spacing={1}>
              <TextField
                fullWidth
                size="small"
                placeholder="Enter email address..."
                value={searchEmail}
                onChange={(e) => setSearchEmail(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') searchUser();
                }}
              />
              <Button variant="contained" onClick={searchUser} disabled={!searchEmail.trim()}>
                Search
              </Button>
            </Stack>
            {searchError && (
              <Alert severity="warning" sx={{ mt: 1 }}>
                {searchError}
              </Alert>
            )}
          </Box>

          {searchedUser && (
            <Box>
              <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1 }}>
                Search Result
              </Typography>
              <Box
                sx={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  p: 2,
                  border: '1px solid',
                  borderColor: 'divider',
                  borderRadius: 1,
                  bgcolor: userIdsWithAccess.has(Number(searchedUser.id)) ? 'success.50' : 'background.paper',
                }}
              >
                <Box>
                  <Typography variant="body1" sx={{ fontWeight: 600 }}>
                    {searchedUser.email}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    User ID: {searchedUser.id}
                  </Typography>
                </Box>
                <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                  {userIdsWithAccess.has(Number(searchedUser.id)) ? (
                    <>
                      <Chip label="Has access" color="success" size="small" />
                      <Button
                        size="small"
                        variant="outlined"
                        color="error"
                        onClick={() => revokeAccessMutation.mutate(Number(searchedUser.id))}
                        disabled={revokeAccessMutation.isPending}
                      >
                        Revoke Access
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="small"
                      variant="contained"
                      color="primary"
                      onClick={() => grantAccessMutation.mutate(Number(searchedUser.id))}
                      disabled={grantAccessMutation.isPending}
                    >
                      Grant Access
                    </Button>
                  )}
                </Box>
              </Box>
            </Box>
          )}

          {productUsersQuery.isLoading ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 2 }}>
              <CircularProgress size={24} />
            </Box>
          ) : (
            <Box>
              <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1 }}>
                Users with Access ({usersWithAccess.length})
              </Typography>
              {usersWithAccess.length === 0 ? (
                <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', py: 2 }}>
                  No users have access yet
                </Typography>
              ) : (
                usersWithAccess.map((user: any) => (
                  <Box
                    key={user.id}
                    sx={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      p: 2,
                      mb: 1,
                      border: '1px solid',
                      borderColor: 'divider',
                      borderRadius: 1,
                    }}
                  >
                    <Box>
                      <Typography variant="body1" sx={{ fontWeight: 600 }}>
                        {user.email}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        User ID: {user.id} &bull; Granted: {formatDateDMY(user.granted_at)}
                      </Typography>
                    </Box>
                    <Button
                      size="small"
                      variant="outlined"
                      color="error"
                      onClick={() => revokeAccessMutation.mutate(Number(user.id))}
                      disabled={revokeAccessMutation.isPending}
                    >
                      Revoke
                    </Button>
                  </Box>
                ))
              )}
            </Box>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}
