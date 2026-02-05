import { Container, Typography } from '@mui/material';

export function ComingSoonPage() {
  return (
    <Container maxWidth="md" sx={{ py: 8, textAlign: 'center' }}>
      <Typography variant="h3" gutterBottom component="h1">
        Services Coming Soon
      </Typography>
      <Typography variant="body1" color="text.secondary" sx={{ mt: 2 }}>
        We&apos;re working hard to bring you our full range of banking services.
        Please check back soon!
      </Typography>
    </Container>
  );
}

export default ComingSoonPage;
