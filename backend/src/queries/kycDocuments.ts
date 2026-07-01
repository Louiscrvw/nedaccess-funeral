import { QueryRunner } from 'typeorm';
import { runQuery, SqlParams } from './base';

/**
 * Get KYC documents by IDs with file content
 * @param documentIds - Array of document IDs
 * @param tableName - Table name (kyc_documents or agent_kyc_documents)
 * @returns Array of document rows with id, file_path, file_content, mime_type, doc_key
 */
/**
 * Update kyc_document doc_key and capture_metadata by id and user_id
 */
export async function updateKycDocumentDocKeyAndMetadata(
	documentId: number | string,
	userId: number | string,
	docKey: string,
	captureMetadata: string
): Promise<void> {
	await runQuery<any>(
		'UPDATE kyc_documents SET doc_key=@0, capture_metadata=@1 WHERE id=@2 AND user_id=@3',
		[docKey, captureMetadata, documentId, userId]
	);
}

export async function getKycDocumentsByIds(documentIds: number[], tableName: string = 'kyc_documents') {
  if (!documentIds || documentIds.length === 0) return [];
  const placeholders = documentIds.map((_, i) => `@${i}`).join(', ');
  return runQuery<any>(
    `SELECT id, file_path, file_content, mime_type, doc_key FROM ${tableName} WHERE id IN (${placeholders})`,
    documentIds
  );
}

/**
 * Get KYC document file path and content for deletion
 * @param documentId - Document ID
 * @returns Document row with file_path, file_content
 */
export async function getKycDocumentForDeletion(documentId: number) {
  return runQuery<any>(
    'SELECT TOP 1 file_path, file_content FROM kyc_documents WHERE id=@0',
    [documentId]
  );
}

/**
 * Get KYC document file info (for thumbnail generation)
 * @param documentId - Document ID
 * @returns Document row with file_path, file_content, mime_type
 */
export async function getKycDocumentFileInfo(documentId: number) {
  return runQuery<any>(
    'SELECT TOP 1 file_path, file_content, mime_type FROM kyc_documents WHERE id=@0',
    [documentId]
  );
}

/**
 * Delete KYC documents by IDs
 * @param documentIds - Array of document IDs to delete
 * @returns Delete result
 */
export async function deleteKycDocumentsByIds(documentIds: number[]) {
  if (!documentIds || documentIds.length === 0) return null;
  const placeholders = documentIds.map((_, i) => `@${i}`).join(', ');
  return runQuery<any>(
    `DELETE FROM kyc_documents WHERE id IN (${placeholders})`,
    documentIds
  );
}

/**
 * Insert KYC certificate document
 * @param userId - User ID
 * @param fileContent - PDF file content (Buffer)
 * @param sizeBytes - File size in bytes
 * @returns Insert result with inserted ID
 */
export async function insertKycCertificateDocument(userId: number, fileContent: Buffer, sizeBytes: number) {
  return runQuery<any>(
    `INSERT INTO kyc_documents (user_id, doc_key, file_path, file_content, mime_type, size_bytes)
     OUTPUT INSERTED.id VALUES (@0, 'kyc_certificate', '', @1, 'application/pdf', @2)`,
    [userId, fileContent, sizeBytes] as any
  );
}

/**
 * List user's KYC documents
 * @param userId - User ID
 * @returns Array of document rows with id, doc_key, mime_type, size_bytes, created_at, capture_metadata
 */
/**
 * Get KYC documents for a user, filtered to only the most meaningful session:
 *   1. PASSED session docs (authoritative — what enabled the user)
 *   2. PENDING_REVIEW session docs (awaiting manual review)
 *   3. Current active session docs (CREATED / PENDING / PROCESSING — in-flight attempt)
 * Documents from failed/expired sessions are never returned so the admin/agent view
 * does not fill up with junk from previous attempts.
 */
