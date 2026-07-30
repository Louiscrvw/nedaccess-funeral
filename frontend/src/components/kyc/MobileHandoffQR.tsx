import { useEffect, useRef, useState, useCallback } from 'react';
import QRCode from 'react-qr-code';
import {
  Box, Button, CircularProgress, Divider, Stack,
  Typography, Alert, Chip, Snackbar, Fade, type Theme,
} from '@mui/material';
import {
  PhoneAndroid, ContentCopy, CheckCircle, Refresh,
  QrCode2, Lock, CameraAlt,
} from '@mui/icons-material';
import { MobileHandoffApi } from '../../lib/api';

interface MobileHandoffQRProps {
  kycSessionId: number | string;
  onComplete: () => void;
}

type HandoffState = 'creating' | 'waiting' | 'phone_connected' | 'completed' | 'expired' | 'error';

const POLL_INTERVAL_MS = 3000;

function PinDigit({ digit }: { digit: string }) {
  return (
    <Box
      sx={{
        width: 52,
        height: 64,
        border: '2px solid',
        borderColor: 'primary.main',
        borderRadius: '10px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        bgcolor: 'primary.main',
        boxShadow: (t: Theme) => t.palette.surfaces.cardShadowSoft,
      }}
    >
      <Typography variant="h4" fontWeight={800} sx={{ color: 'primary.contrastText', lineHeight: 1 }}>
        {digit}
      </Typography>
    </Box>
  );
}

const STEPS = [
  { icon: <QrCode2 />, label: 'Scan QR code', desc: 'Open your phone camera and scan' },
  { icon: <Lock />, label: 'Enter PIN', desc: 'Type the 4-digit PIN shown below' },
  { icon: <CameraAlt />, label: 'Capture photos', desc: 'Follow the steps on your phone' },
];

