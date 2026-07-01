import { useState, useCallback, useRef } from 'react';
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
  InputAdornment,
  List,
  ListItem,
  ListItemText,
  ListItemSecondaryAction,
} from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import GroupAddIcon from '@mui/icons-material/GroupAdd';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import SearchIcon from '@mui/icons-material/Search';
import PersonAddIcon from '@mui/icons-material/PersonAdd';
import PersonRemoveIcon from '@mui/icons-material/PersonRemove';
import ClearIcon from '@mui/icons-material/Clear';
import {
  AgentGroupsApi,
  type AgentGroupSummary,
  type AgentGroupDetail,
  type AgentGroupMember,
  type AgentSearchResult,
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
  const [memberSearch, setMemberSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Dialog states
  const [assignGroupDialog, setAssignGroupDialog] = useState<AgentGroupMember | null>(null);
  const [addMemberCandidate, setAddMemberCandidate] = useState<AgentSearchResult | null>(null);
  const [removeConfirmMember, setRemoveConfirmMember] = useState<AgentGroupMember | null>(null);

  const handleSearchChange = useCallback((value: string) => {
    setMemberSearch(value);
    setMembersPage(1);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => setDebouncedSearch(value), 300);
  }, []);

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

  // Fetch members (server-filtered)
  const { data: membersData } = useQuery({
    queryKey: ['admin', 'group-members', groupId, membersPage, debouncedSearch],
    queryFn: () => AgentGroupsApi.getMembers(groupId!, membersPage, 25, debouncedSearch || undefined),
    enabled: !!groupId && tab === 'members',
    select: (res) => res.data,
  });

  // Search all users for add-member picker (fires when 3+ chars)
  const searchTerm = debouncedSearch.length >= 3 ? debouncedSearch : '';
  const { data: agentSearchData, isFetching: agentSearchFetching } = useQuery({
    queryKey: ['admin', 'agent-search', searchTerm],
    queryFn: () => AgentGroupsApi.searchAgents(searchTerm),
    enabled: !!searchTerm,
    select: (res) => res.data.users,
  });

  // Users from search who are NOT already in this group (candidates to add)
  const addCandidates = (agentSearchData ?? []).filter(
    (u) => u.current_group_id !== groupId,
  );

  // Fetch all groups for reassignment dialog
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

  // Populate form when group data loads / group changes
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

  const invalidateMembers = () => {
    qc.invalidateQueries({ queryKey: ['admin', 'group-members'] });
    qc.invalidateQueries({ queryKey: ['admin', 'groups'] });
    qc.invalidateQueries({ queryKey: ['admin', 'group', groupId] });
  };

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
      invalidateMembers();
      setAssignGroupDialog(null);
      setAddMemberCandidate(null);
    },
  });

  const removeMemberMutation = useMutation({
    mutationFn: (userId: string) => AgentGroupsApi.assignUserGroup(userId, null),
    onSuccess: () => {
      invalidateMembers();
      setRemoveConfirmMember(null);
    },
  });

  const toggleProduct = (productId: string) => {
    setSelectedProductIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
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
      PaperProps={{ sx: { width: { xs: '100%', sm: 560 }, p: 3, display: 'flex', flexDirection: 'column' } }}
    >
      {groupLoading ? (
        <Box display="flex" justifyContent="center" alignItems="center" height="100%">
          <CircularProgress />
        </Box>
      ) : groupData ? (
        <Stack spacing={2} height="100%" minHeight={0}>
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
            onChange={(_, v: 'details' | 'members') => {
              setTab(v);
              if (v === 'members') {
                setMemberSearch('');
                setDebouncedSearch('');
                setMembersPage(1);
              }
            }}
            sx={{ borderBottom: 1, borderColor: 'divider' }}
          >
            <Tab label="Details" value="details" />
            <Tab label={`Members (${groupData.memberCount})`} value="members" />
          </Tabs>

          {/* ── Details tab ── */}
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

          {/* ── Members tab ── */}
          {tab === 'members' && (
            <Stack spacing={1} flex={1} minHeight={0} overflow="hidden">
              {/* Search bar */}
              <TextField
                size="small"
                placeholder="Search by email…"
                value={memberSearch}
                onChange={(e) => handleSearchChange(e.target.value)}
                fullWidth
                InputProps={{
                  startAdornment: (
                    <InputAdornment position="start">
                      {agentSearchFetching
                        ? <CircularProgress size={16} />
                        : <SearchIcon fontSize="small" color="action" />}
                    </InputAdornment>
                  ),
                  endAdornment: memberSearch ? (
                    <InputAdornment position="end">
                      <IconButton size="small" onClick={() => handleSearchChange('')}>
                        <ClearIcon fontSize="small" />
                      </IconButton>
                    </InputAdornment>
                  ) : null,
                }}
              />

              <Box flex={1} overflow="auto">
                {/* Existing members table */}
                <Table size="small" stickyHeader>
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
                        <TableCell sx={{ maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {m.email}
                        </TableCell>
                        <TableCell>
                          <Chip label={m.kyc_status} size="small" />
                        </TableCell>
                        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                          <Tooltip title="View user">
                            <IconButton size="small" onClick={() => navigate(`/admin/users/${m.id}`)}>
                              <OpenInNewIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                          <Tooltip title="Move to another group">
                            <IconButton size="small" onClick={() => setAssignGroupDialog(m)}>
                              <GroupAddIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                          <Tooltip title="Remove from group">
                            <IconButton size="small" color="error" onClick={() => setRemoveConfirmMember(m)}>
                              <PersonRemoveIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        </TableCell>
                      </TableRow>
                    ))}
                    {(membersData?.members ?? []).length === 0 && (
                      <TableRow>
                        <TableCell colSpan={3} align="center">
                          <Typography variant="body2" color="text.secondary" py={1}>
                            {debouncedSearch ? 'No members match your search.' : 'No members.'}
                          </Typography>
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>

                {membersData && membersData.total > membersData.size && (
                  <Box pt={1}>
                    <Pagination
                      count={Math.ceil(membersData.total / membersData.size)}
                      page={membersPage}
                      onChange={(_, p) => setMembersPage(p)}
                      size="small"
                    />
                  </Box>
                )}

                {/* Add-member candidates (users not in this group) */}
                {searchTerm && addCandidates.length > 0 && (
                  <Box mt={2}>
                    <Divider />
                    <Typography variant="caption" color="text.secondary" sx={{ px: 1, pt: 1, display: 'block' }}>
                      Add to this group
                    </Typography>
                    <List dense disablePadding>
                      {addCandidates.map((u) => (
                        <ListItem key={u.id} divider>
                          <ListItemText
                            primary={u.email}
                            secondary={
                              u.current_group_name
                                ? `Currently in: ${u.current_group_name}`
                                : 'No group'
                            }
                            secondaryTypographyProps={{
                              color: u.current_group_name ? 'warning.main' : 'text.secondary',
                              variant: 'caption',
                            }}
                          />
                          <ListItemSecondaryAction>
                            <Tooltip title="Add to this group">
                              <IconButton
                                size="small"
                                color="primary"
                                onClick={() => setAddMemberCandidate(u)}
                              >
                                <PersonAddIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          </ListItemSecondaryAction>
                        </ListItem>
                      ))}
                    </List>
                  </Box>
                )}
              </Box>
            </Stack>
          )}
        </Stack>
      ) : null}

      {/* ── Reassign group dialog ── */}
      <Dialog open={!!assignGroupDialog} onClose={() => setAssignGroupDialog(null)}>
        <DialogTitle>Move agent to another group</DialogTitle>
        <DialogContent>
          <Typography variant="body2" mb={2}>
            Move <strong>{assignGroupDialog?.email}</strong> to:
          </Typography>
          <Stack spacing={1}>
            {(allGroupsData ?? [])
              .filter((g: AgentGroupSummary) => g.id !== groupId)
              .map((g: AgentGroupSummary) => (
                <Button
                  key={g.id}
                  variant="outlined"
                  onClick={() => {
                    if (assignGroupDialog) {
                      assignGroupMutation.mutate({ userId: assignGroupDialog.id, newGroupId: Number(g.id) });
                    }
                  }}
                  disabled={assignGroupMutation.isPending}
                  fullWidth
                >
                  {g.name}
                </Button>
              ))}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAssignGroupDialog(null)}>Cancel</Button>
        </DialogActions>
      </Dialog>

      {/* ── Add member confirmation dialog ── */}
      <Dialog open={!!addMemberCandidate} onClose={() => setAddMemberCandidate(null)}>
        <DialogTitle>Add member to group</DialogTitle>
        <DialogContent>
          {addMemberCandidate?.current_group_name ? (
            <Alert severity="warning" sx={{ mb: 2 }}>
              <strong>{addMemberCandidate.email}</strong> is currently in group{' '}
              <strong>{addMemberCandidate.current_group_name}</strong>. They will be moved to this group.
            </Alert>
          ) : (
            <Typography variant="body2" mb={1}>
              Add <strong>{addMemberCandidate?.email}</strong> to this group?
            </Typography>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAddMemberCandidate(null)}>Cancel</Button>
          <Button
            variant="contained"
            disabled={assignGroupMutation.isPending}
            onClick={() => {
              if (addMemberCandidate) {
                assignGroupMutation.mutate({ userId: addMemberCandidate.id, newGroupId: Number(groupId) });
              }
            }}
          >
            {assignGroupMutation.isPending ? 'Adding…' : 'Confirm'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* ── Remove member confirmation dialog ── */}
      <Dialog open={!!removeConfirmMember} onClose={() => setRemoveConfirmMember(null)}>
        <DialogTitle>Remove from group</DialogTitle>
        <DialogContent>
          <Typography variant="body2">
            Remove <strong>{removeConfirmMember?.email}</strong> from this group? They will have no group
            assigned until manually reassigned.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRemoveConfirmMember(null)}>Cancel</Button>
          <Button
            variant="contained"
            color="error"
            disabled={removeMemberMutation.isPending}
            onClick={() => {
              if (removeConfirmMember) removeMemberMutation.mutate(removeConfirmMember.id);
            }}
          >
            {removeMemberMutation.isPending ? 'Removing…' : 'Remove'}
          </Button>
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