export async function getUserKycDocuments(userId: string | number) {
  return runQuery<any>(
    `SELECT kd.id, kd.doc_key, kd.mime_type, kd.size_bytes, kd.created_at, kd.capture_metadata
     FROM kyc_documents kd
     WHERE kd.user_id = @0
       AND (
         /* Docs attached to the single highest-priority session for this user */
         kd.id IN (
           SELECT all_refs.doc_id
           FROM (
             SELECT ks.id_front_doc_id AS doc_id, ks.id AS session_id
               FROM kyc_sessions ks WHERE ks.user_id = @0 AND ks.id_front_doc_id IS NOT NULL
             UNION ALL
             SELECT ks.id_back_doc_id,  ks.id FROM kyc_sessions ks WHERE ks.user_id = @0 AND ks.id_back_doc_id  IS NOT NULL
             UNION ALL
             SELECT ks.selfie_doc_id,   ks.id FROM kyc_sessions ks WHERE ks.user_id = @0 AND ks.selfie_doc_id   IS NOT NULL
             UNION ALL
             SELECT ks.id_hold_doc_id,  ks.id FROM kyc_sessions ks WHERE ks.user_id = @0 AND ks.id_hold_doc_id  IS NOT NULL
           ) all_refs
           WHERE all_refs.session_id = (
             /* Pick the best session: PASSED > PENDING_REVIEW > active (CREATED/PENDING/PROCESSING) */
             SELECT TOP 1 s2.id
             FROM kyc_sessions s2
             WHERE s2.user_id = @0
               AND s2.status IN ('PASSED', 'PENDING_REVIEW', 'CREATED', 'PENDING', 'PROCESSING')
               AND (s2.id_front_doc_id IS NOT NULL OR s2.id_back_doc_id IS NOT NULL
                    OR s2.selfie_doc_id IS NOT NULL OR s2.id_hold_doc_id IS NOT NULL)
             ORDER BY
               CASE s2.status
                 WHEN 'PASSED'         THEN 1
                 WHEN 'PENDING_REVIEW' THEN 2
                 ELSE                       3
               END ASC,
               s2.created_at DESC
           )
         )
         /* KYC certificates are standalone (no session FK) — always include for this user */
         OR kd.doc_key = 'kyc_certificate'
         /* Liveness reference is linked via kyc_documents.kyc_session_id, not session FK columns */
         OR (kd.doc_key = 'kyc_liveness_reference'
             AND kd.kyc_session_id = (
               SELECT TOP 1 s2.id
               FROM kyc_sessions s2
               WHERE s2.user_id = @0
                 AND s2.status IN ('PASSED', 'PENDING_REVIEW', 'CREATED', 'PENDING', 'PROCESSING')
               ORDER BY
                 CASE s2.status
                   WHEN 'PASSED'         THEN 1
                   WHEN 'PENDING_REVIEW' THEN 2
                   ELSE                       3
                 END ASC,
                 s2.created_at DESC
             ))
       )
     ORDER BY kd.created_at DESC`,
    [userId]
  );
}

/**
 * Get all KYC documents for a user (for data export - metadata only)
 */
export async function getKycDocumentsByUserId(userId: number | string): Promise<any[]> {
	return runQuery<any>(
		`SELECT 
			id,
			doc_key,
			mime_type,
			size_bytes,
			created_at
		FROM kyc_documents 
		WHERE user_id = @0 
		ORDER BY created_at DESC`,
		[userId]
	);
}

/**
 * Get KYC document by ID for content serving
 * @param documentId - Document ID
 * @returns Document row with id, user_id, file_content, file_path, mime_type
 */
export async function getKycDocumentContentById(documentId: number | string) {
  return runQuery<any>(
    'SELECT TOP 1 id, user_id, file_content, file_path, mime_type FROM kyc_documents WHERE id=@0 ORDER BY id',
    [documentId]
  );
}

/**
 * Get user's KYC certificate document
 * @param userId - User ID
 * @returns Certificate document row or empty array if not found
 */
