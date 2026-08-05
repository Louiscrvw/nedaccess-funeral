import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import AdminLayout from '../../components/AdminLayout';
import {
  AdminDropdownApi,
  LookupsApi,
  type DropdownValueRow,
  type DropdownBulkImportSummary,
} from '../../lib/api';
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
  Grid,
} from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import AddIcon from '@mui/icons-material/Add';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import { useNotificationHelpers } from '../../contexts/NotificationContext';

interface CategoryFormData {
  category_key: string;
  label: string;
  description: string;
  cascading: boolean;
  parent_category: string;
}

const initialCategoryForm: CategoryFormData = {
  category_key: '',
  label: '',
  description: '',
  cascading: false,
  parent_category: '',
};

interface ValueFormData {
  value: string;
  label: string;
  isActive: boolean;
  parentValue: string;
}

const initialValueForm: ValueFormData = { value: '', label: '', isActive: true, parentValue: '' };

export default function DropdownValuesPage() {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useNotificationHelpers();

  const [categorySearch, setCategorySearch] = useState('');
  const [selectedCategoryKey, setSelectedCategoryKey] = useState<string | null>(null);
  const [valueSearch, setValueSearch] = useState('');

  const [categoryDialogOpen, setCategoryDialogOpen] = useState(false);
  const [categoryForm, setCategoryForm] = useState<CategoryFormData>(initialCategoryForm);

  const [valueDialogOpen, setValueDialogOpen] = useState(false);
  const [editingValue, setEditingValue] = useState<DropdownValueRow | null>(null);
  const [valueForm, setValueForm] = useState<ValueFormData>(initialValueForm);

  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  const [bulkImportFile, setBulkImportFile] = useState<File | null>(null);
  const [bulkImportSummary, setBulkImportSummary] = useState<DropdownBulkImportSummary | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [orderedValues, setOrderedValues] = useState<DropdownValueRow[]>([]);
  const [draggedId, setDraggedId] = useState<string | number | null>(null);

  // ── Categories ──────────────────────────────────────────────────────────

  const categoriesQuery = useQuery({
    queryKey: ['admin-dropdown-categories'],
    queryFn: async () => (await AdminDropdownApi.listCategories()).data.categories,
  });

  const categories = useMemo(() => categoriesQuery.data || [], [categoriesQuery.data]);
  const filteredCategories = useMemo(() => {
    const q = categorySearch.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter(
      (c) => c.category_key.toLowerCase().includes(q) || c.label.toLowerCase().includes(q)
    );
  }, [categories, categorySearch]);

  const selectedCategory = categories.find((c) => c.category_key === selectedCategoryKey) || null;

  const createCategoryMutation = useMutation({
    mutationFn: async (data: CategoryFormData) =>
      (
        await AdminDropdownApi.createCategory({
          category_key: data.category_key,
          label: data.label,
          description: data.description || null,
          parent_category: data.cascading ? data.parent_category || null : null,
        })
      ).data,
    onSuccess: (data) => {
      showSuccess('Success', 'Category created successfully');
      setCategoryDialogOpen(false);
      setCategoryForm(initialCategoryForm);
      queryClient.invalidateQueries({ queryKey: ['admin-dropdown-categories'] });
      setSelectedCategoryKey(data.category_key);
    },
    onError: (err: any) => {
      showError('Error', err.response?.data?.message || err.response?.data?.error || 'Failed to create category');
    },
  });

  // ── Values ──────────────────────────────────────────────────────────────

  const valuesQuery = useQuery({
    queryKey: ['admin-dropdown-values', selectedCategoryKey],
    queryFn: async () => (await AdminDropdownApi.listValues(selectedCategoryKey as string)).data.values,
    enabled: !!selectedCategoryKey,
  });

  useEffect(() => {
    setOrderedValues(valuesQuery.data || []);
  }, [valuesQuery.data]);

  const filteredValues = useMemo(() => {
    const q = valueSearch.trim().toLowerCase();
    if (!q) return orderedValues;
    return orderedValues.filter(
      (v) => v.value.toLowerCase().includes(q) || v.label.toLowerCase().includes(q)
    );
  }, [orderedValues, valueSearch]);

  // Parent-value options, only needed when the selected category cascades from another.
  const parentValuesQuery = useQuery({
    queryKey: ['admin-dropdown-parent-values', selectedCategory?.parent_category],
    queryFn: async () => {
      const res = await LookupsApi.list(selectedCategory!.parent_category as string);
      return res.data as Array<{ value: string; label: string }>;
    },
    enabled: !!selectedCategory?.parent_category && valueDialogOpen,
  });

  const createValueMutation = useMutation({
    mutationFn: async (data: ValueFormData) =>
      (
        await AdminDropdownApi.createValue(selectedCategoryKey as string, {
          value: data.value,
          label: data.label,
          isActive: data.isActive,
          parentValue: data.parentValue || null,
        })
      ).data,
    onSuccess: () => {
      showSuccess('Success', 'Value created successfully');
      setValueDialogOpen(false);
      setValueForm(initialValueForm);
      queryClient.invalidateQueries({ queryKey: ['admin-dropdown-values', selectedCategoryKey] });
    },
    onError: (err: any) => {
      showError('Error', err.response?.data?.message || err.response?.data?.error || 'Failed to create value');
    },
  });

  const updateValueMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number | string; data: ValueFormData }) =>
      (
        await AdminDropdownApi.updateValue(id, {
          value: data.value,
          label: data.label,
          isActive: data.isActive,
          parentValue: data.parentValue || null,
        })
      ).data,
    onSuccess: () => {
      showSuccess('Success', 'Value updated successfully');
      setValueDialogOpen(false);
      setEditingValue(null);
      setValueForm(initialValueForm);
      queryClient.invalidateQueries({ queryKey: ['admin-dropdown-values', selectedCategoryKey] });
    },
    onError: (err: any) => {
      showError('Error', err.response?.data?.message || err.response?.data?.error || 'Failed to update value');
    },
  });

  const reorderMutation = useMutation({
    mutationFn: async (ids: Array<number | string>) =>
      (await AdminDropdownApi.reorderValues(selectedCategoryKey as string, ids)).data,
    onError: () => {
      showError('Error', 'Failed to save the new order');
      queryClient.invalidateQueries({ queryKey: ['admin-dropdown-values', selectedCategoryKey] });
    },
  });

  const previewBulkImportMutation = useMutation({
    mutationFn: async (file: File) => (await AdminDropdownApi.previewBulkImport(selectedCategoryKey as string, file)).data.summary,
    onSuccess: (summary) => setBulkImportSummary(summary),
    onError: (err: any) => {
      showError('Error', err.response?.data?.error || 'Failed to parse the uploaded file');
      setBulkImportSummary(null);
    },
  });

  const commitBulkImportMutation = useMutation({
    mutationFn: async (file: File) => (await AdminDropdownApi.commitBulkImport(selectedCategoryKey as string, file)).data,
    onSuccess: (data) => {
      showSuccess('Import complete', `${data.inserted} added, ${data.updated} updated, ${data.skipped} skipped`);
      setBulkImportOpen(false);
      setBulkImportFile(null);
      setBulkImportSummary(null);
      queryClient.invalidateQueries({ queryKey: ['admin-dropdown-values', selectedCategoryKey] });
    },
    onError: (err: any) => {
      showError('Error', err.response?.data?.error || 'Failed to commit the import');
    },
  });

  // ── Handlers ────────────────────────────────────────────────────────────

  const handleOpenCreateValue = () => {
    setEditingValue(null);
    setValueForm(initialValueForm);
    setValueDialogOpen(true);
  };

  const handleOpenEditValue = (v: DropdownValueRow) => {
    setEditingValue(v);
    setValueForm({
      value: v.value,
      label: v.label,
      isActive: v.is_active,
      parentValue: v.parent_value || '',
    });
    setValueDialogOpen(true);
  };

  // Inline pre-submit validation (Story 24): catch what would otherwise come back as a
  // 409/400 from the server only after a round trip — duplicate code within the
  // selected category, and a missing parent selection for a cascading category.
  const trimmedValueCode = valueForm.value.trim();
  const duplicateValueError =
    !!trimmedValueCode &&
    orderedValues.some((v) => v.value === trimmedValueCode && (!editingValue || v.id !== editingValue.id));
  const missingParentError = !!selectedCategory?.parent_category && !valueForm.parentValue;
  const valueFormHasErrors = !valueForm.value || !valueForm.label || duplicateValueError || missingParentError;

  const handleSubmitValue = () => {
    if (valueFormHasErrors) return;
    if (editingValue) {
      updateValueMutation.mutate({ id: editingValue.id, data: valueForm });
    } else {
      createValueMutation.mutate(valueForm);
    }
  };

  const handleDragStart = (id: number | string) => setDraggedId(id);
  const handleDragOver = (e: React.DragEvent) => e.preventDefault();
  const handleDrop = (targetId: number | string) => {
    if (draggedId === null || draggedId === targetId) return;
    const current = [...orderedValues];
    const fromIdx = current.findIndex((v) => v.id === draggedId);
    const toIdx = current.findIndex((v) => v.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const [moved] = current.splice(fromIdx, 1);
    if (!moved) return;
    current.splice(toIdx, 0, moved);
    setOrderedValues(current);
    setDraggedId(null);
    reorderMutation.mutate(current.map((v) => v.id));
  };

  const handlePickBulkImportFile = (file: File | null) => {
    setBulkImportFile(file);
    setBulkImportSummary(null);
    if (file) previewBulkImportMutation.mutate(file);
  };

  const isCascading = categoryForm.cascading;

  return (
    <AdminLayout>
      <Box>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2, flexWrap: 'wrap', gap: 1 }}>
          <Typography variant="h5" sx={{ fontWeight: 600 }}>
            Dropdown Values
          </Typography>
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCategoryDialogOpen(true)}>
            New Category
          </Button>
        </Stack>

        <Alert severity="info" sx={{ mb: 2 }}>
          Manage the lookup options that power dropdown fields across the app. Changes here take effect
          immediately on <code>/lookups/:category</code> — no deployment required.
        </Alert>

        <Grid container spacing={2}>
          {/* Categories panel */}
          <Grid size={{ xs: 12, md: 4 }}>
            <Paper sx={{ p: 2 }}>
              <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1 }}>
                Categories
              </Typography>
              <TextField
                size="small"
                fullWidth
                placeholder="Search categories..."
                value={categorySearch}
                onChange={(e) => setCategorySearch(e.target.value)}
                sx={{ mb: 1 }}
              />
              {categoriesQuery.isLoading && (
                <Box sx={{ display: 'flex', justifyContent: 'center', p: 2 }}>
                  <CircularProgress size={24} />
                </Box>
              )}
              <TableContainer sx={{ maxHeight: 520 }}>
                <Table size="small" stickyHeader>
                  <TableBody>
                    {filteredCategories.map((c) => (
                      <TableRow
                        key={c.category_key}
                        hover
                        selected={c.category_key === selectedCategoryKey}
                        onClick={() => setSelectedCategoryKey(c.category_key)}
                        sx={{ cursor: 'pointer' }}
                      >
                        <TableCell>
                          <Stack>
                            <Typography variant="body2" sx={{ fontWeight: 600 }}>
                              {c.label}
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                              <code>{c.category_key}</code>
                            </Typography>
                          </Stack>
                        </TableCell>
                        <TableCell align="right">
                          {c.parent_category && <Chip size="small" label={`↳ ${c.parent_category}`} variant="outlined" />}
                        </TableCell>
                      </TableRow>
                    ))}
                    {!categoriesQuery.isLoading && filteredCategories.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={2} align="center" sx={{ py: 3 }}>
                          <Typography color="text.secondary" variant="body2">
                            No categories found.
                          </Typography>
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
            </Paper>
          </Grid>

          {/* Values panel */}
          <Grid size={{ xs: 12, md: 8 }}>
            <Paper sx={{ p: 2 }}>
              {!selectedCategory && (
                <Typography color="text.secondary">Select a category to manage its values.</Typography>
              )}

              {selectedCategory && (
                <>
                  <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1, flexWrap: 'wrap', gap: 1 }}>
                    <Box>
                      <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                        {selectedCategory.label}
                      </Typography>
                      {selectedCategory.parent_category && (
                        <Typography variant="caption" color="text.secondary">
                          Cascades from <code>{selectedCategory.parent_category}</code>
                        </Typography>
                      )}
                    </Box>
                    <Stack direction="row" spacing={1}>
                      <Button size="small" startIcon={<UploadFileIcon />} onClick={() => setBulkImportOpen(true)}>
                        Bulk Import
                      </Button>
                      <Button size="small" variant="contained" startIcon={<AddIcon />} onClick={handleOpenCreateValue}>
                        Add Value
                      </Button>
                    </Stack>
                  </Stack>

                  <TextField
                    size="small"
                    fullWidth
                    placeholder="Search by code or label..."
                    value={valueSearch}
                    onChange={(e) => setValueSearch(e.target.value)}
                    sx={{ mb: 1 }}
                  />

                  {valuesQuery.isLoading && (
                    <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}>
                      <CircularProgress />
                    </Box>
                  )}

                  {!valuesQuery.isLoading && (
                    <TableContainer sx={{ borderRadius: 1, border: '1px solid', borderColor: 'divider' }}>
                      <Table size="small">
                        <TableHead>
                          <TableRow sx={{ '& th': { bgcolor: 'action.hover', fontWeight: 700 } }}>
                            <TableCell width={32} />
                            <TableCell>Code</TableCell>
                            <TableCell>Label</TableCell>
                            {selectedCategory.parent_category && <TableCell>Parent Value</TableCell>}
                            <TableCell>Status</TableCell>
                            <TableCell>Actions</TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {filteredValues.length === 0 && (
                            <TableRow>
                              <TableCell colSpan={6} align="center" sx={{ py: 4 }}>
                                <Typography color="text.secondary">No values found in this category.</Typography>
                              </TableCell>
                            </TableRow>
                          )}
                          {filteredValues.map((v) => {
                            const active = v.is_active;
                            return (
                              <TableRow
                                key={v.id}
                                draggable
                                onDragStart={() => handleDragStart(v.id)}
                                onDragOver={handleDragOver}
                                onDrop={() => handleDrop(v.id)}
                                sx={{
                                  '&:nth-of-type(odd)': { bgcolor: 'action.hover' },
                                  opacity: active ? 1 : 0.55,
                                  cursor: 'grab',
                                }}
                              >
                                <TableCell>
                                  <DragIndicatorIcon fontSize="small" color="disabled" />
                                </TableCell>
                                <TableCell>
                                  <code style={{ fontSize: '0.85em' }}>{v.value}</code>
                                </TableCell>
                                <TableCell>{v.label}</TableCell>
                                {selectedCategory.parent_category && (
                                  <TableCell>
                                    {v.parent_value ? (
                                      <code style={{ fontSize: '0.85em' }}>{v.parent_value}</code>
                                    ) : (
                                      <Typography color="text.secondary" variant="caption">
                                        -
                                      </Typography>
                                    )}
                                  </TableCell>
                                )}
                                <TableCell>
                                  <Chip size="small" label={active ? 'Active' : 'Inactive'} color={active ? 'success' : 'default'} />
                                </TableCell>
                                <TableCell>
                                  <Tooltip title="Edit">
                                    <IconButton size="small" onClick={() => handleOpenEditValue(v)}>
                                      <EditIcon fontSize="small" />
                                    </IconButton>
                                  </Tooltip>
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  )}
                  <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: 'block' }}>
                    Drag rows by the handle to reorder — the new order is saved automatically.
                  </Typography>
                </>
              )}
            </Paper>
          </Grid>
        </Grid>

        {/* Create Category Dialog */}
        <Dialog open={categoryDialogOpen} onClose={() => setCategoryDialogOpen(false)} fullWidth maxWidth="sm">
          <DialogTitle>New Category</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ mt: 1 }}>
              <TextField
                label="Category Key"
                value={categoryForm.category_key}
                onChange={(e) => setCategoryForm({ ...categoryForm, category_key: e.target.value })}
                fullWidth
                required
                helperText="Lowercase letters, numbers, and underscores only (e.g., loan_purpose)"
                placeholder="e.g., loan_purpose"
              />
              <TextField
                label="Label"
                value={categoryForm.label}
                onChange={(e) => setCategoryForm({ ...categoryForm, label: e.target.value })}
                fullWidth
                required
                placeholder="e.g., Loan Purpose"
              />
              <TextField
                label="Description"
                value={categoryForm.description}
                onChange={(e) => setCategoryForm({ ...categoryForm, description: e.target.value })}
                fullWidth
                multiline
                rows={2}
              />
              <FormControlLabel
                control={
                  <Switch
                    checked={categoryForm.cascading}
                    onChange={(e) => setCategoryForm({ ...categoryForm, cascading: e.target.checked, parent_category: '' })}
                  />
                }
                label="This category is cascading (depends on another category)"
              />
              {isCascading && (
                <TextField
                  label="Parent Category"
                  select
                  value={categoryForm.parent_category}
                  onChange={(e) => setCategoryForm({ ...categoryForm, parent_category: e.target.value })}
                  fullWidth
                  required
                  helperText="Values in this category will be filtered by their selected parent's value"
                >
                  {categories.map((c) => (
                    <MenuItem key={c.category_key} value={c.category_key}>
                      {c.label} ({c.category_key})
                    </MenuItem>
                  ))}
                </TextField>
              )}
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setCategoryDialogOpen(false)}>Cancel</Button>
            <Button
              variant="contained"
              onClick={() => createCategoryMutation.mutate(categoryForm)}
              disabled={
                !categoryForm.category_key ||
                !categoryForm.label ||
                (isCascading && !categoryForm.parent_category) ||
                createCategoryMutation.isPending
              }
            >
              {createCategoryMutation.isPending ? 'Creating...' : 'Create'}
            </Button>
          </DialogActions>
        </Dialog>

        {/* Create/Edit Value Dialog */}
        <Dialog open={valueDialogOpen} onClose={() => setValueDialogOpen(false)} fullWidth maxWidth="sm">
          <DialogTitle>{editingValue ? 'Edit Value' : 'Add Value'}</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ mt: 1 }}>
              <TextField
                label="Code"
                value={valueForm.value}
                onChange={(e) => setValueForm({ ...valueForm, value: e.target.value })}
                fullWidth
                required
                error={duplicateValueError}
                helperText={
                  duplicateValueError
                    ? `'${trimmedValueCode}' already exists in this category`
                    : 'The value stored on submitted applications. Editing this after values have been submitted may affect historical labels.'
                }
              />
              <TextField
                label="Label"
                value={valueForm.label}
                onChange={(e) => setValueForm({ ...valueForm, label: e.target.value })}
                fullWidth
                required
              />
              {selectedCategory?.parent_category && (
                <TextField
                  label="Parent Value"
                  select
                  value={valueForm.parentValue}
                  onChange={(e) => setValueForm({ ...valueForm, parentValue: e.target.value })}
                  fullWidth
                  required
                  error={missingParentError}
                  helperText={
                    missingParentError
                      ? `Required — this category cascades from ${selectedCategory.parent_category}`
                      : `Which ${selectedCategory.parent_category} value this belongs to`
                  }
                >
                  {(parentValuesQuery.data || []).map((opt) => (
                    <MenuItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </MenuItem>
                  ))}
                </TextField>
              )}
              <FormControlLabel
                control={
                  <Switch
                    checked={valueForm.isActive}
                    onChange={(e) => setValueForm({ ...valueForm, isActive: e.target.checked })}
                  />
                }
                label="Active"
              />
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setValueDialogOpen(false)}>Cancel</Button>
            <Button
              variant="contained"
              onClick={handleSubmitValue}
              disabled={valueFormHasErrors || createValueMutation.isPending || updateValueMutation.isPending}
            >
              {createValueMutation.isPending || updateValueMutation.isPending
                ? 'Saving...'
                : editingValue
                ? 'Update'
                : 'Create'}
            </Button>
          </DialogActions>
        </Dialog>

        {/* Bulk Import Dialog */}
        <Dialog
          open={bulkImportOpen}
          onClose={() => {
            setBulkImportOpen(false);
            setBulkImportFile(null);
            setBulkImportSummary(null);
          }}
          fullWidth
          maxWidth="sm"
        >
          <DialogTitle>Bulk Import — {selectedCategory?.label}</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ mt: 1 }}>
              <Alert severity="info">
                Upload a CSV or JSON file with <code>value</code>, <code>label</code>, and optionally{' '}
                <code>is_active</code>, <code>sort_order</code>, <code>parent_value</code> columns.
              </Alert>
              <Button variant="outlined" component="label" startIcon={<UploadFileIcon />}>
                {bulkImportFile ? bulkImportFile.name : 'Choose File'}
                <input
                  ref={fileInputRef}
                  type="file"
                  hidden
                  accept=".csv,.json"
                  onChange={(e) => handlePickBulkImportFile(e.target.files?.[0] || null)}
                />
              </Button>

              {previewBulkImportMutation.isPending && (
                <Box sx={{ display: 'flex', justifyContent: 'center', p: 2 }}>
                  <CircularProgress size={24} />
                </Box>
              )}

              {bulkImportSummary && (
                <>
                  <Stack direction="row" spacing={1} flexWrap="wrap">
                    <Chip label={`${bulkImportSummary.totalRows} rows`} />
                    <Chip label={`${bulkImportSummary.newCount} new`} color="success" />
                    <Chip label={`${bulkImportSummary.updatedCount} updated`} color="warning" />
                    <Chip label={`${bulkImportSummary.unchangedCount} unchanged`} />
                    {bulkImportSummary.errorCount > 0 && (
                      <Chip label={`${bulkImportSummary.errorCount} errors`} color="error" />
                    )}
                  </Stack>
                  {bulkImportSummary.errorCount > 0 && (
                    <Alert severity="warning">
                      <Stack spacing={0.5}>
                        {bulkImportSummary.rows
                          .filter((r) => r.status === 'error')
                          .slice(0, 10)
                          .map((r) => (
                            <Typography key={r.rowNumber} variant="caption">
                              Row {r.rowNumber}: {r.error}
                            </Typography>
                          ))}
                      </Stack>
                    </Alert>
                  )}
                </>
              )}
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button
              onClick={() => {
                setBulkImportOpen(false);
                setBulkImportFile(null);
                setBulkImportSummary(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="contained"
              disabled={!bulkImportFile || !bulkImportSummary || commitBulkImportMutation.isPending}
              onClick={() => bulkImportFile && commitBulkImportMutation.mutate(bulkImportFile)}
            >
              {commitBulkImportMutation.isPending ? 'Importing...' : 'Commit Import'}
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    </AdminLayout>
  );
}
