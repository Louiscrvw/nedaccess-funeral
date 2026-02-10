import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AdminApi } from '../../lib/api';
import AdminLayout from '../../components/AdminLayout';
import { useParams } from 'react-router-dom';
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
  Tabs,
  Tab,
  Autocomplete,
  TextField,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  FormControlLabel,
  Checkbox,
} from '@mui/material';
import {
  Add as AddIcon,
  Delete as DeleteIcon,
  Security as SecurityIcon,
  Person as PersonIcon,
  Warning as WarningIcon,
} from '@mui/icons-material';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';
import { format, differenceInDays } from 'date-fns';

interface User {
  id: number;
  email: string;
  username: string | null;
}

interface UserRole {
  id: number;
  role_id: number;
  role_key: string;
  role_name: string;
  granted_by: number | null;
  granted_by_email: string | null;
  granted_at: string;
  expires_at: string | null;
}

interface UserPermission {
  id: number;
  permission_id: number;
  permission_key: string;
  permission_name: string;
  granted_by: number | null;
  granted_by_email: string | null;
  granted_at: string;
  expires_at: string | null;
}

export default function UserPermissionsPage() {
  const { userId: userIdParam } = useParams<{ userId: string }>();

  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [activeTab, setActiveTab] = useState(0);
  const [assignRoleOpen, setAssignRoleOpen] = useState(false);
  const [assignPermOpen, setAssignPermOpen] = useState(false);
  const [roleFormData, setRoleFormData] = useState({
    role_key: '',
    expires_at: null as Date | null,
    no_expiration: true,
  });
  const [permFormData, setPermFormData] = useState({
    permission_key: '',
    expires_at: null as Date | null,
    no_expiration: true,
  });
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const queryClient = useQueryClient();

  const usersQuery = useQuery({
    queryKey: ['users'],
    queryFn: async () => {
      const { data } = await AdminApi.listUsersReport({ offset: 0, limit: 1000 });
      return data.items || [];
    },
  });

  const rolesQuery = useQuery({
    queryKey: ['roles'],
    queryFn: async () => {
      const { data } = await AdminApi.listRoles();
      return data.roles || [];
    },
  });

  const permissionsQuery = useQuery({
    queryKey: ['permissions'],
    queryFn: async () => {
      const { data } = await AdminApi.listPermissions();
      return data.permissions || [];
    },
  });

  // Auto-select user from URL parameter
  useEffect(() => {
    if (userIdParam && usersQuery.data && !selectedUser) {
      const user = usersQuery.data.find((u: User) => String(u.id) === userIdParam);
      if (user) {
        setSelectedUser(user);
      }
    }
  }, [userIdParam, usersQuery.data, selectedUser]);

  const userRolesQuery = useQuery({
    queryKey: ['userRoles', selectedUser?.id],
    queryFn: async () => {
      if (!selectedUser?.id) return [];
      const { data } = await AdminApi.getUserRoles(selectedUser.id);
      return data.roles || [];
    },
    enabled: !!selectedUser?.id,
  });

  const userPermissionsQuery = useQuery({
    queryKey: ['userPermissions', selectedUser?.id],
    queryFn: async () => {
      if (!selectedUser?.id) return [];
      const { data } = await AdminApi.getUserDirectPermissions(selectedUser.id);
      return data.permissions || [];
    },
    enabled: !!selectedUser?.id,
  });

  const effectivePermissionsQuery = useQuery({
    queryKey: ['effectivePermissions', selectedUser?.id],
    queryFn: async () => {
      if (!selectedUser?.id) return { permissions: [], roles: [], directPermissions: [] };
      const { data } = await AdminApi.getUserEffectivePermissions(selectedUser.id);
      return data;
    },
    enabled: !!selectedUser?.id && activeTab === 3,
  });

  const assignRoleMutation = useMutation({
    mutationFn: (data: { userId: number; roleKey: string; expiresAt?: string }) => 
      AdminApi.assignRoleToUser(data.userId, { roleKey: data.roleKey, expiresAt: data.expiresAt }),
    onSuccess: () => {
      setSuccess('Role assigned successfully');
      setError(null);
      setAssignRoleOpen(false);
      resetRoleForm();
      queryClient.invalidateQueries({ queryKey: ['userRoles'] });
      queryClient.invalidateQueries({ queryKey: ['effectivePermissions'] });
    },
    onError: (error: any) => {
      setError(error.response?.data?.message || 'Failed to assign role');
      setSuccess(null);
    },
  });

  const revokeRoleMutation = useMutation({
    mutationFn: ({ userId, roleId }: { userId: number; roleId: number }) => 
      AdminApi.revokeRoleFromUser(userId, roleId),
    onSuccess: () => {
      setSuccess('Role revoked successfully');
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['userRoles'] });
      queryClient.invalidateQueries({ queryKey: ['effectivePermissions'] });
    },
    onError: (error: any) => {
      setError(error.response?.data?.message || 'Failed to revoke role');
      setSuccess(null);
    },
  });

  const assignPermMutation = useMutation({
    mutationFn: (data: { userId: number; permissionKey: string; expiresAt?: string }) => 
      AdminApi.grantPermissionToUser(data.userId, { permissionKey: data.permissionKey, expiresAt: data.expiresAt }),
    onSuccess: () => {
      setSuccess('Permission granted successfully');
      setError(null);
      setAssignPermOpen(false);
      resetPermForm();
      queryClient.invalidateQueries({ queryKey: ['userPermissions'] });
      queryClient.invalidateQueries({ queryKey: ['effectivePermissions'] });
    },
    onError: (error: any) => {
      setError(error.response?.data?.message || 'Failed to grant permission');
      setSuccess(null);
    },
  });

  const revokePermMutation = useMutation({
    mutationFn: ({ userId, permissionId }: { userId: number; permissionId: number }) => 
      AdminApi.revokePermissionFromUser(userId, permissionId),
    onSuccess: () => {
      setSuccess('Permission revoked successfully');
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['userPermissions'] });
      queryClient.invalidateQueries({ queryKey: ['effectivePermissions'] });
    },
    onError: (error: any) => {
      setError(error.response?.data?.message || 'Failed to revoke permission');
      setSuccess(null);
    },
  });

  const resetRoleForm = () => {
    setRoleFormData({
      role_key: '',
      expires_at: null,
      no_expiration: true,
    });
  };

  const resetPermForm = () => {
    setPermFormData({
      permission_key: '',
      expires_at: null,
      no_expiration: true,
    });
  };

  const handleAssignRole = () => {
    if (!selectedUser || !roleFormData.role_key) return;
    assignRoleMutation.mutate({
      userId: selectedUser.id,
      roleKey: roleFormData.role_key,
      expiresAt: roleFormData.no_expiration ? undefined : roleFormData.expires_at?.toISOString(),
    });
  };

  const handleRevokeRole = (roleId: number) => {
    if (!selectedUser) return;
    if (confirm('Are you sure you want to revoke this role?')) {
      revokeRoleMutation.mutate({ userId: selectedUser.id, roleId });
    }
  };

  const handleAssignPermission = () => {
    if (!selectedUser || !permFormData.permission_key) return;
    assignPermMutation.mutate({
      userId: selectedUser.id,
      permissionKey: permFormData.permission_key,
      expiresAt: permFormData.no_expiration ? undefined : permFormData.expires_at?.toISOString(),
    });
  };

  const handleRevokePermission = (permissionId: number) => {
    if (!selectedUser) return;
    if (confirm('Are you sure you want to revoke this permission?')) {
      revokePermMutation.mutate({ userId: selectedUser.id, permissionId });
    }
  };

  const isExpiringSoon = (expiresAt: string | null): boolean => {
    if (!expiresAt) return false;
    const days = differenceInDays(new Date(expiresAt), new Date());
    return days > 0 && days < 7;
  };

  const getRoleColor = (roleKey: string): 'error' | 'warning' | 'info' | 'secondary' => {
    switch (roleKey) {
      case 'admin': return 'error';
      case 'ops': return 'warning';
      case 'agent': return 'info';
      default: return 'secondary';
    }
  };

  return (
    <AdminLayout>
      <Box>
        <Stack direction="row" alignItems="center" spacing={2} sx={{ mb: 3 }}>
          <SecurityIcon fontSize="large" />
          <Typography variant="h4">User Permissions Management</Typography>
        </Stack>

        {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>{error}</Alert>}
        {success && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setSuccess(null)}>{success}</Alert>}

        <Paper sx={{ p: 3, mb: 3 }}>
          <Autocomplete
            options={usersQuery.data || []}
            getOptionLabel={(option: User) => `${option.email} (${option.username || option.email})`}
            renderInput={(params) => <TextField {...params} label="Select User" />}
            value={selectedUser}
            onChange={(_, value) => setSelectedUser(value)}
            fullWidth
          />
        </Paper>

        {selectedUser && (
          <Paper sx={{ mb: 3 }}>
            <Tabs value={activeTab} onChange={(_, v) => setActiveTab(v)}>
              <Tab label="Roles" />
              <Tab label="Direct Permissions" />
              <Tab label="Effective Permissions" />
            </Tabs>

            <Box sx={{ p: 3 }}>
              {/* Roles Tab */}
              {activeTab === 0 && (
                <LocalizationProvider dateAdapter={AdapterDateFns}>
                  <Stack spacing={2}>
                    <Stack direction="row" justifyContent="space-between" alignItems="center">
                      <Typography variant="h6">User Roles</Typography>
                      <Button
                        variant="contained"
                        startIcon={<AddIcon />}
                        onClick={() => setAssignRoleOpen(true)}
                        size="small"
                      >
                        Assign Role
                      </Button>
                    </Stack>

                    {userRolesQuery.isLoading ? (
                      <CircularProgress />
                    ) : (
                      <TableContainer>
                        <Table size="small">
                          <TableHead>
                            <TableRow>
                              <TableCell>Role</TableCell>
                              <TableCell>Granted By</TableCell>
                              <TableCell>Granted At</TableCell>
                              <TableCell>Expires</TableCell>
                              <TableCell align="right">Actions</TableCell>
                            </TableRow>
                          </TableHead>
                          <TableBody>
                            {userRolesQuery.data?.map((role: UserRole) => (
                              <TableRow key={role.id}>
                                <TableCell>
                                  <Chip label={role.role_key} color={getRoleColor(role.role_key)} size="small" />
                                </TableCell>
                                <TableCell>{role.granted_by_email || 'System'}</TableCell>
                                <TableCell>{format(new Date(role.granted_at), 'MMM d, yyyy')}</TableCell>
                                <TableCell>
                                  {role.expires_at ? (
                                    <Stack direction="row" alignItems="center" spacing={1}>
                                      <Typography variant="body2">
                                        {format(new Date(role.expires_at), 'MMM d, yyyy')}
                                      </Typography>
                                      {isExpiringSoon(role.expires_at) && (
                                        <WarningIcon color="warning" fontSize="small" />
                                      )}
                                    </Stack>
                                  ) : (
                                    <Chip label="Never" size="small" />
                                  )}
                                </TableCell>
                                <TableCell align="right">
                                  <IconButton size="small" onClick={() => handleRevokeRole(role.role_id)} title="Revoke">
                                    <DeleteIcon fontSize="small" />
                                  </IconButton>
                                </TableCell>
                              </TableRow>
                            ))}
                            {userRolesQuery.data?.length === 0 && (
                              <TableRow>
                                <TableCell colSpan={5} align="center">
                                  <Typography variant="body2" color="text.secondary">
                                    No roles assigned
                                  </Typography>
                                </TableCell>
                              </TableRow>
                            )}
                          </TableBody>
                        </Table>
                      </TableContainer>
                    )}
                  </Stack>
                </LocalizationProvider>
              )}

              {/* Direct Permissions Tab */}
              {activeTab === 1 && (
                <LocalizationProvider dateAdapter={AdapterDateFns}>
                  <Stack spacing={2}>
                    <Stack direction="row" justifyContent="space-between" alignItems="center">
                      <Typography variant="h6">Direct Permissions</Typography>
                      <Button
                        variant="contained"
                        startIcon={<AddIcon />}
                        onClick={() => setAssignPermOpen(true)}
                        size="small"
                      >
                        Grant Permission
                      </Button>
                    </Stack>

                    {userPermissionsQuery.isLoading ? (
                      <CircularProgress />
                    ) : (
                      <TableContainer>
                        <Table size="small">
                          <TableHead>
                            <TableRow>
                              <TableCell>Permission</TableCell>
                              <TableCell>Granted By</TableCell>
                              <TableCell>Granted At</TableCell>
                              <TableCell>Expires</TableCell>
                              <TableCell align="right">Actions</TableCell>
                            </TableRow>
                          </TableHead>
                          <TableBody>
                            {userPermissionsQuery.data?.map((perm: UserPermission) => (
                              <TableRow key={perm.id}>
                                <TableCell>
                                  <Typography variant="body2" sx={{ fontFamily: 'monospace' }}>
                                    {perm.permission_key}
                                  </Typography>
                                </TableCell>
                                <TableCell>{perm.granted_by_email || 'System'}</TableCell>
                                <TableCell>{format(new Date(perm.granted_at), 'MMM d, yyyy')}</TableCell>
                                <TableCell>
                                  {perm.expires_at ? (
                                    <Stack direction="row" alignItems="center" spacing={1}>
                                      <Typography variant="body2">
                                        {format(new Date(perm.expires_at), 'MMM d, yyyy')}
                                      </Typography>
                                      {isExpiringSoon(perm.expires_at) && (
                                        <WarningIcon color="warning" fontSize="small" />
                                      )}
                                    </Stack>
                                  ) : (
                                    <Chip label="Never" size="small" />
                                  )}
                                </TableCell>
                                <TableCell align="right">
                                  <IconButton size="small" onClick={() => handleRevokePermission(perm.permission_id)} title="Revoke">
                                    <DeleteIcon fontSize="small" />
                                  </IconButton>
                                </TableCell>
                              </TableRow>
                            ))}
                            {userPermissionsQuery.data?.length === 0 && (
                              <TableRow>
                                <TableCell colSpan={5} align="center">
                                  <Typography variant="body2" color="text.secondary">
                                    No direct permissions granted
                                  </Typography>
                                </TableCell>
                              </TableRow>
                            )}
                          </TableBody>
                        </Table>
                      </TableContainer>
                    )}
                  </Stack>
                </LocalizationProvider>
              )}

              {/* Effective Permissions Tab */}
              {activeTab === 2 && (
                <Stack spacing={2}>
                  <Typography variant="h6">Effective Permissions (Read-Only)</Typography>
                  <Alert severity="info">
                    This shows all effective permissions from roles and direct grants (non-expired only).
                  </Alert>

                  {effectivePermissionsQuery.isLoading ? (
                    <CircularProgress />
                  ) : (
                    <TableContainer>
                      <Table size="small">
                        <TableHead>
                          <TableRow>
                            <TableCell>Permission Key</TableCell>
                            <TableCell>Source</TableCell>
                            <TableCell>Expires</TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {effectivePermissionsQuery.data?.permissions.map((perm: any, idx: number) => (
                            <TableRow key={idx}>
                              <TableCell>
                                <Typography variant="body2" sx={{ fontFamily: 'monospace' }}>
                                  {perm.permission_key}
                                </Typography>
                              </TableCell>
                              <TableCell>{perm.source || 'Direct'}</TableCell>
                              <TableCell>
                                {perm.expires_at ? format(new Date(perm.expires_at), 'MMM d, yyyy') : 'Never'}
                              </TableCell>
                            </TableRow>
                          ))}
                          {effectivePermissionsQuery.data?.permissions.length === 0 && (
                            <TableRow>
                              <TableCell colSpan={3} align="center">
                                <Typography variant="body2" color="text.secondary">
                                  No effective permissions
                                </Typography>
                              </TableCell>
                            </TableRow>
                          )}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  )}
                </Stack>
              )}
            </Box>
          </Paper>
        )}

        {!selectedUser && (
          <Paper sx={{ p: 4, textAlign: 'center' }}>
            {usersQuery.isLoading ? (
              <CircularProgress />
            ) : usersQuery.isError ? (
              <Alert severity="error">Failed to load users</Alert>
            ) : (
              <>
                <PersonIcon sx={{ fontSize: 48, color: 'text.secondary', mb: 2 }} />
                <Typography variant="body1" color="text.secondary">
                  Select a user to manage their permissions
                </Typography>
              </>
            )}
          </Paper>
        )}

        {/* Assign Role Dialog */}
        <Dialog open={assignRoleOpen} onClose={() => setAssignRoleOpen(false)} maxWidth="sm" fullWidth>
          <DialogTitle>Assign Role to User</DialogTitle>
          <DialogContent>
            <LocalizationProvider dateAdapter={AdapterDateFns}>
              <Stack spacing={2} sx={{ mt: 1 }}>
                <FormControl fullWidth>
                  <InputLabel>Select Role</InputLabel>
                  <Select
                    value={roleFormData.role_key}
                    label="Select Role"
                    onChange={(e) => setRoleFormData({ ...roleFormData, role_key: e.target.value })}
                  >
                    {rolesQuery.data?.map((role: any) => (
                      <MenuItem key={role.id} value={role.key}>
                        {role.name} ({role.key})
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={roleFormData.no_expiration}
                      onChange={(e) => setRoleFormData({ ...roleFormData, no_expiration: e.target.checked })}
                    />
                  }
                  label="No expiration"
                />
                {!roleFormData.no_expiration && (
                  <DatePicker
                    label="Expires On"
                    value={roleFormData.expires_at}
                    onChange={(date: Date | null) => setRoleFormData({ ...roleFormData, expires_at: date })}
                    slotProps={{ textField: { fullWidth: true } }}
                  />
                )}
              </Stack>
            </LocalizationProvider>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setAssignRoleOpen(false)}>Cancel</Button>
            <Button onClick={handleAssignRole} variant="contained" disabled={!roleFormData.role_key}>
              Assign
            </Button>
          </DialogActions>
        </Dialog>

        {/* Grant Permission Dialog */}
        <Dialog open={assignPermOpen} onClose={() => setAssignPermOpen(false)} maxWidth="sm" fullWidth>
          <DialogTitle>Grant Permission to User</DialogTitle>
          <DialogContent>
            <LocalizationProvider dateAdapter={AdapterDateFns}>
              <Stack spacing={2} sx={{ mt: 1 }}>
                <FormControl fullWidth>
                  <InputLabel>Select Permission</InputLabel>
                  <Select
                    value={permFormData.permission_key}
                    label="Select Permission"
                    onChange={(e) => setPermFormData({ ...permFormData, permission_key: e.target.value })}
                  >
                    {permissionsQuery.data?.map((perm: any) => (
                      <MenuItem key={perm.id} value={perm.key}>
                        {perm.key} - {perm.name}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={permFormData.no_expiration}
                      onChange={(e) => setPermFormData({ ...permFormData, no_expiration: e.target.checked })}
                    />
                  }
                  label="No expiration"
                />
                {!permFormData.no_expiration && (
                  <DatePicker
                    label="Expires On"
                    value={permFormData.expires_at}
                    onChange={(date: Date | null) => setPermFormData({ ...permFormData, expires_at: date })}
                    slotProps={{ textField: { fullWidth: true } }}
                  />
                )}
              </Stack>
            </LocalizationProvider>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setAssignPermOpen(false)}>Cancel</Button>
            <Button onClick={handleAssignPermission} variant="contained" disabled={!permFormData.permission_key}>
              Grant
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    </AdminLayout>
  );
}
