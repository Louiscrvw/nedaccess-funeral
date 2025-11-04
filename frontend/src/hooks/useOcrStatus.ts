import { useState, useEffect, useCallback, useRef } from 'react';
import { AdminApi } from '../lib/api';
import type { OcrResult } from '../lib/api';
import { handleOcrError, isTransientError, getRetryDelay } from '../lib/ocrErrorHandler';
import logger from '../lib/logger';

interface UseOcrStatusOptions {
  pollInterval?: number;
  maxAttempts?: number;
  stopOnComplete?: boolean;
  onComplete?: (result: OcrResult) => void;
  onError?: (error: Error) => void;
  autoStart?: boolean;
  enableAutoRetry?: boolean; // Enable automatic retry for transient errors
  maxAutoRetries?: number; // Maximum number of automatic retries
}

export function useOcrStatus(
  applicationId: number | string,
  documentId: number | string,
  options: UseOcrStatusOptions = {}
) {
  const { 
    pollInterval = 5000, 
    maxAttempts = 30,
    stopOnComplete = true,
    onComplete,
    onError,
    autoStart = false,
    enableAutoRetry = true,
    maxAutoRetries = 3,
  } = options;
  
  const [status, setStatus] = useState<OcrResult | null>(null);
  const [polling, setPolling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const attemptCountRef = useRef(0);
  const hasCompletedRef = useRef(false);
  const autoRetryCountRef = useRef(0);
  const retryTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const fetchStatus = useCallback(async () => {
    try {
      attemptCountRef.current += 1;
      setAttempt(attemptCountRef.current);

      // Check if we've exceeded max attempts
      if (attemptCountRef.current > maxAttempts) {
        const timeoutError = new Error(
          'OCR processing timeout. The analysis may still be running in the background.'
        );
        setError(timeoutError.message);
        setPolling(false);
        logger.warn('OCR', 'Timeout reached', { 
          attempts: attemptCountRef.current,
          maxAttempts 
        });
        onError?.(timeoutError);
        return;
      }

      const response = await AdminApi.getDocumentOcr(applicationId, documentId);
      const ocrResult = response.data;
      setStatus(ocrResult);

      // Handle completion
      if (ocrResult.status === 'COMPLETED') {
        if (stopOnComplete && !hasCompletedRef.current) {
          setPolling(false);
          hasCompletedRef.current = true;
          logger.kyc('OCR completed', { 
            documentId, 
            mode: ocrResult.mode,
            hasResults: !!ocrResult.queryResults 
          });
          onComplete?.(ocrResult);
        }
      }

      // Handle failure
      if (ocrResult.status === 'FAILED') {
        if (stopOnComplete && !hasCompletedRef.current) {
          setPolling(false);
          hasCompletedRef.current = true;
          const failError = new Error(ocrResult.errorMessage || 'OCR processing failed');
          setError(failError.message);
          logger.error('OCR', 'Processing failed', { 
            documentId, 
            error: ocrResult.errorMessage 
          });
          onError?.(failError);
        }
      }

    } catch (err: any) {
      // 404 means OCR hasn't started yet - continue polling
      if (err?.response?.status === 404) {
        logger.debug('OCR', 'OCR not started yet', { attempt: attemptCountRef.current });
        return;
      }
      
      // Handle error using centralized error handler
      const errorResult = handleOcrError(err);
      const error = err instanceof Error ? err : new Error(String(err));
      
      // Check if this is a transient error that should be auto-retried
      if (enableAutoRetry && isTransientError(err) && autoRetryCountRef.current < maxAutoRetries) {
        autoRetryCountRef.current += 1;
        const delay = getRetryDelay(autoRetryCountRef.current);
        
        logger.warn('OCR', 'Transient error detected, scheduling auto-retry', {
          retryCount: autoRetryCountRef.current,
          maxRetries: maxAutoRetries,
          delayMs: delay,
          error: errorResult.technicalDetails
        });
        
        // Schedule retry with exponential backoff
        retryTimeoutRef.current = setTimeout(() => {
          logger.info('OCR', 'Executing auto-retry', { retryCount: autoRetryCountRef.current });
          // Don't call fetchStatus here to avoid recursion, polling will continue
        }, delay);
        
        return; // Continue polling, don't stop or set error
      }
      
      // Non-transient error or max retries exceeded - stop polling
      setError(errorResult.userMessage);
      setPolling(false);
      logger.error('OCR', 'Failed to fetch status', { 
        error: error.message,
        userMessage: errorResult.userMessage,
        isRetryable: errorResult.isRetryable,
        action: errorResult.action
      });
      onError?.(error);
    }
  }, [applicationId, documentId, stopOnComplete, maxAttempts, onComplete, onError, enableAutoRetry, maxAutoRetries]);

  useEffect(() => {
    let interval: NodeJS.Timeout;

    if (polling) {
      fetchStatus();
      interval = setInterval(fetchStatus, pollInterval);
    }

    return () => {
      if (interval) clearInterval(interval);
      if (retryTimeoutRef.current) {
        clearTimeout(retryTimeoutRef.current);
        retryTimeoutRef.current = null;
      }
    };
  }, [polling, pollInterval, fetchStatus]);

  // Auto-start if enabled
  useEffect(() => {
    if (autoStart && !polling && !hasCompletedRef.current) {
      startPolling();
    }
  }, [autoStart]); // eslint-disable-line react-hooks/exhaustive-deps

  const startPolling = useCallback(() => {
    setPolling(true);
    setError(null);
    attemptCountRef.current = 0;
    setAttempt(0);
    hasCompletedRef.current = false;
    autoRetryCountRef.current = 0;
    
    // Clear any pending retry timeout
    if (retryTimeoutRef.current) {
      clearTimeout(retryTimeoutRef.current);
      retryTimeoutRef.current = null;
    }
  }, []);

  const stopPolling = useCallback(() => {
    setPolling(false);
  }, []);

  const refresh = useCallback(() => {
    fetchStatus();
  }, [fetchStatus]);

  const retry = useCallback(async () => {
    try {
      setError(null);
      await AdminApi.retryDocumentOcr(applicationId, documentId);
      startPolling();
    } catch (err: any) {
      const error = err instanceof Error ? err : new Error(String(err));
      setError(error.message);
      logger.error('OCR', 'Failed to retry', { error: error.message });
      onError?.(error);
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

