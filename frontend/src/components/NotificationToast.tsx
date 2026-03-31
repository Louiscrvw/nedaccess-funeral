import {
  Alert,
  AlertTitle,
  Button,
  Stack,
  IconButton,
  Box,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useNotification, type Notification } from '../contexts/NotificationContext';

export function NotificationToast() {
  const { notifications, hideNotification } = useNotification();

  return (
    <Box
      sx={{
        position: 'fixed',
        top: { xs: 8, sm: 16 },
        right: { xs: 8, sm: 16 },
        zIndex: 9999,
        display: 'flex',
        flexDirection: 'column',
        gap: 1,
        maxWidth: { xs: 'calc(100vw - 16px)', sm: 400 },
      }}
    >
      {notifications.map((notification) => (
        <NotificationItem
          key={notification.id}
          notification={notification}
          onClose={() => hideNotification(notification.id)}
        />
      ))}
    </Box>
  );
}

interface NotificationItemProps {
  notification: Notification;
  onClose: () => void;
}

function NotificationItem({ notification, onClose }: NotificationItemProps) {
  const { type, title, message, actions } = notification;

  return (
    <Alert
      severity={type}
      variant="filled"
      sx={{
        width: '100%',
        boxShadow: 3,
        animation: 'slideIn 0.3s ease-out',
        '@keyframes slideIn': {
          from: {
            transform: 'translateX(400px)',
            opacity: 0,
          },
          to: {
            transform: 'translateX(0)',
            opacity: 1,
          },
        },
      }}
      action={
        <IconButton
          size="small"
          aria-label="close"
          color="inherit"
          onClick={onClose}
        >
          <CloseIcon fontSize="small" />
        </IconButton>
      }
    >
      <AlertTitle sx={{ fontWeight: 600 }}>{title}</AlertTitle>
      <Box component="span" sx={{ whiteSpace: 'pre-line', display: 'block' }}>
        {message}
      </Box>
      
      {actions && actions.length > 0 && (
        <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
          {actions.map((action, index) => (
            <Button
              key={index}
              size="small"
              variant="outlined"
              sx={{
                color: 'inherit',
                borderColor: 'currentColor',
                '&:hover': {
                  borderColor: 'currentColor',
                  backgroundColor: 'rgba(255, 255, 255, 0.1)',
                },
              }}
              onClick={() => {
                action.onClick();
                onClose();
              }}
            >
              {action.label}
            </Button>
          ))}
        </Stack>
      )}
    </Alert>
  );
}

