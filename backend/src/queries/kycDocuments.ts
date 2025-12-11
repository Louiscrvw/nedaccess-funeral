import { QueryRunner } from 'typeorm';
import { runQuery, SqlParams } from './base';

/**
 * List user's KYC documents
 * @param userId - User ID
 * @returns Array of document rows with id, doc_key, mime_type, size_bytes, created_at, capture_metadata
 */
export async function getUserKycDocuments(userId: string | number) {
  return runQuery<any>(
    'SELECT id, doc_key, mime_type, size_bytes, created_at, capture_metadata FROM kyc_documents WHERE user_id=@0 ORDER BY created_at DESC',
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
 * Get KYC document by ID for ownership check
 * @param documentId - Document ID
 * @returns Document row with id, user_id
 */
export async function getKycDocumentById(documentId: number | string) {
  return runQuery<any>(
    'SELECT TOP 1 id, user_id FROM kyc_documents WHERE id=@0 ORDER BY id',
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

