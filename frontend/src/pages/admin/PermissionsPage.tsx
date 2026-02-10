import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AdminApi } from '../../lib/api';
import AdminLayout from '../../components/AdminLayout';
import {
  Box,
  Typography,
  Paper,
  Stack,
  TextField,
  Button,
  Table,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
  TableContainer,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Alert,
  Chip,
  IconButton,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  CircularProgress,
} from '@mui/material';
import {
  Add as AddIcon,
  Edit as EditIcon,
  Delete as DeleteIcon,
  ExpandMore as ExpandMoreIcon,
  Security as SecurityIcon,
} from '@mui/icons-material';

interface Permission {
  id: number;
  key: string;
  name: string;
  description: string | null;
  resource_type: string | null;
  action: string;
  created_at: string;
}

export default function PermissionsPage() {
  const [searchQuery, setSearchQuery] = useState('');
  const [resourceFilter, setResourceFilter] = useState<string>('all');
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set(['applications']));
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [editingPermission, setEditingPermission] = useState<Permission | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<{ open: boolean; permission: Permission | null }>({ open: false, permission: null });
  const [formData, setFormData] = useState({
    key: '',
    name: '',
    description: '',
    resource_type: '',
    action: '',
  });
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const queryClient = useQueryClient();

  const permissionsQuery = useQuery({
    queryKey: ['permissions', resourceFilter, searchQuery],
    queryFn: async () => {
      const { data } = await AdminApi.listPermissions({
        resourceType: resourceFilter !== 'all' ? resourceFilter : undefined,
        searchQuery: searchQuery || undefined,
      });
      return data.permissions || [];
    },
  });

  const createMutation = useMutation({
    mutationFn: (data: typeof formData) => AdminApi.createPermission(data),
    onSuccess: () => {
      setSuccess('Permission created successfully');
      setError(null);
      setCreateDialogOpen(false);
      resetForm();
      queryClient.invalidateQueries({ queryKey: ['permissions'] });
    },
    onError: (error: any) => {
      setError(error.response?.data?.message || 'Failed to create permission');
      setSuccess(null);
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: { name: string; description: string } }) => AdminApi.updatePermission(id, data),
    onSuccess: () => {
      setSuccess('Permission updated successfully');
      setError(null);
      setCreateDialogOpen(false);
      setEditingPermission(null);
      resetForm();
      queryClient.invalidateQueries({ queryKey: ['permissions'] });
    },
    onError: (error: any) => {
      setError(error.response?.data?.message || 'Failed to update permission');
      setSuccess(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => AdminApi.deletePermission(id),
    onSuccess: () => {
      setSuccess('Permission deleted successfully');
      setError(null);
      setDeleteConfirm({ open: false, permission: null });
      queryClient.invalidateQueries({ queryKey: ['permissions'] });
    },
    onError: (error: any) => {
      setError(error.response?.data?.message || 'Failed to delete permission');
      setSuccess(null);
    },
  });

  const resetForm = () => {
    setFormData({
      key: '',
      name: '',
      description: '',
      resource_type: '',
      action: '',
    });
  };

  const handleCreate = () => {
    setEditingPermission(null);
    resetForm();
    setCreateDialogOpen(true);
  };

  const handleEdit = (permission: Permission) => {
    setEditingPermission(permission);
    setFormData({
      key: permission.key,
      name: permission.name,
      description: permission.description || '',
      resource_type: permission.resource_type || '',
      action: permission.action,
    });
    setCreateDialogOpen(true);
  };

  const handleSave = () => {
    if (editingPermission) {
      updateMutation.mutate({
        id: editingPermission.id,
        data: {
          name: formData.name,
          description: formData.description,
        },
      });
    } else {
      createMutation.mutate(formData);
    }
  };

  const handleDelete = (permission: Permission) => {
    setDeleteConfirm({ open: true, permission });
  };

  const confirmDelete = () => {
    if (deleteConfirm.permission) {
      deleteMutation.mutate(deleteConfirm.permission.id);
    }
  };

  const toggleGroup = (groupName: string) => {
    const newExpanded = new Set(expandedGroups);
    if (newExpanded.has(groupName)) {
      newExpanded.delete(groupName);
    } else {
      newExpanded.add(groupName);
    }
    setExpandedGroups(newExpanded);
  };

  // Group permissions by resource_type
  const groupedPermissions = (permissionsQuery.data || []).reduce((acc: Record<string, Permission[]>, perm) => {
    const group = perm.resource_type || 'other';
    if (!acc[group]) acc[group] = [];
    acc[group].push(perm);
    return acc;
  }, {});

  const resourceTypes = Object.keys(groupedPermissions).sort();

  // Get unique resource types for filter
  const allResourceTypes = Array.from(new Set((permissionsQuery.data || []).map(p => p.resource_type).filter(Boolean)));

  const getActionColor = (action: string): 'default' | 'primary' | 'secondary' | 'error' | 'info' | 'success' | 'warning' => {
    switch (action) {
      case 'view': return 'info';
      case 'create': return 'success';
      case 'update': return 'warning';
      case 'delete': return 'error';
      case 'manage': return 'primary';
      default: return 'default';
    }
  };

  return (
    <AdminLayout>
      <Box>
        <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 3 }}>
          <Stack direction="row" alignItems="center" spacing={2}>
            <SecurityIcon fontSize="large" />
            <Typography variant="h4">Permissions Management</Typography>
          </Stack>
          <Button variant="contained" startIcon={<AddIcon />} onClick={handleCreate}>
            Create Permission
          </Button>
        </Stack>

        {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>{error}</Alert>}
        {success && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setSuccess(null)}>{success}</Alert>}

        <Paper sx={{ p: 2, mb: 3 }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              label="Search"
              placeholder="Search permissions..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              sx={{ flex: 1 }}
              size="small"
            />
            <FormControl size="small" sx={{ minWidth: 200 }}>
              <InputLabel>Filter by Resource</InputLabel>
              <Select
                value={resourceFilter}
                label="Filter by Resource"
                onChange={(e) => setResourceFilter(e.target.value)}
              >
                <MenuItem value="all">All Resources</MenuItem>
                {allResourceTypes.map((type) => (
                  <MenuItem key={type} value={type}>{type}</MenuItem>
                ))}
              </Select>
            </FormControl>
          </Stack>
        </Paper>

        {permissionsQuery.isLoading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
            <CircularProgress />
          </Box>
        ) : (
          <>
            {resourceTypes.map((resourceType) => (
              <Accordion
                key={resourceType}
                expanded={expandedGroups.has(resourceType)}
                onChange={() => toggleGroup(resourceType)}
                sx={{ mb: 2 }}
              >
                <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                  <Typography variant="h6">
                    {resourceType.charAt(0).toUpperCase() + resourceType.slice(1)} ({groupedPermissions[resourceType].length} permissions)
                  </Typography>
                </AccordionSummary>
                <AccordionDetails>
                  <TableContainer>
                    <Table size="small">
                      <TableHead>
                        <TableRow>
                          <TableCell>Key</TableCell>
                          <TableCell>Name</TableCell>
                          <TableCell>Action</TableCell>
                          <TableCell>Description</TableCell>
                          <TableCell align="right">Actions</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {groupedPermissions[resourceType].map((permission) => (
                          <TableRow key={permission.id}>
                            <TableCell>
                              <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: '0.875rem' }}>
                                {permission.key}
                              </Typography>
                            </TableCell>
                            <TableCell>{permission.name}</TableCell>
                            <TableCell>
                              <Chip label={permission.action} size="small" color={getActionColor(permission.action)} />
                            </TableCell>
                            <TableCell>{permission.description || '-'}</TableCell>
                            <TableCell align="right">
                              <IconButton size="small" onClick={() => handleEdit(permission)} title="Edit">
                                <EditIcon fontSize="small" />
                              </IconButton>
                              <IconButton size="small" onClick={() => handleDelete(permission)} title="Delete">
                                <DeleteIcon fontSize="small" />
                              </IconButton>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                </AccordionDetails>
              </Accordion>
            ))}
          </>
        )}

        {/* Create/Edit Dialog */}
        <Dialog open={createDialogOpen} onClose={() => setCreateDialogOpen(false)} maxWidth="sm" fullWidth>
          <DialogTitle>{editingPermission ? 'Edit Permission' : 'Create Permission'}</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ mt: 1 }}>
              <TextField
                label="Key"
                value={formData.key}
                onChange={(e) => setFormData({ ...formData, key: e.target.value })}
                disabled={!!editingPermission}
                helperText="Format: resource.action (e.g., applications.view)"
                required
                fullWidth
              />
              <TextField
                label="Name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                required
                fullWidth
              />
              <TextField
                label="Description"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                multiline
                rows={2}
                fullWidth
              />
              {!editingPermission && (
                <>
                  <TextField
                    label="Resource Type"
                    value={formData.resource_type}
                    onChange={(e) => setFormData({ ...formData, resource_type: e.target.value })}
                    helperText="e.g., application, user, product"
                    fullWidth
                  />
                  <TextField
                    label="Action"
                    value={formData.action}
                    onChange={(e) => setFormData({ ...formData, action: e.target.value })}
                    helperText="e.g., view, create, update, delete, manage"
                    required
                    fullWidth
                  />
                </>
              )}
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setCreateDialogOpen(false)}>Cancel</Button>
            <Button
              onClick={handleSave}
              variant="contained"
              disabled={!formData.key || !formData.name || (!editingPermission && !formData.action)}
            >
              {editingPermission ? 'Update' : 'Create'}
            </Button>
          </DialogActions>
        </Dialog>

        {/* Delete Confirmation Dialog */}
        <Dialog open={deleteConfirm.open} onClose={() => setDeleteConfirm({ open: false, permission: null })}>
          <DialogTitle>Delete Permission</DialogTitle>
          <DialogContent>
            <Typography>
              Are you sure you want to delete permission <strong>{deleteConfirm.permission?.key}</strong>?
            </Typography>
            <Alert severity="warning" sx={{ mt: 2 }}>
              This will affect all roles and users that have been granted this permission.
            </Alert>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDeleteConfirm({ open: false, permission: null })}>Cancel</Button>
            <Button onClick={confirmDelete} color="error" variant="contained">
              Delete
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    </AdminLayout>
  );
}
