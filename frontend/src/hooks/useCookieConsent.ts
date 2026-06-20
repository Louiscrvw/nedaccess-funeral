import { useState, useEffect } from 'react';
import {
  getCookiePreferences,
  saveCookiePreferences,
  hasConsentGiven,
  clearConsent,
  isConsentVersionCurrent,
  type CookiePreferences,
  getConsentVersion,
} from '../lib/cookiePreferences';
import { DataSubjectRightsApi } from '../lib/api';
import { useAuthStore } from '../app/auth';

/**
 * Hook for managing cookie consent
 */
export function useCookieConsent() {
  const { user } = useAuthStore();

  const [preferences, setPreferences] = useState<CookiePreferences>(() => {
    if (typeof window !== 'undefined') return getCookiePreferences();
    return { essential: true, functional: false, analytics: false, marketing: false, consentedAt: null, version: null };
  });

  const [hasConsented, setHasConsented] = useState(() => {
    if (typeof window !== 'undefined') return hasConsentGiven();
    return false;
  });

  const [isLoading, setIsLoading] = useState(false);

  // On mount: re-prompt if the stored consent version is outdated
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (hasConsentGiven() && !isConsentVersionCurrent()) {
      clearConsent();
      setPreferences(getCookiePreferences());
      setHasConsented(false);
    } else {
      setPreferences(getCookiePreferences());
      setHasConsented(hasConsentGiven());
    }
  }, []);

  // Bridge on login: whenever the user becomes authenticated, sync localStorage consent to backend
  useEffect(() => {
    if (user && hasConsented) {
      syncConsentToBackend();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  /**
   * Accept essential cookies (the only category currently in use)
   */
  const acceptAll = async () => {
    const newPreferences: CookiePreferences = {
      essential: true,
      functional: false,
      analytics: false,
      marketing: false,
      consentedAt: new Date().toISOString(),
      version: getConsentVersion(),
    };
    setPreferences(newPreferences);
    saveCookiePreferences(newPreferences);
    setHasConsented(true);
    await syncConsentToBackend();
  };

  /**
   * Alias kept for backward compatibility — with essential-only cookies, reject = accept essential
   */
  const rejectAll = acceptAll;

  /**
   * Update preferences (no-op for categories not in use, kept for API compatibility)
   */
  const updatePreferences = async (newPreferences: Partial<CookiePreferences>) => {
    const updated: CookiePreferences = {
      ...preferences,
      ...newPreferences,
      essential: true,
      consentedAt: new Date().toISOString(),
      version: getConsentVersion(),
    };
    setPreferences(updated);
    saveCookiePreferences(updated);
    setHasConsented(true);
    await syncConsentToBackend();
  };

  /**
   * Sync essential consent to backend (fire-and-forget).
   * Only runs when the user is authenticated. Anonymous consent lives in localStorage
   * and is bridged here the moment the user logs in.
   */
  const syncConsentToBackend = async () => {
    if (!user) return;
    try {
      setIsLoading(true);
      await DataSubjectRightsApi.createConsent({
        consentType: 'cookie_essential',
        consentVersion: getConsentVersion(),
      });
    } catch (error) {
      console.error('[useCookieConsent] Failed to sync consent to backend:', error);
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
