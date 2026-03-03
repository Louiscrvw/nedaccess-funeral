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
} from '@mui/material';
import {
  Videocam,
  CheckCircle,
  Error as ErrorIcon,
  Security,
} from '@mui/icons-material';
import { FaceLivenessDetector } from '@aws-amplify/ui-react-liveness';
import { Amplify } from 'aws-amplify';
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

export function AmplifyLivenessCheck({ 
  onComplete, 
  onError, 
  onCancel 
}: AmplifyLivenessCheckProps) {
  const [state, setState] = useState<LivenessState>('init');
  const [sessionData, setSessionData] = useState<LivenessSessionResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [statusMessage, setStatusMessage] = useState('');
  
  // Mount guard to prevent React 18 StrictMode double-mounting
  const initialized = useRef(false);
  
  // Throttling to prevent rapid retries
  const lastAttemptRef = useRef<number>(0);

  // Component lifecycle logging
  useEffect(() => {
    const mountTime = Date.now();
    console.log('[LIVENESS COMPONENT] Mounted', { timestamp: new Date().toISOString() });
    
    return () => {
      const unmountTime = Date.now();
      const lifetime = unmountTime - mountTime;
      console.log('[LIVENESS COMPONENT] Unmounted', { 
        timestamp: new Date().toISOString(),
        lifetimeMs: lifetime
      });
    };
  }, []);

  // Initialize liveness session
  const initializeSession = async () => {
    const now = Date.now();
    const timeSinceLastAttempt = now - lastAttemptRef.current;
    
    // Throttle: minimum 5 seconds between attempts
    if (lastAttemptRef.current > 0 && timeSinceLastAttempt < 5000) {
      console.warn('[LIVENESS COMPONENT] Throttling initialization', {
        timeSinceLastMs: timeSinceLastAttempt,
        minimumWaitMs: 5000
      });
      return;
    }
    
    lastAttemptRef.current = now;
    
    const callTime = Date.now();
    console.log('[LIVENESS COMPONENT] initializeSession called', { 
      timestamp: new Date().toISOString(),
      stackTrace: new Error().stack?.split('\n')[2]?.trim(),
      timeSinceLastAttempt: timeSinceLastAttempt || 'first_attempt'
    });
    
    setState('starting_session');
    setError(null);
    setProgress(10);
    setStatusMessage('Initializing face verification...');

    try {
      logger.kyc('Starting Amplify liveness session');
      console.log('[LIVENESS COMPONENT] Calling startLivenessSession API');
      
      const session = await startLivenessSession();
      
      const responseTime = Date.now() - callTime;
      console.log('[LIVENESS COMPONENT] API responded', { 
        durationMs: responseTime,
        sessionId: session.sessionId 
      });
      
      logger.kyc('Liveness session created', { 
        sessionId: session.sessionId,
        kycSessionId: session.kycSessionId,
        region: session.region 
      });

      setSessionData(session);

      // Bypass mode: backend created a PASSED session with no real AWS credentials
      // Skip FaceLivenessDetector and poll for the pre-seeded result directly
      if (!session.credentials) {
        console.log('[LIVENESS COMPONENT] Bypass mode detected (credentials: null), auto-completing');
        setState('analyzing');
        setProgress(60);
        setStatusMessage('Completing verification...');
        await handleAnalysisComplete(session);
        return;
      }

      // Configure Amplify with session credentials for real AWS liveness
      Amplify.configure({
        Auth: {
          Cognito: {
            userPoolId: 'dummy-pool', // Not used but required by Amplify
            userPoolClientId: 'dummy-client',
            identityPoolId: 'dummy-identity',
          },
        },
      });

      setState('ready');
      setProgress(30);
      setStatusMessage('Session ready. Starting face detection...');
      console.log('[LIVENESS COMPONENT] Initialization successful');
      
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      const awsError = handleAwsError(error);
      
      console.error('[LIVENESS COMPONENT] Initialization failed', { 
        error: awsError.message,
        stack: awsError.stack?.split('\n').slice(0, 3)
      });
      
      logger.error('Liveness', 'Failed to initialize session', { error: awsError.message });
      
      setError(awsError.message);
      setState('error');
      onError(awsError);
    }
  };

  // Start session on component mount
  useEffect(() => {
    console.log('[LIVENESS COMPONENT] Mount useEffect triggered', {
      alreadyInitialized: initialized.current
    });
    
    // Prevent double initialization from React 18 StrictMode
    if (initialized.current) {
      console.log('[LIVENESS COMPONENT] Already initialized, skipping');
      return;
    }
    
    initialized.current = true;
    initializeSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Handle liveness detection completion
  // Accepts an optional session override for bypass mode (called before state is set)
  const handleAnalysisComplete = async (sessionOverride?: LivenessSessionResponse) => {
    const activeSession = sessionOverride ?? sessionData;
    if (!activeSession) {
      setError('Session data missing');
      setState('error');
      return;
    }

    setState('polling_results');
    setProgress(70);
    setStatusMessage('Analyzing results...');

    try {
      logger.kyc('Liveness analysis complete, polling for results', {
        kycSessionId: activeSession.kycSessionId
      });

      // Poll backend for results
      const result = await pollLivenessResult(activeSession.kycSessionId, {
        maxAttempts: 20,
        pollInterval: 2000,
        onProgress: (attempt) => {
          setProgress(70 + (attempt * 1.5)); // Gradually increase to 100
          setStatusMessage(`Verifying (attempt ${attempt}/20)...`);
        }
      });

      logger.kyc('Liveness result received', {
        status: result.status,
        confidence: result.confidence,
        comparisons: result.comparisons?.length || 0
      });

      if (result.status === 'PASSED') {
        setState('success');
        setProgress(100);
        setStatusMessage('Verification successful!');
        
        // Delay to show success message
        setTimeout(() => {
          onComplete(result);
        }, 1000);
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

  // Handle errors from FaceLivenessDetector
  const handleDetectorError = (err: any) => {
    const error = err instanceof Error ? err : new Error(String(err));
    const awsError = handleAwsError(error);
    
    logger.error('Liveness', 'Detector error', { error: awsError.message });
    
    setError(awsError.message);
    setState('error');
    onError(awsError);
  };

  // Render loading state
  if (state === 'init' || state === 'starting_session') {
    return (
      <Card>
        <CardContent>
          <Stack spacing={3} alignItems="center" sx={{ py: 4 }}>
            <CircularProgress size={60} />
            <Stack spacing={1} alignItems="center">
              <Typography variant="h6">Initializing Face Verification</Typography>
              <Typography variant="body2" color="text.secondary">
                {statusMessage}
              </Typography>
            </Stack>
            <LinearProgress variant="determinate" value={progress} sx={{ width: '100%' }} />
          </Stack>
        </CardContent>
      </Card>
    );
  }

  // Render error state
  if (state === 'error' && error) {
    return (
      <Card>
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
              <Typography variant="body2">
                <strong>Tips for successful verification:</strong>
              </Typography>
              <ul style={{ margin: '8px 0', paddingLeft: '20px' }}>
                <li>Ensure you're in a well-lit area</li>
                <li>Remove glasses or hats if possible</li>
                <li>Look directly at the camera</li>
                <li>Keep your face in the oval guide</li>
              </ul>
            </Alert>

            <Stack direction="row" spacing={2}>
              <Button
                variant="contained"
                onClick={initializeSession}
                startIcon={<Videocam />}
                fullWidth
              >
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

  // Render processing/success state
  if (state === 'polling_results' || state === 'success') {
    return (
      <Card>
        <CardContent>
          <Stack spacing={3} alignItems="center" sx={{ py: 4 }}>
            {state === 'success' ? (
              <CheckCircle color="success" sx={{ fontSize: 60 }} />
            ) : (
              <CircularProgress size={60} />
            )}
            <Stack spacing={1} alignItems="center">
              <Typography variant="h6">
                {state === 'success' ? 'Verification Successful!' : 'Processing Verification'}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {statusMessage}
              </Typography>
            </Stack>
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

  // Render AWS Amplify FaceLivenessDetector
  if (state === 'ready' && sessionData) {
    return (
      <Box>
        <Card sx={{ mb: 2 }}>
          <CardContent>
            <Stack direction="row" spacing={2} alignItems="center">
              <Security color="primary" />
              <Box>
                <Typography variant="subtitle1" fontWeight={600}>
                  Face Liveness Verification
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Follow the on-screen instructions to complete verification
                </Typography>
              </Box>
            </Stack>
          </CardContent>
        </Card>

        <Box sx={{ 
          '& .amplify-liveness': { 
            borderRadius: 2,
            overflow: 'hidden' 
          }
        }}>
          <FaceLivenessDetector
            sessionId={sessionData.sessionId}
            region={sessionData.region}
            onAnalysisComplete={handleAnalysisComplete}
            onError={handleDetectorError}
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

