import { useState, useEffect, useCallback, useRef } from 'react';
import { AdminApi } from '../lib/api';
import type { OcrResult } from '../lib/api';
import { handleOcrError, isTransientError, getRetryDelay } from '../lib/ocrErrorHandler';
import logger from '../lib/logger';
import { useFeatureFlag } from './useFeatureFlags';

interface UseOcrStatusOptions {
  pollInterval?: number;
  maxAttempts?: number;
  max404Attempts?: number; // Stop after this many consecutive 404s (OCR not started)
  stopOnComplete?: boolean;
  onComplete?: (result: OcrResult) => void;
  onError?: (error: Error) => void;
  onNotConfigured?: () => void; // Called when OCR doesn't seem to be configured
  autoStart?: boolean;
  enableAutoRetry?: boolean; // Enable automatic retry for transient errors
  maxAutoRetries?: number; // Maximum number of automatic retries
  initialDelay?: number; // Delay before first poll (give backend time to create OCR record)
}

export function useOcrStatus(
  applicationId: number | string,
  documentId: number | string,
  options: UseOcrStatusOptions = {}
) {
  const { 
    pollInterval = 5000, 
    maxAttempts = 30,
    max404Attempts = 5, // Stop after 5 consecutive 404s - OCR probably not configured
    stopOnComplete = true,
    onComplete,
    onError,
    onNotConfigured,
    autoStart = false,
    enableAutoRetry = true,
    maxAutoRetries = 3,
    initialDelay = 2000, // Wait 2 seconds before first poll to give backend time
  } = options;
  
  const ocrEnabled = useFeatureFlag('ocr_enabled', true);
  
  const [status, setStatus] = useState<OcrResult | null>(null);
  const [polling, setPolling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const attemptCountRef = useRef(0);
  const consecutive404CountRef = useRef(0); // Track consecutive 404s
  const hasCompletedRef = useRef(false);
  const autoRetryCountRef = useRef(0);
  const initialDelayDoneRef = useRef(false);
  
  // Use refs for polling control to avoid closure stale state issues
  const isPollingActiveRef = useRef(false);
  const timeoutIdRef = useRef<NodeJS.Timeout | null>(null);

  // Cleanup function - clears any pending timeout
  const clearPendingTimeout = useCallback(() => {
    if (timeoutIdRef.current) {
      clearTimeout(timeoutIdRef.current);
      timeoutIdRef.current = null;
    }
  }, []);

  // The actual polling function using recursive setTimeout (not setInterval)
  // This ensures no overlapping requests - next poll only scheduled after current completes
  const executePoll = useCallback(async () => {
    // Check if OCR is enabled
    if (!ocrEnabled) {
      isPollingActiveRef.current = false;
      setError('OCR service is currently disabled');
      setPolling(false);
      logger.info('OCR', 'OCR service disabled - stopping polling');
      return;
    }
    
    // Check stop conditions first (using refs for sync access)
    if (!isPollingActiveRef.current || hasCompletedRef.current) {
      logger.debug('OCR', 'Poll aborted - polling inactive or completed', { 
        isActive: isPollingActiveRef.current,
        hasCompleted: hasCompletedRef.current 
      });
      return;
    }
    
    attemptCountRef.current += 1;
    const currentAttempt = attemptCountRef.current;
    setAttempt(currentAttempt);

    // Check if we've exceeded max attempts
    if (currentAttempt > maxAttempts) {
      isPollingActiveRef.current = false;
      const timeoutError = new Error(
        'OCR processing timeout. The analysis may still be running in the background.'
      );
      setError(timeoutError.message);
      setPolling(false);
      logger.warn('OCR', 'Timeout reached - stopping polling', { 
        attempts: currentAttempt,
        maxAttempts 
      });
      onError?.(timeoutError);
      return;
    }

    try {
      const response = await AdminApi.getDocumentOcr(applicationId, documentId);
      const ocrResult = response.data;
      
      // Double-check we're still polling after async operation
      if (!isPollingActiveRef.current) return;
      
      setStatus(ocrResult);
      
      // Reset 404 counter since we got a valid response
      consecutive404CountRef.current = 0;
      autoRetryCountRef.current = 0; // Also reset auto-retry counter on success

      // Handle completion
      if (ocrResult.status === 'COMPLETED') {
        if (stopOnComplete && !hasCompletedRef.current) {
          isPollingActiveRef.current = false;
          hasCompletedRef.current = true;
          setPolling(false);
          logger.kyc('OCR completed', { 
            documentId, 
            mode: ocrResult.mode,
            hasResults: !!ocrResult.queryResults 
          });
          onComplete?.(ocrResult);
        }
        return; // Don't schedule next poll
      }

      // Handle failure
      if (ocrResult.status === 'FAILED') {
        if (stopOnComplete && !hasCompletedRef.current) {
          isPollingActiveRef.current = false;
          hasCompletedRef.current = true;
          setPolling(false);
          const failError = new Error(ocrResult.errorMessage || 'OCR processing failed');
          setError(failError.message);
          logger.error('OCR', 'Processing failed', { 
            documentId, 
            error: ocrResult.errorMessage 
          });
          onError?.(failError);
        }
        return; // Don't schedule next poll
      }

      // Still processing - schedule next poll
      if (isPollingActiveRef.current) {
        timeoutIdRef.current = setTimeout(executePoll, pollInterval);
      }

    } catch (err: any) {
      // Double-check we're still polling after async operation
      if (!isPollingActiveRef.current) return;
      
      // 404 means OCR hasn't started yet
      if (err?.response?.status === 404) {
        consecutive404CountRef.current += 1;
        
        // If we've had too many consecutive 404s, stop polling
        if (consecutive404CountRef.current >= max404Attempts) {
          isPollingActiveRef.current = false;
          setPolling(false);
          logger.warn('OCR', 'Too many 404s - OCR likely not configured, stopping polling', { 
            consecutive404s: consecutive404CountRef.current,
            max404Attempts,
            documentId 
          });
          onNotConfigured?.();
          return;
        }
        
        // Only log every 2nd attempt to reduce noise
        if (consecutive404CountRef.current % 2 === 0) {
          logger.debug('OCR', 'OCR not started yet', { 
            attempt: currentAttempt,
            consecutive404s: consecutive404CountRef.current 
          });
        }
        
        // Schedule next poll for 404
        if (isPollingActiveRef.current) {
          timeoutIdRef.current = setTimeout(executePoll, pollInterval);
        }
        return;
      }
      
      // Handle error using centralized error handler
      const errorResult = handleOcrError(err);
      const errorObj = err instanceof Error ? err : new Error(String(err));
      
      // Check if this is a transient error that should be auto-retried
      if (enableAutoRetry && isTransientError(err) && autoRetryCountRef.current < maxAutoRetries) {
        autoRetryCountRef.current += 1;
        const delay = getRetryDelay(autoRetryCountRef.current);
        
        logger.warn('OCR', 'Transient error detected, scheduling retry with backoff', {
          retryCount: autoRetryCountRef.current,
          maxRetries: maxAutoRetries,
          delayMs: delay,
          error: errorResult.technicalDetails
        });
        
        // Schedule retry with exponential backoff delay
        if (isPollingActiveRef.current) {
          timeoutIdRef.current = setTimeout(executePoll, delay);
        }
        return;
      }
      
      // Non-transient error or max retries exceeded - stop polling
      isPollingActiveRef.current = false;
      setError(errorResult.userMessage);
      setPolling(false);
      logger.error('OCR', 'Failed to fetch status - stopping polling', { 
        error: errorObj.message,
        userMessage: errorResult.userMessage,
        isRetryable: errorResult.isRetryable,
        autoRetries: autoRetryCountRef.current
      });
      onError?.(errorObj);
    }
  }, [applicationId, documentId, stopOnComplete, maxAttempts, max404Attempts, pollInterval, onComplete, onError, onNotConfigured, enableAutoRetry, maxAutoRetries]);

  // Effect to manage polling lifecycle
  useEffect(() => {
    if (polling && !isPollingActiveRef.current) {
      isPollingActiveRef.current = true;
      
      // Apply initial delay before first poll (give backend time to create OCR record)
      if (!initialDelayDoneRef.current && initialDelay > 0) {
        initialDelayDoneRef.current = true;
        logger.debug('OCR', 'Starting polling with initial delay', { initialDelay, documentId });
        timeoutIdRef.current = setTimeout(executePoll, initialDelay);
      } else {
        logger.debug('OCR', 'Starting polling immediately', { documentId });
        executePoll();
      }
    }

    return () => {
      // Cleanup on unmount or when polling stops
      clearPendingTimeout();
      if (!polling) {
        isPollingActiveRef.current = false;
      }
    };
  }, [polling, initialDelay, executePoll, clearPendingTimeout, documentId]);

  // Auto-start if enabled
  useEffect(() => {
    if (autoStart && !polling && !hasCompletedRef.current) {
      startPolling();
    }
  }, [autoStart]); // eslint-disable-line react-hooks/exhaustive-deps

  const startPolling = useCallback(() => {
    // Clear any existing timeout first
    clearPendingTimeout();
    
    // Reset all state
    attemptCountRef.current = 0;
    consecutive404CountRef.current = 0;
    autoRetryCountRef.current = 0;
    hasCompletedRef.current = false;
    initialDelayDoneRef.current = false;
    isPollingActiveRef.current = false; // Will be set true by useEffect
    
    setAttempt(0);
    setError(null);
    setPolling(true);
    
    logger.info('OCR', 'Polling started', { applicationId, documentId });
  }, [applicationId, documentId, clearPendingTimeout]);

  const stopPolling = useCallback(() => {
    isPollingActiveRef.current = false;
    clearPendingTimeout();
    setPolling(false);
    logger.info('OCR', 'Polling stopped', { documentId });
  }, [documentId, clearPendingTimeout]);

  const refresh = useCallback(() => {
    executePoll();
  }, [executePoll]);

  const retry = useCallback(async () => {
    try {
      setError(null);
      await AdminApi.retryDocumentOcr(applicationId, documentId);
      startPolling();
    } catch (err: any) {
      const errorObj = err instanceof Error ? err : new Error(String(err));
      setError(errorObj.message);
      logger.error('OCR', 'Failed to retry', { error: errorObj.message });
      onError?.(errorObj);
    }
  }, [applicationId, documentId, startPolling, onError]);

  return {
    status,
    polling,
    error,
    attempt,
    maxAttempts,
    progress: {
      current: attempt,
      max: maxAttempts,
      percentage: Math.min((attempt / maxAttempts) * 100, 100),
    },
    startPolling,
    stopPolling,
    refresh,
    retry,
  };
}

