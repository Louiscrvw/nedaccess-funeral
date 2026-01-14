import { runQuery, SqlParams } from './base';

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