export async function getUserKycCertificate(userId: string | number) {
  return runQuery<any>(
    `SELECT TOP 1 id, doc_key, mime_type, size_bytes, created_at, file_name 
     FROM kyc_documents 
     WHERE user_id=@0 AND doc_key=@1 
     ORDER BY created_at DESC`,
    [userId, 'kyc_certificate']
  );
}

/**
 * Get temporary upload by ID and user ID
 * @param tempId - Temporary upload ID
 * @param userId - User ID
 * @returns Temporary upload row with id, user_id, file_content, mime_type, size_bytes
 */
export async function getTemporaryUpload(tempId: number | string, userId: string | number) {
  return runQuery<any>(
    'SELECT TOP 1 id, user_id, file_content, mime_type, size_bytes FROM temporary_uploads WHERE id=@0 AND user_id=@1',
    [tempId, userId]
  );
}

/**
 * Insert KYC document with file content
 * @param params - Document parameters
 * @param runner - Optional query runner for transactions
 * @returns Inserted row with id
 */
export async function insertKycDocumentWithContent(params: {
  userId: string | number;
  docKey: string;
  filePath: string;
  fileContent: Buffer | null;
  mimeType: string;
  sizeBytes: number;
  captureMetadata: string | null;
}, runner?: QueryRunner) {
  return runQuery<any>(
    `INSERT INTO kyc_documents (user_id, doc_key, file_path, file_content, mime_type, size_bytes, capture_metadata)
     OUTPUT INSERTED.id VALUES (@0, @1, @2, @3, @4, @5, @6)`,
    [
      params.userId,
      params.docKey,
      params.filePath,
      params.fileContent as any, // Buffer is handled by SQL Server driver
      params.mimeType,
      params.sizeBytes,
      params.captureMetadata,
    ],
    runner
  );
}

/**
 * Delete temporary upload
 * @param tempId - Temporary upload ID
 * @param runner - Optional query runner for transactions
 * @returns Delete result
 */
export async function deleteTemporaryUpload(tempId: number | string, runner?: QueryRunner) {
  return runQuery<any>(
    'DELETE FROM temporary_uploads WHERE id=@0',
    [tempId],
    runner
  );
}

/**
 * Insert KYC document (legacy - without file_content)
 * @param params - Document parameters
 * @param runner - Optional query runner for transactions
 * @returns Inserted row with id
 */
export async function insertKycDocumentLegacy(params: {
  userId: string | number;
  docKey: string;
  filePath: string;
  mimeType: string;
  sizeBytes: number;
  captureMetadata: string | null;
}, runner?: QueryRunner) {
  return runQuery<any>(
    `INSERT INTO kyc_documents (user_id, doc_key, file_path, mime_type, size_bytes, capture_metadata)
     OUTPUT INSERTED.id VALUES (@0, @1, @2, @3, @4, @5)`,
    [
      params.userId,
      params.docKey,
      params.filePath,
      params.mimeType,
      params.sizeBytes,
      params.captureMetadata,
    ],
    runner
  );
}

/**
 * Delete all KYC documents for a user
 * @param userId - User ID
 * @param runner - Optional query runner for transactions
 * @returns Delete result
 */
export async function deleteUserKycDocuments(userId: string | number, runner?: QueryRunner) {
  return runQuery<any>(
    `DELETE FROM kyc_documents WHERE user_id = @0`,
    [userId],
    runner
  );
}

/**
 * Delete all KYC documents for a user that are NOT referenced by a PASSED or
 * PENDING_REVIEW session.  Documents from successful KYC sessions are preserved.
 * Call nullifyNonPassedSessionDocRefs() first to clear FK constraints.
 * @param userId - User ID
 * @param runner - Optional query runner for transactions
 * @returns Delete result
 */
