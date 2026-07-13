import { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import AdminLayout from '../../components/AdminLayout';
import { AdminApi, AgentGroupsApi, type AgentGroupSummary, type AdminCapabilityDetail } from '../../lib/api';
import {
  ADMIN_CAPABILITIES,
  OPS_CAPABILITIES,
  CAPABILITY_LABELS,
  type AdminCapability,
  type Capability,
  isSuperAdmin,
} from '../../lib/permissions';
import { formatDateDMY } from '../../lib/date';
import {
  Box,
  Typography,
  Paper,
  Stack,
  Button,
  Chip,
  Alert,
  CircularProgress,
  Divider,
  FormGroup,
  FormControlLabel,
  Checkbox,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Tooltip,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import LockResetIcon from '@mui/icons-material/LockReset';
import BlockIcon from '@mui/icons-material/Block';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';

// ─── Types ────────────────────────────────────────────────────────────────────

interface UserDetail {
  id: string;
  email: string;
  username: string | null;
  roles: string;
  kyc_status: string;
  created_at: string;
  disabled_at: string | null;
  agent_number: string | null;
  group_id: string | null;
  group_name: string | null;
  group_is_active: boolean | null;
}

// CAPABILITY_LABELS is imported from permissions.ts

// ─── Profile section ──────────────────────────────────────────────────────────

function ProfileSection({ user }: { user: UserDetail }) {
  const roles: string[] = user.roles ? JSON.parse(user.roles) : [];

  return (
    <Paper sx={{ p: 3 }}>
      <Typography variant="h6" fontWeight={700} mb={2}>Profile</Typography>
      <Stack spacing={1.5}>
        <Box>
          <Typography variant="caption" color="text.secondary">Email</Typography>
          <Typography>{user.email}</Typography>
        </Box>
        {user.username && (
          <Box>
            <Typography variant="caption" color="text.secondary">Username</Typography>
            <Typography>{user.username}</Typography>
          </Box>
        )}
        <Box>
          <Typography variant="caption" color="text.secondary">Roles</Typography>
          <Stack direction="row" spacing={0.5} flexWrap="wrap" mt={0.5}>
            {roles.map((r) => (
              <Chip key={r} label={r} size="small" color={r === 'super_admin' ? 'error' : r === 'admin' ? 'warning' : 'default'} />
            ))}
          </Stack>
        </Box>
        <Box>
          <Typography variant="caption" color="text.secondary">KYC Status</Typography>
          <Typography>{user.kyc_status || 'NONE'}</Typography>
        </Box>
        {user.agent_number && (
          <Box>
            <Typography variant="caption" color="text.secondary">Agent Number</Typography>
            <Typography>{user.agent_number}</Typography>
          </Box>
        )}
        <Box>
          <Typography variant="caption" color="text.secondary">Created</Typography>
          <Typography>{formatDateDMY(user.created_at)}</Typography>
        </Box>
        {user.disabled_at && (
          <Box>
            <Typography variant="caption" color="text.secondary">Disabled At</Typography>
            <Typography color="error">{formatDateDMY(user.disabled_at)}</Typography>
          </Box>
        )}
      </Stack>
    </Paper>
  );
}

// ─── Capabilities section ─────────────────────────────────────────────────────

function CapabilitiesSection({
  userId,
  userRoles,
  capabilities,
}: {
  userId: string;
  userRoles: string[];
  capabilities: AdminCapabilityDetail[];
}) {
  const qc = useQueryClient();
  const isSA = userRoles.includes('super_admin');
  const isOps = userRoles.includes('ops') && !userRoles.includes('admin') && !isSA;

  // Show role-appropriate capabilities: OPS users can hold OPS_CAPABILITIES only,
  // admin users can hold ADMIN_CAPABILITIES only.
  const relevantCaps: readonly Capability[] = isOps ? OPS_CAPABILITIES : (ADMIN_CAPABILITIES as readonly Capability[]);
  const sectionTitle = isOps ? 'OPS Capabilities' : 'Admin Capabilities';
  const sectionHint = isOps
    ? 'Grant credit manager authority to allow this OPS user to approve, decline, or refer credit applications.'
    : 'Select which admin sections this user can access.';

  const granted = new Set(capabilities.map((c) => c.capability_slug));
  const [selected, setSelected] = useState<Set<Capability>>(new Set(granted as Set<Capability>));
  const [dirty, setDirty] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);

  const saveMutation = useMutation({
    mutationFn: () => AgentGroupsApi.setCapabilities(userId, [...selected]),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'user-detail', userId] });
      setDirty(false);
      setSaveSuccess(true);
      setSaveError(null);
      setTimeout(() => setSaveSuccess(false), 3000);
    },
    onError: () => setSaveError('Failed to save capabilities. Please try again.'),
  });

  const toggle = (cap: Capability) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(cap)) next.delete(cap);
      else next.add(cap);
      return next;
    });
    setDirty(true);
    setSaveSuccess(false);
  };

  const getGrantInfo = (cap: Capability) => {
    return capabilities.find((c) => c.capability_slug === cap) ?? null;
  };

  return (
    <Paper sx={{ p: 3 }}>
      <Typography variant="h6" fontWeight={700} mb={1}>{sectionTitle}</Typography>
      {isSA ? (
        <Alert severity="info" sx={{ mb: 2 }}>
          This user has the <strong>super_admin</strong> role — all capability checks are bypassed automatically.
        </Alert>
      ) : (
        <Typography variant="body2" color="text.secondary" mb={2}>
          {sectionHint}
        </Typography>
      )}
      <FormGroup>
        {relevantCaps.map((cap) => {
          const grantInfo = getGrantInfo(cap);
          const isChecked = isSA || selected.has(cap);
          return (
            <Box key={cap} mb={0.5}>
              <FormControlLabel
                control={
                  <Checkbox
                    checked={isChecked}
                    onChange={() => toggle(cap)}
                    disabled={isSA}
                    size="small"
                  />
                }
                label={
                  <Box>
                    <Typography variant="body2">{CAPABILITY_LABELS[cap]}</Typography>
                    {grantInfo && !isSA && (
                      <Typography variant="caption" color="text.secondary">
                        Granted by user #{grantInfo.granted_by ?? 'system'} on {formatDateDMY(String(grantInfo.granted_at))}
                      </Typography>
                    )}
                  </Box>
                }
              />
            </Box>
          );
        })}
      </FormGroup>

      {!isSA && (
        <>
          {saveError && <Alert severity="error" sx={{ mt: 1 }}>{saveError}</Alert>}
          {saveSuccess && <Alert severity="success" sx={{ mt: 1 }}>Capabilities saved.</Alert>}
          <Button
            variant="contained"
            sx={{ mt: 2 }}
            onClick={() => saveMutation.mutate()}
            disabled={!dirty || saveMutation.isPending}
          >
            {saveMutation.isPending ? 'Saving…' : 'Save Capabilities'}
          </Button>
        </>
      )}
    </Paper>
  );
}

