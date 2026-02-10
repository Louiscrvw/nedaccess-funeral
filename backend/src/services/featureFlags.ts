import { systemSettings as QSystemSettings } from '../queries';

/**
 * Check if a feature flag is enabled
 * @param key - Feature flag key
 * @param defaultValue - Default value if flag not found
 * @returns Boolean indicating if feature is enabled
 */
export async function isFeatureEnabled(key: string, defaultValue: boolean = false): Promise<boolean> {
  try {
    const setting = await QSystemSettings.getSystemSetting(key);
    if (!setting || !setting.setting_value) {
      return defaultValue;
    }
    return setting.setting_value.toLowerCase() === 'true';
  } catch (error) {
    console.error(`Error checking feature flag ${key}:`, error);
    return defaultValue;
  }
}

/**
 * Get all feature flags from the feature_flags category
 * @returns Object with feature flag keys and boolean values
 */
export async function getFeatureFlags(): Promise<Record<string, boolean>> {
  try {
    const settings = await QSystemSettings.listSystemSettingsByCategory('feature_flags');
    const flags: Record<string, boolean> = {};
    
    for (const setting of settings) {
      if (setting.value_type === 'boolean' && setting.setting_value) {
        flags[setting.setting_key] = setting.setting_value.toLowerCase() === 'true';
      }
    }
    
    return flags;
  } catch (error) {
    console.error('Error fetching feature flags:', error);
    return {};
  }
}

/**
 * Convenience method for checking if user portal is enabled
 * @returns Boolean indicating if user portal is enabled
 */
export async function isUserPortalEnabled(): Promise<boolean> {
  return isFeatureEnabled('enable_user_portal', false);
}

/**
 * Check if OCR processing is enabled
 * Falls back to env.OCR_ENABLED if database flag not set
 * @returns Boolean indicating if OCR is enabled
 */
export async function isOcrEnabled(): Promise<boolean> {
  const { env } = await import('../config/env');
  return isFeatureEnabled('ocr_enabled', env.OCR_ENABLED);
}

/**
 * Check if automated KYC verification is enabled
 * Falls back to env.KYC_AUTOMATED_ENABLED if database flag not set
 * @returns Boolean indicating if automated KYC is enabled
 */
export async function isKycAutomatedEnabled(): Promise<boolean> {
  const { env } = await import('../config/env');
  return isFeatureEnabled('kyc_automated_enabled', env.KYC_AUTOMATED_ENABLED);
}
