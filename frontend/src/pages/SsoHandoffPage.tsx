import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';
import Typography from '@mui/material/Typography';
import { useAuthStore } from '../app/auth';

type Status = 'pending' | 'success' | 'error';

export function SsoHandoffPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { fetchMe } = useAuthStore();
  const [status, setStatus] = useState<Status>('pending');
  const exchanged = useRef(false); // guard against React 18 StrictMode double-mount

  useEffect(() => {
    if (exchanged.current) return;
    exchanged.current = true;

    const code = searchParams.get('code');
    const redirect = searchParams.get('redirect') || '/dashboard';

    if (!code) {
      navigate(`/login?error=sso_missing&redirect=${encodeURIComponent(redirect)}`, { replace: true });
      return;
    }

    const exchange = async () => {
      try {
        const res = await fetch('/api/auth/keycloak-callback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include', // required to receive and store httpOnly cookies
          body: JSON.stringify({ code }),
        });

        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data?.error || `sso_failed_${res.status}`);
        }

        // Refresh the in-memory auth state from the newly issued cookies
        await fetchMe();

        setStatus('success');
        setTimeout(() => navigate(redirect, { replace: true }), 300);
      } catch {
        setStatus('error');
        setTimeout(
          () => navigate(`/login?error=sso_expired&redirect=${encodeURIComponent(redirect)}`, { replace: true }),
          2000,
        );
      }
    };

    exchange();
  }, [searchParams, navigate, fetchMe]);

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '100vh',
        gap: 3,
        px: 2,
      }}
    >
      {status === 'pending' && (
        <>
          <CircularProgress size={48} />
          <Typography variant="h6" color="text.secondary">
            Signing you in…
          </Typography>
        </>
      )}

      {status === 'success' && (
        <Typography variant="h6" color="text.secondary">
          Signed in. Redirecting…
        </Typography>
      )}

      {status === 'error' && (
        <Typography variant="h6" color="error">
          Sign-in link has expired. Redirecting to login…
        </Typography>
      )}
    </Box>
  );
}
