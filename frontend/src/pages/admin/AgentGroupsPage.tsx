import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import AdminLayout from '../../components/AdminLayout';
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
  Chip,
  Drawer,
  TextField,
  Checkbox,
  FormControlLabel,
  FormGroup,
  Alert,
  Tabs,
  Tab,
  IconButton,
  Tooltip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  CircularProgress,
  Divider,
  Pagination,
} from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import GroupAddIcon from '@mui/icons-material/GroupAdd';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import {
  AgentGroupsApi,
  type AgentGroupSummary,
  type AgentGroupDetail,
  type AgentGroupMember,
} from '../../lib/api';

// ─── Types ────────────────────────────────────────────────────────────────────

interface ProductOption {
  id: string;
  product_key: string;
  name: string;
}

// ─── Group table ──────────────────────────────────────────────────────────────

function GroupsTable({
  groups,
  onEdit,
}: {
  groups: AgentGroupSummary[];
  onEdit: (group: AgentGroupSummary) => void;
}) {
  return (
    <Table size="small">
      <TableHead>
        <TableRow>
          <TableCell>Name</TableCell>
          <TableCell>Status</TableCell>
          <TableCell align="right">Products</TableCell>
          <TableCell align="right">Members</TableCell>
          <TableCell align="right">Actions</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {groups.map((g) => (
          <TableRow key={g.id} hover>
            <TableCell>
              <Typography fontWeight={500}>{g.name}</Typography>
              {g.description && (
                <Typography variant="caption" color="text.secondary">
                  {g.description}
                </Typography>
              )}
            </TableCell>
            <TableCell>
              <Chip
                label={g.is_active ? 'Active' : 'Suspended'}
                color={g.is_active ? 'success' : 'error'}
                size="small"
              />
            </TableCell>
            <TableCell align="right">{g.product_count}</TableCell>
            <TableCell align="right">{g.member_count}</TableCell>
            <TableCell align="right">
              <Tooltip title="Edit group">
                <IconButton size="small" onClick={() => onEdit(g)}>
                  <EditIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            </TableCell>
          </TableRow>
        ))}
        {groups.length === 0 && (
          <TableRow>
            <TableCell colSpan={5} align="center">
              <Typography variant="body2" color="text.secondary" py={2}>
                No groups found.
              </Typography>
            </TableCell>
          </TableRow>
        )}
      </TableBody>
    </Table>
  );
}

// ─── Detail Drawer ────────────────────────────────────────────────────────────

