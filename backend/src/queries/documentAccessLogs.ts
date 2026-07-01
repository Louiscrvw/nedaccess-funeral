import { runQuery } from './base';

export type DocumentType = 'application_document' | 'kyc_document' | 'agent_application_document';
export type AccessStatus = 'success' | 'forbidden' | 'not_found' | 'error' | 'expired';

/**
 * Insert a document access log record
 */
export async function insertDocumentAccessLog(data: {
	documentType: DocumentType;
	documentId: number;
	userId?: number | null;
	apiKeyId?: number | null;
	accessMethod: string;
	ipAddress?: string | null;
	userAgent?: string | null;
	status: AccessStatus;
	errorMessage?: string | null;
	disposition?: string | null;
}): Promise<void> {
	await runQuery<any>(
		`INSERT INTO document_access_logs (
			document_type, document_id, user_id, api_key_id, access_method,
			ip_address, user_agent, status, error_message, disposition, created_at
		) VALUES (@0, @1, @2, @3, @4, @5, @6, @7, @8, @9, GETUTCDATE())`,
		[
			data.documentType,
			data.documentId,
			data.userId ?? null,
			data.apiKeyId ?? null,
			data.accessMethod,
			data.ipAddress ?? null,
			data.userAgent ?? null,
			data.status,
			data.errorMessage ?? null,
			data.disposition ?? null,
		]
	);
}

/**
 * Get document access logs for a specific document
 */
export async function getDocumentAccessLogsByDocument(
	documentType: DocumentType,
	documentId: number,
	limit: number = 100
): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT TOP ${limit}
			id, document_type, document_id, user_id, api_key_id,
			access_method, ip_address, user_agent, status, error_message, disposition, created_at
		FROM document_access_logs
		WHERE document_type = @0 AND document_id = @1
		ORDER BY created_at DESC`,
		[documentType, documentId]
	);
}

/**
 * Get document access count for a user
 */
export async function getUserDocumentAccessCount(
	userId: number,
	documentType?: DocumentType,
	since?: Date
): Promise<number> {
	let query = 'SELECT COUNT(*) as count FROM document_access_logs WHERE user_id = @0';
	const params: any[] = [userId];

	if (documentType) {
		query += ` AND document_type = @${params.length}`;
		params.push(documentType);
	}
	if (since) {
		query += ` AND created_at >= @${params.length}`;
		params.push(since);
	}

	const result = await runQuery<any[]>(query, params);
	return result[0]?.count || 0;
}

/**
 * Get failed access attempts for security monitoring
 */
export async function getFailedAccessAttempts(
	ipAddress?: string,
	userId?: number,
	since?: Date,
	limit: number = 100
): Promise<any[]> {
	let query = `SELECT TOP ${limit}
		id, document_type, document_id, user_id, api_key_id,
		access_method, ip_address, user_agent, status, error_message, created_at
	FROM document_access_logs
	WHERE status IN ('forbidden', 'error')`;

	const params: any[] = [];

	if (ipAddress) {
		query += ` AND ip_address = @${params.length}`;
		params.push(ipAddress);
	}
	if (userId) {
		query += ` AND user_id = @${params.length}`;
		params.push(userId);
	}
	if (since) {
		query += ` AND created_at >= @${params.length}`;
		params.push(since);
	}

	query += ' ORDER BY created_at DESC';
	return runQuery<any[]>(query, params);
}

/**
 * Delete old audit logs for retention policy
 */
export async function deleteOldAuditLogs(cutoffDate: Date): Promise<number> {
	const result = await runQuery<any>('DELETE FROM document_access_logs WHERE created_at < @0', [cutoffDate]);
	return result?.rowsAffected || 0;
}