export function MobileHandoffQR({ kycSessionId, onComplete }: MobileHandoffQRProps) {
  const [state, setState] = useState<HandoffState>('creating');
  const [token, setToken] = useState<string | null>(null);
  const [pin, setPin] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<Date | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(900);
  const [snackOpen, setSnackOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = useCallback(() => {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
    if (countdownRef.current) { clearInterval(countdownRef.current); countdownRef.current = null; }
  }, []);

  const startPolling = useCallback((tok: string, expiry: Date) => {
    pollRef.current = setInterval(async () => {
      try {
        const { data } = await MobileHandoffApi.getStatus(tok);
        if (data.status === 'AUTHENTICATED') {
          setState('phone_connected');
        } else if (data.status === 'COMPLETED') {
          setState('completed');
          stopPolling();
          setTimeout(onComplete, 1500);
        } else if (data.status === 'EXPIRED') {
          setState('expired');
          stopPolling();
        }
      } catch {
        // ignore transient errors
      }
    }, POLL_INTERVAL_MS);

    countdownRef.current = setInterval(() => {
      const secs = Math.max(0, Math.floor((expiry.getTime() - Date.now()) / 1000));
      setSecondsLeft(secs);
      if (secs === 0) { setState('expired'); stopPolling(); }
    }, 1000);
  }, [onComplete, stopPolling]);

  const createHandoff = useCallback(async () => {
    setState('creating');
    setErrorMsg(null);
    try {
      const { data } = await MobileHandoffApi.create(kycSessionId);
      const expiry = new Date(data.expiresAt);
      setToken(data.token);
      setPin(data.pin);
      setUrl(data.url);
      setExpiresAt(expiry);
      setSecondsLeft(Math.floor((expiry.getTime() - Date.now()) / 1000));
      setState('waiting');
      startPolling(data.token, expiry);
    } catch (err: any) {
      if (err?.response?.data?.error === 'active_handoff_exists') {
        setErrorMsg('A phone session is already active. Wait for it to expire or complete it on your phone.');
      } else {
        setErrorMsg('Could not create a phone session. Please try again.');
      }
      setState('error');
    }
  }, [kycSessionId, startPolling]);

  useEffect(() => {
    createHandoff();
    return stopPolling;
  }, [createHandoff, stopPolling]);

  const copyLink = async () => {
    if (!url) return;
    await navigator.clipboard.writeText(url);
    setSnackOpen(true);
  };

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60).toString().padStart(2, '0');
    const s = (secs % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  const timerColor = secondsLeft < 120 ? 'warning' : 'default';

  // --- States ---

  if (state === 'creating') {
    return (
      <Stack alignItems="center" spacing={2} sx={{ py: 6 }}>
        <CircularProgress />
        <Typography variant="body2" color="text.secondary">Setting up phone session…</Typography>
      </Stack>
    );
  }

  if (state === 'error') {
    return (
      <Stack spacing={2}>
        <Alert severity="error">{errorMsg}</Alert>
        <Button variant="outlined" startIcon={<Refresh />} onClick={createHandoff}>Try Again</Button>
      </Stack>
    );
  }

  if (state === 'expired') {
    return (
      <Stack spacing={2}>
        <Alert severity="warning">This session has expired. Please generate a new code.</Alert>
        <Button variant="contained" startIcon={<Refresh />} onClick={createHandoff}>Generate New Code</Button>
      </Stack>
    );
  }

  if (state === 'completed') {
    return (
      <Fade in>
        <Stack alignItems="center" spacing={2} sx={{ py: 6 }}>
          <CheckCircle color="success" sx={{ fontSize: 56 }} />
          <Typography variant="h6" fontWeight={700} color="success.main">Photos complete!</Typography>
          <Typography variant="body2" color="text.secondary">Returning to your session…</Typography>
          <CircularProgress size={24} />
        </Stack>
      </Fade>
    );
  }

  return (
    <>
      <Stack spacing={3}>
        {/* How it works */}
        <Stack spacing={1.5}>
          <Typography variant="subtitle2" color="text.secondary" fontWeight={600} sx={{ textTransform: 'uppercase', letterSpacing: 0.8, fontSize: '0.7rem' }}>
            How it works
          </Typography>
          <Stack direction="row" spacing={0} sx={{ position: 'relative' }}>
            {STEPS.map((step, i) => (
              <Stack key={i} alignItems="center" spacing={0.75} sx={{ flex: 1 }}>
                <Box
                  sx={{
                    width: 40,
                    height: 40,
                    borderRadius: '50%',
                    bgcolor: 'primary.main',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'primary.contrastText',
                    position: 'relative',
                    zIndex: 1,
                    '& svg': { fontSize: 20 },
                  }}
                >
                  {step.icon}
                </Box>
                <Typography variant="caption" fontWeight={700} textAlign="center" sx={{ fontSize: '0.72rem' }}>
                  {step.label}
                </Typography>
                <Typography variant="caption" color="text.secondary" textAlign="center" sx={{ fontSize: '0.68rem', lineHeight: 1.3 }}>
                  {step.desc}
                </Typography>
                {i < STEPS.length - 1 && (
                  <Box sx={{
                    position: 'absolute',
                    top: 20,
                    left: `${(i + 1) * (100 / STEPS.length)}%`,
                    transform: 'translate(-50%, -50%)',
                    width: `${100 / STEPS.length - 14}%`,
                    height: 2,
                    bgcolor: 'divider',
                    zIndex: 0,
                  }} />
                )}
              </Stack>
            ))}
          </Stack>
        </Stack>

        <Divider />

        {/* Status alert when phone connects */}
        {state === 'phone_connected' && (
          <Fade in>
            <Alert severity="success" icon={<PhoneAndroid />}>
              <strong>Phone connected!</strong> Complete the photo steps on your phone — this screen will update automatically.
            </Alert>
          </Fade>
        )}

        {/* QR code */}
        <Stack alignItems="center" spacing={2}>
          <Box
            sx={{
              p: 2.5,
              border: '3px solid',
              borderColor: state === 'phone_connected' ? 'success.main' : 'primary.main',
              borderRadius: '14px',
              bgcolor: 'white',
              transition: 'border-color 0.3s ease',
              boxShadow: (t: Theme) => t.palette.surfaces.cardShadowMedium,
            }}
          >
            {url && <QRCode value={url} size={160} />}
          </Box>

          {/* Timer */}
          <Chip
            size="small"
            color={timerColor}
            variant="outlined"
            label={`Expires in ${formatTime(secondsLeft)}`}
            sx={{ fontWeight: 600 }}
          />
        </Stack>

        {/* PIN */}
        <Stack alignItems="center" spacing={1.5}>
          <Typography variant="caption" color="text.secondary" fontWeight={600} sx={{ textTransform: 'uppercase', letterSpacing: 0.8, fontSize: '0.7rem' }}>
            PIN — enter this on your phone
          </Typography>
          <Stack direction="row" spacing={1} justifyContent="center">
            {pin?.split('').map((digit, i) => <PinDigit key={i} digit={digit} />)}
          </Stack>
        </Stack>

        <Divider />

        {/* Copy link + regenerate */}
        <Stack direction="row" alignItems="center" justifyContent="space-between">
          <Button
            size="small"
            variant="text"
            color="inherit"
            startIcon={<Refresh />}
            onClick={createHandoff}
            sx={{ color: 'text.secondary', fontSize: '0.78rem' }}
          >
            New code
          </Button>
          <Button
            size="small"
            variant="outlined"
            startIcon={<ContentCopy />}
            onClick={copyLink}
          >
            Copy link
          </Button>
        </Stack>
      </Stack>

      <Snackbar
        open={snackOpen}
        autoHideDuration={2000}
        onClose={() => setSnackOpen(false)}
        message="Link copied to clipboard"
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      />
    </>
  );
}
