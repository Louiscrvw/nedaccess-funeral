import { runQuery, SqlParams } from './base';

/**
 * Create a new API key
 */
export async function createApiKey(params: {
	name: string;
	keyHash: string;
	keyPrefix: string;
	scopes: string; // JSON stringified
	expiresAt: Date | null;
	createdBy: string;
}): Promise<{ id: number }[]> {
	const sql = `
		INSERT INTO api_keys (name, key_hash, key_prefix, scopes, is_active, expires_at, created_by)
		OUTPUT INSERTED.id
		VALUES (@0, @1, @2, @3, 1, @4, @5)
	`;
	const queryParams: SqlParams = [
		params.name,
		params.keyHash,
		params.keyPrefix,
		params.scopes,
		params.expiresAt,
		params.createdBy
	];
	return runQuery<{ id: number }[]>(sql, queryParams);
}

/**
 * List all API keys
 */
export async function listApiKeys(): Promise<any[]> {
	const sql = `
		SELECT 
			id,
			name,
			key_prefix,
			scopes,
			is_active,
			last_used_at,
			expires_at,
			created_by,
			created_at,
			revoked_at,
			revoked_by,
			revoked_reason
		FROM api_keys
		ORDER BY created_at DESC
	`;
	return runQuery<any[]>(sql);
}

/**
 * Get API key by ID
 */
export async function getApiKeyById(id: number): Promise<any[]> {
	const sql = `
		SELECT 
			id,
			name,
			key_prefix,
			scopes,
			is_active,
			last_used_at,
			expires_at,
			created_by,
			created_at,
			revoked_at,
			revoked_by,
			revoked_reason
		FROM api_keys
		WHERE id = @0
	`;
	return runQuery<any[]>(sql, [id]);
}

/**
 * Get API key by ID (basic fields for validation)
 */
export async function getApiKeyBasicById(id: number): Promise<any[]> {
	const sql = 'SELECT TOP 1 id, name FROM api_keys WHERE id = @0';
	return runQuery<any[]>(sql, [id]);
}

/**
 * Get API key by ID (for revocation check)
 */
export async function getApiKeyForRevocation(id: number): Promise<any[]> {
	const sql = 'SELECT id, name, revoked_at FROM api_keys WHERE id = @0';
	return runQuery<any[]>(sql, [id]);
}

/**
 * Get API key by ID (for activation check)
 */
export async function getApiKeyForActivation(id: number): Promise<any[]> {
	const sql = 'SELECT id, name, is_active, revoked_at FROM api_keys WHERE id = @0';
	return runQuery<any[]>(sql, [id]);
}

/**
 * Get API key by ID (for deactivation check)
 */
export async function getApiKeyForDeactivation(id: number): Promise<any[]> {
	const sql = 'SELECT id, name, is_active FROM api_keys WHERE id = @0';
	return runQuery<any[]>(sql, [id]);
}

/**
 * Revoke an API key
 */
export async function revokeApiKey(params: {
	id: number;
	revokedBy: string;
	reason: string | null;
}): Promise<void> {
	const sql = `
		UPDATE api_keys 
		SET revoked_at = GETUTCDATE(), 
			revoked_by = @1, 
			revoked_reason = @2,
			is_active = 0
		WHERE id = @0
	`;
	const queryParams: SqlParams = [params.id, params.revokedBy, params.reason];
	return runQuery<void>(sql, queryParams);
}

/**
 * Update scopes on an existing API key
 */
export async function updateApiKeyScopes(params: { id: number; scopes: string }): Promise<void> {
	const sql = 'UPDATE api_keys SET scopes = @1, updated_at = GETUTCDATE() WHERE id = @0';
	return runQuery<void>(sql, [params.id, params.scopes]);
}

/**
 * Get API key by ID (for scope update check)
 */
export async function getApiKeyForScopeUpdate(id: number): Promise<any[]> {
	const sql = 'SELECT id, name, scopes, revoked_at FROM api_keys WHERE id = @0';
	return runQuery<any[]>(sql, [id]);
}

/**
 * Activate an API key
 */
export async function activateApiKey(id: number): Promise<void> {
	const sql = 'UPDATE api_keys SET is_active = 1, updated_at = GETUTCDATE() WHERE id = @0';
	return runQuery<void>(sql, [id]);
}

/**
 * Deactivate an API key
 */
export async function deactivateApiKey(id: number): Promise<void> {
	const sql = 'UPDATE api_keys SET is_active = 0, updated_at = GETUTCDATE() WHERE id = @0';
	return runQuery<void>(sql, [id]);
}

/**
 * Load all active API keys for middleware authentication
 * Returns key_hash, scopes (JSON string), and name
 */
export async function loadActiveApiKeys(): Promise<{ key_hash: string; scopes: string; name: string }[]> {
	return runQuery<any>(
		`SELECT key_hash, scopes, name
		 FROM api_keys
		 WHERE is_active = 1
		   AND revoked_at IS NULL
		   AND (expires_at IS NULL OR expires_at > GETUTCDATE())`
	);
}

/**
 * Get API key id and prefix by key hash (for logging after authentication)
 */
export async function getApiKeyByHash(keyHash: string): Promise<{ id: number; key_prefix: string }[]> {
	return runQuery<any>(
		'SELECT id, key_prefix FROM api_keys WHERE key_hash = @0',
		[keyHash]
	);
}

/**
 * Stamp last_used_at on an API key (fire-and-forget, non-fatal)
 */
export async function touchApiKeyLastUsed(id: number): Promise<void> {
	await runQuery<any>(
		'UPDATE api_keys SET last_used_at = GETUTCDATE() WHERE id = @0',
		[id]
	);
}
