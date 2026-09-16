import React, { useState } from 'react';
import {
  Box,
  Button,
  Card,
  CardContent,
  CardHeader,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
  Chip,
  Alert,
  InputAdornment,
  CircularProgress,
} from '@mui/material';
import {
  Add as AddIcon,
  Delete as DeleteIcon,
  CheckCircle as CheckCircleIcon,
  PlayArrow as PlayArrowIcon,
  Visibility as VisibilityIcon,
  VisibilityOff as VisibilityOffIcon,
} from '@mui/icons-material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AdminApi } from '../../lib/api';
import { formatDistanceToNow } from 'date-fns';
import { formatDateTimeDMY, parseDisplayDate } from '../../lib/date';

interface EmailCredential {
  name: string;
  from_email: string;
  from_name: string;
  provider: string;
  is_active: boolean;
  validated_at: string | null;
  created_at: string;
  updated_at: string;
}

export default function EmailCredentialsManager() {
  const [open, setOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [credentialToDelete, setCredentialToDelete] = useState<string | null>(null);
  const [showApiKey, setShowApiKey] = useState(false);
  const [validationMessage, setValidationMessage] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  
  const [formData, setFormData] = useState({
    name: '',
    apiKey: '',
    fromEmail: '',
    fromName: '',
    active: false,
  });

  const queryClient = useQueryClient();

  const { data: credentials, isLoading } = useQuery({
    queryKey: ['email-credentials'],
    queryFn: async () => {
      const response = await AdminApi.listEmailCredentials();
      return response.data.items as EmailCredential[];
    },
  });

  const createMutation = useMutation({
    mutationFn: AdminApi.createEmailCredential,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['email-credentials'] });
      setOpen(false);
      resetForm();
      setValidationMessage({ type: 'success', message: 'Email credential saved successfully!' });
      setTimeout(() => setValidationMessage(null), 5000);
    },
    onError: (error: any) => {
      setValidationMessage({ 
        type: 'error', 
        message: error.response?.data?.message || 'Failed to save credential' 
      });
    },
  });

  const validateMutation = useMutation({
    mutationFn: AdminApi.validateEmailCredential,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['email-credentials'] });
      setValidationMessage({ 
        type: 'success', 
        message: `API key validated successfully at ${formatDateTimeDMY(data.data.testedAt)}` 
      });
      setTimeout(() => setValidationMessage(null), 5000);
    },
    onError: (error: any) => {
      setValidationMessage({ 
        type: 'error', 
        message: error.response?.data?.message || 'Validation failed - check your API key' 
      });
      setTimeout(() => setValidationMessage(null), 5000);
    },
  });

  const activateMutation = useMutation({
    mutationFn: AdminApi.activateEmailCredential,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['email-credentials'] });
      setValidationMessage({ type: 'success', message: 'Credential activated!' });
      setTimeout(() => setValidationMessage(null), 3000);
    },
    onError: (error: any) => {
      setValidationMessage({ 
        type: 'error', 
        message: error.response?.data?.message || 'Failed to activate credential' 
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: AdminApi.deleteEmailCredential,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['email-credentials'] });
      setDeleteDialogOpen(false);
      setCredentialToDelete(null);
      setValidationMessage({ type: 'success', message: 'Credential deleted' });
      setTimeout(() => setValidationMessage(null), 3000);
    },
    onError: (error: any) => {
      setValidationMessage({ 
        type: 'error', 
        message: error.response?.data?.message || 'Failed to delete credential' 
      });
    },
  });

  const resetForm = () => {
    setFormData({
      name: '',
      apiKey: '',
      fromEmail: '',
      fromName: '',
      active: false,
    });
    setShowApiKey(false);
  };

  const handleSubmit = () => {
    createMutation.mutate(formData);
  };

  const handleValidate = (name: string) => {
    validateMutation.mutate(name);
  };

  const handleActivate = (name: string) => {
    activateMutation.mutate(name);
  };

  const handleDeleteClick = (name: string) => {
    setCredentialToDelete(name);
    setDeleteDialogOpen(true);
  };

  const handleDeleteConfirm = () => {
    if (credentialToDelete) {
      deleteMutation.mutate(credentialToDelete);
    }
  };

  return (
    <Box>
      <Card>
        <CardHeader
          title="Email Credentials"
          subheader="Manage SendGrid API keys for email sending"
          action={
            <Button
              variant="contained"
              startIcon={<AddIcon />}
              onClick={() => setOpen(true)}
            >
              Add Credential
            </Button>
          }
        />
        <CardContent>
          {validationMessage && (
            <Alert severity={validationMessage.type} sx={{ mb: 2 }} onClose={() => setValidationMessage(null)}>
              {validationMessage.message}
            </Alert>
          )}

          {isLoading ? (
            <Box display="flex" justifyContent="center" p={4}>
              <CircularProgress />
            </Box>
          ) : (
            <TableContainer>
              <Table>
                <TableHead>
                  <TableRow>
                    <TableCell>Name</TableCell>
                    <TableCell>From Email</TableCell>
                    <TableCell>From Name</TableCell>
                    <TableCell>Provider</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Validated</TableCell>
                    <TableCell align="right">Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {credentials?.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={7} align="center">
                        <Typography color="text.secondary">No credentials configured</Typography>
                      </TableCell>
                    </TableRow>
                  )}
                  {credentials?.map((cred) => (
                    <TableRow key={cred.name}>
                      <TableCell>{cred.name}</TableCell>
                      <TableCell>{cred.from_email}</TableCell>
                      <TableCell>{cred.from_name}</TableCell>
                      <TableCell>
                        <Chip label={cred.provider} size="small" />
                      </TableCell>
                      <TableCell>
                        {cred.is_active ? (
                          <Chip label="Active" color="success" size="small" />
                        ) : (
                          <Chip label="Inactive" size="small" />
                        )}
                      </TableCell>
                      <TableCell>
                        {cred.validated_at ? (
                          <Tooltip title={formatDateTimeDMY(cred.validated_at)}>
                            <Typography variant="body2" color="text.secondary">
                              {(() => {
                                const parsed = parseDisplayDate(cred.validated_at);
                                return parsed
                                  ? formatDistanceToNow(parsed, { addSuffix: true })
                                  : 'Invalid date';
                              })()}
                            </Typography>
                          </Tooltip>
                        ) : (
                          <Typography variant="body2" color="text.disabled">
                            Never
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell align="right">
                        <Tooltip title="Validate API Key">
                          <IconButton
                            size="small"
                            onClick={() => handleValidate(cred.name)}
                            disabled={validateMutation.isPending}
                          >
                            <PlayArrowIcon />
                          </IconButton>
                        </Tooltip>
                        {!cred.is_active && (
                          <Tooltip title="Activate">
                            <IconButton
                              size="small"
                              color="primary"
                              onClick={() => handleActivate(cred.name)}
                              disabled={activateMutation.isPending}
                            >
                              <CheckCircleIcon />
                            </IconButton>
                          </Tooltip>
                        )}
                        <Tooltip title="Delete">
                          <IconButton
                            size="small"
                            color="error"
                            onClick={() => handleDeleteClick(cred.name)}
                            disabled={cred.is_active || deleteMutation.isPending}
                          >
                            <DeleteIcon />
                          </IconButton>
                        </Tooltip>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </CardContent>
      </Card>

      {/* Create/Edit Dialog */}
      <Dialog open={open} onClose={() => setOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Add Email Credential</DialogTitle>
        <DialogContent>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 2 }}>
            <TextField
              label="Name"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder="e.g., Production SendGrid"
              required
              fullWidth
            />
            <TextField
              label="SendGrid API Key"
              type={showApiKey ? 'text' : 'password'}
              value={formData.apiKey}
              onChange={(e) => setFormData({ ...formData, apiKey: e.target.value })}
              placeholder="SG...."
              required
              fullWidth
              helperText="Format: SG.XXXXXXXXXXXXXXXXXXXX.XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
              InputProps={{
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton onClick={() => setShowApiKey(!showApiKey)} edge="end">
                      {showApiKey ? <VisibilityOffIcon /> : <VisibilityIcon />}
                    </IconButton>
                  </InputAdornment>
                ),
              }}
            />
            <TextField
              label="From Email"
              type="email"
              value={formData.fromEmail}
              onChange={(e) => setFormData({ ...formData, fromEmail: e.target.value })}
              placeholder="no-reply@example.com"
              required
              fullWidth
            />
            <TextField
              label="From Name"
              value={formData.fromName}
              onChange={(e) => setFormData({ ...formData, fromName: e.target.value })}
              placeholder="NedAccess"
              required
              fullWidth
            />
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => { setOpen(false); resetForm(); }}>Cancel</Button>
          <Button
            variant="contained"
            onClick={handleSubmit}
            disabled={
              createMutation.isPending ||
              !formData.name ||
              !formData.apiKey ||
              !formData.fromEmail ||
              !formData.fromName
            }
          >
            {createMutation.isPending ? 'Saving...' : 'Save'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onClose={() => setDeleteDialogOpen(false)}>
        <DialogTitle>Delete Email Credential</DialogTitle>
        <DialogContent>
          <Typography>
            Are you sure you want to delete the credential "{credentialToDelete}"? This action cannot be undone.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteDialogOpen(false)}>Cancel</Button>
          <Button
            variant="contained"
            color="error"
            onClick={handleDeleteConfirm}
            disabled={deleteMutation.isPending}
          >
            {deleteMutation.isPending ? 'Deleting...' : 'Delete'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