function GroupDetailDrawer({
  groupId,
  onClose,
}: {
  groupId: string | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [tab, setTab] = useState<'details' | 'members'>('details');
  const [membersPage, setMembersPage] = useState(1);
  const [assignGroupDialog, setAssignGroupDialog] = useState<AgentGroupMember | null>(null);

  // Fetch group detail
  const { data: groupData, isLoading: groupLoading } = useQuery({
    queryKey: ['admin', 'group', groupId],
    queryFn: () => AgentGroupsApi.getById(groupId!),
    enabled: !!groupId,
    select: (res) => res.data.group,
  });

  // Fetch all available products
  const { data: allProductsData } = useQuery({
    queryKey: ['admin', 'group-products-all'],
    queryFn: () => AgentGroupsApi.listAllProducts(),
    select: (res) => res.data.products as ProductOption[],
  });

  // Fetch members
  const { data: membersData } = useQuery({
    queryKey: ['admin', 'group-members', groupId, membersPage],
    queryFn: () => AgentGroupsApi.getMembers(groupId!, membersPage),
    enabled: !!groupId && tab === 'members',
    select: (res) => res.data,
  });

  // Fetch all groups for reassignment
  const { data: allGroupsData } = useQuery({
    queryKey: ['admin', 'groups'],
    queryFn: () => AgentGroupsApi.list(),
    select: (res) => res.data.groups,
  });

  // Form state
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [selectedProductIds, setSelectedProductIds] = useState<Set<string>>(new Set());
  const [formDirty, setFormDirty] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);

  // Populate form when group data loads
  const prevGroupId = useState<string | null>(null);
  if (groupData && groupId !== prevGroupId[0]) {
    prevGroupId[1](groupId);
    setName(groupData.name);
    setDescription(groupData.description ?? '');
    setIsActive(groupData.is_active);
    setSelectedProductIds(new Set(groupData.products.map((p) => p.product_id)));
    setFormDirty(false);
    setSaveError(null);
    setSaveSuccess(false);
  }

  const updateMutation = useMutation({
    mutationFn: async () => {
      await AgentGroupsApi.update(groupId!, { name, description: description || null, isActive });
      await AgentGroupsApi.setProducts(groupId!, [...selectedProductIds].map(Number));
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'groups'] });
      qc.invalidateQueries({ queryKey: ['admin', 'group', groupId] });
      setFormDirty(false);
      setSaveSuccess(true);
      setSaveError(null);
      setTimeout(() => setSaveSuccess(false), 3000);
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : 'Save failed';
      setSaveError(msg);
    },
  });

  const assignGroupMutation = useMutation({
    mutationFn: (params: { userId: string; newGroupId: number | null }) =>
      AgentGroupsApi.assignUserGroup(params.userId, params.newGroupId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'group-members'] });
      qc.invalidateQueries({ queryKey: ['admin', 'groups'] });
      qc.invalidateQueries({ queryKey: ['admin', 'group', groupId] });
      setAssignGroupDialog(null);
    },
  });

  const toggleProduct = (productId: string) => {
    setSelectedProductIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) {
        next.delete(productId);
      } else {
        next.add(productId);
      }
      return next;
    });
    setFormDirty(true);
  };

  if (!groupId) return null;

  return (
    <Drawer
      anchor="right"
      open={!!groupId}
      onClose={onClose}
      PaperProps={{ sx: { width: { xs: '100%', sm: 520 }, p: 3 } }}
    >
      {groupLoading ? (
        <Box display="flex" justifyContent="center" alignItems="center" height="100%">
          <CircularProgress />
        </Box>
      ) : groupData ? (
        <Stack spacing={2} height="100%">
          <Box display="flex" justifyContent="space-between" alignItems="center">
            <Typography variant="h6" fontWeight={700}>
              {groupData.name}
            </Typography>
            <Button variant="text" onClick={onClose}>
              Close
            </Button>
          </Box>

          <Tabs
            value={tab}
            onChange={(_, v: 'details' | 'members') => setTab(v)}
            sx={{ borderBottom: 1, borderColor: 'divider' }}
          >
            <Tab label="Details" value="details" />
            <Tab label="Members" value="members" />
          </Tabs>

          {tab === 'details' && (
            <Stack spacing={2} flex={1} overflow="auto">
              <TextField
                label="Name"
                value={name}
                onChange={(e) => { setName(e.target.value); setFormDirty(true); }}
                fullWidth
                size="small"
              />
              <TextField
                label="Description"
                value={description}
                onChange={(e) => { setDescription(e.target.value); setFormDirty(true); }}
                fullWidth
                multiline
                rows={2}
                size="small"
              />
              <FormControlLabel
                control={
                  <Checkbox
                    checked={isActive}
                    onChange={(e) => { setIsActive(e.target.checked); setFormDirty(true); }}
                  />
                }
                label="Active (agents in this group can log in)"
              />

              <Divider />

              <Typography variant="subtitle2">Products</Typography>
              <FormGroup>
                {(allProductsData ?? []).map((p) => (
                  <FormControlLabel
                    key={p.id}
                    control={
                      <Checkbox
                        checked={selectedProductIds.has(p.id)}
                        onChange={() => toggleProduct(p.id)}
                        size="small"
                      />
                    }
                    label={`${p.name} (${p.product_key})`}
                  />
                ))}
              </FormGroup>

              {saveError && <Alert severity="error">{saveError}</Alert>}
              {saveSuccess && <Alert severity="success">Saved successfully.</Alert>}

              <Button
                variant="contained"
                onClick={() => updateMutation.mutate()}
                disabled={!formDirty || updateMutation.isPending}
              >
                {updateMutation.isPending ? 'Saving…' : 'Save Changes'}
              </Button>
            </Stack>
          )}

          {tab === 'members' && (
            <Stack spacing={1} flex={1} overflow="auto">
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Email</TableCell>
                    <TableCell>KYC</TableCell>
                    <TableCell align="right">Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {(membersData?.members ?? []).map((m: AgentGroupMember) => (
                    <TableRow key={m.id} hover>
                      <TableCell>{m.email}</TableCell>
                      <TableCell>
                        <Chip label={m.kyc_status} size="small" />
                      </TableCell>
                      <TableCell align="right">
                        <Tooltip title="View user details">
                          <IconButton size="small" onClick={() => navigate(`/admin/users/${m.id}`)}>
                            <OpenInNewIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title="Reassign group">
                          <IconButton size="small" onClick={() => setAssignGroupDialog(m)}>
                            <GroupAddIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      </TableCell>
                    </TableRow>
                  ))}
                  {(membersData?.members ?? []).length === 0 && (
                    <TableRow>
                      <TableCell colSpan={3} align="center">
                        <Typography variant="body2" color="text.secondary">
                          No members.
                        </Typography>
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
              {membersData && membersData.total > membersData.size && (
                <Pagination
                  count={Math.ceil(membersData.total / membersData.size)}
                  page={membersPage}
                  onChange={(_, p) => setMembersPage(p)}
                  size="small"
                />
              )}
            </Stack>
          )}
        </Stack>
      ) : null}

      {/* Reassign group dialog */}
      <Dialog open={!!assignGroupDialog} onClose={() => setAssignGroupDialog(null)}>
        <DialogTitle>Reassign agent to group</DialogTitle>
        <DialogContent>
          <Typography variant="body2" mb={2}>
            Move <strong>{assignGroupDialog?.email}</strong> to a different group:
          </Typography>
          <Stack spacing={1}>
            {(allGroupsData ?? []).map((g: AgentGroupSummary) => (
              <Button
                key={g.id}
                variant={g.id === groupId ? 'contained' : 'outlined'}
                onClick={() => {
                  if (assignGroupDialog) {
                    assignGroupMutation.mutate({ userId: assignGroupDialog.id, newGroupId: Number(g.id) });
                  }
                }}
                disabled={assignGroupMutation.isPending}
                fullWidth
              >
                {g.name} {g.id === groupId ? '(current)' : ''}
              </Button>
            ))}
            <Button
              variant="text"
              color="error"
              onClick={() => {
                if (assignGroupDialog) {
                  assignGroupMutation.mutate({ userId: assignGroupDialog.id, newGroupId: null });
                }
              }}
              disabled={assignGroupMutation.isPending}
            >
              Remove from all groups
            </Button>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAssignGroupDialog(null)}>Cancel</Button>
        </DialogActions>
      </Dialog>
    </Drawer>
  );
}

