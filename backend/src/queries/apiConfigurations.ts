import { runQuery, withTransaction } from './base';
import { sealSecret, openSecret } from '../services/secrets';

/**
 * Get active SFTP configuration by product key (product-specific first, then default)
 */
export async function getActiveSftpConfigByProductKey(productKey: string): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT TOP 1 * FROM sftp_configurations
		 WHERE enabled = 1 AND (product_key = @0 OR product_key IS NULL)
		 ORDER BY CASE WHEN product_key = @0 THEN 0 ELSE 1 END`,
		[productKey]
	);
}

/**
 * Get SFTP configuration by ID
 */
export async function getSftpConfigById(configId: string | number): Promise<any[]> {
	return runQuery<any[]>('SELECT TOP 1 * FROM sftp_configurations WHERE id = @0', [configId]);
}

export interface ApiConfigRow {
  id: number;
  service_key: string;
  environment: string;
  config_key: string;
  config_value: string;
  is_secret: boolean;
  description: string | null;
  updated_by: string;
  updated_at: string;
}

export interface ApiConfigAuditRow {
  id: number;
  service_key: string;
  environment: string;
  config_key: string;
  previous_value: string | null;
  new_value: string;
  changed_by: string;
  changed_at: string;
  change_reason: string | null;
}

/**
 * Fetch all config rows for a service/environment, decrypting secrets.
 */
export async function getServiceConfig(
  serviceKey: string,
  environment: string
): Promise<Record<string, string>> {
  const rows = await runQuery<ApiConfigRow[]>(
    `SELECT config_key, config_value, is_secret
       FROM api_configurations
      WHERE service_key = @0 AND environment = @1`,
    [serviceKey, environment]
  );

  const config: Record<string, string> = {};
  for (const row of rows) {
    if (row.is_secret && row.config_value) {
      try {
        config[row.config_key] = openSecret(row.config_value);
      } catch {
        // Legacy plaintext fallback — keeps existing rows readable until the
        // backfill script (encryptExistingApiConfigSecrets.ts) runs. After
        // backfill this branch becomes dead code.
        config[row.config_key] = row.config_value;
      }
    } else {
      config[row.config_key] = row.config_value;
    }
  }
  return config;
}

/**
 * Fetch config metadata (for admin UI). Secret values are masked.
 */
export async function getConfigMetadata(
  serviceKey: string,
  environment: string
): Promise<ApiConfigRow[]> {
  const rows = await runQuery<ApiConfigRow[]>(
    `SELECT id, service_key, environment, config_key, config_value,
            is_secret, description, updated_by, updated_at
       FROM api_configurations
      WHERE service_key = @0 AND environment = @1
      ORDER BY config_key`,
    [serviceKey, environment]
  );

  return rows.map((r) => ({
    ...r,
    config_value: r.is_secret && r.config_value ? '••••••••' : r.config_value,
  }));
}

/**
 * Upsert a single config value and write an audit trail entry.
 */
export async function upsertConfigValue(params: {
  serviceKey: string;
  environment: string;
  configKey: string;
  configValue: string;
  isSecret: boolean;
  description?: string;
  changedBy: string;
  changeReason?: string;
}): Promise<void> {
  const { serviceKey, environment, configKey, configValue, isSecret, description, changedBy, changeReason } = params;

  // sealSecret throws if SECRETS_ENC_KEY is not configured; the route layer
  // catches that and returns a 503 with the config_encryption_not_configured
  // error code so admins know it is an infra problem.
  const storedValue = isSecret && configValue ? sealSecret(configValue) : configValue;

  await withTransaction(async (qr) => {
    // Fetch previous value for audit
    const prev = await runQuery<{ config_value: string }[]>(
      `SELECT config_value FROM api_configurations
        WHERE service_key = @0 AND environment = @1 AND config_key = @2`,
      [serviceKey, environment, configKey],
      qr
    );
    const previousValue = prev.length > 0 ? (prev[0]?.config_value ?? null) : null;

    // MERGE upsert
    await runQuery(
      `MERGE api_configurations AS target
       USING (SELECT @0 AS service_key, @1 AS environment, @2 AS config_key) AS source
       ON target.service_key = source.service_key
          AND target.environment = source.environment
          AND target.config_key = source.config_key
       WHEN MATCHED THEN
         UPDATE SET config_value = @3, is_secret = @4, description = ISNULL(@5, target.description),
                    updated_by = @6, updated_at = GETUTCDATE()
       WHEN NOT MATCHED THEN
         INSERT (service_key, environment, config_key, config_value, is_secret, description, updated_by)
         VALUES (@0, @1, @2, @3, @4, @5, @6);`,
      [serviceKey, environment, configKey, storedValue, isSecret, description ?? null, changedBy],
      qr
    );

    // Write audit row (store masked values for secrets)
    await runQuery(
      `INSERT INTO api_configuration_audit
         (service_key, environment, config_key, previous_value, new_value, changed_by, change_reason)
       VALUES (@0, @1, @2, @3, @4, @5, @6)`,
      [
        serviceKey,
        environment,
        configKey,
        isSecret ? '••••••••' : (previousValue ?? null),
        isSecret ? '••••••••' : storedValue,
        changedBy,
        changeReason ?? null,
      ],
      qr
    );
  });
}

/**
 * Fetch audit trail for a service/environment (last 100 entries).
 */
export async function getAuditLog(
  serviceKey: string,
  environment: string,
  limit = 100
): Promise<ApiConfigAuditRow[]> {
  return runQuery<ApiConfigAuditRow[]>(
    `SELECT TOP(@2) id, service_key, environment, config_key,
            previous_value, new_value, changed_by, changed_at, change_reason
       FROM api_configuration_audit
      WHERE service_key = @0 AND environment = @1
      ORDER BY changed_at DESC`,
    [serviceKey, environment, limit]
  );
}

/**
 * Fetch distinct service keys to populate the admin dropdown.
 */
export async function getServiceKeys(): Promise<string[]> {
  const rows = await runQuery<{ service_key: string }[]>(
    `SELECT DISTINCT service_key FROM api_configurations ORDER BY service_key`
  );
  return rows.map((r) => r.service_key);
}
