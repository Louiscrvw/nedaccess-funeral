import React from 'react';
import {
  Box,
  Card,
  CardContent,
  Typography,
  Button,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Alert,
  Chip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  CircularProgress,
} from '@mui/material';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { formatDistanceToNow } from 'date-fns';
import AdminLayout from '../../components/AdminLayout';
import { parseDisplayDate } from '../../lib/date';

interface DeletedUser {
  id: number;
  anonymized_email: string;
  original_email: string;
  deleted_at: string;
  deletion_reason: string;
  restored_at: string | null;
  new_user_id: number | null;
  hard_deleted_at: string | null;
  days_since_deletion: number;
}

export default function DeletedUsersPage() {
  const [restoreDialogOpen, setRestoreDialogOpen] = React.useState(false);
  const [selectedUser, setSelectedUser] = React.useState<DeletedUser | null>(null);
  const queryClient = useQueryClient();
  
  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'deleted-users'],
    queryFn: async () => {
      const response = await api.get('/admin/deleted-users');
      return response.data.deletedUsers as DeletedUser[];
    },
  });
  
  const restoreMutation = useMutation({
    mutationFn: async (userId: number) => {
      const response = await api.post(`/admin/users/${userId}/restore`);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'deleted-users'] });
      setRestoreDialogOpen(false);
      setSelectedUser(null);
    },
  });
  
  const handleRestoreClick = (user: DeletedUser) => {
    setSelectedUser(user);
    setRestoreDialogOpen(true);
  };
  
  const handleConfirmRestore = () => {
    if (selectedUser) {
      restoreMutation.mutate(selectedUser.id);
    }
  };
  
  if (isLoading) {
    return (
      <AdminLayout>
        <Box display="flex" justifyContent="center" alignItems="center" minHeight="400px">
          <CircularProgress />
        </Box>
      </AdminLayout>
    );
  }
  
  return (
    <AdminLayout>
      <Box>
        <Typography variant="h4" gutterBottom>
          Deleted Users
        </Typography>
      
      <Alert severity="info" sx={{ mb: 3 }}>
        Users deleted more than 180 days ago will be permanently purged from the system.
      </Alert>
      
      {restoreMutation.isError && (
        <Alert severity="error" sx={{ mb: 3 }}>
          Failed to restore user: {(restoreMutation.error as any)?.response?.data?.message || 'Unknown error'}
        </Alert>
      )}
      
      {restoreMutation.isSuccess && (
        <Alert severity="success" sx={{ mb: 3 }}>
          User restored successfully! They will receive an email with instructions.
        </Alert>
      )}
      
      <Card>
        <CardContent>
          <TableContainer>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>User ID</TableCell>
                  <TableCell>Original Email</TableCell>
                  <TableCell>Anonymized Email</TableCell>
                  <TableCell>Deleted</TableCell>
                  <TableCell>Days Since Deletion</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {data && data.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={7} align="center">
                      <Typography color="text.secondary">No deleted users found</Typography>
                    </TableCell>
                  </TableRow>
                )}
                {data?.map((user) => (
                  <TableRow 
                    key={user.id}
                    sx={{
                      backgroundColor: user.original_email.includes('Unknown') ? 'warning.light' : 'inherit',
                      '&:hover': {
                        backgroundColor: user.original_email.includes('Unknown') ? 'warning.main' : 'action.hover',
                      }
                    }}
                  >
                    <TableCell>
                      <Typography variant="body2" fontWeight="bold">
                        {user.id}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      {user.original_email.includes('Unknown') ? (
                        <Typography color="warning.main" fontWeight="bold">
                          {user.original_email}
                        </Typography>
                      ) : (
                        user.original_email
                      )}
                    </TableCell>
                    <TableCell>
                      <Typography variant="body2" color="text.secondary">
                        {user.anonymized_email}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      {(() => {
                        const parsed = parseDisplayDate(user.deleted_at);
                        return parsed
                          ? formatDistanceToNow(parsed, { addSuffix: true })
                          : '—';
                      })()}
                    </TableCell>
                    <TableCell>{user.days_since_deletion} days</TableCell>
                    <TableCell>
                      {user.restored_at ? (
                        <Chip label="Restored" color="success" size="small" />
                      ) : user.hard_deleted_at ? (
                        <Chip label="Permanently Deleted" color="error" size="small" />
                      ) : user.days_since_deletion >= 180 ? (
                        <Chip label="Pending Purge" color="warning" size="small" />
                      ) : (
                        <Chip label="Available for Restoration" color="primary" size="small" />
                      )}
                    </TableCell>
                    <TableCell>
                      {!user.restored_at && !user.hard_deleted_at && (
                        <Button
                          variant="outlined"
                          size="small"
                          onClick={() => handleRestoreClick(user)}
                        >
                          Restore
                        </Button>
                      )}
                      {user.restored_at && user.new_user_id && (
                        <Typography variant="caption" color="text.secondary">
                          New ID: {user.new_user_id}
                        </Typography>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </CardContent>
      </Card>
      
      <Dialog open={restoreDialogOpen} onClose={() => setRestoreDialogOpen(false)}>
        <DialogTitle>Restore User Account</DialogTitle>
        <DialogContent>
          <Typography>
            Are you sure you want to restore the account for:
          </Typography>
          <Typography variant="h6" sx={{ mt: 2 }}>
            {selectedUser?.original_email}
          </Typography>
          <Alert severity="warning" sx={{ mt: 2 }}>
            This will create a NEW user account. The user will receive an email with a link to set their password.
            Previous data from the deleted account will NOT be accessible.
          </Alert>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRestoreDialogOpen(false)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={handleConfirmRestore}
            disabled={restoreMutation.isPending}
          >
            {restoreMutation.isPending ? 'Restoring...' : 'Confirm Restore'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
    </AdminLayout>
  );
}