export async function deleteFailedKycDocumentsForUser(userId: string | number, runner?: QueryRunner) {
  return runQuery<any>(
    `DELETE FROM kyc_documents
     WHERE user_id = @0
       AND id NOT IN (
         SELECT id_front_doc_id FROM kyc_sessions
           WHERE user_id = @0 AND status IN ('PASSED', 'PENDING_REVIEW') AND id_front_doc_id IS NOT NULL
         UNION
         SELECT id_back_doc_id FROM kyc_sessions
           WHERE user_id = @0 AND status IN ('PASSED', 'PENDING_REVIEW') AND id_back_doc_id IS NOT NULL
         UNION
         SELECT selfie_doc_id FROM kyc_sessions
           WHERE user_id = @0 AND status IN ('PASSED', 'PENDING_REVIEW') AND selfie_doc_id IS NOT NULL
         UNION
         SELECT id_hold_doc_id FROM kyc_sessions
           WHERE user_id = @0 AND status IN ('PASSED', 'PENDING_REVIEW') AND id_hold_doc_id IS NOT NULL
       )`,
    [userId],
    runner
  );
}

/**
 * Get KYC document by ID for ownership check
 * @param documentId - Document ID
 * @returns Document row with id, user_id
 */
export async function getKycDocumentById(documentId: number | string) {
  return runQuery<any>(
    'SELECT TOP 1 id, user_id, file_content, file_path, mime_type, size_bytes FROM kyc_documents WHERE id=@0 ORDER BY id',
    [documentId]
  );
}

/**
 * Get KYC document file path
 * @param documentId - Document ID
 * @returns Document row with file_path
 */
export async function getKycDocumentFilePath(documentId: number | string) {
  return runQuery<any>(
    'SELECT TOP 1 file_path FROM kyc_documents WHERE id=@0 ORDER BY id',
    [documentId]
  );
}

/**
 * Check if KYC document exists by ID
 * @param documentId - Document ID
 * @returns Document row if exists
 */
export async function checkKycDocumentExists(documentId: number) {
	return runQuery<any>(
		'SELECT TOP 1 id FROM kyc_documents WHERE id=@0',
		[documentId]
	);
}

/**
 * Check if KYC document exists and belongs to the given user
 * @param documentId - KYC document ID
 * @param userId - User ID (application's user_id)
 * @returns Document row if exists and belongs to user, empty array otherwise
 */
export async function checkKycDocumentBelongsToUser(documentId: number, userId: string | number) {
	return runQuery<any>(
		'SELECT TOP 1 id, doc_key, mime_type FROM kyc_documents WHERE id=@0 AND user_id=@1',
		[documentId, userId]
	);
}

/**
 * Get KYC documents with content for user and doc_key
 * @param userId - User ID
 * @param docKey - Document key
 * @returns Array of document rows with doc_key, file_path, file_content, mime_type
 */
export async function getKycDocumentsWithContent(userId: string, docKey: string) {
	return runQuery<any>(
		'SELECT doc_key, file_path, file_content, mime_type FROM kyc_documents WHERE user_id=@0 AND doc_key=@1',
		[userId, docKey]
	);
}

/**
 * Get KYC selfie file path for user
 * @param userId - User ID
 * @returns Selfie document with file_path
 */
export async function getKycSelfieFilePath(userId: number) {
	return runQuery<any>(
		`SELECT TOP 1 file_path FROM kyc_documents WHERE user_id=@0 AND doc_key='kyc_selfie' ORDER BY created_at DESC`,
		[userId]
	);
}

/**
 * Get ID front file path from KYC session
 * @param kycSessionId - KYC session ID
 * @returns Document with file_path
 */
export async function getIdFrontFilePathBySession(kycSessionId: number) {
	return runQuery<any>(
		`SELECT TOP 1 kd.file_path
		 FROM kyc_sessions ks
		 JOIN kyc_documents kd ON kd.id = ks.id_front_doc_id
		 WHERE ks.id=@0`,
		[kycSessionId]
	);
}

