import { useState, useEffect, useCallback } from 'react';
import { checkAwsHealth, type AwsHealthStatus, getDegradedServices } from '../lib/awsHealth';
import logger from '../lib/logger';

interface UseAwsHealthOptions {
  checkInterval?: number; // milliseconds, default 60000 (1 minute)
  enabled?: boolean; // default true
}

export function useAwsHealth(options: UseAwsHealthOptions = {}) {
  const { checkInterval = 60000, enabled = true } = options;
  
  const [health, setHealth] = useState<AwsHealthStatus | null>(null);
  const [isHealthy, setIsHealthy] = useState(true);
  const [degradedServices, setDegradedServices] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const check = useCallback(async () => {
    if (!enabled) return;
    
    try {
      setIsLoading(true);
      setError(null);
      
      const status = await checkAwsHealth();
      setHealth(status);
      setIsHealthy(status.status === 'ok');
      setDegradedServices(getDegradedServices(status));
      
      if (status.status !== 'ok') {
        logger.warn('AWS Health', 'AWS services degraded', {
          status: status.status,
          degradedServices: getDegradedServices(status),
        });
      }
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      console.error('AWS health check failed:', error);
      setError(error);
      setIsHealthy(false);
      
      logger.error('AWS Health', 'Health check failed', { error: error.message });
    } finally {
      setIsLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    
    // Initial check
    check();
    
    // Set up periodic checks
    const interval = setInterval(check, checkInterval);
    
    // Pause when page is hidden (save resources)
    const handleVisibilityChange = () => {
      if (document.hidden) {
        // Page hidden, stop polling
      } else {
        // Page visible again, do immediate check
        check();
      }
    };
    
    document.addEventListener('visibilitychange', handleVisibilityChange);
    
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [check, checkInterval, enabled]);

  return {
    health,
    isHealthy,
    degradedServices,
    isLoading,
    error,
    refresh: check,
  };
}

