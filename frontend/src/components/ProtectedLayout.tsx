import type { PropsWithChildren } from 'react';
import { AppHeader } from './AppHeader';
import { Container, Box } from '@mui/material';
import { AppFooter } from './AppFooter';
// import { AwsHealthBanner } from './AwsHealthBanner'; // DISABLED: Endpoint restricted to admin/ops only

type ProtectedLayoutProps = PropsWithChildren<{ hideFooter?: boolean }>;

export function ProtectedLayout({ children, hideFooter = false }: ProtectedLayoutProps) {
  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <AppHeader />
      {/* <AwsHealthBanner /> */}
      {/* AWS health banner removed - endpoint is now admin/ops only for internal monitoring */}
      <Container maxWidth="xl" sx={{ py: 3, flexGrow: 1, display: 'flex', flexDirection: 'column', position: 'relative', zIndex: 1 }}>
        {children}
      </Container>
      {!hideFooter && <AppFooter />}
    </Box>
  );
}

export default ProtectedLayout;


