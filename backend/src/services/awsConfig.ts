import { awsConfig as QAwsConfig } from '../queries';
import { env } from '../config/env';

export interface ConfigEntry {
  key: string;
  value: any;
  valueType: 'string' | 'number' | 'boolean' | 'json';
  description: string | null;
  isSensitive: boolean;
  category: string | null;
  updatedBy: string | null;
  updatedAt: Date;
}

interface ConfigCache {
  [key: string]: {
    value: any;
    timestamp: number;
  };
}

const configCache: ConfigCache = {};
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

/**
 * Parse config value based on type
 */
function parseConfigValue(value: string | null, valueType: string): any {
  if (value === null || value === undefined) {
    return null;
  }

  switch (valueType) {
    case 'boolean':
      return value === 'true' || value === '1';
    case 'number':
      return Number(value);
    case 'json':
      try {
        return JSON.parse(value);
      } catch {
        return null;
      }
    case 'string':
    default:
      return value;
  }
}

/**
 * Get AWS config value from database with caching and env fallback
 * 
 * @param key - Config key
 * @param defaultValue - Default value if not found in DB or env
 * @returns Config value
 */
export async function getAwsConfig(key: string, defaultValue?: any): Promise<any> {
  const now = Date.now();

  // Check cache first
  if (configCache[key] && (now - configCache[key].timestamp) < CACHE_TTL) {
    return configCache[key].value;
  }

  try {
    // Try to load from database
    const row = await QAwsConfig.getAwsConfig(key);
    const rows = row ? [row] : [];

    if (rows.length > 0) {
      let rawValue = rows[0].config_value;

      if (rows[0].is_sensitive && rawValue) {
        try {
          const { openSecret } = await import('./secrets');
          rawValue = openSecret(rawValue);
        } catch {
          console.warn(`[AWS Config] Failed to decrypt sensitive value for "${key}", using raw value`);
        }
      }

      const parsedValue = parseConfigValue(rawValue, rows[0].value_type);
      
      configCache[key] = {
        value: parsedValue,
        timestamp: now
      };

      return parsedValue;
    }

    // Fallback to environment variable
    const envValue = (env as any)[key];
    if (envValue !== undefined) {
      console.log(`[AWS Config] Using env fallback for ${key}`);
      configCache[key] = {
        value: envValue,
        timestamp: now
      };
      return envValue;
    }

    // Return default value
    return defaultValue !== undefined ? defaultValue : null;

  } catch (error) {
    console.error(`[AWS Config] Failed to load config for ${key}:`, error);
    
    // Fallback to environment variable
    const envValue = (env as any)[key];
    if (envValue !== undefined) {
      return envValue;
    }

    return defaultValue !== undefined ? defaultValue : null;
  }
}

/**
 * Set AWS config value in database
 * 
 * @param key - Config key
 * @param value - Config value
 * @param updatedBy - User ID who updated the config
 */
export async function setAwsConfig(key: string, value: any, updatedBy: string): Promise<void> {
  // Determine value type
  let valueType: 'string' | 'number' | 'boolean' | 'json' = 'string';
  let stringValue: string;

  if (typeof value === 'boolean') {
    valueType = 'boolean';
    stringValue = value ? 'true' : 'false';
  } else if (typeof value === 'number') {
    valueType = 'number';
    stringValue = String(value);
  } else if (typeof value === 'object' && value !== null) {
    valueType = 'json';
    stringValue = JSON.stringify(value);
  } else {
    stringValue = String(value);
  }

  // Check if key exists
  const existing = await QAwsConfig.checkAwsConfigExists(key);

  if (existing.length > 0) {
    await QAwsConfig.setAwsConfigValue(key, stringValue, valueType, updatedBy);
  } else {
    await QAwsConfig.insertSimpleAwsConfig(key, stringValue, valueType, updatedBy);
  }

  // Clear cache for this key
  delete configCache[key];

  console.log(`[AWS Config] Updated ${key} by ${updatedBy}`);
}

/**
 * Get all AWS config entries
 * 
 * @param category - Optional category filter
 * @returns Array of config entries
 */
export async function getAllAwsConfig(category?: string): Promise<ConfigEntry[]> {
  const rows = await QAwsConfig.listAwsConfig(category);

  return rows.map((row: any) => ({
    key: row.config_key,
    value: parseConfigValue(row.config_value, row.value_type),
    valueType: row.value_type,
    description: row.description,
    isSensitive: row.is_sensitive === true || row.is_sensitive === 1,
    category: row.category,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at
  }));
}

/**
 * Refresh AWS config cache
 * Clears all cached values, forcing reload from database on next access
 */
export async function refreshAwsConfigCache(): Promise<void> {
  Object.keys(configCache).forEach(key => {
    delete configCache[key];
  });

  console.log('[AWS Config] Cache cleared');
}

/**
 * Get the liveness ExternalId for AssumeRole confused deputy protection.
 * Returns undefined when not configured, which omits ExternalId from the STS call.
 */
export async function getLivenessExternalId(): Promise<string | undefined> {
  const val = await getAwsConfig('LIVENESS_EXTERNAL_ID');
  return val && typeof val === 'string' && val.length > 0 ? val : undefined;
}

/**
 * Get multiple config values at once
 * More efficient than calling getAwsConfig multiple times
 * 
 * @param keys - Array of config keys
 * @returns Object with key-value pairs
 */
export async function getAwsConfigs(keys: string[]): Promise<Record<string, any>> {
  const result: Record<string, any> = {};

  for (const key of keys) {
    result[key] = await getAwsConfig(key);
  }

  return result;
}

