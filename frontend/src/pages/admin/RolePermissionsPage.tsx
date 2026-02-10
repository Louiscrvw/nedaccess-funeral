import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AdminApi } from '../../lib/api';
import AdminLayout from '../../components/AdminLayout';
import { useSearchParams } from 'react-router-dom';
import {
  Box,
  Typography,
  Paper,
  Stack,
  Button,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Alert,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  FormControlLabel,
  Checkbox,
  CircularProgress,
  FormGroup,
} from '@mui/material';
import {
  ExpandMore as ExpandMoreIcon,
  Security as SecurityIcon,
  Save as SaveIcon,
} from '@mui/icons-material';

interface Permission {
  id: number;
  key: string;
  name: string;
  description: string | null;
  resource_type: string | null;
  action: string;
}

interface Role {
  id: number;
  key: string;
  name: string;
  description: string | null;
  is_system_role: boolean;
}

export default function RolePermissionsPage() {
  const [searchParams] = useSearchParams();
  const roleIdParam = searchParams.get('role');
  
  const [selectedRoleId, setSelectedRoleId] = useState<number | null>(roleIdParam ? parseInt(roleIdParam, 10) : null);
  const [assignedPermissions, setAssignedPermissions] = useState<Set<number>>(new Set());
  const [originalPermissions, setOriginalPermissions] = useState<Set<number>>(new Set());
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set(['application']));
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

  const permissionsQuery = useQuery({
    queryKey: ['permissions'],
    queryFn: async () => {
      const { data } = await AdminApi.listPermissions();
      return data.permissions || [];
    },
  });

  const rolePermissionsQuery = useQuery({
    queryKey: ['rolePermissions', selectedRoleId],
    queryFn: async () => {
      if (!selectedRoleId) return [];
      const { data } = await AdminApi.getRolePermissions(selectedRoleId);
      return data.permissions || [];
    },
    enabled: !!selectedRoleId,
  });

  const updateMutation = useMutation({
    mutationFn: ({ roleId, permissionIds }: { roleId: number; permissionIds: number[] }) => 
      AdminApi.updateRolePermissions(roleId, permissionIds),
    onSuccess: () => {
      setSuccess('Role permissions updated successfully');
      setError(null);
      setOriginalPermissions(new Set(assignedPermissions));
      queryClient.invalidateQueries({ queryKey: ['rolePermissions'] });
    },
    onError: (error: any) => {
      setError(error.response?.data?.message || 'Failed to update role permissions');
      setSuccess(null);
    },
  });

  // Update assigned permissions when role permissions are loaded
  useEffect(() => {
    if (rolePermissionsQuery.data) {
      const permissionIds = new Set(rolePermissionsQuery.data.map((p: Permission) => p.id));
      setAssignedPermissions(permissionIds);
      setOriginalPermissions(permissionIds);
    }
  }, [rolePermissionsQuery.data]);

  const handleRoleChange = (roleId: number) => {
    setSelectedRoleId(roleId);
    setError(null);
    setSuccess(null);
  };

  const handlePermissionToggle = (permissionId: number) => {
    const newAssigned = new Set(assignedPermissions);
    if (newAssigned.has(permissionId)) {
      newAssigned.delete(permissionId);
    } else {
      newAssigned.add(permissionId);
    }
    setAssignedPermissions(newAssigned);
  };

  const handleGroupToggle = (groupPerms: Permission[]) => {
    const groupPermIds = groupPerms.map(p => p.id);
    const allSelected = groupPermIds.every(id => assignedPermissions.has(id));
    
    const newAssigned = new Set(assignedPermissions);
    if (allSelected) {
      // Deselect all in group
      groupPermIds.forEach(id => newAssigned.delete(id));
    } else {
      // Select all in group
      groupPermIds.forEach(id => newAssigned.add(id));
    }
    setAssignedPermissions(newAssigned);
  };

  const toggleAccordion = (group: string) => {
    const newExpanded = new Set(expandedGroups);
    if (newExpanded.has(group)) {
      newExpanded.delete(group);
    } else {
      newExpanded.add(group);
    }
    setExpandedGroups(newExpanded);
  };

  const handleSave = () => {
    if (!selectedRoleId) return;
    const permissionIds = Array.from(assignedPermissions);
    updateMutation.mutate({ roleId: selectedRoleId, permissionIds });
  };

  const hasUnsavedChanges = () => {
    if (assignedPermissions.size !== originalPermissions.size) return true;
    for (const id of assignedPermissions) {
      if (!originalPermissions.has(id)) return true;
    }
    return false;
  };

  // Group permissions by resource_type
  const groupedPermissions = (permissionsQuery.data || []).reduce((acc: Record<string, Permission[]>, perm) => {
    const group = perm.resource_type || 'other';
    if (!acc[group]) acc[group] = [];
    acc[group].push(perm);
    return acc;
  }, {});

  const resourceTypes = Object.keys(groupedPermissions).sort();

  const selectedRole = rolesQuery.data?.find((r: Role) => r.id === selectedRoleId);

  return (
    <AdminLayout>
      <Box>
        <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 3 }}>
          <Stack direction="row" alignItems="center" spacing={2}>
            <SecurityIcon fontSize="large" />
            <Typography variant="h4">Manage Role Permissions</Typography>
          </Stack>
          <Button
            variant="contained"
            startIcon={<SaveIcon />}
            onClick={handleSave}
            disabled={!selectedRoleId || !hasUnsavedChanges() || updateMutation.isPending}
          >
            Save Changes
          </Button>
        </Stack>

        {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>{error}</Alert>}
        {success && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setSuccess(null)}>{success}</Alert>}

        <Paper sx={{ p: 3, mb: 3 }}>
          <FormControl fullWidth>
            <InputLabel>Select Role</InputLabel>
            <Select
              value={selectedRoleId || ''}
              label="Select Role"
              onChange={(e) => handleRoleChange(Number(e.target.value))}
            >
              {rolesQuery.data?.map((role: Role) => (
                <MenuItem key={role.id} value={role.id}>
                  {role.name} ({role.key})
                  {role.is_system_role && ' - System Role'}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          {selectedRole && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
              {selectedRole.description || 'No description'}
            </Typography>
          )}
        </Paper>

        {permissionsQuery.isLoading || rolePermissionsQuery.isLoading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
            <CircularProgress />
          </Box>
        ) : selectedRoleId ? (
          <>
            {resourceTypes.map((resourceType) => {
              const groupPerms = groupedPermissions[resourceType];
              const allSelected = groupPerms.every(p => assignedPermissions.has(p.id));
              const someSelected = groupPerms.some(p => assignedPermissions.has(p.id));

              return (
                <Accordion
                  key={resourceType}
                  expanded={expandedGroups.has(resourceType)}
                  onChange={() => toggleAccordion(resourceType)}
                  sx={{ mb: 2 }}
                >
                  <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                    <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ width: '100%', pr: 2 }}>
                      <Typography variant="h6">
                        {resourceType.charAt(0).toUpperCase() + resourceType.slice(1)} ({groupPerms.length} permissions)
                      </Typography>
                      <FormControlLabel
                        control={
                          <Checkbox
                            checked={allSelected}
                            indeterminate={someSelected && !allSelected}
                            onChange={(e) => {
                              e.stopPropagation();
                              handleGroupToggle(groupPerms);
                            }}
                            onClick={(e) => e.stopPropagation()}
                          />
                        }
                        label="Select All"
                        onClick={(e) => e.stopPropagation()}
                      />
                    </Stack>
                  </AccordionSummary>
                  <AccordionDetails>
                    <FormGroup>
                      {groupPerms.map((permission) => (
                        <FormControlLabel
                          key={permission.id}
                          control={
                            <Checkbox
                              checked={assignedPermissions.has(permission.id)}
                              onChange={() => handlePermissionToggle(permission.id)}
                            />
                          }
                          label={
                            <Box>
                              <Typography variant="body2" component="span" sx={{ fontFamily: 'monospace', fontWeight: 500 }}>
                                {permission.key}
                              </Typography>
                              {' - '}
                              <Typography variant="body2" component="span" color="text.secondary">
                                {permission.description || permission.name}
                              </Typography>
                            </Box>
                          }
                        />
                      ))}
                    </FormGroup>
                  </AccordionDetails>
                </Accordion>
              );
            })}

            {hasUnsavedChanges() && (
              <Paper sx={{ p: 2, mt: 3, backgroundColor: 'warning.light' }}>
                <Typography variant="body2" color="warning.dark">
                  You have unsaved changes. Click "Save Changes" to apply them.
                </Typography>
              </Paper>
            )}
          </>
        ) : (
          <Paper sx={{ p: 4, textAlign: 'center' }}>
            <Typography variant="body1" color="text.secondary">
              Select a role to manage its permissions
            </Typography>
          </Paper>
        )}
      </Box>
    </AdminLayout>
  );
}
