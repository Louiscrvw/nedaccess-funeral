import { runQuery, SqlParams } from './base';

// ============================================================================
// AWS Config Table Methods (for feature flags and configuration)
// ============================================================================

/**
 * Get AWS config by key
 * @param configKey - Configuration key to fetch
 * @returns Config record or null
 */
export async function getAwsConfig(configKey: string): Promise<any> {
  const sql = 'SELECT TOP 1 * FROM aws_config WHERE config_key=@0';
  const rows = await runQuery<any[]>(sql, [configKey]);
  return rows.length > 0 ? rows[0] : null;
}

/**
 * List AWS configs by category
 * @param category - Category to filter by (e.g., 'feature_flags')
 * @returns Array of config records
 */
export async function listAwsConfigByCategory(category: string): Promise<any[]> {
  const sql = 'SELECT * FROM aws_config WHERE category=@0 ORDER BY config_key ASC';
  return runQuery<any[]>(sql, [category]);
}

/**
 * List all AWS configs
 * @param category - Optional category to filter by
 * @returns Array of config records
 */
export async function listAwsConfig(category?: string): Promise<any[]> {
  if (category) {
    return listAwsConfigByCategory(category);
  }
  const sql = 'SELECT * FROM aws_config ORDER BY category, config_key ASC';
  return runQuery<any[]>(sql);
}

/**
 * Update AWS config value
 * @param configKey - Configuration key
 * @param configValue - New value
 * @param updatedBy - User who updated the config
 * @returns Result of update operation
 */
export async function updateAwsConfig(configKey: string, configValue: string, updatedBy?: string): Promise<any> {
  const sql = `
    UPDATE aws_config 
    SET config_value=@1, updated_by=@2, updated_at=GETUTCDATE() 
    WHERE config_key=@0
  `;
  const params: SqlParams = [configKey, configValue, updatedBy || null];
  return runQuery<any>(sql, params);
}

/**
 * Insert AWS config
 * @param params - Config parameters
 * @returns Result of insert operation
 */
export async function insertAwsConfig(params: {
  configKey: string;
  configValue: string;
  valueType: 'string' | 'number' | 'boolean' | 'json';
  category?: string;
  description?: string;
  isSensitive?: boolean;
  updatedBy?: string;
}): Promise<any> {
  const sql = `
    INSERT INTO aws_config (config_key, config_value, value_type, category, description, is_sensitive, updated_by)
    OUTPUT INSERTED.id
    VALUES (@0, @1, @2, @3, @4, @5, @6)
  `;
  const queryParams: SqlParams = [
    params.configKey,
    params.configValue,
    params.valueType,
    params.category || null,
    params.description || null,
    params.isSensitive ? 1 : 0,
    params.updatedBy || null
  ];
  return runQuery<any>(sql, queryParams);
}

/**
 * Delete AWS configuration by key
 * @param configKey - Configuration key to delete
 * @returns Result of delete operation
 */
export async function deleteAwsConfig(configKey: string): Promise<any> {
  const sql = 'DELETE FROM aws_config WHERE config_key=@0';
  const params: SqlParams = [configKey];
  return runQuery<any>(sql, params);
}

/**
 * Check if an aws_config key exists
 */
export async function checkAwsConfigExists(configKey: string): Promise<any[]> {
	const sql = 'SELECT TOP 1 id FROM aws_config WHERE config_key=@0';
	return runQuery<any[]>(sql, [configKey]);
}

/**
 * Update an aws_config value with value_type
 */
export async function setAwsConfigValue(
	configKey: string,
	configValue: string,
	valueType: string,
	updatedBy: string
): Promise<void> {
	const sql = `UPDATE aws_config SET config_value=@0, value_type=@1, updated_by=@2, updated_at=GETUTCDATE() WHERE config_key=@3`;
	return runQuery<void>(sql, [configValue, valueType, updatedBy, configKey]);
}

/**
 * Insert a simple aws_config record (key/value/type)
 */
