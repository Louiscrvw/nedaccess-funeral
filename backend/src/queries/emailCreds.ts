import { runQuery, SqlParams } from './base';

/**
 * Count all email credentials
 */
export async function countEmailCredentials(): Promise<{ count: number }[]> {
	const sql = 'SELECT COUNT(*) as count FROM notification_providers';
	return runQuery<{ count: number }[]>(sql);
}

/**
 * Deactivate all email credentials
 */
export async function deactivateAllEmailCredentials(): Promise<void> {
	const sql = 'UPDATE notification_providers SET is_active=0';
	return runQuery<void>(sql);
}

/**
 * Check if email credential exists by name
 */
export async function checkEmailCredentialExists(name: string): Promise<any[]> {
	const sql = 'SELECT TOP 1 name FROM notification_providers WHERE name=@0';
	return runQuery<any[]>(sql, [name]);
}

/**
 * Update email credential
 */
export async function updateEmailCredential(params: {
	name: string;
	apiKey: string;
	fromEmail: string;
	fromName: string;
	isActive: number;
}): Promise<void> {
	const sql = `
		UPDATE notification_providers 
		SET api_key=@1, from_email=@2, from_name=@3, is_active=@4, updated_at=GETUTCDATE() 
		WHERE name=@0
	`;
	const queryParams: SqlParams = [params.name, params.apiKey, params.fromEmail, params.fromName, params.isActive];
	return runQuery<void>(sql, queryParams);
}

/**
 * Insert email credential
 */
export async function insertEmailCredential(params: {
	name: string;
	apiKey: string;
	fromEmail: string;
	fromName: string;
	provider: string;
	isActive: number;
}): Promise<void> {
	const sql = `
		INSERT INTO notification_providers (name, api_key, from_email, from_name, provider, is_active) 
		VALUES (@0, @1, @2, @3, @4, @5)
	`;
	const queryParams: SqlParams = [params.name, params.apiKey, params.fromEmail, params.fromName, params.provider, params.isActive];
	return runQuery<void>(sql, queryParams);
}

/**
 * Get email credential by name (for validation)
 */
export async function getEmailCredentialByName(name: string): Promise<any[]> {
	const sql = 'SELECT TOP 1 api_key, from_email, from_name FROM notification_providers WHERE name=@0';
	return runQuery<any[]>(sql, [name]);
}

/**
 * Update email credential validated_at timestamp
 */
export async function updateEmailCredentialValidatedAt(name: string): Promise<void> {
	const sql = 'UPDATE notification_providers SET validated_at=GETUTCDATE() WHERE name=@0';
	return runQuery<void>(sql, [name]);
}

/**
 * List all email credentials
 */
export async function listEmailCredentials(): Promise<any[]> {
	const sql = `
		SELECT name, from_email, from_name, provider, is_active, validated_at, created_at, updated_at 
		FROM notification_providers 
		ORDER BY is_active DESC, name ASC
	`;
	return runQuery<any[]>(sql);
}

/**
 * Get email credential by name (for activation/deletion check)
 */
export async function getEmailCredentialForActivation(name: string): Promise<any[]> {
	const sql = 'SELECT TOP 1 name FROM notification_providers WHERE name=@0';
	return runQuery<any[]>(sql, [name]);
}

/**
 * Get email credential by name (for deletion check)
 */
export async function getEmailCredentialForDeletion(name: string): Promise<any[]> {
	const sql = 'SELECT TOP 1 name, is_active FROM notification_providers WHERE name=@0';
	return runQuery<any[]>(sql, [name]);
}

/**
 * Activate email credential (deactivate all first, then activate this one)
 */
export async function activateEmailCredential(name: string): Promise<void> {
	const sql = 'UPDATE notification_providers SET is_active=1 WHERE name=@0';
	return runQuery<void>(sql, [name]);
}

/**
 * Delete email credential
 */
export async function deleteEmailCredential(name: string): Promise<void> {
	const sql = 'DELETE FROM notification_providers WHERE name=@0';
	return runQuery<void>(sql, [name]);
}
