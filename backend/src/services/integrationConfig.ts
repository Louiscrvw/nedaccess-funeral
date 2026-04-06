/**
 * Integration Config Service
 *
 * Reads non-AWS configuration from the system_settings table with
 * in-memory caching and env-var fallback. Sensitive values (is_sensitive=1)
 * are decrypted automatically via openSecret().
 */

import { systemSettings as QSystemSettings } from '../queries';
import { env } from '../config/env';

const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

interface CacheEntry {
  value: any;
  timestamp: number;
}

const cache: Record<string, CacheEntry> = {};

function parseValue(raw: string, valueType: string): any {
  switch (valueType) {
    case 'boolean':
      return raw.toLowerCase() === 'true';
    case 'number':
      return Number(raw);
    case 'json':
      try { return JSON.parse(raw); } catch { return raw; }
    default:
      return raw;
  }
}

/**
 * Read a single key from system_settings, decrypt if sensitive,
 * fall back to the supplied default (typically an env.* value).
 */
export async function getIntegrationConfig(key: string, defaultValue?: any): Promise<any> {
  const now = Date.now();

  if (cache[key] && (now - cache[key].timestamp) < CACHE_TTL) {
    return cache[key].value;
  }

  try {
    const row = await QSystemSettings.getSystemSetting(key);

    if (row && row.setting_value !== null && row.setting_value !== undefined && row.setting_value !== '') {
      let value: any;

      if (row.is_sensitive) {
        const { openSecret } = await import('./secrets');
        try {
          value = openSecret(row.setting_value);
        } catch {
          value = row.setting_value;
        }
      } else {
        value = parseValue(row.setting_value, row.value_type || 'string');
      }

      cache[key] = { value, timestamp: now };
      return value;
    }
  } catch (err) {
    console.error(`[IntegrationConfig] DB read failed for "${key}":`, err);
  }

  if (defaultValue !== undefined) {
    cache[key] = { value: defaultValue, timestamp: now };
    return defaultValue;
  }

  return undefined;
}

export interface KeycloakConfig {
  baseUrl: string;
  realm: string;
  clientId: string;
  clientSecret: string | undefined;
  forgotPasswordUrl: string;
  businessApiUrl: string;
  vi: string;
}

/**
 * Load all Keycloak / PayToday settings in one call, with env fallback.
 */
export async function getKeycloakConfig(): Promise<KeycloakConfig> {
  const [baseUrl, realm, clientId, clientSecret, forgotUrl, bizUrl, vi] = await Promise.all([
    getIntegrationConfig('keycloak_base_url', env.KEYCLOAK_BASE_URL),
    getIntegrationConfig('keycloak_realm', env.KEYCLOAK_REALM),
    getIntegrationConfig('keycloak_frontend_client_id', env.KEYCLOAK_FRONTEND_CLIENT_ID),
    getIntegrationConfig('keycloak_frontend_client_secret', env.KEYCLOAK_FRONTEND_CLIENT_SECRET),
    getIntegrationConfig('paytoday_forgot_password_url', env.PAYTODAY_FORGOT_PASSWORD_URL),
    getIntegrationConfig('paytoday_business_api_url', env.PAYTODAY_BUSINESS_API_URL),
    getIntegrationConfig('paytoday_vi', env.PAYTODAY_VI),
  ]);

  return {
    baseUrl: baseUrl || '',
    realm: realm || '',
    clientId: clientId || '',
    clientSecret: clientSecret || undefined,
    forgotPasswordUrl: forgotUrl || '',
    businessApiUrl: bizUrl || '',
    vi: vi || '',
  };
}
