import { AuthApi } from './api';
import logger from './logger';

let refreshInterval: NodeJS.Timeout | null = null;

/**
 * Start automatic token refresh interval
 * Refreshes every 14 minutes (before 15-minute expiry)
 */
export function startAutoRefresh() {
  if (refreshInterval) {
    clearInterval(refreshInterval);
  }
  
  logger.auth('Starting auto-refresh interval (14 minutes)');
  
  // Refresh every 14 minutes (before 15min expiry)
  refreshInterval = setInterval(async () => {
    logger.auth('Auto-refresh: Attempting token refresh', { 
      timestamp: new Date().toISOString() 
    });
    
    try {
      await AuthApi.refresh();
      logger.auth('Auto-refresh: Token refreshed successfully');
    } catch (error: any) {
      logger.error('AUTH_REFRESH', 'Token refresh failed', { 
        error: error?.message,
        status: error?.response?.status 
      });
      
      // If refresh fails, stop interval and redirect to login
      stopAutoRefresh();
      window.location.href = '/login?session_expired=true';
    }
  }, 14 * 60 * 1000); // 14 minutes
}

/**
 * Stop automatic token refresh interval
 */
export function stopAutoRefresh() {
  if (refreshInterval) {
    logger.auth('Stopping auto-refresh interval');
    clearInterval(refreshInterval);
    refreshInterval = null;
  }
}

/**
 * Check if auto-refresh is currently active
 */
export function isAutoRefreshActive(): boolean {
  return refreshInterval !== null;
}

