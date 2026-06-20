/**
 * Cookie preferences management
 * Stores user's cookie consent preferences in localStorage
 */

export type CookieCategory = 'essential' | 'functional' | 'analytics' | 'marketing';

export interface CookiePreferences {
  essential: boolean; // Always true, cannot be disabled
  functional: boolean;
  analytics: boolean;
  marketing: boolean;
  consentedAt: string | null;
  version: string | null;
}

const STORAGE_KEY = 'cookie_consent_preferences';
const CONSENT_GIVEN_KEY = 'cookie_consent_given';

/**
 * Get cookie preferences from localStorage
 */
export function getCookiePreferences(): CookiePreferences {
  try {
    // Check if localStorage is available (not available in SSR)
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
      return {
        essential: true,
        functional: false,
        analytics: false,
        marketing: false,
        consentedAt: null,
        version: null,
      };
    }
    
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      return JSON.parse(stored);
    }
  } catch (error) {
    console.error('[CookiePreferences] Failed to parse stored preferences:', error);
  }
  
  // Default: only essential cookies
  return {
    essential: true,
    functional: false,
    analytics: false,
    marketing: false,
    consentedAt: null,
    version: null,
  };
}

/**
 * Save cookie preferences to localStorage
 */
export function saveCookiePreferences(preferences: CookiePreferences): void {
  try {
    // Check if localStorage is available
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
      return;
    }
    
    localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
    localStorage.setItem(CONSENT_GIVEN_KEY, 'true');
  } catch (error) {
    console.error('[CookiePreferences] Failed to save preferences:', error);
  }
}

/**
 * Check if user has given consent
 */
export function hasConsentGiven(): boolean {
  try {
    // Check if localStorage is available
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
      return false;
    }
    
    return localStorage.getItem(CONSENT_GIVEN_KEY) === 'true';
  } catch {
    return false;
  }
}

/**
 * Clear consent (for testing or logout)
 */
export function clearConsent(): void {
  try {
    // Check if localStorage is available
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
      return;
    }
    
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(CONSENT_GIVEN_KEY);
  } catch (error) {
    console.error('[CookiePreferences] Failed to clear consent:', error);
  }
}

/**
 * Get consent version (for tracking policy updates)
 */
export function getConsentVersion(): string {
  return '2025-01-29'; // Match privacy policy version
}

/**
 * Check whether the stored consent version matches the current policy version.
 * If it doesn't, the banner must be re-shown.
 */
export function isConsentVersionCurrent(): boolean {
  try {
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
      return true;
    }
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return false;
    const prefs: CookiePreferences = JSON.parse(stored);
    return prefs.version === getConsentVersion();
  } catch {
    return false;
  }
}
