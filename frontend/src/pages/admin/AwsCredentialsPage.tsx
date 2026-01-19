import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AdminApi } from '../../lib/api';
import AdminLayout from '../../components/AdminLayout';
import {
  Box,
  Typography,
  Paper,
  Stack,
  TextField,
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
  Tooltip,
  CircularProgress,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
} from '@mui/material';
import {
  Add as AddIcon,
  Edit as EditIcon,
  Delete as DeleteIcon,
  CheckCircle as CheckCircleIcon,
  Cancel as CancelIcon,
  CloudQueue as CloudQueueIcon,
  Security as SecurityIcon,
} from '@mui/icons-material';
import { formatDateTimeDMY } from '../../lib/date';

interface AwsCredential {
  name: string;
  accessKeyId: string;
  secretAccessKey?: string;
  region?: string;
  roleArn?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt?: string | null;
}

interface CredentialFormData {
  name: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  roleArn: string;
}

export function AwsCredentialsPage() {
  const [createOpen, setCreateOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<{ open: boolean; name: string | null }>({ open: false, name: null });
  const [formData, setFormData] = useState<CredentialFormData>({
    name: '',
    accessKeyId: '',
    secretAccessKey: '',
    region: 'us-east-1',
    roleArn: '',
  });
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [validationResult, setValidationResult] = useState<any>(null);
  const [isValidating, setIsValidating] = useState(false);

  const queryClient = useQueryClient();

  const credentialsQuery = useQuery({
    queryKey: ['awsCredentials'],
    queryFn: async () => {
      const { data } = await AdminApi.listAwsCredentials();
      const items = (data?.credentials || data?.items || []) as any[];
      const normalized: AwsCredential[] = items.map((it) => ({
        name: it.name,
        accessKeyId: it.accessKeyId || it.access_key_id || '',
        // For list views, do not carry secrets
        secretAccessKey: undefined,
        region: it.region,
        roleArn: it.roleArn || it.role_arn,
        isActive: Boolean(it.isActive ?? it.is_active ?? false),
        createdAt: it.createdAt || it.created_at,
        updatedAt: it.updatedAt || it.rotated_at || it.updated_at || null,
      }));
      return normalized;
    },
  });

  const createMutation = useMutation({
    mutationFn: (data: CredentialFormData) => AdminApi.createAwsCredentials(data),
    onSuccess: () => {
      setSuccess('AWS credentials created successfully');
      setError(null);
      setCreateOpen(false);
      resetForm();
      queryClient.invalidateQueries({ queryKey: ['awsCredentials'] });
    },
    onError: (error: any) => {
      setError(error.response?.data?.message || 'Failed to create AWS credentials');
      setSuccess(null);
    },
  });

  const validateMutation = useMutation({
    mutationFn: (data: CredentialFormData) => AdminApi.validateAwsCredentials(data),
    onSuccess: (response) => {
      setValidationResult(response.data);
      setIsValidating(false);
    },
    onError: (error: any) => {
      setValidationResult({ error: error.response?.data?.message || 'Validation failed' });
      setIsValidating(false);
    },
  });

  const activateMutation = useMutation({
    mutationFn: (name: string) => AdminApi.activateAwsCredentials(name),
    onSuccess: () => {
      setSuccess('AWS credentials activated successfully');
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['awsCredentials'] });
    },
    onError: (error: any) => {
      setError(error.response?.data?.message || 'Failed to activate AWS credentials');
      setSuccess(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (name: string) => AdminApi.deleteAwsCredentials(name),
    onSuccess: () => {
      setSuccess('AWS credentials deleted successfully');
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['awsCredentials'] });
    },
    onError: (error: any) => {
      setError(error.response?.data?.message || 'Failed to delete AWS credentials');
      setSuccess(null);
    },
  });

  const resetForm = () => {
    setFormData({
      name: '',
      accessKeyId: '',
      secretAccessKey: '',
      region: 'us-east-1',
      roleArn: '',
    });
    setValidationResult(null);
  };

  const handleCreate = () => {
    setError(null);
    setSuccess(null);
    resetForm();
    setCreateOpen(true);
  };

  const handleEdit = (credential: AwsCredential) => {
    setFormData({
      name: credential.name,
      accessKeyId: credential.accessKeyId,
      secretAccessKey: credential.secretAccessKey || '',
      region: credential.region || 'us-east-1',
      roleArn: credential.roleArn || '',
    });
    setEditOpen(true);
  };

  const handleValidate = async () => {
    if (!formData.name || !formData.accessKeyId || !formData.secretAccessKey) {
      setError('Please fill in all required fields');
      return;
    }

    setIsValidating(true);
    setValidationResult(null);
    validateMutation.mutate(formData);
  };

  const handleSubmit = () => {
    if (!formData.name || !formData.accessKeyId || !formData.secretAccessKey) {
      setError('Please fill in all required fields');
      return;
    }

    createMutation.mutate(formData);
  };

  const handleActivate = (name: string) => {
    activateMutation.mutate(name);
  };

  const handleDelete = (name: string) => {
    setDeleteConfirm({ open: true, name });
  };

  const credentials: AwsCredential[] = credentialsQuery.data || [];

  return (
    <AdminLayout>
      <Box>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
          <Typography variant="h5" sx={{ fontWeight: 600 }}>
            AWS Credentials Management
          </Typography>
          <Button
            variant="contained"
            startIcon={<AddIcon />}
            onClick={handleCreate}
            sx={{ background: (t) => t.palette.gradients.primary }}
          >
            Add Credentials
          </Button>
        </Stack>

        {error && (
          <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
            {error}
          </Alert>
        )}

        {success && (
          <Alert severity="success" sx={{ mb: 2 }} onClose={() => setSuccess(null)}>
            {success}
          </Alert>
        )}

        <Paper>
          <TableContainer>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>Name</TableCell>
                  <TableCell>Access Key ID</TableCell>
                  <TableCell>Region</TableCell>
                  <TableCell>Role ARN</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>Created</TableCell>
                  <TableCell>Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {credentialsQuery.isLoading ? (
                  <TableRow>
                    <TableCell colSpan={7} align="center">
                      <CircularProgress />
                    </TableCell>
                  </TableRow>
                ) : credentials.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} align="center">
                      <Typography variant="body2" color="text.secondary">
                        No AWS credentials configured
                      </Typography>
                    </TableCell>
                  </TableRow>
                ) : (
                  credentials.map((cred: AwsCredential) => (
                    <TableRow key={cred.name}>
                      <TableCell>
                        <Stack direction="row" alignItems="center" spacing={1}>
                          <CloudQueueIcon color="primary" />
                          <Typography variant="body2" sx={{ fontWeight: 500 }}>
                            {cred.name}
                          </Typography>
                        </Stack>
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" fontFamily="monospace">
                          {cred.accessKeyId.substring(0, 8)}...
                        </Typography>
                      </TableCell>
                      <TableCell>{cred.region || 'us-east-1'}</TableCell>
                      <TableCell>
                        {cred.roleArn ? (
                          <Typography variant="body2" fontFamily="monospace" sx={{ maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {cred.roleArn}
                          </Typography>
                        ) : (
                          <Typography variant="body2" color="text.secondary">
                            None
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell>
                        <Chip
                          icon={cred.isActive ? <CheckCircleIcon /> : <CancelIcon />}
                          label={cred.isActive ? 'Active' : 'Inactive'}
                          color={cred.isActive ? 'success' : 'secondary' }
                          size="small"
                        />
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" color="text.secondary">
                          {formatDateTimeDMY(cred.createdAt)}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Stack direction="row" spacing={1}>
                          <Tooltip title="Activate">
                            <IconButton
                              size="small"
                              onClick={() => handleActivate(cred.name)}
                              disabled={cred.isActive || activateMutation.isPending}
                              color="success"
                            >
                              <CheckCircleIcon />
                            </IconButton>
                          </Tooltip>
                          <Tooltip title="Edit">
                            <IconButton
                              size="small"
                              onClick={() => handleEdit(cred)}
                              color="primary"
                            >
                              <EditIcon />
                            </IconButton>
                          </Tooltip>
                          <Tooltip title="Delete">
                            <IconButton
                              size="small"
                              onClick={() => handleDelete(cred.name)}
                              disabled={deleteMutation.isPending}
                              color="error"
                            >
                              <DeleteIcon />
                            </IconButton>
                          </Tooltip>
                        </Stack>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>

        {/* Create/Edit Dialog */}
        <Dialog open={createOpen || editOpen} onClose={() => { setCreateOpen(false); setEditOpen(false); resetForm(); }} maxWidth="md" fullWidth>
          <DialogTitle>
            <Stack direction="row" alignItems="center" spacing={1}>
              <SecurityIcon color="primary" />
              <Typography variant="h6">
                {createOpen ? 'Add AWS Credentials' : 'Edit AWS Credentials'}
              </Typography>
            </Stack>
          </DialogTitle>
          <DialogContent>
            <Stack spacing={3} sx={{ mt: 1 }}>
              <TextField
                label="Credential Name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                fullWidth
                required
                helperText="A unique name to identify this credential set"
              />

              <TextField
                label="Access Key ID"
                value={formData.accessKeyId}
                onChange={(e) => setFormData({ ...formData, accessKeyId: e.target.value })}
                fullWidth
                required
                helperText="AWS Access Key ID"
              />

              <TextField
                label="Secret Access Key"
                type="password"
                value={formData.secretAccessKey}
                onChange={(e) => setFormData({ ...formData, secretAccessKey: e.target.value })}
                fullWidth
                required
                helperText="AWS Secret Access Key"
              />

              <FormControl fullWidth>
                <InputLabel>Region</InputLabel>
                <Select
                  value={formData.region}
                  onChange={(e) => setFormData({ ...formData, region: e.target.value })}
                  label="Region"
                >
                  <MenuItem value="us-east-1">US East (N. Virginia)</MenuItem>
                  <MenuItem value="us-west-2">US West (Oregon)</MenuItem>
                  <MenuItem value="eu-west-1">Europe (Ireland)</MenuItem>
                  <MenuItem value="ap-southeast-1">Asia Pacific (Singapore)</MenuItem>
                  <MenuItem value="ap-southeast-2">Asia Pacific (Sydney)</MenuItem>
                </Select>
              </FormControl>

              <TextField
                label="Role ARN (Optional)"
                value={formData.roleArn}
                onChange={(e) => setFormData({ ...formData, roleArn: e.target.value })}
                fullWidth
                helperText="Optional IAM role ARN for Textract-specific access"
              />

              {validationResult && (
                <Alert severity={validationResult.error ? 'error' : 'success'}>
                  {validationResult.error || 'Credentials validated successfully!'}
                </Alert>
              )}

              <Stack direction="row" spacing={2}>
                <Button
                  variant="outlined"
                  onClick={handleValidate}
                  disabled={isValidating || !formData.name || !formData.accessKeyId || !formData.secretAccessKey}
                  startIcon={isValidating ? <CircularProgress size={16} /> : <SecurityIcon />}
                >
                  {isValidating ? 'Validating...' : 'Validate Credentials'}
                </Button>
              </Stack>
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => { setCreateOpen(false); setEditOpen(false); resetForm(); }}>
              Cancel
            </Button>
            <Button
              variant="contained"
              onClick={handleSubmit}
              disabled={createMutation.isPending || !formData.name || !formData.accessKeyId || !formData.secretAccessKey}
              sx={{ background: (t) => t.palette.gradients.primary }}
            >
              {createMutation.isPending ? 'Saving...' : createOpen ? 'Create' : 'Update'}
            </Button>
          </DialogActions>
        </Dialog>

        {/* Delete Confirmation Dialog */}
        <Dialog
          open={deleteConfirm.open}
          onClose={() => setDeleteConfirm({ open: false, name: null })}
          maxWidth="xs"
          fullWidth
        >
          <DialogTitle>Delete AWS Credentials?</DialogTitle>
          <DialogContent>
            <Typography variant="body2">
              Are you sure you want to delete the AWS credentials
              {deleteConfirm.name ? ` "${deleteConfirm.name}"` : ''}? This action cannot be undone.
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDeleteConfirm({ open: false, name: null })}>Cancel</Button>
            <Button
              color="error"
              variant="contained"
              disabled={deleteMutation.isPending || !deleteConfirm.name}
              onClick={() => {
                if (deleteConfirm.name) {
                  deleteMutation.mutate(deleteConfirm.name);
                }
                setDeleteConfirm({ open: false, name: null });
              }}
            >
              Delete
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    </AdminLayout>
  );
}

export default AwsCredentialsPage;