export async function insertSimpleAwsConfig(
	configKey: string,
	configValue: string,
	valueType: string,
	updatedBy: string
): Promise<void> {
	const sql = `INSERT INTO aws_config (config_key, config_value, value_type, updated_by, created_at, updated_at) VALUES (@0, @1, @2, @3, GETUTCDATE(), GETUTCDATE())`;
	return runQuery<void>(sql, [configKey, configValue, valueType, updatedBy]);
}

/**
 * Count all AWS credentials
 */
export async function countAwsCredentials(): Promise<{ count: number }[]> {
	const sql = 'SELECT COUNT(*) as count FROM aws_credentials';
	return runQuery<{ count: number }[]>(sql);
}

/**
 * Deactivate all AWS credentials
 */
export async function deactivateAllAwsCredentials(): Promise<void> {
	const sql = 'UPDATE aws_credentials SET is_active=0';
	return runQuery<void>(sql);
}

/**
 * Check if AWS credential exists by name
 */
export async function checkAwsCredentialExists(name: string): Promise<any[]> {
	const sql = 'SELECT TOP 1 credential_name FROM aws_credentials WHERE credential_name=@0';
	return runQuery<any[]>(sql, [name]);
}

/**
 * Update AWS credential
 */
export async function updateAwsCredential(params: {
	name: string;
	accessKeyId: string;
	secretAccessKey: string;
	region: string;
	isActive: number;
}): Promise<void> {
	const sql = `
		UPDATE aws_credentials 
		SET access_key_id=@1, secret_access_key=@2, region=@3, is_active=@4, rotated_at=GETUTCDATE() 
		WHERE credential_name=@0
	`;
	const queryParams: SqlParams = [params.name, params.accessKeyId, params.secretAccessKey, params.region, params.isActive];
	return runQuery<void>(sql, queryParams);
}

/**
 * Insert AWS credential
 */
export async function insertAwsCredential(params: {
	name: string;
	accessKeyId: string;
	secretAccessKey: string;
	region: string;
	service: string;
	isActive: number;
}): Promise<void> {
	const sql = `
		INSERT INTO aws_credentials (credential_name, access_key_id, secret_access_key, region, service, is_active) 
		VALUES (@0, @1, @2, @3, @4, @5)
	`;
	const queryParams: SqlParams = [params.name, params.accessKeyId, params.secretAccessKey, params.region, params.service, params.isActive];
	return runQuery<void>(sql, queryParams);
}

/**
 * Get AWS credential by name (for validation)
 */
export async function getAwsCredentialByName(name: string): Promise<any[]> {
	const sql = 'SELECT TOP 1 access_key_id, secret_access_key, region FROM aws_credentials WHERE credential_name=@0';
	return runQuery<any[]>(sql, [name]);
}

/**
 * Get the active AWS credential for use in services
 */
export async function getActiveAwsCredential(): Promise<any[]> {
	return runQuery<any[]>(
		'SELECT TOP 1 access_key_id, secret_access_key, region FROM aws_credentials WHERE is_active=1 ORDER BY rotated_at DESC'
	);
}

/**
 * List all AWS credentials
 */
export async function listAwsCredentials(): Promise<any[]> {
	const sql = 'SELECT credential_name as name, access_key_id, region, is_active, created_at, rotated_at FROM aws_credentials ORDER BY is_active DESC, credential_name ASC';
	return runQuery<any[]>(sql);
}

/**
 * Activate AWS credential (deactivate all first, then activate this one)
 */
export async function activateAwsCredential(name: string): Promise<void> {
	const sql = 'UPDATE aws_credentials SET is_active=1 WHERE credential_name=@0';
	return runQuery<void>(sql, [name]);
}

/**
 * Delete AWS credential
 */
export async function deleteAwsCredential(name: string): Promise<void> {
	const sql = 'DELETE FROM aws_credentials WHERE credential_name=@0';
	return runQuery<void>(sql, [name]);
}
