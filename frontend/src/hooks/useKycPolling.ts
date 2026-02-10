import { useState, useEffect, useRef } from 'react';
import { KycApi } from '../lib/api';
import type { KycStatusResponse } from '../lib/api';
import { useNotificationHelpers } from '../contexts/NotificationContext';
import logger from '../lib/logger';
import { useFeatureFlag } from './useFeatureFlags';

const POLL_INTERVAL = 3000; // 3 seconds
const MAX_POLL_DURATION = 300000; // 5 minutes

export function useKycPolling() {
  const kycAutomatedEnabled = useFeatureFlag('kyc_automated_enabled', true);
  
  const [isPolling, setIsPolling] = useState(false);
  const [sessionId, setSessionId] = useState<number | null>(null);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const startTimeRef = useRef<number>(0);
  const { showSuccess, showError, showInfo } = useNotificationHelpers();
  
  const stopPolling = () => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    setIsPolling(false);
  };
  
  const startPolling = async (
    sid: number,
    onComplete: (result: KycStatusResponse) => void
  ) => {
    setSessionId(sid);
    setIsPolling(true);
    startTimeRef.current = Date.now();
    
    logger.kyc('Polling started', { sessionId: sid });
    
    const poll = async () => {
      try {
        const { data } = await KycApi.getStatus(sid);
        
        if (data.completed) {
          stopPolling();
          logger.kyc('Verification complete', { status: data.status, sessionId: sid });
          
          if (data.status === 'PASSED') {
            showSuccess('Verification Complete', 'Your identity has been verified successfully!');
            onComplete(data);
          } else if (data.status === 'FAILED') {
            showError('Verification Failed', 'Please check your email for details.');
            onComplete(data);
          } else if (data.status === 'PENDING_REVIEW') {
            const message = kycAutomatedEnabled 
              ? 'Your verification requires manual review. We\'ll notify you via email.'
              : 'Your verification has been submitted for manual review by our team. We\'ll notify you via email.';
            showInfo('Manual Review', message);
            onComplete(data);
          }
          return;
        }
        
        // Check timeout
        const elapsed = Date.now() - startTimeRef.current;
        if (elapsed > MAX_POLL_DURATION) {
          stopPolling();
          logger.warn('KYC_POLLING', 'Max poll duration exceeded', { sessionId: sid, elapsed });
          showInfo(
            'Processing in Background',
            'Verification is taking longer than expected. You can leave this page and we\'ll email you when complete.'
          );
        }
      } catch (err) {
        logger.error('KYC_POLLING', 'Poll failed', { error: err, sessionId: sid });
        // Don't stop polling on network errors - just log and continue
      }
    };
    
    // Initial poll
    await poll();
    
    // Continue polling every 3 seconds
    intervalRef.current = setInterval(poll, POLL_INTERVAL);
  };
  
  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (intervalRef.current) {
        logger.debug('KYC_POLLING', 'Cleanup: stopping polling on unmount');
        stopPolling();
      }
    };
  }, []);
  
  return { isPolling, sessionId, startPolling, stopPolling };
}

