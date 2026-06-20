import { useState, useEffect } from 'react';
import {
  Box,
  Paper,
  Typography,
  Button,
  Stack,
  Link,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
} from '@mui/material';
import { useCookieConsent } from '../hooks/useCookieConsent';
import { useCookieConsentContext } from '../contexts/CookieConsentContext';

export function CookieConsentBanner() {
  const [mounted, setMounted] = useState(false);
  const { isPreferencesOpen, closePreferences } = useCookieConsentContext();

  let preferences, hasConsented, acceptAll;
  try {
    const hookResult = useCookieConsent();
    preferences = hookResult.preferences;
    hasConsented = hookResult.hasConsented;
    acceptAll = hookResult.acceptAll;
  } catch (error) {
    console.error('[CookieConsentBanner] Error initializing:', error);
    return null;
  }

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;

  const handleAccept = () => {
    acceptAll();
  };

  const handlePreferencesClose = () => {
    closePreferences();
  };

  return (
    <>
      {/* First-visit consent banner */}
      {!hasConsented && (
        <Paper
          elevation={8}
          sx={{
            position: 'fixed',
            bottom: 0,
            left: 0,
            right: 0,
            zIndex: 9999,
            p: 3,
            borderRadius: 0,
            backgroundColor: 'background.paper',
            borderTop: '2px solid',
            borderColor: 'primary.main',
          }}
        >
          <Box sx={{ maxWidth: '1200px', mx: 'auto' }}>
            <Stack spacing={2}>
              <Typography variant="h6" sx={{ fontWeight: 600 }}>
                Essential Cookies
              </Typography>
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                We use strictly necessary cookies to keep you securely logged in and protect your
                session. These cookies cannot be disabled — they are required for the site to
                function. We do not use analytics or marketing cookies.
              </Typography>
              <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap">
                <Button variant="contained" onClick={handleAccept} size="medium">
                  Accept & Continue
                </Button>
                <Link
                  href="/cookie-policy"
                  sx={{ alignSelf: 'center', textDecoration: 'none', cursor: 'pointer', fontSize: '0.875rem' }}
                >
                  Cookie Policy
                </Link>
              </Stack>
            </Stack>
          </Box>
        </Paper>
      )}

      {/* Standalone preferences info dialog — triggered from footer / profile settings */}
      <Dialog open={isPreferencesOpen} onClose={handlePreferencesClose} maxWidth="sm" fullWidth>
        <DialogTitle>Cookie Information</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              We only use strictly necessary cookies. These are required for authentication and
              security — they cannot be disabled while you use this site.
            </Typography>

            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell sx={{ fontWeight: 600 }}>Cookie</TableCell>
                  <TableCell sx={{ fontWeight: 600 }}>Purpose</TableCell>
                  <TableCell sx={{ fontWeight: 600 }}>Expires</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                <TableRow>
                  <TableCell>accessToken</TableCell>
                  <TableCell>Keeps you authenticated during your session</TableCell>
                  <TableCell>15 minutes</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell>refreshToken</TableCell>
                  <TableCell>Silently renews your session without re-login</TableCell>
                  <TableCell>7 days</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell>XSRF-TOKEN</TableCell>
                  <TableCell>Protects against cross-site request forgery (CSRF)</TableCell>
                  <TableCell>Session</TableCell>
                </TableRow>
              </TableBody>
            </Table>

            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              We do not use analytics, functional, or marketing cookies. For full details, see our{' '}
              <Link href="/cookie-policy" sx={{ fontSize: 'inherit' }}>
                Cookie Policy
              </Link>
              .
            </Typography>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button variant="contained" onClick={handlePreferencesClose}>
            Got it
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
