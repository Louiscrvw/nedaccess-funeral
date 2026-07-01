import { runQuery } from './base';

/**
 * Check if a token JTI is in the revoked tokens table
 */
export async function isTokenJtiRevoked(tokenJti: string): Promise<boolean> {
	const rows = await runQuery<any[]>(
		'SELECT TOP 1 id FROM revoked_tokens WHERE token_jti = @0',
		[tokenJti]
	);
	return rows.length > 0;
}

/**
 * Upsert a revoked token record (MERGE to handle duplicate JTIs)
 */
export async function upsertRevokedToken(params: {
	tokenJti: string;
	userId: string;
	tokenType: string;
	expiresAt: Date;
	reason: string | null;
	revokedBy: string | null;
	ipAddress: string | null;
}): Promise<void> {
	await runQuery<any>(
		`MERGE INTO revoked_tokens AS target
		 USING (SELECT @0 AS token_jti) AS source
		 ON target.token_jti = source.token_jti
		 WHEN NOT MATCHED THEN
		   INSERT (token_jti, user_id, token_type, revoked_at, expires_at, revocation_reason, revoked_by, ip_address)
		   VALUES (@0, @1, @2, GETUTCDATE(), @3, @4, @5, @6);`,
		[
			params.tokenJti,
			params.userId,
			params.tokenType,
			params.expiresAt,
			params.reason,
			params.revokedBy,
			params.ipAddress,
		]
	);
}

/**
 * Insert a "revoke all" marker for a user (invalidates all tokens before current time)
 */
export async function insertRevokeAllMarker(params: {
	userId: string;
	reason: string | null;
	revokedBy: string | null;
	ipAddress: string | null;
}): Promise<void> {
	await runQuery<any>(
		`INSERT INTO revoked_tokens (token_jti, user_id, token_type, revoked_at, expires_at, revocation_reason, revoked_by, ip_address)
		 VALUES (@0, @1, 'all', GETUTCDATE(), DATEADD(day, 30, GETUTCDATE()), @2, @3, @4)`,
		[
			`all_tokens_${params.userId}_${Date.now()}`,
			params.userId,
			params.reason,
			params.revokedBy,
			params.ipAddress,
		]
	);
}

/**
 * Delete all expired revoked token records (cleanup job)
 */
export async function deleteExpiredRevokedTokens(): Promise<any> {
	return runQuery<any>('DELETE FROM revoked_tokens WHERE expires_at < GETUTCDATE()');
}
