import { useState, useEffect, useRef } from 'react';
import {
  Box,
  Button,
  Stack,
  Typography,
  Alert,
  Card,
  CardContent,
  CircularProgress,
  LinearProgress,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
} from '@mui/material';
import {
  Videocam,
  CheckCircle,
  Error as ErrorIcon,
  LightMode,
  Face,
  RemoveCircleOutline,
  Straighten,
} from '@mui/icons-material';
import { FaceLivenessDetectorCore } from '@aws-amplify/ui-react-liveness';
import '@aws-amplify/ui-react/styles.css';
import {
  startLivenessSession,
  pollLivenessResult,
  type LivenessSessionResponse,
  type LivenessResultResponse,
} from '../../lib/livenessApi';
import { handleAwsError } from '../../lib/awsErrorHandler';
import logger from '../../lib/logger';

interface AmplifyLivenessCheckProps {
  onComplete: (result: LivenessResultResponse) => void;
  onError: (error: Error) => void;
  onCancel?: () => void;
}

type LivenessState =
  | 'init'
  | 'starting_session'
  | 'ready'
  | 'analyzing'
  | 'polling_results'
  | 'success'
  | 'error';

const PREP_TIPS = [
  { icon: <LightMode fontSize="small" />, text: 'Move to a well-lit area — avoid strong backlighting' },
  { icon: <Face fontSize="small" />, text: 'Look directly at the camera and centre your face' },
  { icon: <RemoveCircleOutline fontSize="small" />, text: 'Remove glasses, hat, or face coverings if possible' },
  { icon: <Straighten fontSize="small" />, text: 'Hold the device at arm\'s length and keep steady' },
];

const DETECTOR_TEXT = {
  hintCenterFaceText: 'Centre your face in the oval',
  hintTooFarText: 'Move closer to the camera',
  hintTooCloseText: 'Move further away',
  hintHoldFaceText: 'Hold still...',
  hintConnectingText: 'Connecting...',
  hintVerifyingText: 'Verifying...',
  hintCheckCompleteText: 'Check complete',
  hintFaceOffCenterText: 'Keep your face centred',
  hintMoveFaceFrontOfCameraText: 'Position your face in front of the camera',
  hintTooManyFacesText: 'Ensure only one face is visible',
  hintFaceDetectedText: 'Face detected',
  hintCanNotIdentifyText: 'Face not detected — ensure good lighting',
  photosensitivityWarningHeadingText: 'Flashing light warning',
  photosensitivityWarningBodyText:
    'This check uses brief flashing lights. Do not proceed if you are sensitive to flashing lights.',
  photosensitivityWarningInfoText: 'Some people may experience seizures from flashing lights.',
  photosensitivityWarningDismissText: 'I understand',
  retryCameraPermissionsText: 'Allow camera access to continue',
  cancelLivenessCheckText: 'Cancel',
  recordingIndicatorText: 'Recording',
  a11yVideoLabelText: 'Webcam video for liveness check',
};