// ─── Agent group section ──────────────────────────────────────────────────────

function AgentGroupSection({
  userId,
  user,
}: {
  userId: string;
  user: UserDetail;
}) {
  const qc = useQueryClient();
  const [selectedGroupId, setSelectedGroupId] = useState<string>(user.group_id ?? '');
  const [groupError, setGroupError] = useState<string | null>(null);
  const [groupSuccess, setGroupSuccess] = useState(false);

  const { data: groupsData } = useQuery({
    queryKey: ['admin', 'groups'],
    queryFn: () => AgentGroupsApi.list(),
    select: (res) => res.data.groups,
  });

  const assignMutation = useMutation({
    mutationFn: (groupId: number | null) => AgentGroupsApi.assignUserGroup(userId, groupId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'user-detail', userId] });
      setGroupError(null);
      setGroupSuccess(true);
      setTimeout(() => setGroupSuccess(false), 3000);
    },
    onError: () => setGroupError('Failed to update group assignment.'),
  });

  const groups: AgentGroupSummary[] = groupsData ?? [];

  return (
    <Paper sx={{ p: 3 }}>
      <Typography variant="h6" fontWeight={700} mb={1}>Agent Group</Typography>
      {user.group_id ? (
        <Box mb={2}>
          <Typography variant="body2" color="text.secondary">Current group</Typography>
          <Stack direction="row" spacing={1} alignItems="center" mt={0.5}>
            <Typography fontWeight={500}>{user.group_name}</Typography>
            <Chip
              label={user.group_is_active ? 'Active' : 'Suspended'}
              color={user.group_is_active ? 'success' : 'error'}
              size="small"
            />
          </Stack>
        </Box>
      ) : (
        <Alert severity="warning" sx={{ mb: 2 }}>
          This agent has no group assigned. They will be blocked from logging in until a group is assigned.
        </Alert>
      )}

      <FormControl fullWidth size="small" sx={{ mb: 2 }}>
        <InputLabel>Reassign group</InputLabel>
        <Select
          value={selectedGroupId}
          label="Reassign group"
          onChange={(e) => { setSelectedGroupId(e.target.value); setGroupSuccess(false); }}
        >
          <MenuItem value="">— No group —</MenuItem>
          {groups.map((g) => (
            <MenuItem key={g.id} value={g.id}>
              {g.name} {!g.is_active ? '(Suspended)' : ''}
            </MenuItem>
          ))}
        </Select>
      </FormControl>

      {groupError && <Alert severity="error" sx={{ mb: 1 }}>{groupError}</Alert>}
      {groupSuccess && <Alert severity="success" sx={{ mb: 1 }}>Group updated.</Alert>}

      <Button
        variant="contained"
        onClick={() => assignMutation.mutate(selectedGroupId ? Number(selectedGroupId) : null)}
        disabled={selectedGroupId === (user.group_id ?? '') || assignMutation.isPending}
      >
        {assignMutation.isPending ? 'Saving…' : 'Save Group'}
      </Button>
    </Paper>
  );
}

// ─── Security section ─────────────────────────────────────────────────────────