/**
 * Get ID front document id + file_content by user ID
 * Used for face comparison against liveness reference image
 * @param userId - User ID
 * @returns Document row with id and file_content
 */
export async function getIdFrontContentByUserId(userId: number) {
	return runQuery<any>(
		`SELECT TOP 1 id, file_content FROM kyc_documents
		 WHERE user_id = @0 AND doc_key = 'kyc_id_front'
		 ORDER BY created_at DESC`,
		[userId]
	);
}

/**
 * Get ID hold document id + file_content by user ID
 * Used for face comparison against liveness reference image
 * @param userId - User ID
 * @returns Document row with id and file_content
 */
export async function getIdHoldContentByUserId(userId: number) {
	return runQuery<any>(
		`SELECT TOP 1 id, file_content FROM kyc_documents
		 WHERE user_id = @0 AND doc_key = 'kyc_id_hold'
		 ORDER BY created_at DESC`,
		[userId]
	);
}

/**
 * Get selfie (id_hold) document id + file_content by user ID for precompute face match
 * @param userId - User ID
 * @returns Document row with id and file_content
 */
export async function getSelfieContentByUserId(userId: number) {
	return runQuery<any>(
		`SELECT TOP 1 id, file_content FROM kyc_documents
		 WHERE user_id = @0 AND doc_key = 'kyc_id_hold'
		 ORDER BY created_at DESC`,
		[userId]
	);
}

/**
 * Insert the AWS liveness reference image as a permanent KYC document record
 * @param params - userId, kycSessionId, fileContent buffer
 * @returns Inserted row with id
 */
export async function insertLivenessReferenceImage(params: {
	userId: number;
	kycSessionId: number;
	fileContent: Buffer;
}) {
	return runQuery<any>(
		`INSERT INTO kyc_documents (user_id, kyc_session_id, doc_key, file_content, file_path, mime_type, size_bytes)
		 OUTPUT INSERTED.id
		 VALUES (@0, @1, 'kyc_liveness_reference', @2, '', 'image/jpeg', @3)`,
		[params.userId, params.kycSessionId, params.fileContent as any, params.fileContent.length]
	);
}

/**
 * Find existing KYC document that can be safely replaced
 * Returns document if it exists and is NOT attached to an active/passed session
 * @param userId - User ID
 * @param docKey - Document key (kyc_id_front, kyc_id_back, kyc_selfie, kyc_id_hold, etc.)
 * @returns Document row with id, file_path, file_content, or empty array if none can be replaced
 */
export async function getReplaceableKycDocument(userId: string | number, docKey: string) {
	return runQuery<any>(
		`SELECT TOP 1 kd.id, kd.file_path, kd.file_content
		 FROM kyc_documents kd
		 WHERE kd.user_id = @0 AND kd.doc_key = @1
		   AND NOT EXISTS (
		     -- Exclude if attached to active or passed session
		     SELECT 1 FROM kyc_sessions ks
		     WHERE (ks.selfie_doc_id = kd.id 
		            OR ks.id_front_doc_id = kd.id 
		            OR ks.id_back_doc_id = kd.id 
		            OR ks.id_hold_doc_id = kd.id)
		       AND ks.status IN ('CREATED', 'PENDING', 'PROCESSING', 'PASSED')
		   )
		 ORDER BY kd.created_at DESC`,
		[userId, docKey]
	);
}

/**
 * Insert a KYC certificate document (PDF content) for a user — params-object variant
 */
export async function insertKycCertificateDocumentWithParams(params: {
	userId: string | number;
	content: Buffer;
	mimeType: string;
	sizeBytes: number;
}): Promise<void> {
	await runQuery<any>(
		`INSERT INTO kyc_documents (user_id, doc_key, file_content, mime_type, size_bytes)
		 VALUES (@0, @1, @2, @3, @4)`,
		[params.userId, 'kyc_certificate', params.content as any, params.mimeType, params.sizeBytes]
	);
}
