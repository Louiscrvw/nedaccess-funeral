import { useState, useEffect, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import AdminLayout from '../../components/AdminLayout';
import { AdminApi, AuthApi, type BulkUploadResponse } from '../../lib/api';
import { Box, Typography, Paper, Stack, TextField, Button, MenuItem, Table, TableHead, TableRow, TableCell, TableBody, Pagination, Dialog, DialogTitle, DialogContent, DialogActions, Alert, TableContainer, Chip, FormControlLabel, Checkbox, RadioGroup, Radio, FormControl, FormLabel, Select, OutlinedInput, type SelectChangeEvent, LinearProgress, Tooltip, IconButton, Menu, ListItemIcon, ListItemText, Divider } from '@mui/material';
import { formatDateDMY, formatDateTimeDMY, parseDisplayDate } from '../../lib/date';
import { useAuthStore } from '../../app/auth';
import Papa from 'papaparse';
import CloudUploadIcon from '@mui/icons-material/CloudUpload';
import DownloadIcon from '@mui/icons-material/Download';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import ManageAccountsIcon from '@mui/icons-material/ManageAccounts';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import LockResetIcon from '@mui/icons-material/LockReset';
import LockOpenIcon from '@mui/icons-material/LockOpen';
import BlockIcon from '@mui/icons-material/Block';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import RestartAltIcon from '@mui/icons-material/RestartAlt';

export default function UsersPage() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [kycStatus, setKycStatus] = useState('');
  const [role, setRole] = useState('');
  const [lockedOnly, setLockedOnly] = useState(false);
  const [page, setPage] = useState(1);
  const limit = 10;
  const [createOpen, setCreateOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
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

  // Per-row action menu
  const [actionMenu, setActionMenu] = useState<{ el: HTMLElement; user: any; userRoles: string[] } | null>(null);

  // Disable/enable dialog state
  const [disableConfirmOpen, setDisableConfirmOpen] = useState(false);
  const [selectedUserForDisable, setSelectedUserForDisable] = useState<{ id: number; email: string; isDisabled: boolean } | null>(null);

  // KYC reset dialog state
  const [kycResetConfirmOpen, setKycResetConfirmOpen] = useState(false);
  const [selectedUserForKycReset, setSelectedUserForKycReset] = useState<{ id: number; email: string } | null>(null);

  // Bulk upload state
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkStep, setBulkStep] = useState<'upload' | 'preview' | 'results'>('upload');
  const [bulkRows, setBulkRows] = useState<Record<string, string>[]>([]);
  const [bulkHeaders, setBulkHeaders] = useState<string[]>([]);
  const [bulkValidation, setBulkValidation] = useState<Array<{ row: number; errors: string[] }>>([]);
  const [bulkResult, setBulkResult] = useState<BulkUploadResponse | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const CORE_COLUMNS = ['email', 'role', 'firstName', 'lastName', 'cellPhone'];
  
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
  }, [debouncedQ, kycStatus, role, lockedOnly]);

  const query = useQuery({
    queryKey: ['adminUsers', { q: debouncedQ, kycStatus, role, lockedOnly, page, limit }],
    queryFn: async () => (await AdminApi.listUsersReport({ q: debouncedQ, kycStatus, role, locked: lockedOnly ? 'true' : undefined, offset: (page - 1) * limit, limit })).data as any,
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
      if (!firstName.trim() || !lastName.trim()) {
        throw new Error('First name and last name are required');
      }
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
        createdByAdminId: adminId,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
      });
      
      // If OPS role and products selected, grant access
      if (newRole === 'ops' && newUserProductIds.length > 0 && response.data.id) {
        const userId = response.data.id;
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
      setFirstName('');
      setLastName('');
      setPassword('');
      setNewRole('agent');
      setNewUserProductIds([]);
      query.refetch();
    },
    onError: (err: any) => {
      setError(err?.message || 'Failed to create user');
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
    mutationFn: async (userId: number) => AdminApi.unlockUser(userId),
    onSuccess: (response) => {
      setSuccess((response.data as any)?.message || 'Account has been unlocked.');
      setError(null);
      query.refetch();
    },
    onError: () => {
      setError('Failed to unlock account.');
      setSuccess(null);
    },
  });

  const disableUser = useMutation({
    mutationFn: async (userId: number) => AdminApi.disableUser(userId),
    onSuccess: () => {
      setSuccess('User has been disabled.');
      setError(null);
      setDisableConfirmOpen(false);
      setSelectedUserForDisable(null);
      query.refetch();
    },
    onError: () => {
      setError('Failed to disable user');
      setSuccess(null);
    },
  });

  const enableUser = useMutation({
    mutationFn: async (userId: number) => AdminApi.enableUser(userId),
    onSuccess: () => {
      setSuccess('User has been re-enabled.');
      setError(null);
      setDisableConfirmOpen(false);
      setSelectedUserForDisable(null);
      query.refetch();
    },
    onError: () => {
      setError('Failed to enable user');
      setSuccess(null);
    },
  });

  const resetKyc = useMutation({
    mutationFn: async (userId: number) => AdminApi.resetUserKyc(userId),
    onSuccess: () => {
      setSuccess('KYC has been reset for this user.');
      setError(null);
      setKycResetConfirmOpen(false);
      setSelectedUserForKycReset(null);
      query.refetch();
    },
    onError: () => {
      setError('Failed to reset KYC');
      setSuccess(null);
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
        const currentProductIds = currentAccess.data.products.map((p: any) => p.id);
        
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
          await AdminApi.revokeProductAccess(userId, access.id);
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

  // Bulk upload: parse CSV and validate
  const handleFileSelect = (file: File) => {
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (h) => h.trim(),
      complete: (results) => {
        const headers = results.meta.fields || [];
        const rows = results.data.filter(row =>
          Object.values(row).some(v => v && v.trim() !== '')
        );

        if (rows.length === 0) {
          setError('CSV file is empty or contains no valid data rows.');
          return;
        }
        if (rows.length > 100) {
          setError('CSV file exceeds 100 rows. Please split into smaller batches.');
          return;
        }
        if (!headers.includes('email') || !headers.includes('role')) {
          setError('CSV must contain "email" and "role" columns.');
          return;
        }

        const validRoles = ['admin', 'agent', 'user', 'ops'];
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        const seenEmails = new Set<string>();
        const validation: Array<{ row: number; errors: string[] }> = [];

        rows.forEach((row, idx) => {
          const rowErrors: string[] = [];
          const email = (row.email || '').trim().toLowerCase();
          const role = (row.role || '').trim().toLowerCase();

          if (!email) {
            rowErrors.push('Email is required');
          } else if (!emailRegex.test(email)) {
            rowErrors.push('Invalid email format');
          } else if (seenEmails.has(email)) {
            rowErrors.push('Duplicate email in CSV');
          } else {
            seenEmails.add(email);
          }

          if (!role) {
            rowErrors.push('Role is required');
          } else if (!validRoles.includes(role)) {
            rowErrors.push(`Invalid role "${role}". Must be: ${validRoles.join(', ')}`);
          }

          if (rowErrors.length > 0) {
            validation.push({ row: idx + 1, errors: rowErrors });
          }
        });

        setBulkHeaders(headers);
        setBulkRows(rows);
        setBulkValidation(validation);
        setBulkStep('preview');
        setError(null);
      },
      error: (err) => {
        setError(`Failed to parse CSV: ${err.message}`);
      },
    });
  };

  const bulkUpload = useMutation({
    mutationFn: async () => {
      const agentProfileKeys = bulkHeaders.filter(h => !CORE_COLUMNS.includes(h));
      const invalidRowNumbers = new Set(bulkValidation.map(v => v.row));

      const users = bulkRows.filter((_, idx) => !invalidRowNumbers.has(idx + 1)).map(row => {
        const email = (row.email || '').trim().toLowerCase();
        const role = (row.role || '').trim().toLowerCase();
        const firstName = (row.firstName || '').trim() || undefined;
        const lastName = (row.lastName || '').trim() || undefined;
        const cellPhone = (row.cellPhone || '').trim() || undefined;

        const agentProfile: Record<string, string> = {};
        if (role === 'agent') {
          for (const key of agentProfileKeys) {
            const val = (row[key] || '').trim();
            if (val) agentProfile[key] = val;
          }
        }

        return {
          email,
          role,
          firstName,
          lastName,
          cellPhone,
          ...(Object.keys(agentProfile).length > 0 ? { agentProfile } : {}),
        };
      });

      const response = await AdminApi.bulkUploadUsers(users);
      return response.data;
    },
    onSuccess: (data) => {
      setBulkResult(data);
      setBulkStep('results');
      query.refetch();
    },
    onError: (err: any) => {
      setError(err?.response?.data?.message || err.message || 'Bulk upload failed');
    },
  });

  const resetBulkDialog = () => {
    setBulkOpen(false);
    setBulkStep('upload');
    setBulkRows([]);
    setBulkHeaders([]);
    setBulkValidation([]);
    setBulkResult(null);
    setError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const downloadErrorReport = () => {
    if (!bulkResult) return;
    const rows = [
      ['email', 'status', 'detail'],
      ...bulkResult.created.map(r => [r.email, 'created', `userId: ${r.userId}`]),
      ...bulkResult.skipped.map(r => [r.email, 'skipped', r.reason]),
      ...bulkResult.errors.map(r => [r.email, 'error', r.error]),
    ];
    const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bulk-upload-results.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const items = (query.data?.items || []) as any[];
  const total = Number(query.data?.total || 0);
  const pageCount = Math.max(1, Math.ceil(total / limit));

  return (
    <AdminLayout>
      <Box>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
          <Typography variant="h5" sx={{ fontWeight: 600 }}>Users</Typography>
          <Stack direction="row" spacing={1}>
            <Button variant="contained" onClick={() => setCreateOpen(true)}>Create User</Button>
            <Button variant="contained" color="secondary" startIcon={<CloudUploadIcon />} onClick={() => setBulkOpen(true)}>Bulk Upload</Button>
          </Stack>
        </Stack>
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
            <FormControlLabel
              control={<Checkbox checked={lockedOnly} onChange={(e) => setLockedOnly(e.target.checked)} size="small" />}
              label="Locked only"
              sx={{ whiteSpace: 'nowrap', ml: 1 }}
            />
          </Stack>
        </Paper>
        <Paper>
          <TableContainer sx={{ borderRadius: 1, border: '1px solid', borderColor: 'divider', overflowX: 'auto', maxWidth: '100%' }}>
          <Table size="small" stickyHeader sx={{ minWidth: { xs: 800, md: 900 } }}>
            <TableHead>
              <TableRow sx={{ '& th': { bgcolor: 'action.hover', fontWeight: 700 } }}>
                <TableCell>ID</TableCell>
                <TableCell>Email</TableCell>
                <TableCell>Name</TableCell>
                <TableCell>Roles</TableCell>
                <TableCell>Created</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>KYC Status</TableCell>
                <TableCell>KYC Valid Until</TableCell>
                <TableCell align="center" sx={{ width: 48 }}>Actions</TableCell>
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
                  <TableCell>{[u.first_name, u.last_name].filter(Boolean).join(' ') || '—'}</TableCell>
                  <TableCell>
                    {userRoles.map((r: string) => (
                      <Chip key={r} size="small" label={r} sx={{ mr: 0.5, mb: 0.5 }} 
                        color={r === 'admin' ? 'error' : r === 'ops' ? 'warning' : r === 'agent' ? 'info' : 'secondary' } 
                      />
                    ))}
                  </TableCell>
                  <TableCell>{u.created_at ? formatDateDMY(u.created_at) : '-'}</TableCell>
                  <TableCell>
                    {u.disabled_at ? (
                      <Chip size="small" label="Disabled" color="default" />
                    ) : u.account_locked_until && (parseDisplayDate(u.account_locked_until)?.getTime() ?? 0) > Date.now() ? (
                      <Tooltip title={`Locked until ${formatDateTimeDMY(u.account_locked_until)}`}>
                        <Chip size="small" label="Locked" color="error" />
                      </Tooltip>
                    ) : (
                      <Chip size="small" label="Active" color="success" />
                    )}
                  </TableCell>
                  <TableCell>
                    <Chip size="small" label={(u.kycStatus || u.kyc_status || '-')} color={String(u.kycStatus || u.kyc_status).startsWith('ACTIVE') ? 'success' : 'secondary' } />
                  </TableCell>
                  <TableCell>{u.kycValidUntil || u.kyc_valid_until ? formatDateDMY(u.kycValidUntil || u.kyc_valid_until) : '-'}</TableCell>
                  <TableCell align="center" sx={{ whiteSpace: 'nowrap' }}>
                    <Tooltip title="Actions">
                      <IconButton
                        size="small"
                        onClick={(e) => setActionMenu({ el: e.currentTarget, user: u, userRoles })}
                      >
                        <MoreVertIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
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
          setFirstName('');
          setLastName('');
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
              <TextField label="First Name" value={firstName} onChange={(e) => setFirstName(e.target.value)} fullWidth required inputProps={{ maxLength: 100 }} />
              <TextField label="Last Name" value={lastName} onChange={(e) => setLastName(e.target.value)} fullWidth required inputProps={{ maxLength: 100 }} />
              <TextField label="Role" value={newRole} onChange={(e) => setNewRole(e.target.value)} select fullWidth>
                <MenuItem value="user">User</MenuItem>
                <MenuItem value="agent">Agent</MenuItem>
                <MenuItem value="ops">OPS</MenuItem>
                <MenuItem value="admin">Admin</MenuItem>
              </TextField>
              <TextField 
                label="Temporary Password (optional)" 
                type="password" 
                value={password} 
                onChange={(e) => setPassword(e.target.value)} 
                fullWidth 
                helperText="Leave blank to auto-generate a secure password"
              />
              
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
              setFirstName('');
              setLastName('');
              setPassword('');
              setNewRole('agent');
              setNewUserProductIds([]);
            }}>Cancel</Button>
            <Button 
              variant="contained" 
              onClick={() => createUser.mutate()} 
              disabled={!email || !firstName.trim() || !lastName.trim() || createUser.isPending || (newRole === 'ops' && newUserProductIds.length === 0)}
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

        {/* Per-row actions dropdown menu */}
        <Menu
          anchorEl={actionMenu?.el}
          open={Boolean(actionMenu)}
          onClose={() => setActionMenu(null)}
          transformOrigin={{ horizontal: 'right', vertical: 'top' }}
          anchorOrigin={{ horizontal: 'right', vertical: 'bottom' }}
        >
          <MenuItem
            onClick={() => {
              if (!actionMenu) return;
              navigate(`/admin/users/${actionMenu.user.id}`);
              setActionMenu(null);
            }}
          >
            <ListItemIcon><OpenInNewIcon fontSize="small" /></ListItemIcon>
            <ListItemText>View Details</ListItemText>
          </MenuItem>

          <Divider />

          <MenuItem
            onClick={async () => {
              if (!actionMenu) return;
              const { user: u, userRoles } = actionMenu;
              setActionMenu(null);
              setSelectedUserForRole({ id: u.id, email: u.email, roles: userRoles });
              const primaryRole = userRoles.length > 0 ? userRoles[0] : 'user';
              setSelectedRole(primaryRole);
              if (primaryRole === 'ops') {
                try {
                  const access = await AdminApi.getUserProductAccess(u.id);
                  setSelectedProductIds(access.data.products.map((a: any) => a.product_id));
                } catch {
                  setSelectedProductIds([]);
                }
              } else {
                setSelectedProductIds([]);
              }
              setRoleChangeOpen(true);
            }}
          >
            <ListItemIcon><ManageAccountsIcon fontSize="small" /></ListItemIcon>
            <ListItemText>Change Role</ListItemText>
          </MenuItem>

          <MenuItem
            onClick={() => {
              if (!actionMenu) return;
              setSelectedUserId(actionMenu.user.id);
              setResetPasswordOpen(true);
              setResetResult(null);
              setActionMenu(null);
            }}
          >
            <ListItemIcon><LockResetIcon fontSize="small" /></ListItemIcon>
            <ListItemText>Reset Password</ListItemText>
          </MenuItem>

          {actionMenu?.user.account_locked_until && (parseDisplayDate(actionMenu.user.account_locked_until)?.getTime() ?? 0) > Date.now() && (
            <MenuItem
              onClick={() => {
                if (!actionMenu) return;
                unlockUser.mutate(actionMenu.user.id);
                setActionMenu(null);
              }}
            >
              <ListItemIcon><LockOpenIcon fontSize="small" color="error" /></ListItemIcon>
              <ListItemText sx={{ color: 'error.main' }}>Unlock Account</ListItemText>
            </MenuItem>
          )}

          <Divider />

          {actionMenu?.user.disabled_at ? (
            <MenuItem
              onClick={() => {
                if (!actionMenu) return;
                setSelectedUserForDisable({ id: actionMenu.user.id, email: actionMenu.user.email, isDisabled: true });
                setDisableConfirmOpen(true);
                setActionMenu(null);
              }}
            >
              <ListItemIcon><CheckCircleOutlineIcon fontSize="small" color="success" /></ListItemIcon>
              <ListItemText sx={{ color: 'success.main' }}>Enable User</ListItemText>
            </MenuItem>
          ) : (
            <MenuItem
              onClick={() => {
                if (!actionMenu) return;
                setSelectedUserForDisable({ id: actionMenu.user.id, email: actionMenu.user.email, isDisabled: false });
                setDisableConfirmOpen(true);
                setActionMenu(null);
              }}
            >
              <ListItemIcon><BlockIcon fontSize="small" color="warning" /></ListItemIcon>
              <ListItemText sx={{ color: 'warning.main' }}>Disable User</ListItemText>
            </MenuItem>
          )}

          {user?.roles?.includes('super_admin') &&
            ['ACTIVE', 'EXPIRED', 'PENDING_REVIEW'].includes(actionMenu?.user?.kyc_status ?? '') && (
            <>
              <Divider />
              <MenuItem
                onClick={() => {
                  if (!actionMenu) return;
                  setSelectedUserForKycReset({ id: actionMenu.user.id, email: actionMenu.user.email });
                  setKycResetConfirmOpen(true);
                  setActionMenu(null);
                }}
              >
                <ListItemIcon><RestartAltIcon fontSize="small" color="error" /></ListItemIcon>
                <ListItemText sx={{ color: 'error.main' }}>Reset KYC</ListItemText>
              </MenuItem>
            </>
          )}
        </Menu>

        {/* Disable / Enable Confirmation Dialog */}
        <Dialog open={disableConfirmOpen} onClose={() => { setDisableConfirmOpen(false); setSelectedUserForDisable(null); }} fullWidth maxWidth="xs">
          <DialogTitle>{selectedUserForDisable?.isDisabled ? 'Enable User' : 'Disable User'}</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ mt: 1 }}>
              {error && <Alert severity="error">{error}</Alert>}
              {selectedUserForDisable?.isDisabled ? (
                <Typography variant="body2">
                  Re-enable <strong>{selectedUserForDisable?.email}</strong>? They will be able to log in again immediately.
                </Typography>
              ) : (
                <Alert severity="warning">
                  <Typography variant="body2">
                    Disable <strong>{selectedUserForDisable?.email}</strong>? Their active sessions will be rejected on the next request and they will not be able to log in until re-enabled.
                  </Typography>
                </Alert>
              )}
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => { setDisableConfirmOpen(false); setSelectedUserForDisable(null); }}>Cancel</Button>
            <Button
              variant="contained"
              color={selectedUserForDisable?.isDisabled ? 'success' : 'warning'}
              disabled={disableUser.isPending || enableUser.isPending}
              onClick={() => {
                if (!selectedUserForDisable) return;
                if (selectedUserForDisable.isDisabled) {
                  enableUser.mutate(selectedUserForDisable.id);
                } else {
                  disableUser.mutate(selectedUserForDisable.id);
                }
              }}
            >
              {selectedUserForDisable?.isDisabled ? 'Enable User' : 'Disable User'}
            </Button>
          </DialogActions>
        </Dialog>

        {/* KYC Reset Confirmation Dialog */}
        <Dialog open={kycResetConfirmOpen} onClose={() => { setKycResetConfirmOpen(false); setSelectedUserForKycReset(null); }} fullWidth maxWidth="xs">
          <DialogTitle>Reset KYC</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ mt: 1 }}>
              {error && <Alert severity="error">{error}</Alert>}
              <Alert severity="error">
                <Typography variant="body2">
                  This will permanently clear all KYC data for <strong>{selectedUserForKycReset?.email}</strong>, including their identity, addresses, contact details, and employment details. KYC sessions will be expired. This action cannot be undone.
                </Typography>
              </Alert>
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => { setKycResetConfirmOpen(false); setSelectedUserForKycReset(null); }}>Cancel</Button>
            <Button
              variant="contained"
              color="error"
              disabled={resetKyc.isPending}
              onClick={() => {
                if (!selectedUserForKycReset) return;
                resetKyc.mutate(selectedUserForKycReset.id);
              }}
            >
              Reset KYC
            </Button>
          </DialogActions>
        </Dialog>

        {/* Bulk Upload Dialog */}
        <Dialog open={bulkOpen} onClose={resetBulkDialog} fullWidth maxWidth="lg">
          <DialogTitle>Bulk Upload Users</DialogTitle>
          <DialogContent>
            {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

            {bulkStep === 'upload' && (
              <Stack spacing={2} sx={{ mt: 1 }}>
                <Alert severity="info">
                  Upload a CSV file to create multiple users at once. Each user will receive a welcome email with an auto-generated temporary password.
                </Alert>
                <Stack direction="row" spacing={2} alignItems="center">
                  <Button
                    variant="outlined"
                    startIcon={<DownloadIcon />}
                    onClick={() => AdminApi.downloadBulkUploadTemplate()}
                  >
                    Download Template
                  </Button>
                  <Typography variant="caption" color="text.secondary">
                    The template includes columns for agent profile fields from the database.
                  </Typography>
                </Stack>
                <Box
                  sx={{
                    border: '2px dashed',
                    borderColor: 'divider',
                    borderRadius: 2,
                    p: 4,
                    textAlign: 'center',
                    cursor: 'pointer',
                    '&:hover': { borderColor: 'primary.main', bgcolor: 'action.hover' },
                  }}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <CloudUploadIcon sx={{ fontSize: 48, color: 'text.secondary', mb: 1 }} />
                  <Typography variant="body1">Click to select a CSV file</Typography>
                  <Typography variant="caption" color="text.secondary">
                    Required columns: email, role. Optional: cellPhone, agent profile fields. Max 100 rows.
                  </Typography>
                </Box>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv"
                  hidden
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleFileSelect(file);
                  }}
                />
              </Stack>
            )}

            {bulkStep === 'preview' && (
              <Stack spacing={2} sx={{ mt: 1 }}>
                <Stack direction="row" spacing={2} alignItems="center" justifyContent="space-between">
                  <Typography variant="body2">
                    <strong>{bulkRows.length}</strong> rows parsed
                    {bulkValidation.length > 0 && (
                      <Chip label={`${bulkValidation.length} errors`} color="error" size="small" sx={{ ml: 1 }} />
                    )}
                  </Typography>
                  <Button variant="text" size="small" onClick={() => { setBulkStep('upload'); setBulkRows([]); setBulkHeaders([]); setBulkValidation([]); setError(null); if (fileInputRef.current) fileInputRef.current.value = ''; }}>
                    Choose different file
                  </Button>
                </Stack>

                {bulkValidation.length > 0 && (
                  <Alert severity="error">
                    {bulkValidation.length} row(s) have validation errors and will be skipped. Fix them in your CSV or proceed to upload only the valid rows.
                  </Alert>
                )}

                <TableContainer sx={{ maxHeight: 400, border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>
                  <Table size="small" stickyHeader>
                    <TableHead>
                      <TableRow sx={{ '& th': { bgcolor: 'action.hover', fontWeight: 700 } }}>
                        <TableCell sx={{ minWidth: 40 }}>#</TableCell>
                        <TableCell sx={{ minWidth: 40 }}>Status</TableCell>
                        {bulkHeaders.map(h => (
                          <TableCell key={h} sx={{ minWidth: 100 }}>{h}</TableCell>
                        ))}
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {bulkRows.map((row, idx) => {
                        const rowValidation = bulkValidation.find(v => v.row === idx + 1);
                        return (
                          <TableRow key={idx} sx={rowValidation ? { bgcolor: 'error.50' } : undefined}>
                            <TableCell>{idx + 1}</TableCell>
                            <TableCell>
                              {rowValidation ? (
                                <Tooltip title={rowValidation.errors.join('; ')}>
                                  <Chip label="Error" color="error" size="small" />
                                </Tooltip>
                              ) : (
                                <Chip label="Valid" color="success" size="small" />
                              )}
                            </TableCell>
                            {bulkHeaders.map(h => (
                              <TableCell key={h}>
                                <Typography variant="body2" noWrap sx={{ maxWidth: 200 }}>
                                  {row[h] || ''}
                                </Typography>
                              </TableCell>
                            ))}
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </TableContainer>
              </Stack>
            )}

            {bulkStep === 'results' && bulkResult && (
              <Stack spacing={2} sx={{ mt: 1 }}>
                <Alert severity={bulkResult.summary.errors > 0 ? 'warning' : 'success'}>
                  Upload complete: {bulkResult.summary.created} created, {bulkResult.summary.skipped} skipped, {bulkResult.summary.errors} errors
                </Alert>

                <TableContainer sx={{ maxHeight: 400, border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>
                  <Table size="small" stickyHeader>
                    <TableHead>
                      <TableRow sx={{ '& th': { bgcolor: 'action.hover', fontWeight: 700 } }}>
                        <TableCell>Email</TableCell>
                        <TableCell>Status</TableCell>
                        <TableCell>Detail</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {bulkResult.created.map(r => (
                        <TableRow key={r.email}>
                          <TableCell>{r.email}</TableCell>
                          <TableCell><Chip label="Created" color="success" size="small" /></TableCell>
                          <TableCell>User ID: {r.userId}</TableCell>
                        </TableRow>
                      ))}
                      {bulkResult.skipped.map(r => (
                        <TableRow key={r.email}>
                          <TableCell>{r.email}</TableCell>
                          <TableCell><Chip label="Skipped" color="warning" size="small" /></TableCell>
                          <TableCell>{r.reason}</TableCell>
                        </TableRow>
                      ))}
                      {bulkResult.errors.map(r => (
                        <TableRow key={r.email}>
                          <TableCell>{r.email}</TableCell>
                          <TableCell><Chip label="Error" color="error" size="small" /></TableCell>
                          <TableCell>{r.error}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>

                <Button variant="outlined" startIcon={<DownloadIcon />} onClick={downloadErrorReport}>
                  Download Results CSV
                </Button>
              </Stack>
            )}

            {bulkUpload.isPending && (
              <Box sx={{ mt: 2 }}>
                <LinearProgress />
                <Typography variant="caption" color="text.secondary" sx={{ mt: 1 }}>
                  Creating users and sending welcome emails... This may take a moment.
                </Typography>
              </Box>
            )}
          </DialogContent>
          <DialogActions>
            <Button onClick={resetBulkDialog}>
              {bulkStep === 'results' ? 'Close' : 'Cancel'}
            </Button>
            {bulkStep === 'preview' && (
              <Button
                variant="contained"
                onClick={() => bulkUpload.mutate()}
                disabled={bulkUpload.isPending || bulkRows.length === 0 || bulkValidation.length === bulkRows.length}
              >
                {bulkUpload.isPending ? 'Uploading...' : `Upload ${bulkRows.length - bulkValidation.length} Users`}
              </Button>
            )}
          </DialogActions>
        </Dialog>
      </Box>
    </AdminLayout>
  );
}