function SecuritySection({ userId, user }: { userId: string; user: UserDetail }) {
  const qc = useQueryClient();
  const [resetOpen, setResetOpen] = useState(false);
  const [tempPassword, setTempPassword] = useState('');
  const [sendEmail, setSendEmail] = useState(true);
  const [resetResult, setResetResult] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const isDisabled = !!user.disabled_at;

  const resetMutation = useMutation({
    mutationFn: () =>
      AdminApi.resetUserPassword(userId, { sendEmail, temporaryPassword: tempPassword || undefined }),
    onSuccess: () => {
      setResetOpen(false);
      setResetResult(null);
      setTempPassword('');
      setActionSuccess('Password reset email sent.');
      setTimeout(() => setActionSuccess(null), 4000);
    },
    onError: () => setResetResult('Failed to reset password. Please try again.'),
  });

  const toggleDisableMutation = useMutation({
    mutationFn: () =>
      isDisabled ? AdminApi.enableUser(userId) : AdminApi.disableUser(userId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'user-detail', userId] });
      setActionSuccess(isDisabled ? 'User enabled.' : 'User disabled.');
      setActionError(null);
      setTimeout(() => setActionSuccess(null), 4000);
    },
    onError: () => setActionError('Action failed. Please try again.'),
  });

  return (
    <Paper sx={{ p: 3 }}>
      <Typography variant="h6" fontWeight={700} mb={2}>Security</Typography>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
        <Button
          variant="outlined"
          startIcon={<LockResetIcon />}
          onClick={() => setResetOpen(true)}
        >
          Reset Password
        </Button>
        <Tooltip title={isDisabled ? 'Re-enable this user account' : 'Disable this user account'}>
          <Button
            variant="outlined"
            color={isDisabled ? 'success' : 'error'}
            startIcon={isDisabled ? <CheckCircleOutlineIcon /> : <BlockIcon />}
            onClick={() => toggleDisableMutation.mutate()}
            disabled={toggleDisableMutation.isPending}
          >
            {isDisabled ? 'Enable Account' : 'Disable Account'}
          </Button>
        </Tooltip>
      </Stack>

      {actionError && <Alert severity="error" sx={{ mt: 2 }}>{actionError}</Alert>}
      {actionSuccess && <Alert severity="success" sx={{ mt: 2 }}>{actionSuccess}</Alert>}

      <Dialog open={resetOpen} onClose={() => setResetOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>Reset Password</DialogTitle>
        <DialogContent>
          <Stack spacing={2} mt={1}>
            <FormControlLabel
              control={
                <Checkbox
                  checked={sendEmail}
                  onChange={(e) => setSendEmail(e.target.checked)}
                />
              }
              label="Send password reset email to user"
            />
            <TextField
              label="Temporary password (optional)"
              value={tempPassword}
              onChange={(e) => setTempPassword(e.target.value)}
              fullWidth
              size="small"
              helperText="Leave blank to generate a random password"
            />
            {resetResult && <Alert severity="error">{resetResult}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setResetOpen(false)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={() => resetMutation.mutate()}
            disabled={resetMutation.isPending}
          >
            {resetMutation.isPending ? 'Resetting…' : 'Reset'}
          </Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function AdminUserDetailPage() {
  const { userId } = useParams<{ userId: string }>();
  const navigate = useNavigate();

  const { data, isLoading, isError } = useQuery({
    queryKey: ['admin', 'user-detail', userId],
    queryFn: () => AdminApi.getUserDetail(userId!),
    enabled: !!userId,
    select: (res) => res.data as { user: UserDetail; capabilities: AdminCapabilityDetail[] },
  });

  const user = data?.user;
  const capabilities = data?.capabilities ?? [];

  const roles: string[] = user?.roles ? JSON.parse(user.roles) : [];
  const isAgent = roles.includes('agent');
  const isAdminRole = roles.includes('admin') || roles.includes('super_admin');
  const isOpsRole = roles.includes('ops');
  // Show capabilities panel for admin and OPS users (each sees their own relevant subset)
  const showCapabilities = isAdminRole || isOpsRole;

  return (
    <AdminLayout>
      <Box maxWidth={700} mx="auto">
        <Button
          startIcon={<ArrowBackIcon />}
          onClick={() => navigate('/admin/users')}
          sx={{ mb: 2 }}
        >
          Back to Users
        </Button>

        {isLoading && (
          <Box display="flex" justifyContent="center" py={6}>
            <CircularProgress />
          </Box>
        )}

        {isError && (
          <Alert severity="error">Failed to load user. Please go back and try again.</Alert>
        )}

        {user && (
          <Stack spacing={3}>
            <ProfileSection user={user} />

            {showCapabilities && (
              <CapabilitiesSection
                userId={userId!}
                userRoles={roles}
                capabilities={capabilities}
              />
            )}

            {isAgent && (
              <AgentGroupSection userId={userId!} user={user} />
            )}

            <SecuritySection userId={userId!} user={user} />
          </Stack>
        )}
      </Box>
    </AdminLayout>
  );
}
