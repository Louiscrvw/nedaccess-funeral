import { runQuery, SqlParams } from './base';

/**
 * Insert a temporary upload record
 * @param userId - User ID
 * @param fileBuffer - File content buffer
 * @param mimeType - MIME type
 * @param sizeBytes - File size in bytes
 * @param originalName - Original filename
 * @returns Inserted record with ID
 */
export async function insertTemporaryUpload(
  userId: number,
  fileBuffer: Buffer,
  mimeType: string,
  sizeBytes: number,
  originalName: string
): Promise<{ id: number }[]> {
  const sql = `
    INSERT INTO temporary_uploads (user_id, file_content, mime_type, size_bytes, original_name, created_at, expires_at)
    OUTPUT INSERTED.id
    VALUES (@0, @1, @2, @3, @4, GETUTCDATE(), DATEADD(HOUR, 24, GETUTCDATE()))
  `;
  // Buffer is allowed as a parameter but not in SqlParams type - pass directly
  const params = [userId, fileBuffer, mimeType, sizeBytes, originalName];
  return runQuery<{ id: number }[]>(sql, params as any);
}

/**
 * List temp uploads from kyc_documents (admin view)
 * Note: This uses kyc_documents table with doc_key='temp_upload', not temporary_uploads table
 */
export async function listTempUploadsFromKycDocuments(params: {
	ageHours?: number;
	limit: number;
}): Promise<any[]> {
	let sql = `
		SELECT 
			id, 
			user_id, 
			doc_key,
			mime_type,
			size_bytes,
			created_at,
			DATEDIFF(HOUR, created_at, GETUTCDATE()) as age_hours
		FROM kyc_documents
		WHERE doc_key = 'temp_upload'
	`;
	
	const queryParams: SqlParams = [];
	
	if (params.ageHours && params.ageHours > 0) {
		sql += ` AND DATEDIFF(HOUR, created_at, GETUTCDATE()) >= @0`;
		queryParams.push(params.ageHours);
	}
	
	sql += ` ORDER BY created_at DESC`;
	// Note: limit is validated number, safe to use directly
	sql = `SELECT TOP ${params.limit} * FROM (${sql}) as temp_results`;
	
	return runQuery<any[]>(sql, queryParams);
}

/**
 * Get temp upload statistics from kyc_documents
 */
export async function getTempUploadStatsFromKycDocuments(): Promise<any[]> {
	const sql = `
		SELECT 
			COUNT(*) as total_count,
			SUM(size_bytes) as total_size_bytes,
			MIN(created_at) as oldest_upload,
			MAX(created_at) as newest_upload,
			AVG(DATEDIFF(HOUR, created_at, GETUTCDATE())) as avg_age_hours
		FROM kyc_documents
		WHERE doc_key = 'temp_upload'
	`;
	return runQuery<any[]>(sql);
}

/**
 * Find temp uploads to cleanup from kyc_documents
 */
export async function findTempUploadsToCleanupFromKycDocuments(ageHours: number): Promise<any[]> {
	const sql = `
		SELECT id, user_id, created_at, size_bytes
		FROM kyc_documents
		WHERE doc_key = 'temp_upload'
		AND DATEDIFF(HOUR, created_at, GETUTCDATE()) >= @0
	`;
	return runQuery<any[]>(sql, [ageHours]);
}

/**
 * Delete temp uploads from kyc_documents
 */
export async function deleteTempUploadsFromKycDocuments(ageHours: number): Promise<void> {
	const sql = `
		DELETE FROM kyc_documents
		WHERE doc_key = 'temp_upload'
		AND DATEDIFF(HOUR, created_at, GETUTCDATE()) >= @0
	`;
	return runQuery<void>(sql, [ageHours]);
}

/**
 * Get temp upload by ID (from temporary_uploads table)
 */
export async function getTempUploadById(tempId: number): Promise<any[]> {
	return runQuery<any>(
		'SELECT file_content, mime_type, size_bytes, user_id, original_name FROM temporary_uploads WHERE id = @0',
		[tempId]
	);
}

/**
 * Delete temp upload by ID
 */
export async function deleteTempUploadById(tempId: number): Promise<void> {
	return runQuery<void>(
		'DELETE FROM temporary_uploads WHERE id = @0',
		[tempId]
	);
}

/**
 * Get temp upload details from kyc_documents
 */
export async function getTempUploadDetailsFromKycDocuments(tempId: number): Promise<any[]> {
	const sql = `
		SELECT 
			id, 
			user_id, 
			doc_key,
			mime_type,
			size_bytes,
			created_at,
			DATEDIFF(HOUR, created_at, GETUTCDATE()) as age_hours,
			CASE WHEN file_content IS NULL THEN 0 ELSE 1 END as has_content
		FROM kyc_documents
		WHERE id = @0
	`;
	return runQuery<any[]>(sql, [tempId]);
}

/**
 * Find possible matching application documents for a temp upload
 */
export async function findPossibleMatchingApplicationDocuments(tempId: number): Promise<any[]> {
	const sql = `
		SELECT id, application_id, doc_key, created_at
		FROM application_documents
		WHERE created_at >= (SELECT created_at FROM kyc_documents WHERE id = @0)
		AND size_bytes = (SELECT size_bytes FROM kyc_documents WHERE id = @0)
		AND mime_type = (SELECT mime_type FROM kyc_documents WHERE id = @0)
	`;
	return runQuery<any[]>(sql, [tempId]);
}