export function AmplifyLivenessCheck({
  onComplete,
  onError,
  onCancel,
}: AmplifyLivenessCheckProps) {
  const [state, setState] = useState<LivenessState>('init');
  const [sessionData, setSessionData] = useState<LivenessSessionResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);

  const initialized = useRef(false);
  const lastAttemptRef = useRef<number>(0);

  const initializeSession = async () => {
    const now = Date.now();
    if (lastAttemptRef.current > 0 && now - lastAttemptRef.current < 5000) return;
    lastAttemptRef.current = now;

    setState('starting_session');
    setError(null);
    setProgress(10);

    try {
      logger.kyc('Starting liveness session');
      const session = await startLivenessSession();
      logger.kyc('Liveness session created', {
        sessionId: session.sessionId,
        kycSessionId: session.kycSessionId,
        region: session.region,
      });

      setSessionData(session);

      if (!session.credentials) {
        // Bypass mode
        setState('analyzing');
        setProgress(60);
        await handleAnalysisComplete(session);
        return;
      }

      setState('ready');
      setProgress(30);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      const awsError = handleAwsError(error);
      logger.error('Liveness', 'Failed to initialize session', { error: awsError.message });
      setError(awsError.message);
      setState('error');
      onError(awsError);
    }
  };

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    initializeSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAnalysisComplete = async (sessionOverride?: LivenessSessionResponse) => {
    const activeSession = sessionOverride ?? sessionData;
    if (!activeSession) {
      setError('Session data missing');
      setState('error');
      return;
    }

    setState('polling_results');
    setProgress(70);

    try {
      logger.kyc('Liveness analysis complete, polling for results', {
        kycSessionId: activeSession.kycSessionId,
      });

      const result = await pollLivenessResult(activeSession.kycSessionId, {
        maxAttempts: 20,
        pollInterval: 2000,
        onProgress: (attempt) => {
          setProgress(70 + attempt * 1.5);
        },
      });

      logger.kyc('Liveness result received', {
        status: result.status,
        confidence: result.confidence,
      });

      if (result.status === 'PASSED') {
        setState('success');
        setProgress(100);
        setTimeout(() => onComplete(result), 1000);
      } else {
        throw new Error('Face verification failed. Please try again with better lighting.');
      }
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      const awsError = handleAwsError(error);
      logger.error('Liveness', 'Failed to get results', { error: awsError.message });
      setError(awsError.message);
      setState('error');
      onError(awsError);
    }
  };

  const handleDetectorError = (err: any) => {
    const error = err instanceof Error ? err : new Error(String(err));
    const awsError = handleAwsError(error);
    logger.error('Liveness', 'Detector error', { error: awsError.message });
    setError(awsError.message);
    setState('error');
    onError(awsError);
  };

  // Loading / preparing session — show tips card while AWS initialises
  if (state === 'init' || state === 'starting_session') {
    return (
      <Card variant="outlined">
        <CardContent>
          <Stack spacing={3} sx={{ py: 2 }}>
            <Stack direction="row" spacing={2} alignItems="center">
              <CircularProgress size={32} />
              <Typography variant="subtitle1" fontWeight={600}>
                Preparing face verification...
              </Typography>
            </Stack>

            <Typography variant="body2" color="text.secondary">
              While we set up the check, please make sure:
            </Typography>

            <List dense disablePadding>
              {PREP_TIPS.map((tip, i) => (
                <ListItem key={i} disableGutters sx={{ py: 0.5 }}>
                  <ListItemIcon sx={{ minWidth: 36, color: 'primary.main' }}>
                    {tip.icon}
                  </ListItemIcon>
                  <ListItemText
                    primary={tip.text}
                    primaryTypographyProps={{ variant: 'body2' }}
                  />
                </ListItem>
              ))}
            </List>

            <LinearProgress variant="determinate" value={progress} />
          </Stack>
        </CardContent>
      </Card>
    );
  }

  // Polling results or success
  if (state === 'polling_results' || state === 'success') {
    return (
      <Card variant="outlined">
        <CardContent>
          <Stack spacing={3} alignItems="center" sx={{ py: 4 }}>
            {state === 'success' ? (
              <CheckCircle color="success" sx={{ fontSize: 60 }} />
            ) : (
              <CircularProgress size={60} />
            )}
            <Typography variant="h6">
              {state === 'success' ? 'Verification Successful!' : 'Verifying your identity...'}
            </Typography>
            <LinearProgress
              variant="determinate"
              value={progress}
              sx={{ width: '100%' }}
              color={state === 'success' ? 'success' : 'primary'}
            />
          </Stack>
        </CardContent>
      </Card>
    );
  }

  // Error state
  if (state === 'error' && error) {
    return (
      <Card variant="outlined">
        <CardContent>
          <Stack spacing={3}>
            <Stack direction="row" spacing={2} alignItems="center">
              <ErrorIcon color="error" sx={{ fontSize: 48 }} />
              <Box>
                <Typography variant="h6" color="error">
                  Verification Failed
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {error}
                </Typography>
              </Box>
            </Stack>

            <Alert severity="info">
              <Typography variant="body2" fontWeight={600} gutterBottom>
                Tips for a successful check:
              </Typography>
              <List dense disablePadding>
                {PREP_TIPS.map((tip, i) => (
                  <ListItem key={i} disableGutters sx={{ py: 0.25 }}>
                    <ListItemIcon sx={{ minWidth: 32, color: 'info.main' }}>
                      {tip.icon}
                    </ListItemIcon>
                    <ListItemText
                      primary={tip.text}
                      primaryTypographyProps={{ variant: 'body2' }}
                    />
                  </ListItem>
                ))}
              </List>
            </Alert>

            <Stack direction="row" spacing={2}>
              <Button variant="contained" onClick={initializeSession} startIcon={<Videocam />} fullWidth>
                Try Again
              </Button>
              {onCancel && (
                <Button variant="outlined" onClick={onCancel} fullWidth>
                  Cancel
                </Button>
              )}
            </Stack>
          </Stack>
        </CardContent>
      </Card>
    );
  }

  // Ready — render the AWS detector widget directly (no redundant header card)
  if (state === 'ready' && sessionData?.credentials) {
    const credentialProvider = async () => ({
      accessKeyId: sessionData.credentials.accessKeyId,
      secretAccessKey: sessionData.credentials.secretAccessKey,
      sessionToken: sessionData.credentials.sessionToken,
      expiration: new Date(sessionData.credentials.expiration),
    });

    return (
      <Box>
        <Box
          sx={{
            '& .amplify-liveness': {
              borderRadius: 2,
              overflow: 'hidden',
            },
          }}
        >
          <FaceLivenessDetectorCore
            sessionId={sessionData.sessionId}
            region={sessionData.region}
            onAnalysisComplete={handleAnalysisComplete}
            onError={handleDetectorError}
            config={{ credentialProvider }}
            displayText={DETECTOR_TEXT}
          />
        </Box>

        {onCancel && (
          <Box sx={{ mt: 2, textAlign: 'center' }}>
            <Button variant="text" onClick={onCancel}>
              Cancel Verification
            </Button>
          </Box>
        )}
      </Box>
    );
  }

  return null;
}
