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
  // Demo mode forces OCR on locally without AWS Textract
  if (env.OCR_DEMO_MODE) return true;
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

/**
 * Check if the credit check worker is enabled.
 * Falls back to env.CREDIT_CHECK_ENABLED if database flag not set.
 * @returns Boolean indicating if credit checks are enabled
 */
export async function isCreditCheckEnabled(): Promise<boolean> {
  const { env } = await import('../config/env');
  return isFeatureEnabled('credit_check_enabled', env.CREDIT_CHECK_ENABLED);
}

/**
 * Check if liveness verification is enabled.
 * Reads from system_settings.enable_liveness_verification.
 * Defaults to true so liveness is required unless explicitly disabled.
 */
export async function isLivenessEnabled(): Promise<boolean> {
  return isFeatureEnabled('enable_liveness_verification', true);
}

/**
 * Check if client-facing workflow/KYC emails are enabled.
 * When false, all automatic emails sent to clients on application and KYC state
 * transitions are suppressed. Internal/ops emails are never affected.
 * Defaults to true so emails are sent unless explicitly disabled.
 */
export async function isClientEmailsEnabled(): Promise<boolean> {
  return isFeatureEnabled('enable_workflow_client_emails', true);
}

/**
 * Enable logging of outbound external API calls (Nedbank Funeral only) into the logs database.
 * Defaults to false unless explicitly enabled in system_settings.external_api_logging_enabled.
 */
export async function isExternalApiLoggingEnabled(): Promise<boolean> {
  return isFeatureEnabled('external_api_logging_enabled', false);
}

/**
 * Returns true if the given email is a default alias address assigned to clients
 * who have no real email. These addresses are internal-only and the client cannot
 * access them, so sending emails there is pointless.
 *
 * Matches:
 * - Any address on @nedbank.internal (temporary alias_pending placeholder)
 * - Addresses matching the plus-alias pattern: localPart+{userId}@domain
 *   where the base is read from system_settings key `kyc_default_email_base`
 */
export async function isDefaultClientEmail(email: string): Promise<boolean> {
  if (email.toLowerCase().includes('@nedbank.internal')) return true;

  try {
    const setting = await QSystemSettings.getSystemSetting('kyc_default_email_base');
    const base = (setting?.setting_value as string | null | undefined) || 'info@nedbank.com.na';
    const atIndex = base.indexOf('@');
    if (atIndex === -1) return false;
    const localPart = base.substring(0, atIndex).toLowerCase();
    const domain = base.substring(atIndex + 1).toLowerCase();
    const normalized = email.toLowerCase();
    return normalized.startsWith(`${localPart}+`) && normalized.endsWith(`@${domain}`);
  } catch {
    return false;
  }
}

/**
 * Returns true if an email should be sent to the given client address.
 * False when either the global client-email toggle is off, or the address
 * is a default alias that the client cannot access.
 */
export async function shouldSendClientEmail(email: string): Promise<boolean> {
  if (!(await isClientEmailsEnabled())) return false;
  if (await isDefaultClientEmail(email)) return false;
  return true;
}

/**
 * Returns the number of days a passed KYC verification remains valid.
 * Read from system_settings key 'kyc_validity_days' with a 5-minute cache.
 * Falls back to 90 if the row is missing or the query fails.
 */
export async function getKycValidityDays(): Promise<number> {
  const { getIntegrationConfig } = await import('./integrationConfig');
  return getIntegrationConfig('kyc_validity_days', 90);
}
