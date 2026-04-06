import { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AppBar, Box, Button, Card, CardContent, CircularProgress, Container,
  Stack, Step, StepLabel, Stepper, Typography, Alert, Fade, Toolbar, Chip,
} from '@mui/material';
import {
  CameraAlt, CheckCircle, CreditCard, Error as ErrorIcon, Face,
  Lock, PersonSearch, Replay, DoneAll,
} from '@mui/icons-material';
import { CameraCapture } from '../components/CameraCapture';
import { AmplifyLivenessCheck } from '../components/kyc/AmplifyLivenessCheck';
import { MobileHandoffApi, UploadsApi, KycApi } from '../lib/api';
import type { LivenessResultResponse } from '../lib/livenessApi';

type MobileStep =
  | 'pin_entry'
  | 'id_front'
  | 'id_back'
  | 'selfie'
  | 'selfie_with_id'
  | 'liveness'
  | 'completing'
  | 'done'
  | 'error';

interface CapturedPhoto {
  file: File;
  preview: string;
}

const DOC_KEY_MAP: Record<string, string> = {
  id_front: 'kyc_id_front',
  id_back: 'kyc_id_back',
  selfie: 'kyc_selfie',
  selfie_with_id: 'kyc_id_hold',
};

const ROLE_MAP: Record<string, 'id_front' | 'id_back' | 'selfie' | 'id_hold'> = {
  id_front: 'id_front',
  id_back: 'id_back',
  selfie: 'selfie',
  selfie_with_id: 'id_hold',
};

const CAMERA_FACING: Record<string, 'user' | 'environment'> = {
  id_front: 'environment',
  id_back: 'environment',
  selfie: 'user',
  selfie_with_id: 'user',
};

const PHOTO_STEPS: MobileStep[] = ['id_front', 'id_back', 'selfie', 'selfie_with_id'];
const ALL_CAPTURE_STEPS: MobileStep[] = [...PHOTO_STEPS, 'liveness'];

const STEP_LABELS: Record<string, string> = {
  id_front: 'ID Front',
  id_back: 'ID Back',
  selfie: 'Selfie',
  selfie_with_id: 'Holding ID',
  liveness: 'Face Check',
};

interface StepConfig {
  icon: React.ReactNode;
  title: string;
  description: string;
  tips: string[];
}

const STEP_CONFIG: Record<string, StepConfig> = {
  id_front: {
    icon: <CreditCard sx={{ fontSize: 56 }} />,
    title: 'Front of your ID',
    description: 'Place your National ID card on a flat surface and take a clear photo of the front.',
    tips: [
      'Lay your ID on a flat, dark surface',
      'Make sure all 4 corners are visible',
      'Avoid reflections — turn off flash if needed',
    ],
  },
  id_back: {
    icon: <CreditCard sx={{ fontSize: 56, transform: 'scaleX(-1)' }} />,
    title: 'Back of your ID',
    description: 'Flip your ID card over and capture the back side clearly.',
    tips: [
      'Keep the same flat surface',
      'Include the barcode / magnetic strip area',
      'Ensure all text is sharp and readable',
    ],
  },
  selfie: {
    icon: <Face sx={{ fontSize: 56 }} />,
    title: 'Take a selfie',
    description: 'Switch to the front camera and take a clear photo of your face.',
    tips: [
      'Look directly at the camera',
      'Good, even lighting — avoid backlighting',
      'Remove sunglasses or hats',
    ],
  },
  selfie_with_id: {
    icon: <PersonSearch sx={{ fontSize: 56 }} />,
    title: 'Selfie holding your ID',
    description: 'Hold your ID card next to your face so both are clearly visible.',
    tips: [
      'Hold the ID card beside your cheek',
      'Both your face and ID must be in focus',
      'Don\'t cover the text on the ID',
    ],
  },
};

// OTP-style PIN digit input
function PinBox({
  value,
  active,
  onClick,
}: {
  value: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <Box
      onClick={onClick}
      sx={{
        width: 60,
        height: 72,
        border: '2px solid',
        borderColor: active ? 'primary.main' : value ? 'text.primary' : 'divider',
        borderRadius: 2,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'text',
        transition: 'border-color 0.2s',
        boxShadow: active ? '0 0 0 3px rgba(25,118,210,0.15)' : 'none',
      }}
    >
      <Typography variant="h4" fontWeight={800} color={value ? 'text.primary' : 'text.disabled'}>
        {value || '·'}
      </Typography>
    </Box>
  );
}

