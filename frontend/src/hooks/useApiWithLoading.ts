import { useState, useCallback } from 'react';
import { useLoading } from '../contexts/LoadingContext';
import logger from '../lib/logger';

interface UseApiWithLoadingOptions {
  showLoadingOnStart?: boolean;
  hideLoadingOnComplete?: boolean;
  loadingMessage?: string;
  loadingVariant?: 'fullscreen' | 'overlay' | 'inline';
  loadingSize?: 'small' | 'medium' | 'large';
}

export function useApiWithLoading(options: UseApiWithLoadingOptions = {}) {
  const {
    showLoadingOnStart = true,
    hideLoadingOnComplete = true,
    loadingMessage = 'Loading...',
    loadingVariant = 'overlay',
    loadingSize = 'medium',
  } = options;

  const { showLoading, hideLoading } = useLoading();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const executeApiCall = useCallback(async <T>(
    apiCall: () => Promise<T>,
    customLoadingMessage?: string
  ): Promise<T | null> => {
    try {
      setIsLoading(true);
      setError(null);
      
      if (showLoadingOnStart) {
        showLoading(
          customLoadingMessage || loadingMessage,
          loadingVariant,
          loadingSize
        );
      }

      const result = await apiCall();
      
      if (hideLoadingOnComplete) {
        hideLoading();
      }
      
      setIsLoading(false);
      return result;
    } catch (err) {
      const error = err instanceof Error ? err : new Error('An unknown error occurred');
      setError(error);
      
      logger.error('API', 'API call failed', { error: error.message });
      
      if (hideLoadingOnComplete) {
        hideLoading();
      }
      
      setIsLoading(false);
      return null;
    }
  }, [
    showLoadingOnStart,
    hideLoadingOnComplete,
    loadingMessage,
    loadingVariant,
    loadingSize,
    showLoading,
    hideLoading,
  ]);

  const executeApiCallSilent = useCallback(async <T>(
    apiCall: () => Promise<T>
  ): Promise<T | null> => {
    try {
      setIsLoading(true);
      setError(null);
      
      const result = await apiCall();
      setIsLoading(false);
      return result;
    } catch (err) {
      const error = err instanceof Error ? err : new Error('An unknown error occurred');
      setError(error);
      
      logger.error('API', 'Silent API call failed', { error: error.message });
      
      setIsLoading(false);
      return null;
    }
  }, []);

  return {
    isLoading,
    error,
    executeApiCall,
    executeApiCallSilent,
    showLoading,
    hideLoading,
  };
}
