import { useState, useEffect } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import AdminLayout from '../../components/AdminLayout';
import { AdminApi, AuthApi } from '../../lib/api';
import { Box, Typography, Paper, Stack, TextField, Button, MenuItem, Table, TableHead, TableRow, TableCell, TableBody, Pagination, Dialog, DialogTitle, DialogContent, DialogActions, Alert, TableContainer, Chip, FormControlLabel, Checkbox } from '@mui/material';
import { formatDateDMY } from '../../lib/date';
import { useAuthStore } from '../../app/auth';

export default function UsersPage() {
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
  
  // Role change dialog state
  const [roleChangeOpen, setRoleChangeOpen] = useState(false);
  const [selectedUserForRole, setSelectedUserForRole] = useState<{ id: number; email: string; roles: string[] } | null>(null);
  const [selectedRoles, setSelectedRoles] = useState<string[]>([]);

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
      return AuthApi.register({ 
        email, 
        password: finalPassword, 
        cellPhone: '', 
        role: newRole,
        adminToken,
        createdByAdminId: adminId
      });
    },
    onSuccess: () => {
      setSuccess('User created successfully. A welcome email with login instructions has been sent.');
      setError(null);
      setCreateOpen(false);
      setEmail('');
      setPassword('');
      setNewRole('agent');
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

  const changeRoles = useMutation({
    mutationFn: async ({ userId, roles }: { userId: number; roles: string[] }) => {
      return AdminApi.updateUserRoles(userId, roles);
    },
    onSuccess: () => {
      setSuccess('Roles updated successfully');
      setError(null);
      setRoleChangeOpen(false);
      setSelectedUserForRole(null);
      setSelectedRoles([]);
      query.refetch();
    },
    onError: () => {
      setError('Failed to update roles');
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
                    <Chip size="small" label={(u.kycStatus || u.kyc_status || '-')} color={String(u.kycStatus || u.kyc_status).startsWith('ACTIVE') ? 'success' : 'secondary' } />
                  </TableCell>
                  <TableCell>{u.kycValidUntil || u.kyc_valid_until ? formatDateDMY(u.kycValidUntil || u.kyc_valid_until) : '-'}</TableCell>
                  <TableCell>
                    <Stack direction="row" spacing={1}>
                      <Button 
                        size="small" 
                        variant="outlined" 
                        onClick={() => {
                          setSelectedUserForRole({ id: u.id, email: u.email, roles: userRoles });
                          setSelectedRoles(userRoles);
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

        <Dialog open={createOpen} onClose={() => setCreateOpen(false)} fullWidth maxWidth="xs">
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
                <MenuItem value="user">user</MenuItem>
                <MenuItem value="agent">agent</MenuItem>
                <MenuItem value="ops">ops</MenuItem>
                <MenuItem value="admin">admin</MenuItem>
              </TextField>
              <Alert severity="info" sx={{ mt: 1 }}>
                The user will receive a welcome email with login instructions and their temporary password. They will be required to change it on first login.
              </Alert>
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button variant="contained" onClick={() => createUser.mutate()} disabled={!email || createUser.isPending}>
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
          setSelectedRoles([]);
        }} fullWidth maxWidth="xs">
          <DialogTitle>Change User Role</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ mt: 1 }}>
              {error && <Alert severity="error">{error}</Alert>}
              {success && <Alert severity="success">{success}</Alert>}
              {selectedUserForRole && (
                <>
                  <Typography variant="body2" color="text.secondary">
                    Changing roles for: <strong>{selectedUserForRole.email}</strong>
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    Current roles: {selectedUserForRole.roles.join(', ')}
                  </Typography>
                  <Stack spacing={1}>
                    {['user', 'agent', 'ops', 'admin'].map((r) => (
                      <FormControlLabel
                        key={r}
                        control={
                          <Checkbox
                            checked={selectedRoles.includes(r)}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedRoles([...selectedRoles, r]);
                              } else {
                                setSelectedRoles(selectedRoles.filter((role) => role !== r));
                              }
                            }}
                          />
                        }
                        label={r.charAt(0).toUpperCase() + r.slice(1)}
                      />
                    ))}
                  </Stack>
                </>
              )}
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => {
              setRoleChangeOpen(false);
              setSelectedUserForRole(null);
              setSelectedRoles([]);
            }}>Cancel</Button>
            <Button 
              variant="contained" 
              onClick={() => selectedUserForRole && changeRoles.mutate({ userId: selectedUserForRole.id, roles: selectedRoles })} 
              disabled={!selectedUserForRole || selectedRoles.length === 0 || changeRoles.isPending}
            >
              Update Roles
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    </AdminLayout>
  );
}


