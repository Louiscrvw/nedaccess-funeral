import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import AdminLayout from '../../components/AdminLayout';
import { AdminAgentProfileApi, type AgentProfileFieldDefinition } from '../../lib/api';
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
  TextField,
  MenuItem,
  Switch,
  FormControlLabel,
  IconButton,
  Tooltip,
  CircularProgress,
} from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import AddIcon from '@mui/icons-material/Add';
import { useNotificationHelpers } from '../../contexts/NotificationContext';

const FIELD_TYPES = ['text', 'dropdown', 'boolean', 'date', 'numeric'] as const;

interface FieldFormData {
  field_key: string;
  field_label: string;
  field_type: string;
  options_category: string;
  required: boolean;
  helper_text: string;
  display_order: number;
  active: boolean;
}

const initialFormData: FieldFormData = {
  field_key: '',
  field_label: '',
  field_type: 'text',
  options_category: '',
  required: false,
  helper_text: '',
  display_order: 0,
  active: true,
};

export default function AgentProfileFieldsPage() {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useNotificationHelpers();
  
  const [showInactive, setShowInactive] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingField, setEditingField] = useState<AgentProfileFieldDefinition | null>(null);
  const [formData, setFormData] = useState<FieldFormData>(initialFormData);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [fieldToDelete, setFieldToDelete] = useState<AgentProfileFieldDefinition | null>(null);

  // Fetch field definitions
  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-agent-profile-fields', showInactive],
    queryFn: async () => {
      const res = await AdminAgentProfileApi.listFieldDefinitions(!showInactive);
      return res.data;
    },
  });

  // Create field mutation
  const createMutation = useMutation({
    mutationFn: async (data: Omit<FieldFormData, 'active'>) => {
      const res = await AdminAgentProfileApi.createFieldDefinition({
        field_key: data.field_key,
        field_label: data.field_label,
        field_type: data.field_type,
        options_category: data.options_category || null,
        required: data.required,
        helper_text: data.helper_text || null,
        display_order: data.display_order,
      });
      return res.data;
    },
    onSuccess: () => {
      showSuccess('Success', 'Field created successfully');
      setDialogOpen(false);
      setFormData(initialFormData);
      queryClient.invalidateQueries({ queryKey: ['admin-agent-profile-fields'] });
    },
    onError: (err: any) => {
      const msg = err.response?.data?.message || err.response?.data?.error || 'Failed to create field';
      showError('Error', msg);
    },
  });

  // Update field mutation
  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: Partial<FieldFormData> }) => {
      const res = await AdminAgentProfileApi.updateFieldDefinition(id, {
        field_label: data.field_label,
        field_type: data.field_type,
        options_category: data.options_category || null,
        required: data.required,
        helper_text: data.helper_text || null,
        display_order: data.display_order,
        active: data.active,
      });
      return res.data;
    },
    onSuccess: () => {
      showSuccess('Success', 'Field updated successfully');
      setDialogOpen(false);
      setEditingField(null);
      setFormData(initialFormData);
      queryClient.invalidateQueries({ queryKey: ['admin-agent-profile-fields'] });
    },
    onError: (err: any) => {
      const msg = err.response?.data?.message || err.response?.data?.error || 'Failed to update field';
      showError('Error', msg);
    },
  });

  // Delete field mutation
  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await AdminAgentProfileApi.deleteFieldDefinition(id);
      return res.data;
    },
    onSuccess: () => {
      showSuccess('Success', 'Field deleted successfully');
      setDeleteDialogOpen(false);
      setFieldToDelete(null);
      queryClient.invalidateQueries({ queryKey: ['admin-agent-profile-fields'] });
    },
    onError: (err: any) => {
      const msg = err.response?.data?.message || err.response?.data?.error || 'Failed to delete field';
      showError('Error', msg);
    },
  });

  const handleOpenCreate = () => {
    setEditingField(null);
    setFormData(initialFormData);
    setDialogOpen(true);
  };

  const handleOpenEdit = (field: AgentProfileFieldDefinition) => {
    setEditingField(field);
    setFormData({
      field_key: field.field_key,
      field_label: field.field_label,
      field_type: field.field_type,
      options_category: field.options_category || '',
      required: field.required,
      helper_text: field.helper_text || '',
      display_order: field.display_order,
      active: field.active,
    });
    setDialogOpen(true);
  };

  const handleOpenDelete = (field: AgentProfileFieldDefinition) => {
    setFieldToDelete(field);
    setDeleteDialogOpen(true);
  };

  const handleSubmit = () => {
    if (editingField) {
      updateMutation.mutate({ id: editingField.id, data: formData });
    } else {
      createMutation.mutate(formData);
    }
  };

  const handleDelete = () => {
    if (fieldToDelete) {
      deleteMutation.mutate(fieldToDelete.id);
    }
  };

  const definitions = data?.definitions || [];

  return (
    <AdminLayout>
      <Box>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
          <Typography variant="h5" sx={{ fontWeight: 600 }}>
            Agent Profile Fields
          </Typography>
          <Stack direction="row" spacing={2} alignItems="center">
            <FormControlLabel
              control={
                <Switch
                  checked={showInactive}
                  onChange={(e) => setShowInactive(e.target.checked)}
                />
              }
              label="Show inactive"
            />
            <Button
              variant="contained"
              startIcon={<AddIcon />}
              onClick={handleOpenCreate}
            >
              Add Field
            </Button>
          </Stack>
        </Stack>

        <Alert severity="info" sx={{ mb: 2 }}>
          These fields define what information agents can fill in their profile. 
          The values can be used to prefill application forms using the <code>prefillFrom: "agent_profile.field_key"</code> property in form definitions.
        </Alert>

        {isLoading && (
          <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}>
            <CircularProgress />
          </Box>
        )}

        {error && (
          <Alert severity="error" sx={{ mb: 2 }}>
            Failed to load field definitions
          </Alert>
        )}

        {!isLoading && !error && (
          <Paper>
            <TableContainer sx={{ borderRadius: 1, border: '1px solid', borderColor: 'divider' }}>
              <Table size="small" stickyHeader>
                <TableHead>
                  <TableRow sx={{ '& th': { bgcolor: 'action.hover', fontWeight: 700 } }}>
                    <TableCell>Order</TableCell>
                    <TableCell>Field Key</TableCell>
                    <TableCell>Label</TableCell>
                    <TableCell>Type</TableCell>
                    <TableCell>Options Category</TableCell>
                    <TableCell>Required</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {definitions.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={8} align="center" sx={{ py: 4 }}>
                        <Typography color="text.secondary">
                          No field definitions found. Click "Add Field" to create one.
                        </Typography>
                      </TableCell>
                    </TableRow>
                  )}
                  {definitions
                    .sort((a, b) => a.display_order - b.display_order)
                    .map((field) => (
                      <TableRow
                        key={field.id}
                        sx={{
                          '&:nth-of-type(odd)': { bgcolor: 'action.hover' },
                          opacity: field.active ? 1 : 0.5,
                        }}
                      >
                        <TableCell>{field.display_order}</TableCell>
                        <TableCell>
                          <code style={{ fontSize: '0.85em' }}>{field.field_key}</code>
                        </TableCell>
                        <TableCell>{field.field_label}</TableCell>
                        <TableCell>
                          <Chip size="small" label={field.field_type} />
                        </TableCell>
                        <TableCell>
                          {field.options_category ? (
                            <code style={{ fontSize: '0.85em' }}>{field.options_category}</code>
                          ) : (
                            <Typography color="text.secondary" variant="caption">â€”</Typography>
                          )}
                        </TableCell>
                        <TableCell>
                          {field.required ? (
                            <Chip size="small" label="Yes" color="warning" />
                          ) : (
                            <Chip size="small" label="No" variant="outlined" />
                          )}
                        </TableCell>
                        <TableCell>
                          <Chip
                            size="small"
                            label={field.active ? 'Active' : 'Inactive'}
                            color={field.active ? 'success' : 'secondary' }
                          />
                        </TableCell>
                        <TableCell>
                          <Stack direction="row" spacing={0.5}>
                            <Tooltip title="Edit">
                              <IconButton size="small" onClick={() => handleOpenEdit(field)}>
                                <EditIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                            <Tooltip title="Delete">
                              <IconButton
                                size="small"
                                onClick={() => handleOpenDelete(field)}
                                color="error"
                              >
                                <DeleteIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          </Stack>
                        </TableCell>
                      </TableRow>
                    ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Paper>
        )}

        {/* Create/Edit Dialog */}
        <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} fullWidth maxWidth="sm">
          <DialogTitle>
            {editingField ? 'Edit Field' : 'Add Field'}
          </DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ mt: 1 }}>
              <TextField
                label="Field Key"
                value={formData.field_key}
                onChange={(e) => setFormData({ ...formData, field_key: e.target.value })}
                fullWidth
                required
                disabled={!!editingField}
                helperText={
                  editingField
                    ? 'Field key cannot be changed after creation'
                    : 'Lowercase letters, numbers, and underscores only (e.g., namfisa_license)'
                }
                placeholder="e.g., namfisa_license"
              />
              <TextField
                label="Field Label"
                value={formData.field_label}
                onChange={(e) => setFormData({ ...formData, field_label: e.target.value })}
                fullWidth
                required
                placeholder="e.g., NAMFISA License Number"
              />
              <TextField
                label="Field Type"
                value={formData.field_type}
                onChange={(e) => setFormData({ ...formData, field_type: e.target.value })}
                select
                fullWidth
              >
                {FIELD_TYPES.map((type) => (
                  <MenuItem key={type} value={type}>
                    {type}
                  </MenuItem>
                ))}
              </TextField>
              {formData.field_type === 'dropdown' && (
                <TextField
                  label="Options Category"
                  value={formData.options_category}
                  onChange={(e) => setFormData({ ...formData, options_category: e.target.value })}
                  fullWidth
                  helperText="References the lookups table category (e.g., yes_no, gender)"
                  placeholder="e.g., yes_no"
                />
              )}
              <TextField
                label="Helper Text"
                value={formData.helper_text}
                onChange={(e) => setFormData({ ...formData, helper_text: e.target.value })}
                fullWidth
                multiline
                rows={2}
                placeholder="Optional description shown below the field"
              />
              <TextField
                label="Display Order"
                value={formData.display_order}
                onChange={(e) => setFormData({ ...formData, display_order: Number(e.target.value) })}
                type="number"
                fullWidth
                helperText="Lower numbers appear first"
              />
              <FormControlLabel
                control={
                  <Switch
                    checked={formData.required}
                    onChange={(e) => setFormData({ ...formData, required: e.target.checked })}
                  />
                }
                label="Required field"
              />
              {editingField && (
                <FormControlLabel
                  control={
                    <Switch
                      checked={formData.active}
                      onChange={(e) => setFormData({ ...formData, active: e.target.checked })}
                    />
                  }
                  label="Active"
                />
              )}
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button
              variant="contained"
              onClick={handleSubmit}
              disabled={
                !formData.field_key ||
                !formData.field_label ||
                createMutation.isPending ||
                updateMutation.isPending
              }
            >
              {createMutation.isPending || updateMutation.isPending
                ? 'Saving...'
                : editingField
                ? 'Update'
                : 'Create'}
            </Button>
          </DialogActions>
        </Dialog>

        {/* Delete Confirmation Dialog */}
        <Dialog open={deleteDialogOpen} onClose={() => setDeleteDialogOpen(false)} maxWidth="xs">
          <DialogTitle>Delete Field</DialogTitle>
          <DialogContent>
            <Typography>
              Are you sure you want to delete the field{' '}
              <strong>{fieldToDelete?.field_label}</strong>?
            </Typography>
            <Alert severity="warning" sx={{ mt: 2 }}>
              This will deactivate the field. Existing profile data will not be deleted.
            </Alert>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDeleteDialogOpen(false)}>Cancel</Button>
            <Button
              variant="contained"
              color="error"
              onClick={handleDelete}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? 'Deleting...' : 'Delete'}
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    </AdminLayout>
  );
}

