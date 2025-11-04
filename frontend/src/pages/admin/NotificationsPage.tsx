import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AdminApi } from '../../lib/api';
import AdminLayout from '../../components/AdminLayout';
import { Box, Typography, Paper, Stack, TextField, Button, List, ListItem, ListItemText, Divider } from '@mui/material';
import { formatDateTimeDMY } from '../../lib/date';

export function NotificationsPage() {
  const [message, setMessage] = useState('');
  const listQuery = useQuery({ queryKey: ['userNotifications'], queryFn: () => AdminApi.listUserNotifications().then(r => r.data) });
  const send = useMutation({ mutationFn: async () => AdminApi.sendNotification({ message }) });
  return (
    <AdminLayout>
      <Box>
        <Typography variant="h5" sx={{ fontWeight: 600, mb: 2 }}>Notifications</Typography>
        <Paper sx={{ p: 2, mb: 3 }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            <TextField fullWidth label="Message" value={message} onChange={(e) => setMessage(e.target.value)} />
            <Button variant="contained" onClick={() => send.mutate()} disabled={!message || send.isPending}>Send</Button>
          </Stack>
        </Paper>
        <Paper>
          <Typography variant="subtitle1" sx={{ fontWeight: 600, p: 2 }}>My Notifications</Typography>
          <Divider />
          <List>
            {(listQuery.data?.items || []).map((n: any) => (
              <ListItem key={n.id}>
                <ListItemText primary={n.title || n.message} secondary={formatDateTimeDMY(n.created_at)} />
              </ListItem>
            ))}
          </List>
        </Paper>
      </Box>
    </AdminLayout>
  );
}

export default NotificationsPage;


