import { useRouteError } from 'react-router-dom';
import { Box, Button, Container, Paper, Stack, Typography } from '@mui/material';

export default function RouteError() {
  const error: any = useRouteError();
  const message = error?.statusText || error?.message || 'An unexpected error occurred.';

  return (
    <Container maxWidth="md" sx={{ py: 6 }}>
      <Paper sx={{ p: 4 }}>
        <Stack spacing={2}>
          <Typography variant="h5" sx={{ fontWeight: 700 }}>Something went wrong</Typography>
          <Typography variant="body2" color="text.secondary">
            {message}
          </Typography>
          <Box>
            <Button variant="contained" onClick={() => window.location.reload()}>Reload Page</Button>
          </Box>
        </Stack>
      </Paper>
    </Container>
  );
}


