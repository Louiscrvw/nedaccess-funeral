import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import AdminLayout from '../../components/AdminLayout';
import { AdminApi, AuthApi } from '../../lib/api';
import { Box, Typography, Paper, Stack, TextField, Button, MenuItem, Table, TableHead, TableRow, TableCell, TableBody, Pagination, Dialog, DialogTitle, DialogContent, DialogActions, Alert, TableContainer, Chip, FormControlLabel, Checkbox, RadioGroup, Radio, FormControl, FormLabel, Select, OutlinedInput, type SelectChangeEvent } from '@mui/material';
import { formatDateDMY } from '../../lib/date';
import { useAuthStore } from '../../app/auth';

export default function UsersPage() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [kycStatus, setKycStatus] = useState('');
  const [role, setRole] = useState('');
  const [page, setPage] = useState(1);
  const limit = 10;
  const [createOpen, setCreateOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newRole, setNewRole] = useState('agent');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const { user } = useAuthStore();
  const [resetPasswordOpen, setResetPasswordOpen] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null);
  const [sendEmail, setSendEmail] = useState(true);
  const [resetResult, setResetResult] = useState<string | null>(null);
  const queryClient = useQueryClient();
  
  // Role change dialog state
  const [roleChangeOpen, setRoleChangeOpen] = useState(false);
  const [selectedUserForRole, setSelectedUserForRole] = useState<{ id: number; email: string; roles: string[] } | null>(null);
  const [selectedRole, setSelectedRole] = useState<string>('user');
  
  // Product visibility for OPS users
  const [selectedProductIds, setSelectedProductIds] = useState<number[]>([]);
  const [newUserProductIds, setNewUserProductIds] = useState<number[]>([]);
  
  // Fetch products for visibility selection
  const productsQuery = useQuery({
    queryKey: ['adminProducts'],
    queryFn: async () => (await AdminApi.listProducts()).data as any,
  });

  // Debounce search query
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedQ(q);
    }, 300);
    return () => clearTimeout(handler);
  }, [q]);

  // Reset page to 1 when filters change
  useEffect(() => {
    setPage(1);
  }, [debouncedQ, kycStatus, role]);

  const query = useQuery({
    queryKey: ['adminUsers', { q: debouncedQ, kycStatus, role, page, limit }],
    queryFn: async () => (await AdminApi.listUsersReport({ q: debouncedQ, kycStatus, role, offset: (page - 1) * limit, limit })).data as any,
  });

  // Generate a random temporary password
  const generateTempPassword = () => {
    const chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%';
    let result = '';
    for (let i = 0; i < 12; i++) {
      result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return result;
  };

  const createUser = useMutation({
    mutationFn: async () => {
      const adminToken = import.meta.env.VITE_ADMIN_REGISTRATION_TOKEN;
      const adminId = user?.id ? Number(user.id) : undefined;
      // Generate temp password if not provided
      const finalPassword = password || generateTempPassword();
      const response = await AuthApi.register({ 
        email, 
        password: finalPassword, 
        cellPhone: '', 
        role: newRole,
        privacyPolicyAccepted: true, // Admin-created users implicitly accept
        awsConsentAccepted: true, // Admin-created users implicitly accept
        adminToken,
        createdByAdminId: adminId
      });
      
      // If OPS role and products selected, grant access
      if (newRole === 'ops' && newUserProductIds.length > 0 && response.data.id) {
        const userId = response.data.id; // ✅ FIX: Backend returns id directly, not user.id
        for (const productId of newUserProductIds) {
          await AdminApi.grantProductAccess(userId, productId);
        }
      }
      
      return response;
    },
    onSuccess: () => {
      setSuccess('User created successfully. A welcome email with login instructions has been sent.');
      setError(null);
      setCreateOpen(false);
      setEmail('');
      setPassword('');
      setNewRole('agent');
      setNewUserProductIds([]);
      query.refetch();
    },
    onError: () => {
      setError('Failed to create user');
      setSuccess(null);
    }
  });

  const resetPassword = useMutation({
    mutationFn: async (userId: number) => {
      return AdminApi.resetUserPassword(userId, { sendEmail });
    },
    onSuccess: (response) => {
      setSuccess(`Password reset successful. Temporary password: ${response.data.temporaryPassword}`);
      setResetResult(response.data.temporaryPassword);
      setError(null);
      query.refetch();
    },
    onError: () => {
      setError('Failed to reset password');
      setSuccess(null);
    }
  });

  const unlockUser = useMutation({
    mutationFn: async (email: string) => {
      return AdminApi.unlockUser(email);
    },
    onSuccess: () => {
      query.refetch();
    },
  });

  const changeRoles = useMutation({
    mutationFn: async ({ userId, role, productIds }: { userId: number; role: string; productIds: number[] }) => {
      // Update role in JSON column
      await AdminApi.updateUserRoles(userId, [role]);
      
      // If changing to OPS, handle product access
      if (role === 'ops') {
        // Get current product access
        const currentAccess = await AdminApi.getUserProductAccess(userId);
        const currentProductIds = currentAccess.data.products.map((p: any) => p.product_id);
        
        // Revoke products no longer selected
        for (const pid of currentProductIds) {
          if (!productIds.includes(pid)) {
            await AdminApi.revokeProductAccess(userId, pid);
          }
        }
        
        // Grant new products
        for (const pid of productIds) {
          if (!currentProductIds.includes(pid)) {
            await AdminApi.grantProductAccess(userId, pid);
          }
        }
      } else {
        // If changing from OPS to another role, revoke all product access
        const currentAccess = await AdminApi.getUserProductAccess(userId);
        for (const access of currentAccess.data.products) {
          await AdminApi.revokeProductAccess(userId, access.product_id);
        }
      }
    },
    onSuccess: () => {
      setSuccess('Role and product access updated successfully');
      setError(null);
      setRoleChangeOpen(false);
      setSelectedUserForRole(null);
      setSelectedRole('user');
      setSelectedProductIds([]);
      query.refetch();
      queryClient.invalidateQueries({ queryKey: ['adminProducts'] });
    },
    onError: () => {
      setError('Failed to update role');
      setSuccess(null);
    }
  });

  const items = (query.data?.items || []) as any[];
  const total = Number(query.data?.total || 0);
  const pageCount = Math.max(1, Math.ceil(total / limit));

  return (
    <AdminLayout>
      <Box>
        <Typography variant="h5" sx={{ fontWeight: 600, mb: 2 }}>Users</Typography>
        <Paper sx={{ p: 2, mb: 2 }}>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={1} alignItems={{ md: 'center' }}>
            <TextField label="Search by email" value={q} onChange={(e) => setQ(e.target.value)} fullWidth placeholder="Enter email address..." />
            <TextField label="KYC Status" value={kycStatus} onChange={(e) => setKycStatus(e.target.value)} select sx={{ minWidth: 160 }}>
              <MenuItem value="">Any</MenuItem>
              <MenuItem value="ACTIVE">ACTIVE</MenuItem>
              <MenuItem value="EXPIRED">EXPIRED</MenuItem>
              <MenuItem value="FAILED">FAILED</MenuItem>
              <MenuItem value="NONE">NONE</MenuItem>
            </TextField>
            <TextField label="Role" value={role} onChange={(e) => setRole(e.target.value)} select sx={{ minWidth: 160 }}>
              <MenuItem value="">Any</MenuItem>
              <MenuItem value="user">user</MenuItem>
              <MenuItem value="agent">agent</MenuItem>
              <MenuItem value="ops">ops</MenuItem>
              <MenuItem value="admin">admin</MenuItem>
            </TextField>

            <Button variant="contained" onClick={() => setCreateOpen(true)}>Create User</Button>
          </Stack>
        </Paper>
        <Paper>
          <TableContainer sx={{ borderRadius: 1, border: '1px solid', borderColor: 'divider', overflowX: 'auto', maxWidth: '100%' }}>
          <Table size="small" stickyHeader sx={{ minWidth: { xs: 800, md: 900 } }}>
            <TableHead>
              <TableRow sx={{ '& th': { bgcolor: 'action.hover', fontWeight: 700 } }}>
                <TableCell>ID</TableCell>
                <TableCell>Email</TableCell>
                <TableCell>Roles</TableCell>
                <TableCell>Created</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>KYC Status</TableCell>
                <TableCell>KYC Valid Until</TableCell>
                <TableCell>Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map((u) => {
                const userRoles = (() => {
                  try {
                    if (Array.isArray(u.roles)) return u.roles;
                    if (typeof u.roles === 'string') return JSON.parse(u.roles);
                    return ['user'];
                  } catch {
                    return ['user'];
                  }
                })();
                return (
                <TableRow key={u.id} sx={{ '&:nth-of-type(odd)': { bgcolor: 'action.hover' } }}>
                  <TableCell>{u.id}</TableCell>
                  <TableCell>{u.email}</TableCell>
                  <TableCell>
                    {userRoles.map((r: string) => (
                      <Chip key={r} size="small" label={r} sx={{ mr: 0.5, mb: 0.5 }} 
                        color={r === 'admin' ? 'error' : r === 'ops' ? 'warning' : r === 'agent' ? 'info' : 'secondary' } 
                      />
                    ))}
                  </TableCell>
                  <TableCell>{u.created_at ? formatDateDMY(u.created_at) : '-'}</TableCell>
                  <TableCell>
                    {u.account_locked_until && new Date(u.account_locked_until) > new Date() ? (
                      <Chip size="small" label="Locked" color="error" />
                    ) : (
                      <Chip size="small" label="Active" color="success" />
                    )}
                  </TableCell>
                  <TableCell>
                    <Chip size="small" label={(u.kycStatus || u.kyc_status || '-')} color={String(u.kycStatus || u.kyc_status).startsWith('ACTIVE') ? 'success' : 'secondary' } />
                  </TableCell>
                  <TableCell>{u.kycValidUntil || u.kyc_valid_until ? formatDateDMY(u.kycValidUntil || u.kyc_valid_until) : '-'}</TableCell>
                  <TableCell>
                    <Stack direction="row" spacing={1} flexWrap="wrap">
                      <Button 
                        size="small" 
                        variant="outlined" 
                        onClick={async () => {
                          setSelectedUserForRole({ id: u.id, email: u.email, roles: userRoles });
                          // Take first role as primary (or default to 'user')
                          const primaryRole = userRoles.length > 0 ? userRoles[0] : 'user';
                          setSelectedRole(primaryRole);
                          
                          // If OPS user, fetch current product access
                          if (primaryRole === 'ops') {
                            try {
                              const access = await AdminApi.getUserProductAccess(u.id);
                              setSelectedProductIds(access.data.products.map((a: any) => a.product_id));
                            } catch (err) {
                              setSelectedProductIds([]);
                            }
                          } else {
                            setSelectedProductIds([]);
                          }
                          
                          setRoleChangeOpen(true);
                        }}
                      >
                        Change Role
                      </Button>
                      <Button 
                        size="small" 
                        variant="outlined" 
                        onClick={() => {
                          setSelectedUserId(u.id);
                          setResetPasswordOpen(true);
                          setResetResult(null);
                        }}
                      >
                        Reset Password
                      </Button>
                      {u.account_locked_until && new Date(u.account_locked_until) > new Date() && (
                        <Button
                          size="small"
                          variant="outlined"
                          color="error"
                          disabled={unlockUser.isPending}
                          onClick={() => unlockUser.mutate(u.email)}
                        >
                          Unlock
                        </Button>
                      )}
                    </Stack>
                  </TableCell>
                </TableRow>
              );})}
            </TableBody>
          </Table>
          </TableContainer>
          <Box sx={{ p: 2, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Typography variant="caption">Total: {total}</Typography>
            <Pagination page={page} count={pageCount} onChange={(_, p) => setPage(p)} />
          </Box>
        </Paper>

        <Dialog open={createOpen} onClose={() => {
          setCreateOpen(false);
          setEmail('');
          setPassword('');
          setNewRole('agent');
          setNewUserProductIds([]);
        }} fullWidth maxWidth="sm">
          <DialogTitle>Create User</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ mt: 1 }}>
              {error && <Alert severity="error">{error}</Alert>}
              {success && <Alert severity="success">{success}</Alert>}
              <TextField label="Email" value={email} onChange={(e) => setEmail(e.target.value)} fullWidth required />
              <TextField 
                label="Temporary Password (optional)" 
                type="password" 
                value={password} 
                onChange={(e) => setPassword(e.target.value)} 
                fullWidth 
                helperText="Leave blank to auto-generate a secure password"
              />
              <TextField label="Role" value={newRole} onChange={(e) => setNewRole(e.target.value)} select fullWidth>
                <MenuItem value="user">User</MenuItem>
                <MenuItem value="agent">Agent</MenuItem>
                <MenuItem value="ops">OPS</MenuItem>
                <MenuItem value="admin">Admin</MenuItem>
              </TextField>
              
              {newRole === 'ops' && (
                <FormControl fullWidth>
                  <FormLabel>Product Visibility (Select products this OPS user can access)</FormLabel>
                  <Select<number[]>
                    multiple
                    value={newUserProductIds}
                    onChange={(e) => {
                      const value = e.target.value;
                      setNewUserProductIds(typeof value === 'string' ? [] : value as number[]);
                    }}
                    input={<OutlinedInput />}
                    renderValue={(selected) => {
                      const products = productsQuery.data?.products || [];
                      return (selected as number[])
                        .map((id: number) => products.find((p: any) => p.id === id)?.name || `Product ${id}`)
                        .join(', ');
                    }}
                  >
                    {(productsQuery.data?.products || []).map((product: any) => (
                      <MenuItem key={product.id} value={product.id}>
                        <Checkbox checked={newUserProductIds.includes(product.id)} />
                        {product.name}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              )}
              
              <Alert severity="info" sx={{ mt: 1 }}>
                The user will receive a welcome email with login instructions and their temporary password. They will be required to change it on first login.
              </Alert>
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => {
              setCreateOpen(false);
              setEmail('');
              setPassword('');
              setNewRole('agent');
              setNewUserProductIds([]);
            }}>Cancel</Button>
            <Button 
              variant="contained" 
              onClick={() => createUser.mutate()} 
              disabled={!email || createUser.isPending || (newRole === 'ops' && newUserProductIds.length === 0)}
            >
              {createUser.isPending ? 'Creating...' : 'Create User'}
            </Button>
          </DialogActions>
        </Dialog>

        <Dialog open={resetPasswordOpen} onClose={() => {
          setResetPasswordOpen(false);
          setResetResult(null);
        }} fullWidth maxWidth="xs">
          <DialogTitle>Reset User Password</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ mt: 1 }}>
              {error && <Alert severity="error">{error}</Alert>}
              {success && <Alert severity="success">{success}</Alert>}
              {resetResult && (
                <Alert severity="info">
                  <Typography variant="body2">
                    Temporary Password: <strong>{resetResult}</strong>
                  </Typography>
                  <Typography variant="caption">
                    Save this password - it will not be shown again.
                  </Typography>
                </Alert>
              )}
              <FormControlLabel
                control={
                  <Checkbox 
                    checked={sendEmail} 
                    onChange={(e) => setSendEmail(e.target.checked)} 
                  />
                }
                label="Send password reset email to user"
              />
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => {
              setResetPasswordOpen(false);
              setResetResult(null);
            }}>Close</Button>
            {!resetResult && (
              <Button 
                variant="contained" 
                onClick={() => selectedUserId && resetPassword.mutate(selectedUserId)} 
                disabled={!selectedUserId || resetPassword.isPending}
              >
                Reset Password
              </Button>
            )}
          </DialogActions>
        </Dialog>

        <Dialog open={roleChangeOpen} onClose={() => {
          setRoleChangeOpen(false);
          setSelectedUserForRole(null);
          setSelectedRole('user');
          setSelectedProductIds([]);
        }} fullWidth maxWidth="sm">
          <DialogTitle>Change User Role</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ mt: 1 }}>
              {error && <Alert severity="error">{error}</Alert>}
              {success && <Alert severity="success">{success}</Alert>}
              {selectedUserForRole && (
                <>
                  <Typography variant="body2" color="text.secondary">
                    Changing role for: <strong>{selectedUserForRole.email}</strong>
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    Current role: {selectedUserForRole.roles.join(', ')}
                  </Typography>
                  
                  <FormControl component="fieldset">
                    <FormLabel component="legend">Select Role</FormLabel>
                    <RadioGroup
                      value={selectedRole}
                      onChange={(e) => {
                        const newRole = e.target.value;
                        setSelectedRole(newRole);
                        // Reset product selection when role changes
                        if (newRole !== 'ops') {
                          setSelectedProductIds([]);
                        }
                      }}
                    >
                      <FormControlLabel value="user" control={<Radio />} label="User" />
                      <FormControlLabel value="agent" control={<Radio />} label="Agent" />
                      <FormControlLabel value="ops" control={<Radio />} label="OPS" />
                      <FormControlLabel value="admin" control={<Radio />} label="Admin" />
                    </RadioGroup>
                  </FormControl>
                  
                  {selectedRole === 'ops' && (
                    <FormControl fullWidth>
                      <FormLabel>Product Visibility (Select products this OPS user can access)</FormLabel>
                      <Select<number[]>
                        multiple
                        value={selectedProductIds}
                        onChange={(e) => {
                          const value = e.target.value;
                          setSelectedProductIds(typeof value === 'string' ? [] : value as number[]);
                        }}
                        input={<OutlinedInput />}
                        renderValue={(selected) => {
                          const products = productsQuery.data?.products || [];
                          return (selected as number[])
                            .map((id: number) => products.find((p: any) => p.id === id)?.name || `Product ${id}`)
                            .join(', ');
                        }}
                      >
                        {(productsQuery.data?.products || []).map((product: any) => (
                          <MenuItem key={product.id} value={product.id}>
                            <Checkbox checked={selectedProductIds.includes(product.id)} />
                            {product.name}
                          </MenuItem>
                        ))}
                      </Select>
                      {selectedProductIds.length === 0 && (
                        <Alert severity="warning" sx={{ mt: 1 }}>
                          OPS users must have at least one product assigned for access.
                        </Alert>
                      )}
                    </FormControl>
                  )}
                </>
              )}
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => {
              setRoleChangeOpen(false);
              setSelectedUserForRole(null);
              setSelectedRole('user');
              setSelectedProductIds([]);
            }}>Cancel</Button>
            <Button 
              variant="contained" 
              onClick={() => selectedUserForRole && changeRoles.mutate({ 
                userId: selectedUserForRole.id, 
                role: selectedRole,
                productIds: selectedProductIds
              })} 
              disabled={!selectedUserForRole || changeRoles.isPending || (selectedRole === 'ops' && selectedProductIds.length === 0)}
            >
              Update Role
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    </AdminLayout>
  );
}


