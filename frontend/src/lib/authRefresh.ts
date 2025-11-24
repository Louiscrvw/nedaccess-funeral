import { AuthApi } from './api';
import logger from './logger';

let refreshInterval: NodeJS.Timeout | null = null;
let sessionWarningCallback: ((show: boolean) => void) | null = null;
let isUserActive = false;
let lastTokenExpiringSoonTime: number | null = null;
let isRedirecting = false;

// Configuration constants
const AUTO_REFRESH_INTERVAL = 50 * 60 * 1000; // 50 minutes (before 1-hour expiry)
const TOKEN_EXPIRING_SOON_WINDOW = 10 * 60 * 1000; // 10 minutes window after header is received

/**
 * Refresh token if needed
 * @param isManual - If true, don't redirect on failure (let user handle it)
 */
async function refreshTokenIfNeeded(isManual: boolean = false): Promise<boolean> {
  try {
    logger.auth('Attempting token refresh', { 
      isManual,
      cookies: document.cookie.split(';').map(c => c.trim().split('=')[0])
    });
    
    // For manual refresh, mark the request to prevent interceptor redirect
    const refreshConfig = isManual ? { 
      _isManualRefresh: true,
      withCredentials: true // Ensure cookies are sent
    } : { withCredentials: true };
    
    const response = await AuthApi.refresh(refreshConfig as any);
    logger.auth('Token refreshed successfully', { 
      success: response?.data?.success,
      hasToken: !!response?.data?.token,
      expiresIn: response?.data?.expiresIn
    });
    
    // Notify session warning to hide
    if (sessionWarningCallback) {
      sessionWarningCallback(false);
    }
    
    // Clear the expiring soon flag since we just refreshed
    lastTokenExpiringSoonTime = null;
    
    return true;
  } catch (error: any) {
    const status = error?.response?.status;
    const errorMessage = error?.response?.data?.message || error?.message || 'Unknown error';
    
    logger.error('AUTH_REFRESH', 'Token refresh failed', { 
      error: errorMessage,
      status,
      isManual,
      errorData: error?.response?.data
    });
    
    // If manual refresh fails, don't redirect immediately - let user try again or see error
    if (isManual) {
      // Check if refresh token is expired
      if (status === 401) {
        const errorCode = error?.response?.data?.error;
        if (errorCode === 'invalid_refresh_token' || errorCode === 'no_refresh_token') {
          logger.warn('AUTH_REFRESH', 'Refresh token expired or invalid - user needs to login');
          // Don't redirect immediately, but mark that refresh token is invalid
          return false;
        }
      }
      return false;
    }
    
    // If automatic refresh fails, stop interval and redirect to login
    // But only if refresh token is actually invalid (not just access token expired)
    if (!isManual && status === 401) {
      const errorCode = error?.response?.data?.error;
      if (errorCode === 'invalid_refresh_token' || errorCode === 'no_refresh_token') {
        logger.warn('AUTH_REFRESH', 'Refresh token expired - redirecting to login');
        isRedirecting = true;
        stopAutoRefresh();
        setTimeout(() => {
          window.location.href = '/login?session_expired=true';
        }, 500);
      }
    }
    
    return false;
  }
}

/**
 * Start automatic token refresh interval
 * Refreshes every 50 minutes (before 1-hour expiry)
 */
export function startAutoRefresh() {
  if (refreshInterval) {
    clearInterval(refreshInterval);
  }
  
  logger.auth('Starting auto-refresh interval (50 minutes)');
  
  // Refresh every 50 minutes (before 1-hour expiry)
  refreshInterval = setInterval(async () => {
    logger.auth('Auto-refresh: Attempting token refresh', { 
      timestamp: new Date().toISOString() 
    });
    
    await refreshTokenIfNeeded(false); // Automatic refresh
  }, AUTO_REFRESH_INTERVAL);
}

/**
 * Check token expiry and refresh proactively if needed
 * Called before API requests
 */
export async function checkAndRefreshToken(): Promise<void> {
  // Get token from cookie (we can't read httpOnly cookies, so check via API response)
  // This will be handled by the API interceptor checking X-Token-Expiring-Soon header
  // For now, we'll rely on the interval and activity-based refresh
}

/**
 * Mark user as active (called by activity tracking hook)
 */
export function markUserActive() {
  isUserActive = true;
  
  // If we recently received X-Token-Expiring-Soon header and user is active, refresh
  if (lastTokenExpiringSoonTime && Date.now() - lastTokenExpiringSoonTime < TOKEN_EXPIRING_SOON_WINDOW) {
    logger.auth('User active and token expiring soon, refreshing token');
    refreshTokenIfNeeded(false); // Automatic refresh
    lastTokenExpiringSoonTime = null; // Clear after refresh
  }
}

/**
 * Handle X-Token-Expiring-Soon header from API response
 * Called by API interceptor
 */
export function handleTokenExpiringSoon() {
  // Don't show warning if we're already redirecting
  if (isRedirecting) {
    logger.auth('Token expiring soon header received but redirecting, skipping');
    return;
  }
  
  // Don't show warning if we just refreshed (avoid flickering)
  if (lastTokenExpiringSoonTime && Date.now() - lastTokenExpiringSoonTime < 5000) {
    logger.auth('Token expiring soon header received but recently handled, skipping');
    return;
  }
  
  lastTokenExpiringSoonTime = Date.now();
  
  // Show session warning
  if (sessionWarningCallback) {
    sessionWarningCallback(true);
  }
  
  // If user is active, refresh immediately (but don't wait for it)
  // Only refresh automatically if user is actively using the site
  if (isUserActive) {
    logger.auth('Token expiring soon and user is active, refreshing immediately');
    refreshTokenIfNeeded(false).catch(err => {
      logger.warn('AUTH_REFRESH', 'Automatic refresh on activity failed', { error: err });
      // Don't redirect here - let the warning handle it or user can click button
    });
  } else {
    // User is inactive - just show warning, don't auto-refresh
    logger.auth('Token expiring soon but user is inactive, showing warning only');
  }
}

/**
 * Register callback for session warning notifications
 */
export function setSessionWarningCallback(callback: (show: boolean) => void) {
  sessionWarningCallback = callback;
}

/**
 * Manually refresh token (e.g., when user clicks "Stay Signed In")
 */
export async function manualRefresh(): Promise<boolean> {
  logger.auth('Manual token refresh requested');
  return await refreshTokenIfNeeded(true); // Manual refresh - don't redirect on failure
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
  
  isUserActive = false;
  lastTokenExpiringSoonTime = null;
  
  if (sessionWarningCallback) {
    sessionWarningCallback(false);
  }
}

/**
 * Check if auto-refresh is currently active
 */
export function isAutoRefreshActive(): boolean {
  return refreshInterval !== null;
}