export default function MobileKycPage() {
  const [searchParams] = useSearchParams();
  const tokenFromUrl = searchParams.get('token') ?? '';

  const [step, setStep] = useState<MobileStep>('pin_entry');
  const [pin, setPin] = useState<string[]>(['', '', '', '']);
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinLoading, setPinLoading] = useState(false);
  const [attemptsLeft, setAttemptsLeft] = useState<number>(3);

  const [kycSessionId, setKycSessionId] = useState<number | null>(null);
  const handoffToken = tokenFromUrl;

  const [cameraOpen, setCameraOpen] = useState(false);
  const [currentPhotoStep, setCurrentPhotoStep] = useState<string>('id_front');

  const [photos, setPhotos] = useState<Partial<Record<string, CapturedPhoto>>>({});
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [errorMsg, setErrorMsg] = useState<string>('');

  const blobUrls = useRef<string[]>([]);
  const pinInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => { blobUrls.current.forEach(URL.revokeObjectURL); };
  }, []);

  // Auto-submit PIN when all 4 digits are entered
  useEffect(() => {
    if (pin.every(d => d !== '') && pin.length === 4 && !pinLoading) {
      handlePinSubmit();
    }
  }, [pin]);

  if (!tokenFromUrl) {
    return (
      <Container maxWidth="sm" sx={{ py: 6 }}>
        <Alert severity="error">Invalid link — please scan the QR code again.</Alert>
      </Container>
    );
  }

  // --- PIN logic ---

  const pinString = pin.join('');

  const handlePinKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Backspace') {
      setPin(prev => {
        const next = [...prev];
        const lastFilled = [...next].reverse().findIndex(v => v !== '');
        if (lastFilled >= 0) next[3 - lastFilled] = '';
        return next;
      });
      setPinError(null);
      return;
    }
    if (/^\d$/.test(e.key)) {
      setPin(prev => {
        const next = [...prev];
        const firstEmpty = next.findIndex(v => v === '');
        if (firstEmpty >= 0) next[firstEmpty] = e.key;
        return next;
      });
      setPinError(null);
    }
  };

  const handlePinSubmit = async () => {
    if (pinString.length !== 4) {
      setPinError('Please enter the 4-digit PIN shown on your computer screen.');
      return;
    }
    setPinLoading(true);
    setPinError(null);
    try {
      const { data } = await MobileHandoffApi.authenticate(handoffToken, pinString);
      setKycSessionId(data.kycSessionId);
      setStep('id_front');
    } catch (err: any) {
      const errData = err?.response?.data;
      setPin(['', '', '', '']);
      if (errData?.error === 'invalid_pin') {
        const left = errData?.attemptsRemaining ?? (attemptsLeft - 1);
        setAttemptsLeft(left);
        setPinError(`Incorrect PIN. ${left} attempt${left === 1 ? '' : 's'} remaining.`);
      } else if (errData?.error === 'too_many_attempts') {
        setStep('error');
        setErrorMsg('Too many incorrect PIN attempts. This link is locked — please request a new QR code from your computer.');
      } else if (errData?.error === 'token_expired') {
        setStep('error');
        setErrorMsg('This link has expired. Please request a new QR code from your computer.');
      } else if (errData?.error === 'token_already_used') {
        setStep('error');
        setErrorMsg('This link has already been used. Please request a new QR code from your computer.');
      } else {
        setPinError('Something went wrong. Please try again.');
      }
    } finally {
      setPinLoading(false);
    }
  };

  // --- Photo logic ---

  const handleCapture = useCallback((file: File) => {
    const preview = URL.createObjectURL(file);
    blobUrls.current.push(preview);
    setPhotos(prev => ({ ...prev, [currentPhotoStep]: { file, preview } }));
    setCameraOpen(false);
  }, [currentPhotoStep]);

  const uploadAndAttach = useCallback(async (photoStep: string): Promise<void> => {
    const photo = photos[photoStep];
    if (!photo || !kycSessionId) return;
    const docKey = DOC_KEY_MAP[photoStep];
    const role = ROLE_MAP[photoStep];
    const upload = await UploadsApi.uploadLocal(photo.file);
    const { data } = await KycApi.uploadDocument({
      docKey,
      tempId: upload.tempId,
      mimeType: upload.mimeType,
      sizeBytes: upload.sizeBytes,
    });
    await KycApi.attach(kycSessionId, role, data.kycDocumentId);
  }, [photos, kycSessionId]);

  const handleContinue = async (currentStepKey: string, nextStep: MobileStep) => {
    if (!photos[currentStepKey]) return;
    setUploadBusy(true);
    setUploadError(null);
    try {
      await uploadAndAttach(currentStepKey);
      setStep(nextStep);
    } catch {
      setUploadError('Upload failed. Please retake the photo and try again.');
    } finally {
      setUploadBusy(false);
    }
  };

  const handleLivenessComplete = useCallback(async (_result: LivenessResultResponse) => {
    setStep('completing');
    try {
      await MobileHandoffApi.complete(handoffToken);
      setStep('done');
    } catch {
      setStep('error');
      setErrorMsg('Could not confirm completion. Please return to your computer and try again.');
    }
  }, [handoffToken]);

  // --- Progress ---

  const captureStepIndex = ALL_CAPTURE_STEPS.indexOf(step as MobileStep);
  const activeStepperIndex = captureStepIndex >= 0 ? captureStepIndex : -1;

  // --- Page header ---

  const stepLabel = step !== 'pin_entry' && step !== 'completing' && step !== 'done' && step !== 'error'
    ? STEP_LABELS[step] ?? ''
    : '';

  // ===== RENDER =====

  // Error
  if (step === 'error') {
    return (
      <Box sx={{ minHeight: '100vh', bgcolor: 'background.default' }}>
        <AppBar position="static" elevation={0} color="primary">
          <Toolbar><Typography variant="h6" fontWeight={700}>NedAccess KYC</Typography></Toolbar>
        </AppBar>
        <Container maxWidth="sm" sx={{ py: 5 }}>
          <Fade in>
            <Stack alignItems="center" spacing={3}>
              <ErrorIcon color="error" sx={{ fontSize: 64 }} />
              <Typography variant="h6" fontWeight={700} color="error.main" textAlign="center">Session Error</Typography>
              <Alert severity="error" sx={{ width: '100%' }}>{errorMsg}</Alert>
            </Stack>
          </Fade>
        </Container>
      </Box>
    );
  }

  // Done
  if (step === 'done') {
    return (
      <Box sx={{ minHeight: '100vh', bgcolor: 'background.default' }}>
        <AppBar position="static" elevation={0} color="primary">
          <Toolbar><Typography variant="h6" fontWeight={700}>NedAccess KYC</Typography></Toolbar>
        </AppBar>
        <Container maxWidth="sm" sx={{ py: 6 }}>
          <Fade in>
            <Stack alignItems="center" spacing={3} sx={{ textAlign: 'center' }}>
              <Box sx={{ width: 96, height: 96, borderRadius: '50%', bgcolor: 'success.light', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <DoneAll color="success" sx={{ fontSize: 52 }} />
              </Box>
              <Typography variant="h5" fontWeight={800} color="success.main">All done!</Typography>
              <Typography variant="body1" color="text.secondary">
                Return to your computer to continue your application. This page can be closed.
              </Typography>
              <Chip icon={<CheckCircle />} label="Phone step complete" color="success" />
            </Stack>
          </Fade>
        </Container>
      </Box>
    );
  }

  // Completing
  if (step === 'completing') {
    return (
      <Box sx={{ minHeight: '100vh', bgcolor: 'background.default' }}>
        <AppBar position="static" elevation={0} color="primary">
          <Toolbar><Typography variant="h6" fontWeight={700}>NedAccess KYC</Typography></Toolbar>
        </AppBar>
        <Container maxWidth="sm" sx={{ py: 6 }}>
          <Stack alignItems="center" spacing={2}>
            <CircularProgress />
            <Typography variant="body1" color="text.secondary">Finalising…</Typography>
          </Stack>
        </Container>
      </Box>
    );
  }

  // PIN entry
  if (step === 'pin_entry') {
    return (
      <Box sx={{ minHeight: '100vh', bgcolor: 'background.default' }}>
        <AppBar position="static" elevation={0} color="primary">
          <Toolbar><Typography variant="h6" fontWeight={700}>NedAccess KYC</Typography></Toolbar>
        </AppBar>
        <Container maxWidth="sm" sx={{ py: 3 }}>
          <Fade in>
            <Stack spacing={3}>
              {/* Icon header */}
              <Stack alignItems="center" spacing={1}>
                <Box sx={{ width: 64, height: 64, borderRadius: '50%', bgcolor: 'primary.main', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Lock sx={{ fontSize: 32, color: 'primary.contrastText' }} />
                </Box>
                <Typography variant="h5" fontWeight={800} textAlign="center">Enter your PIN</Typography>
                <Typography variant="body2" color="text.secondary" textAlign="center" sx={{ maxWidth: 280 }}>
                  Look at your computer screen and type the 4-digit PIN shown there.
                </Typography>
              </Stack>

              {/* PIN boxes — keyboard-driven */}
              <Stack spacing={2} alignItems="center">
                <Box
                  component="div"
                  tabIndex={0}
                  onKeyDown={handlePinKey}
                  ref={pinInputRef}
                  sx={{ outline: 'none' }}
                  autoFocus
                >
                  <Stack direction="row" spacing={1.5} justifyContent="center">
                    {pin.map((digit, i) => (
                      <PinBox
                        key={i}
                        value={digit}
                        active={pin.filter(v => v !== '').length === i}
                        onClick={() => pinInputRef.current?.focus()}
                      />
                    ))}
                  </Stack>
                </Box>

                {/* Numeric pad for mobile */}
                <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1, maxWidth: 240, width: '100%' }}>
                  {['1','2','3','4','5','6','7','8','9','','0','⌫'].map((key, i) => (
                    <Button
                      key={i}
                      variant={key === '⌫' ? 'outlined' : 'outlined'}
                      color={key === '⌫' ? 'inherit' : 'primary'}
                      disabled={!key}
                      sx={{
                        height: 56,
                        fontSize: '1.3rem',
                        fontWeight: 700,
                        borderRadius: 2,
                        visibility: key === '' ? 'hidden' : 'visible',
                      }}
                      onClick={() => {
                        if (key === '⌫') {
                          setPin(prev => {
                            const next = [...prev];
                            const lastFilled = [...next].reverse().findIndex(v => v !== '');
                            if (lastFilled >= 0) next[3 - lastFilled] = '';
                            return next;
                          });
                          setPinError(null);
                        } else if (/^\d$/.test(key)) {
                          setPin(prev => {
                            const next = [...prev];
                            const firstEmpty = next.findIndex(v => v === '');
                            if (firstEmpty >= 0) next[firstEmpty] = key;
                            return next;
                          });
                          setPinError(null);
                        }
                      }}
                    >
                      {key}
                    </Button>
                  ))}
                </Box>

                {pinError && <Alert severity="error" sx={{ width: '100%' }}>{pinError}</Alert>}
                {attemptsLeft < 3 && !pinError && (
                  <Typography variant="caption" color="warning.main">
                    {attemptsLeft} attempt{attemptsLeft === 1 ? '' : 's'} remaining
                  </Typography>
                )}
              </Stack>

              <Button
                variant="contained"
                size="large"
                fullWidth
                disabled={pinString.length !== 4 || pinLoading}
                onClick={handlePinSubmit}
                sx={{ py: 1.75, borderRadius: 2, fontWeight: 700, fontSize: '1rem' }}
              >
                {pinLoading ? <CircularProgress size={24} color="inherit" /> : 'Verify PIN'}
              </Button>
            </Stack>
          </Fade>
        </Container>
      </Box>
    );
  }

  // Photo / liveness steps
  const config = STEP_CONFIG[step];
  const photo = photos[step];
  const facing = CAMERA_FACING[step] ?? 'environment';
  const nextStepMap: Record<string, MobileStep> = {
    id_front: 'id_back',
    id_back: 'selfie',
    selfie: 'selfie_with_id',
    selfie_with_id: 'liveness',
  };
  const nextStep = nextStepMap[step];

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default' }}>
      {/* Header */}
      <AppBar position="static" elevation={0} color="primary">
        <Toolbar>
          <Stack sx={{ flex: 1 }}>
            <Typography variant="subtitle1" fontWeight={700} lineHeight={1.2}>NedAccess KYC</Typography>
            {stepLabel && (
              <Typography variant="caption" sx={{ opacity: 0.85, lineHeight: 1 }}>{stepLabel}</Typography>
            )}
          </Stack>
        </Toolbar>
      </AppBar>

      {/* Stepper */}
      <Box sx={{ bgcolor: 'background.paper', borderBottom: 1, borderColor: 'divider', px: 2, py: 1.5 }}>
        <Stepper activeStep={activeStepperIndex} alternativeLabel>
          {ALL_CAPTURE_STEPS.map((s) => (
            <Step key={s} completed={activeStepperIndex > ALL_CAPTURE_STEPS.indexOf(s)}>
              <StepLabel
                sx={{
                  '& .MuiStepLabel-label': { fontSize: '0.65rem', mt: 0.25 },
                }}
              >
                {STEP_LABELS[s]}
              </StepLabel>
            </Step>
          ))}
        </Stepper>
      </Box>

      <Container maxWidth="sm" sx={{ py: 3 }}>
        <Fade in key={step}>
          <Stack spacing={3}>
            {step === 'liveness' ? (
              <>
                <Typography variant="h6" fontWeight={700}>Face Verification</Typography>
                <Typography variant="body2" color="text.secondary">
                  We need to confirm you are physically present. This takes about 10 seconds.
                </Typography>
                <Alert severity="info">
                  Find good lighting, hold your phone steady, and follow the on-screen instructions.
                </Alert>
                <AmplifyLivenessCheck
                  onComplete={handleLivenessComplete}
                  onError={(err) => {
                    setStep('error');
                    setErrorMsg(`Face verification failed: ${err.message}. Please return to your computer and try again.`);
                  }}
                />
              </>
            ) : config ? (
              <>
                {/* Step illustration */}
                <Card variant="outlined" sx={{ borderRadius: 3, overflow: 'hidden' }}>
                  <Box
                    sx={{
                      bgcolor: 'primary.main',
                      py: 4,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 1,
                      color: 'primary.contrastText',
                    }}
                  >
                    {config.icon}
                    <Typography variant="h6" fontWeight={700} textAlign="center" sx={{ px: 2 }}>
                      {config.title}
                    </Typography>
                  </Box>
                  <CardContent sx={{ pt: 2 }}>
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                      {config.description}
                    </Typography>
                    <Alert severity="info" icon={false} sx={{ borderRadius: 2 }}>
                      <Stack spacing={0.5}>
                        {config.tips.map((tip, i) => (
                          <Typography key={i} variant="caption" sx={{ display: 'flex', gap: 0.75, alignItems: 'flex-start' }}>
                            <Box component="span" sx={{ color: 'primary.main', fontWeight: 700, flexShrink: 0 }}>✓</Box>
                            {tip}
                          </Typography>
                        ))}
                      </Stack>
                    </Alert>
                  </CardContent>
                </Card>

                {/* Photo preview or capture button */}
                {uploadError && <Alert severity="error">{uploadError}</Alert>}

                {photo ? (
                  <Stack spacing={1.5}>
                    <Box sx={{ position: 'relative', borderRadius: 3, overflow: 'hidden', border: '2px solid', borderColor: 'success.main' }}>
                      <img src={photo.preview} alt={config.title} style={{ width: '100%', display: 'block' }} />
                      <Box sx={{ position: 'absolute', top: 8, right: 8 }}>
                        <Chip icon={<CheckCircle />} label="Captured" color="success" size="small" />
                      </Box>
                    </Box>
                    <Button
                      variant="outlined"
                      color="inherit"
                      fullWidth
                      startIcon={<Replay />}
                      onClick={() => setPhotos(prev => { const n = { ...prev }; delete n[step]; return n; })}
                      sx={{ borderRadius: 2 }}
                    >
                      Retake Photo
                    </Button>
                  </Stack>
                ) : (
                  <Button
                    variant="contained"
                    size="large"
                    fullWidth
                    startIcon={<CameraAlt />}
                    onClick={() => { setCurrentPhotoStep(step); setCameraOpen(true); }}
                    sx={{ py: 2, borderRadius: 2, fontWeight: 700, fontSize: '1rem' }}
                  >
                    Open Camera
                  </Button>
                )}

                <Button
                  variant="contained"
                  color="primary"
                  fullWidth
                  disabled={!photo || uploadBusy}
                  onClick={() => nextStep && handleContinue(step, nextStep)}
                  sx={{ py: 1.75, borderRadius: 2, fontWeight: 700, fontSize: '1rem' }}
                >
                  {uploadBusy ? <CircularProgress size={24} color="inherit" /> : 'Continue'}
                </Button>
              </>
            ) : null}
          </Stack>
        </Fade>
      </Container>

      <CameraCapture
        open={cameraOpen && currentPhotoStep === step}
        onClose={() => setCameraOpen(false)}
        onCapture={handleCapture}
        title={config?.title ?? ''}
        facingMode={facing}
        disableFileUpload
      />
    </Box>
  );
}
