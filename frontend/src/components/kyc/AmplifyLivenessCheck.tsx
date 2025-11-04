import { useState, useEffect } from 'react';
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

  // Initialize liveness session
  const initializeSession = async () => {
    setState('starting_session');
    setError(null);
    setProgress(10);
    setStatusMessage('Initializing face verification...');

    try {
      logger.kyc('Starting Amplify liveness session');
      
      const session = await startLivenessSession();
      
      logger.kyc('Liveness session created', { 
        sessionId: session.sessionId,
        kycSessionId: session.kycSessionId,
        region: session.region 
      });

      // Configure Amplify with session credentials
      Amplify.configure({
        Auth: {
          Cognito: {
            userPoolId: 'dummy-pool', // Not used but required by Amplify
            userPoolClientId: 'dummy-client',
            identityPoolId: 'dummy-identity',
          },
        },
      });

      setSessionData(session);
      setState('ready');
      setProgress(30);
      setStatusMessage('Session ready. Starting face detection...');
      
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      const awsError = handleAwsError(error);
      
      logger.error('Liveness', 'Failed to initialize session', { error: awsError.message });
      
      setError(awsError.message);
      setState('error');
      onError(awsError);
    }
  };

  // Start session on component mount
  useEffect(() => {
    initializeSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Handle liveness detection completion
  const handleAnalysisComplete = async () => {
    if (!sessionData) {
      setError('Session data missing');
      setState('error');
      return;
    }

    setState('polling_results');
    setProgress(70);
    setStatusMessage('Analyzing results...');

    try {
      logger.kyc('Liveness analysis complete, polling for results', {
        kycSessionId: sessionData.kycSessionId
      });

      // Poll backend for results
      const result = await pollLivenessResult(sessionData.kycSessionId, {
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

