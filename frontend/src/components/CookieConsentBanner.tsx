import { useState, useEffect } from 'react';
import {
  Box,
  Paper,
  Typography,
  Button,
  Stack,
  Link,
  Checkbox,
  FormControlLabel,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Divider,
} from '@mui/material';
import { useCookieConsent } from '../hooks/useCookieConsent';

export function CookieConsentBanner() {
  const [showCustomize, setShowCustomize] = useState(false);
  const [mounted, setMounted] = useState(false);
  
  // Use the hook unconditionally (hooks rules) - wrap in try-catch for safety
  let preferences, hasConsented, acceptAll, rejectAll, updatePreferences;
  try {
    const hookResult = useCookieConsent();
    preferences = hookResult.preferences;
    hasConsented = hookResult.hasConsented;
    acceptAll = hookResult.acceptAll;
    rejectAll = hookResult.rejectAll;
    updatePreferences = hookResult.updatePreferences;
  } catch (error) {
    // If hook fails, don't render banner (fail silently to prevent app crash)
    console.error('[CookieConsentBanner] Error initializing:', error);
    return null;
  }

  const [customPreferences, setCustomPreferences] = useState(preferences);

  // Only render on client side
  useEffect(() => {
    setMounted(true);
  }, []);

  // Don't render until mounted (prevents SSR issues) or if consent already given
  if (!mounted || hasConsented) {
    return null;
  }

  const handleAcceptAll = () => {
    acceptAll();
  };

  const handleRejectAll = () => {
    rejectAll();
  };

  const handleCustomize = () => {
    setCustomPreferences(preferences);
    setShowCustomize(true);
  };

  const handleSaveCustom = () => {
    updatePreferences(customPreferences);
    setShowCustomize(false);
  };

  return (
    <>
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
              Cookie Consent
            </Typography>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              We use cookies to enhance your experience, analyze site usage, and assist in our marketing efforts. 
              By clicking "Accept All", you consent to our use of cookies. You can customize your preferences or 
              reject non-essential cookies by clicking "Customize" or "Reject All".
            </Typography>
            <Stack direction="row" spacing={2} flexWrap="wrap">
              <Button variant="contained" onClick={handleAcceptAll} size="medium">
                Accept All
              </Button>
              <Button variant="outlined" onClick={handleRejectAll} size="medium">
                Reject All
              </Button>
              <Button variant="text" onClick={handleCustomize} size="medium">
                Customize
              </Button>
              <Link
                href="/cookie-policy"
                sx={{ alignSelf: 'center', ml: 'auto', textDecoration: 'none', cursor: 'pointer' }}
              >
                Learn More
              </Link>
            </Stack>
          </Stack>
        </Box>
      </Paper>

      {/* Customize Dialog */}
      <Dialog
        open={showCustomize}
        onClose={() => setShowCustomize(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>Cookie Preferences</DialogTitle>
        <DialogContent>
          <Stack spacing={3} sx={{ mt: 1 }}>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              Choose which cookies you want to accept. Essential cookies are required for the site to function 
              and cannot be disabled.
            </Typography>

            <Divider />

            {/* Essential Cookies - Always On */}
            <Box>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Box>
                  <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                    Essential Cookies
                  </Typography>
                  <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    Required for authentication, security, and basic site functionality
                  </Typography>
                </Box>
                <Checkbox checked={true} disabled />
              </Stack>
              <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 0.5 }}>
                Includes: accessToken, refreshToken, XSRF-TOKEN
              </Typography>
            </Box>

            <Divider />

            {/* Functional Cookies */}
            <Box>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Box>
                  <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                    Functional Cookies
                  </Typography>
                  <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    Enhance functionality and personalization
                  </Typography>
                </Box>
                <Checkbox
                  checked={customPreferences.functional}
                  onChange={(e) =>
                    setCustomPreferences({ ...customPreferences, functional: e.target.checked })
                  }
                />
              </Stack>
              <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 0.5 }}>
                Currently not used
              </Typography>
            </Box>

            {/* Analytics Cookies */}
            <Box>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Box>
                  <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                    Analytics Cookies
                  </Typography>
                  <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    Help us understand how visitors interact with our website
                  </Typography>
                </Box>
                <Checkbox
                  checked={customPreferences.analytics}
                  onChange={(e) =>
                    setCustomPreferences({ ...customPreferences, analytics: e.target.checked })
                  }
                />
              </Stack>
              <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 0.5 }}>
                Currently not used
              </Typography>
            </Box>

            {/* Marketing Cookies */}
            <Box>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Box>
                  <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                    Marketing Cookies
                  </Typography>
                  <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    Used to deliver personalized advertisements
                  </Typography>
                </Box>
                <Checkbox
                  checked={customPreferences.marketing}
                  onChange={(e) =>
                    setCustomPreferences({ ...customPreferences, marketing: e.target.checked })
                  }
                />
              </Stack>
              <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 0.5 }}>
                Currently not used
              </Typography>
            </Box>

            <Divider />

            <Link
              href="/cookie-policy"
              sx={{ textDecoration: 'none', fontSize: '0.875rem', cursor: 'pointer' }}
            >
              Learn more about our cookie policy
            </Link>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setShowCustomize(false)}>Cancel</Button>
          <Button variant="contained" onClick={handleSaveCustom}>
            Save Preferences
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
