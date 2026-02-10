import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AdminApi } from '../../lib/api';
import AdminLayout from '../../components/AdminLayout';
import { useNavigate } from 'react-router-dom';
import {
  Box,
  Typography,
  Paper,
  Stack,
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
  CircularProgress,
  TextField,
} from '@mui/material';
import {
  Add as AddIcon,
  Edit as EditIcon,
  Delete as DeleteIcon,
  Visibility as VisibilityIcon,
  Security as SecurityIcon,
  Settings as SettingsIcon,
} from '@mui/icons-material';

interface Role {
  id: number;
  key: string;
  name: string;
  description: string | null;
  is_system_role: boolean;
  user_count?: number;
  created_at: string;
  updated_at: string;
}

export default function RolesPage() {
  const navigate = useNavigate();
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<Role | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<{ open: boolean; role: Role | null }>({ open: false, role: null });
  const [viewDialogOpen, setViewDialogOpen] = useState(false);
  const [viewingRole, setViewingRole] = useState<Role | null>(null);
  const [formData, setFormData] = useState({
    key: '',
    name: '',
    description: '',
  });
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const queryClient = useQueryClient();

  const rolesQuery = useQuery({
    queryKey: ['roles'],
    queryFn: async () => {
      const { data } = await AdminApi.listRoles();
      return data.roles || [];
    },
  });

  const rolePermissionsQuery = useQuery({
    queryKey: ['rolePermissions', viewingRole?.id],
    queryFn: async () => {
      if (!viewingRole?.id) return [];
      const { data } = await AdminApi.getRolePermissions(viewingRole.id);
      return data.permissions || [];
    },
    enabled: !!viewingRole?.id,
  });

  const createMutation = useMutation({
    mutationFn: (data: typeof formData) => AdminApi.createRole(data),
    onSuccess: (response) => {
      setSuccess('Role created successfully');
      setError(null);
      setCreateDialogOpen(false);
      resetForm();
      queryClient.invalidateQueries({ queryKey: ['roles'] });
      // Navigate to role permissions page
      navigate(`/admin/role-permissions?role=${response.data.id}`);
    },
    onError: (error: any) => {
      setError(error.response?.data?.message || 'Failed to create role');
      setSuccess(null);
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: { name: string; description: string } }) => 
      AdminApi.updateRole(id, data),
    onSuccess: () => {
      setSuccess('Role updated successfully');
      setError(null);
      setCreateDialogOpen(false);
      setEditingRole(null);
      resetForm();
      queryClient.invalidateQueries({ queryKey: ['roles'] });
    },
    onError: (error: any) => {
      setError(error.response?.data?.message || 'Failed to update role');
      setSuccess(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => AdminApi.deleteRole(id),
    onSuccess: () => {
      setSuccess('Role deleted successfully');
      setError(null);
      setDeleteConfirm({ open: false, role: null });
      queryClient.invalidateQueries({ queryKey: ['roles'] });
    },
    onError: (error: any) => {
      setError(error.response?.data?.message || 'Failed to delete role');
      setSuccess(null);
    },
  });

  const resetForm = () => {
    setFormData({
      key: '',
      name: '',
      description: '',
    });
  };

  const handleCreate = () => {
    setEditingRole(null);
    resetForm();
    setCreateDialogOpen(true);
  };

  const handleEdit = (role: Role) => {
    setEditingRole(role);
    setFormData({
      key: role.key,
      name: role.name,
      description: role.description || '',
    });
    setCreateDialogOpen(true);
  };

  const handleView = (role: Role) => {
    setViewingRole(role);
    setViewDialogOpen(true);
  };

  const handleSave = () => {
    if (editingRole) {
      updateMutation.mutate({
        id: editingRole.id,
        data: {
          name: formData.name,
          description: formData.description,
        },
      });
    } else {
      createMutation.mutate(formData);
    }
  };

  const handleDelete = (role: Role) => {
    setDeleteConfirm({ open: true, role });
  };

  const confirmDelete = () => {
    if (deleteConfirm.role) {
      deleteMutation.mutate(deleteConfirm.role.id);
    }
  };

  const handleManagePermissions = (role: Role) => {
    navigate(`/admin/role-permissions?role=${role.id}`);
  };

  return (
    <AdminLayout>
      <Box>
        <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 3 }}>
          <Stack direction="row" alignItems="center" spacing={2}>
            <SecurityIcon fontSize="large" />
            <Typography variant="h4">Roles Management</Typography>
          </Stack>
          <Button variant="contained" startIcon={<AddIcon />} onClick={handleCreate}>
            Create Role
          </Button>
        </Stack>

        {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>{error}</Alert>}
        {success && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setSuccess(null)}>{success}</Alert>}

        {rolesQuery.isLoading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
            <CircularProgress />
          </Box>
        ) : (
          <TableContainer component={Paper}>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>Key</TableCell>
                  <TableCell>Name</TableCell>
                  <TableCell>Type</TableCell>
                  <TableCell>Description</TableCell>
                  <TableCell align="right">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {(rolesQuery.data || []).map((role: Role) => (
                  <TableRow
                    key={role.id}
                    sx={{
                      backgroundColor: role.is_system_role ? 'rgba(255, 235, 59, 0.1)' : 'inherit',
                    }}
                  >
                    <TableCell>
                      <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: '0.875rem' }}>
                        {role.key}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <Typography variant="body2" fontWeight={500}>
                        {role.name}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <Chip
                        label={role.is_system_role ? 'SYSTEM' : 'CUSTOM'}
                        size="small"
                        color={role.is_system_role ? 'warning' : 'default'}
                      />
                    </TableCell>
                    <TableCell>
                      <Typography variant="body2" color="text.secondary" noWrap>
                        {role.description || '-'}
                      </Typography>
                    </TableCell>
                    <TableCell align="right">
                      <IconButton size="small" onClick={() => handleView(role)} title="View Details">
                        <VisibilityIcon fontSize="small" />
                      </IconButton>
                      <IconButton
                        size="small"
                        onClick={() => handleManagePermissions(role)}
                        title="Manage Permissions"
                      >
                        <SettingsIcon fontSize="small" />
                      </IconButton>
                      {!role.is_system_role && (
                        <>
                          <IconButton size="small" onClick={() => handleEdit(role)} title="Edit">
                            <EditIcon fontSize="small" />
                          </IconButton>
                          <IconButton size="small" onClick={() => handleDelete(role)} title="Delete">
                            <DeleteIcon fontSize="small" />
                          </IconButton>
                        </>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}

        {/* Create/Edit Dialog */}
        <Dialog open={createDialogOpen} onClose={() => setCreateDialogOpen(false)} maxWidth="sm" fullWidth>
          <DialogTitle>{editingRole ? 'Edit Role' : 'Create Role'}</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ mt: 1 }}>
              <TextField
                label="Key"
                value={formData.key}
                onChange={(e) => setFormData({ ...formData, key: e.target.value.toLowerCase() })}
                disabled={!!editingRole}
                helperText="Lowercase, no spaces (e.g., reviewer, approver)"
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
                rows={3}
                fullWidth
              />
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setCreateDialogOpen(false)}>Cancel</Button>
            <Button
              onClick={handleSave}
              variant="contained"
              disabled={!formData.key || !formData.name}
            >
              {editingRole ? 'Update' : 'Create'}
            </Button>
          </DialogActions>
        </Dialog>

        {/* View Dialog */}
        <Dialog open={viewDialogOpen} onClose={() => setViewDialogOpen(false)} maxWidth="md" fullWidth>
          <DialogTitle>
            <Stack direction="row" alignItems="center" justifyContent="space-between">
              <Typography variant="h6">Role Details</Typography>
              {viewingRole && (
                <Chip
                  label={viewingRole.is_system_role ? 'SYSTEM' : 'CUSTOM'}
                  size="small"
                  color={viewingRole.is_system_role ? 'warning' : 'default'}
                />
              )}
            </Stack>
          </DialogTitle>
          <DialogContent>
            {viewingRole && (
              <Stack spacing={3}>
                <Box>
                  <Typography variant="subtitle2" color="text.secondary">Key</Typography>
                  <Typography variant="body1" sx={{ fontFamily: 'monospace' }}>{viewingRole.key}</Typography>
                </Box>
                <Box>
                  <Typography variant="subtitle2" color="text.secondary">Name</Typography>
                  <Typography variant="body1">{viewingRole.name}</Typography>
                </Box>
                <Box>
                  <Typography variant="subtitle2" color="text.secondary">Description</Typography>
                  <Typography variant="body1">{viewingRole.description || 'No description'}</Typography>
                </Box>
                <Box>
                  <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                    Permissions ({rolePermissionsQuery.data?.length || 0})
                  </Typography>
                  {rolePermissionsQuery.isLoading ? (
                    <CircularProgress size={24} />
                  ) : (
                    <Stack direction="row" flexWrap="wrap" gap={1}>
                      {rolePermissionsQuery.data?.map((perm: any) => (
                        <Chip key={perm.id} label={perm.key} size="small" />
                      ))}
                    </Stack>
                  )}
                </Box>
                <Button
                  variant="outlined"
                  startIcon={<SettingsIcon />}
                  onClick={() => {
                    setViewDialogOpen(false);
                    handleManagePermissions(viewingRole);
                  }}
                >
                  Manage Permissions
                </Button>
              </Stack>
            )}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setViewDialogOpen(false)}>Close</Button>
          </DialogActions>
        </Dialog>

        {/* Delete Confirmation Dialog */}
        <Dialog open={deleteConfirm.open} onClose={() => setDeleteConfirm({ open: false, role: null })}>
          <DialogTitle>Delete Role</DialogTitle>
          <DialogContent>
            <Typography>
              Are you sure you want to delete role <strong>{deleteConfirm.role?.name}</strong>?
            </Typography>
            <Alert severity="warning" sx={{ mt: 2 }}>
              This role cannot be deleted if it is assigned to any users.
            </Alert>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDeleteConfirm({ open: false, role: null })}>Cancel</Button>
            <Button onClick={confirmDelete} color="error" variant="contained">
              Delete
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    </AdminLayout>
  );
}