// ─── Create dialog ─────────────────────────────────────────────────────────────

function CreateGroupDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);

  const createMutation = useMutation({
    mutationFn: () => AgentGroupsApi.create({ name, description: description || null }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'groups'] });
      setName('');
      setDescription('');
      setError(null);
      onClose();
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : 'Failed to create group';
      setError(msg);
    },
  });

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Create agent group</DialogTitle>
      <DialogContent>
        <Stack spacing={2} mt={1}>
          <TextField
            label="Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            fullWidth
            size="small"
            required
          />
          <TextField
            label="Description (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            fullWidth
            multiline
            rows={2}
            size="small"
          />
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="contained"
          onClick={() => createMutation.mutate()}
          disabled={!name.trim() || createMutation.isPending}
        >
          {createMutation.isPending ? 'Creating…' : 'Create'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function AgentGroupsPage() {
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['admin', 'groups'],
    queryFn: () => AgentGroupsApi.list(),
    select: (res) => res.data.groups,
  });

  const groups: AgentGroupSummary[] = data ?? [];

  return (
    <AdminLayout>
      <Box maxWidth={900} mx="auto">
        <Stack direction="row" justifyContent="space-between" alignItems="center" mb={2}>
          <Typography variant="h5" fontWeight={700}>
            Agent Groups
          </Typography>
          <Button variant="contained" onClick={() => setCreateOpen(true)}>
            New Group
          </Button>
        </Stack>

        <Typography variant="body2" color="text.secondary" mb={3}>
          Groups control which products an agent can sell. Every agent must belong to exactly one
          group. Suspending a group prevents all members from logging in.
        </Typography>

        <Paper>
          {isLoading ? (
            <Box display="flex" justifyContent="center" p={4}>
              <CircularProgress />
            </Box>
          ) : isError ? (
            <Alert severity="error" sx={{ m: 2 }}>
              Failed to load groups. Please refresh the page.
            </Alert>
          ) : (
            <GroupsTable groups={groups} onEdit={(g) => setSelectedGroupId(g.id)} />
          )}
        </Paper>
      </Box>

      <GroupDetailDrawer
        groupId={selectedGroupId}
        onClose={() => setSelectedGroupId(null)}
      />

      <CreateGroupDialog open={createOpen} onClose={() => setCreateOpen(false)} />
    </AdminLayout>
  );
}
