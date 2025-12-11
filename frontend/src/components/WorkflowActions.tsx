/**
 * WorkflowActions Component
 * Displays available workflow actions as buttons with confirmation dialogs
 */

import { useState } from 'react';
import { 
  Box, 
  Button, 
  Dialog, 
  DialogTitle, 
  DialogContent, 
  DialogActions,
  Typography,
  Alert
} from '@mui/material';
import { useWorkflow } from '../hooks/useWorkflow';
import { getWorkflowErrorMessage, getWorkflowErrorType } from '../lib/workflowErrors';
import { useNotificationHelpers } from '../contexts/NotificationContext';

interface WorkflowActionsProps {
  applicationId: number | string;
  onSuccess?: (from: string, to: string) => void;
  onError?: (error: string) => void;
}

export function WorkflowActions({
  applicationId,
  onSuccess,
  onError
}: WorkflowActionsProps) {
  const { state, actions, transition } = useWorkflow({ applicationId });
  const { showError, showSuccess } = useNotificationHelpers();
  const [loading, setLoading] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{ action: string; to: string } | null>(null);

  const handleTransitionClick = (action: string, to: string) => {
    setConfirmAction({ action, to });
  };

  const handleConfirm = async () => {
    if (!confirmAction) return;

    setLoading(true);
    try {
      await transition({ action: confirmAction.action });
      
      showSuccess('Status Updated', `Application successfully moved to ${confirmAction.to} state.`);
      
      if (onSuccess) {
        onSuccess(state?.key || '', confirmAction.to);
      }
      
      setConfirmAction(null);
    } catch (error) {
      const errorType = getWorkflowErrorType(error);
      const errorMessage = getWorkflowErrorMessage(errorType);
      
      showError('Transition Failed', errorMessage);
      
      if (onError) {
        onError(errorType);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleCancel = () => {
    setConfirmAction(null);
  };

  if (state?.isTerminal) {
    return (
      <Alert severity="info" sx={{ my: 2 }}>
        This application is complete. No further actions available.
      </Alert>
    );
  }

  if (actions.length === 0) {
    return null;
  }

  return (
    <>
      <Box
        sx={{
          display: 'flex',
          gap: 2,
          flexWrap: 'wrap',
          my: 2
        }}
      >
        {actions.map((actionItem) => (
          <Button
            key={actionItem.action || actionItem.to}
            variant="contained"
            onClick={() => handleTransitionClick(actionItem.action || actionItem.to, actionItem.to)}
            disabled={loading}
            sx={{
              textTransform: 'capitalize',
              minWidth: 120
            }}
          >
            {actionItem.label || (actionItem.action || actionItem.to).replace(/_/g, ' ')}
          </Button>
        ))}
      </Box>

      {/* Confirmation Dialog */}
      <Dialog
        open={Boolean(confirmAction)}
        onClose={handleCancel}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>Confirm Action</DialogTitle>
        <DialogContent>
          <Typography variant="body1" gutterBottom>
            Are you sure you want to <strong>{confirmAction?.action?.replace(/_/g, ' ')}</strong> this application?
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
            This will move the application from <strong>{state?.label || state?.key}</strong> to <strong>{confirmAction?.to}</strong> state.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={handleCancel} disabled={loading}>
            Cancel
          </Button>
          <Button 
            onClick={handleConfirm} 
            variant="contained" 
            disabled={loading}
            autoFocus
          >
            {loading ? 'Processing...' : 'Confirm'}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

