import { useState, useEffect } from 'react';
import { 
  getCookiePreferences, 
  saveCookiePreferences, 
  hasConsentGiven,
  type CookiePreferences,
  getConsentVersion 
} from '../lib/cookiePreferences';
import { AuthApi } from '../lib/api';

/**
 * Hook for managing cookie consent
 */
export function useCookieConsent() {
  const [preferences, setPreferences] = useState<CookiePreferences>(() => {
    // Only access localStorage on client side
    if (typeof window !== 'undefined') {
      return getCookiePreferences();
    }
    return {
      essential: true,
      functional: false,
      analytics: false,
      marketing: false,
      consentedAt: null,
      version: null,
    };
  });
  const [hasConsented, setHasConsented] = useState(() => {
    // Only access localStorage on client side
    if (typeof window !== 'undefined') {
      return hasConsentGiven();
    }
    return false;
  });
  const [isLoading, setIsLoading] = useState(false);

  // Load preferences on mount (client side only)
  useEffect(() => {
    if (typeof window !== 'undefined') {
      setPreferences(getCookiePreferences());
      setHasConsented(hasConsentGiven());
    }
  }, []);

  /**
   * Accept all cookies
   */
  const acceptAll = async () => {
    const newPreferences: CookiePreferences = {
      essential: true,
      functional: true,
      analytics: true,
      marketing: true,
      consentedAt: new Date().toISOString(),
      version: getConsentVersion(),
    };
    
    setPreferences(newPreferences);
    saveCookiePreferences(newPreferences);
    setHasConsented(true);
    
    // Send consent to backend if user is logged in
    await syncConsentToBackend(newPreferences);
  };

  /**
   * Reject all non-essential cookies
   */
  const rejectAll = async () => {
    const newPreferences: CookiePreferences = {
      essential: true, // Essential cookies cannot be rejected
      functional: false,
      analytics: false,
      marketing: false,
      consentedAt: new Date().toISOString(),
      version: getConsentVersion(),
    };
    
    setPreferences(newPreferences);
    saveCookiePreferences(newPreferences);
    setHasConsented(true);
    
    // Send consent to backend if user is logged in
    await syncConsentToBackend(newPreferences);
  };

  /**
   * Update preferences (customize)
   */
  const updatePreferences = async (newPreferences: Partial<CookiePreferences>) => {
    const updated: CookiePreferences = {
      ...preferences,
      ...newPreferences,
      essential: true, // Essential cookies always enabled
      consentedAt: new Date().toISOString(),
      version: getConsentVersion(),
    };
    
    setPreferences(updated);
    saveCookiePreferences(updated);
    setHasConsented(true);
    
    // Send consent to backend if user is logged in
    await syncConsentToBackend(updated);
  };

  /**
   * Sync consent to backend (if user is logged in)
   */
  const syncConsentToBackend = async (prefs: CookiePreferences) => {
    try {
      setIsLoading(true);
      // Check if user is logged in by trying to get current user
      // If not logged in, consent is stored locally only
      // Backend will capture consent on registration/login
      
      // For now, consent is stored locally only
      // Backend will capture consent on registration/login
      // Future: Add endpoint to sync consent for logged-in users
    } catch (error) {
      console.error('[useCookieConsent] Failed to sync consent to backend:', error);
      // Fail silently - local storage is sufficient
    } finally {
      setIsLoading(false);
    }
  };

  return {
    preferences,
    hasConsented,
    isLoading,
    acceptAll,
    rejectAll,
    updatePreferences,
  };
}
