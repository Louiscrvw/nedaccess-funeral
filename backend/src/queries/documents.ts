import { QueryRunner } from 'typeorm';
import { runQuery } from './base';

/**
 * Get application document by ID
 * @param documentId - Document ID
 * @param isAgentApplication - Whether this is an agent application document
 * @returns Document row with id, application_id, file_path
 */
export async function getApplicationDocumentById(documentId: number | string, isAgentApplication: boolean = false) {
  const table = isAgentApplication ? 'agent_application_documents' : 'application_documents';
  return runQuery<any>(
    `SELECT TOP 1 id, application_id, file_path FROM ${table} WHERE id=@0`,
    [documentId]
  );
}

/**
 * Get document OCR by application document ID
 * @param applicationDocumentId - Application document ID
 * @returns Document OCR row with id
 */
export async function getDocumentOcrByApplicationDocumentId(applicationDocumentId: number | string) {
  return runQuery<any>(
    'SELECT TOP 1 id FROM document_ocr WHERE application_document_id=@0',
    [applicationDocumentId]
  );
}

/**
 * Get application OCR review by application ID
 * @param applicationId - Application ID
 * @returns OCR review row with id
 */
export async function getApplicationOcrReviewByApplicationId(applicationId: number | string) {
  return runQuery<any>(
    'SELECT TOP 1 id FROM application_ocr_reviews WHERE application_id=@0',
    [applicationId]
  );
}

/**
 * Insert application OCR review
 * @param params - OCR review parameters
 * @param runner - Optional query runner for transactions
 * @returns Inserted row
 */
export async function insertApplicationOcrReview(params: {
  applicationId: number | string;
  documentOcrId: number | string;
  reviewStatus: string;
  confidenceScore: number;
  originalData: string;
}, runner?: QueryRunner) {
  return runQuery<any>(
    `INSERT INTO application_ocr_reviews 
     (application_id, document_ocr_id, review_status, confidence_score, original_data, created_at, updated_at)
     VALUES (@0, @1, @2, @3, @4, GETUTCDATE(), GETUTCDATE())`,
    [
      params.applicationId,
      params.documentOcrId,
      params.reviewStatus,
      params.confidenceScore,
      params.originalData,
    ],
    runner
  );
}

/**
 * Get OCR status for application documents
 * @param applicationId - Application ID
 * @param isAgentApplication - Whether this is an agent application
 * @returns Array of document status rows with doc_key, status, textract_mode, processed_at, error_message
 */
export async function getOcrStatusForApplication(applicationId: number | string, isAgentApplication: boolean = false) {
  const table = isAgentApplication ? 'agent_application_documents' : 'application_documents';
  return runQuery<any>(
    `SELECT 
       ad.doc_key,
       ocr.status,
       ocr.textract_mode,
       ocr.processed_at,
       ocr.error_message
     FROM ${table} ad
     LEFT JOIN document_ocr ocr ON ocr.application_document_id = ad.id
     WHERE ad.application_id = @0`,
    [applicationId]
  );
}

/**
 * Get application documents list
 * @param applicationId - Application ID
 * @param isAgentApplication - Whether this is an agent application (DEPRECATED: always uses unified table)
 * @returns Array of document rows with id, doc_key, mime_type, size_bytes, created_at
 */
export async function getApplicationDocuments(applicationId: number | string, isAgentApplication: boolean = false) {
  // Always use unified application_documents table
  const rows = await runQuery<any>(
    `SELECT id, doc_key, mime_type, size_bytes, created_at FROM application_documents WHERE application_id=@0 ORDER BY created_at DESC`,
    [applicationId]
  );
  
  // Ensure size_bytes is returned as number (MS SQL sometimes returns as string)
  return rows.map((row: any) => ({
    ...row,
    size_bytes: row.size_bytes ? Number(row.size_bytes) : 0
  }));
}

/**
 * Get application ownership info for authorization check
 * @param applicationId - Application ID
 * @returns Application row with id and user_id (for regular applications)
 */
export async function getApplicationOwnership(applicationId: number | string) {
  return runQuery<any>(
    'SELECT TOP 1 id, user_id FROM applications WHERE id=@0',
    [applicationId]
  );
}

/**
 * Get agent application ownership info for authorization check
 * @param applicationId - Application ID
 * @returns Agent application row with id and agent_id
 */
export async function getAgentApplicationOwnership(applicationId: number | string) {
  return runQuery<any>(
    'SELECT TOP 1 id, agent_id FROM agent_applications WHERE id=@0',
    [applicationId]
  );
}

/**
 * Get application document content by ID
 * @param documentId - Document ID
 * @param isAgentApplication - Whether this is an agent application document
 * @returns Document row with id, application_id, file_content, file_path, mime_type
 */
export async function getApplicationDocumentContentById(documentId: number | string, isAgentApplication: boolean = false) {
  const table = isAgentApplication ? 'agent_application_documents' : 'application_documents';
  return runQuery<any>(
    `SELECT id, application_id, file_content, file_path, mime_type FROM ${table} WHERE id=@0 ORDER BY id`,
    [documentId]
  );
}

/**
 * Check if application document exists by ID
 * @param documentId - Document ID
 * @param isAgentApplication - Whether this is an agent application document
 * @returns Document row if exists
 */
export async function checkApplicationDocumentExists(documentId: number, isAgentApplication: boolean = false) {
	const table = isAgentApplication ? 'agent_application_documents' : 'application_documents';
	return runQuery<any>(
		`SELECT TOP 1 id FROM ${table} WHERE id=@0`,
		[documentId]
	);
}

/**
 * Get application document with product_id (for authorization checks)
 * Joins with applications table to get the product_id
 * @param documentId - Application document ID
 * @returns Document row with product_id or empty array if not found
 */
export async function getApplicationDocumentWithProductId(documentId: number): Promise<Array<{ id: string; application_id: string; product_id: string; doc_key: string }>> {
	return runQuery<Array<{ id: string; application_id: string; product_id: string; doc_key: string }>>(
		`SELECT TOP 1 
			ad.id, 
			ad.application_id, 
			a.product_id,
			ad.doc_key
		FROM application_documents ad
		INNER JOIN applications a ON a.id = ad.application_id
		WHERE ad.id = @0`,
		[documentId]
	);
}

/**
 * Get application documents with content
 * @param applicationId - Application ID
 * @param isAgentApplication - Whether this is an agent application (DEPRECATED: always uses unified table)
 * @returns Array of document rows with doc_key, file_path, file_content, mime_type
 */
export async function getApplicationDocumentsWithContent(applicationId: number, isAgentApplication: boolean = false) {
	// Always use unified application_documents table
	return runQuery<any>(
		`SELECT doc_key, file_path, file_content, mime_type FROM application_documents WHERE application_id=@0`,
		[applicationId]
	);
}

/**
 * Check OCR record document type (agent vs regular)
 * @param applicationDocumentId - Application document ID
 * @returns OCR record with FK columns
 */
export async function checkOcrDocumentType(applicationDocumentId: number) {
  return runQuery<any>(
    'SELECT agent_application_document_id, application_document_id FROM document_ocr WHERE agent_application_document_id=@0 OR application_document_id=@0',
    [applicationDocumentId]
  );
}

/**
 * Update OCR status to PROCESSING
 * @param fkColumn - FK column name (agent_application_document_id or application_document_id)
 * @param documentId - Document ID
 * @returns Update result
 */
export async function updateOcrStatusToProcessing(fkColumn: string, documentId: number) {
  return runQuery<any>(
    `UPDATE document_ocr SET status=@0, updated_at=GETUTCDATE() WHERE ${fkColumn}=@1 AND status=@2`,
    ['PROCESSING', documentId, 'PENDING']
  );
}

/**
 * Get document for OCR processing
 * @param tableName - Table name (application_documents or agent_application_documents)
 * @param documentId - Document ID
 * @returns Document row with id, doc_key, file_path, file_content, mime_type, application_id
 */
export async function getDocumentForOcrProcessing(tableName: string, documentId: number) {
  return runQuery<any>(
    `SELECT id, doc_key, file_path, file_content, mime_type, application_id FROM ${tableName} WHERE id=@0`,
    [documentId]
  );
}

/**
 * Update OCR S3 reference
 * @param fkColumn - FK column name
 * @param documentId - Document ID
 * @param bucket - S3 bucket name
 * @param key - S3 key
 * @returns Update result
 */
export async function updateOcrS3Reference(fkColumn: string, documentId: number, bucket: string, key: string) {
  return runQuery<any>(
    `UPDATE document_ocr SET s3_bucket=@0, s3_key=@1 WHERE ${fkColumn}=@2`,
    [bucket, key, documentId]
  );
}

/**
 * Update OCR job ID
 * @param fkColumn - FK column name
 * @param documentId - Document ID
 * @param jobId - Textract job ID
 * @returns Update result
 */
export async function updateOcrJobId(fkColumn: string, documentId: number, jobId: string) {
  return runQuery<any>(
    `UPDATE document_ocr SET job_id=@0 WHERE ${fkColumn}=@1`,
    [jobId, documentId]
  );
}

/**
 * Update OCR with extraction results
 * @param fkColumn - FK column name
 * @param documentId - Document ID
 * @param status - Status (COMPLETED, FAILED)
 * @param pageCount - Number of pages
 * @param text - Extracted text
 * @param kvPairs - Key-value pairs JSON
 * @param queryResults - Query results JSON
 * @param features - Features JSON
 * @returns Update result
 */
export async function updateOcrExtractionResults(
  fkColumn: string,
  documentId: number,
  status: string,
  pageCount: number | null,
  text: string | null,
  kvPairs: string | null,
  queryResults: string | null,
  features: string | null
) {
  return runQuery<any>(
    `UPDATE document_ocr
     SET status=@0,
         page_count=@1,
         text=@2,
         kv_pairs=@3,
         query_results=@4,
         features=@5,
         processed_at=GETUTCDATE(),
         updated_at=GETUTCDATE()
     WHERE ${fkColumn}=@6`,
    [status, pageCount, text, kvPairs, queryResults, features, documentId]
  );
}

/**
 * Update OCR status to FAILED
 * @param fkColumn - FK column name
 * @param documentId - Document ID
 * @param errorMessage - Error message
 * @returns Update result
 */
export async function updateOcrStatusToFailed(fkColumn: string, documentId: number, errorMessage: string) {
  return runQuery<any>(
    `UPDATE document_ocr
     SET status=@0,
         error_message=@1,
         processed_at=GETUTCDATE(),
         updated_at=GETUTCDATE()
     WHERE ${fkColumn}=@2`,
    ['FAILED', errorMessage, documentId]
  );
}

/**
 * Get OCR records by application document ID with full details
 * @param documentId - Application document ID
 * @returns Array of OCR records
 */
export async function getOcrRecordsByDocumentId(documentId: number) {
  return runQuery<any>(
    `SELECT id, application_document_id, textract_mode, status, job_id,
            page_count, text, kv_pairs, query_results, error_message,
            processed_at, created_at, updated_at
     FROM document_ocr
     WHERE application_document_id=@0`,
    [documentId]
  );
}

/**
 * Get OCR record by ID with mode and queries
 * @param ocrId - OCR record ID
 * @returns OCR record with id, application_document_id, textract_mode, queries
 */
export async function getOcrRecordWithQueries(ocrId: number) {
  return runQuery<any>(
    'SELECT id, application_document_id, textract_mode, queries FROM document_ocr WHERE id=@0',
    [ocrId]
  );
}

/**
 * Reset OCR to PENDING status
 * @param ocrId - OCR record ID
 * @returns Update result
 */
export async function resetOcrToPending(ocrId: number) {
  return runQuery<any>(
    `UPDATE document_ocr
     SET status=@0, error_message=NULL, job_id=NULL, updated_at=GETUTCDATE()
     WHERE id=@1`,
    ['PENDING', ocrId]
  );
}

/**
 * Check if OCR record exists
 * @param fkColumn - FK column name
 * @param documentId - Document ID
 * @returns OCR record if exists
 */
export async function checkOcrRecordExists(fkColumn: string, documentId: number) {
  return runQuery<Array<{ id: number; status: string }>>(
    `SELECT id, status FROM document_ocr WHERE ${fkColumn}=@0`,
    [documentId]
  );
}

/**
 * Insert OCR record
 * @param documentId - Document ID
 * @param mode - Textract mode
 * @param status - Initial status
 * @param queries - Queries JSON string
 * @param docKey - Document key
 * @param isAgent - Is agent document
 * @returns Insert result with id
 */
export async function insertOcrRecord(
  documentId: number,
  mode: string,
  status: string,
  queries: string | null,
  docKey: string | null,
  isAgent: boolean,
  applicationId?: number | null
) {
  const fkColumn = isAgent ? 'agent_application_document_id' : 'application_document_id';
  const insertQuery = `INSERT INTO document_ocr (${fkColumn}, textract_mode, status, queries, doc_key, application_id, created_at, updated_at)
       OUTPUT INSERTED.id
       VALUES (@0, @1, @2, @3, @4, @5, GETUTCDATE(), GETUTCDATE())`;
  return runQuery<any>(insertQuery, [documentId, mode, status, queries, docKey, applicationId ?? null]);
}

/**
 * Get application ID from document
 * @param documentId - Application document ID
 * @returns Document row with application_id
 */
export async function getApplicationIdFromDocument(documentId: number) {
  return runQuery<any>(
    'SELECT TOP 1 application_id FROM application_documents WHERE id=@0',
    [documentId]
  );
}

/**
 * Check if OCR review exists for application
 * @param applicationId - Application ID
 * @returns Review record if exists
 */
export async function checkOcrReviewExists(applicationId: number) {
  return runQuery<any>(
    'SELECT TOP 1 id FROM application_ocr_reviews WHERE application_id=@0',
    [applicationId]
  );
}

/**
 * Get document OCR ID by application document ID
 * @param documentId - Application document ID
 * @returns OCR record with id
 */
export async function getDocumentOcrIdByDocId(documentId: number) {
  return runQuery<any>(
    'SELECT TOP 1 id FROM document_ocr WHERE application_document_id=@0',
    [documentId]
  );
}

/**
 * Create OCR review record
 * @param applicationId - Application ID
 * @param documentOcrId - Document OCR ID
 * @param reviewStatus - Review status
 * @param confidenceScore - Confidence score
 * @param originalData - Original data JSON string
 * @returns Insert result
 */
export async function createOcrReview(
  applicationId: number,
  documentOcrId: number,
  reviewStatus: string,
  confidenceScore: number,
  originalData: string
) {
  return runQuery<any>(
    `INSERT INTO application_ocr_reviews
     (application_id, document_ocr_id, review_status, confidence_score, original_data, created_at, updated_at)
     VALUES (@0, @1, @2, @3, @4, GETUTCDATE(), GETUTCDATE())`,
    [applicationId, documentOcrId, reviewStatus, confidenceScore, originalData]
  );
}

/**
 * Get document by application ID and doc key
 * @param applicationId - Application ID
 * @param docKey - Document key
 * @returns Document row with id
 */
export async function getDocumentByAppIdAndKey(applicationId: number, docKey: string) {
  return runQuery<any>(
    'SELECT TOP 1 id FROM application_documents WHERE application_id=@0 AND doc_key=@1',
    [applicationId, docKey]
  );
}

/**
 * Get OCR query results by document ID
 * @param documentId - Application document ID
 * @returns OCR record with query_results, status
 */
export async function getOcrQueryResults(documentId: number) {
  return runQuery<any>(
    'SELECT TOP 1 query_results, status FROM document_ocr WHERE application_document_id=@0',
    [documentId]
  );
}

/**
 * Insert application document (with file_content)
 */
export async function insertApplicationDocumentWithContent(params: {
	applicationId: number;
	docKey: string;
	filePath: string | null;
	fileContent: Buffer;
	mimeType: string;
	sizeBytes: number;
}): Promise<{ id: number }[]> {
	return runQuery<any>(
		`INSERT INTO application_documents (application_id, doc_key, file_path, file_content, mime_type, size_bytes) OUTPUT INSERTED.id
		VALUES (@0, @1, @2, @3, @4, @5)`,
		[params.applicationId, params.docKey, params.filePath, params.fileContent as any, params.mimeType, params.sizeBytes]
	);
}

/**
 * Insert application document (without file_content - S3 reference only)
 */
export async function insertApplicationDocument(params: {
	applicationId: number;
	docKey: string;
	filePath: string | null;
	mimeType: string;
	sizeBytes: number;
}): Promise<{ id: number }[]> {
	return runQuery<any>(
		`INSERT INTO application_documents (application_id, doc_key, file_path, mime_type, size_bytes) OUTPUT INSERTED.id
		VALUES (@0, @1, @2, @3, @4)`,
		[params.applicationId, params.docKey, params.filePath, params.mimeType, params.sizeBytes]
	);
}

/**
 * Update application document (with file_content)
 */
export async function updateApplicationDocumentWithContent(params: {
	documentId: number;
	filePath: string | null;
	fileContent: Buffer;
	mimeType: string;
	sizeBytes: number;
}): Promise<void> {
	return runQuery<void>(
		`UPDATE application_documents SET file_path=@1, file_content=@2, mime_type=@3, size_bytes=@4 WHERE id=@0`,
		[params.documentId, params.filePath, params.fileContent as any, params.mimeType, params.sizeBytes]
	);
}

/**
 * Update application document (without file_content - S3 reference only)
 */
export async function updateApplicationDocument(params: {
	documentId: number;
	filePath: string | null;
	mimeType: string;
	sizeBytes: number;
}): Promise<void> {
	return runQuery<void>(
		`UPDATE application_documents SET file_path=@1, mime_type=@2, size_bytes=@3 WHERE id=@0`,
		[params.documentId, params.filePath, params.mimeType, params.sizeBytes]
	);
}

/**
 * Check if application document exists by application_id and doc_key
 */
export async function checkApplicationDocumentExistsByKey(applicationId: number, docKey: string): Promise<any[]> {
	return runQuery<any>(
		`SELECT TOP 1 id FROM application_documents WHERE application_id=@0 AND doc_key=@1`,
		[applicationId, docKey]
	);
}

/**
 * Get application documents with file_path by doc_key (for replace-before-insert)
 */
/**
 * Get application documents for download package
 */
export async function getApplicationDocumentsForDownload(applicationId: number | string): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT doc_key, file_path, mime_type, size_bytes FROM application_documents WHERE application_id=@0`,
		[applicationId]
	);
}

/**
 * Get application documents with file_path by doc_key (for replace-before-insert)
 */
export async function getApplicationDocumentsByDocKey(applicationId: number, docKey: string): Promise<Array<{ id: number; file_path: string }>> {
	return runQuery<any>(
		`SELECT id, file_path FROM application_documents WHERE application_id=@0 AND doc_key=@1`,
		[applicationId, docKey]
	);
}

/**
 * Delete application documents by application_id and doc_key
 */
export async function deleteApplicationDocumentsByDocKey(applicationId: number, docKey: string): Promise<void> {
	await runQuery<void>(
		`DELETE FROM application_documents WHERE application_id=@0 AND doc_key=@1`,
		[applicationId, docKey]
	);
}

/**
 * Insert application document with file_content (for PDF documents)
 */
export async function insertApplicationDocumentPdf(params: {
	applicationId: number;
	docKey: string;
	filePath: string;
	sizeBytes: number;
	mimeType: string;
	fileContent: Buffer;
}): Promise<void> {
	await runQuery<void>(
		`INSERT INTO application_documents (application_id, doc_key, file_path, size_bytes, mime_type, file_content)
		 VALUES (@0, @1, @2, @3, @4, @5)`,
		[params.applicationId, params.docKey, params.filePath, params.sizeBytes, params.mimeType, params.fileContent as any]
	);
}

/**
 * Get document OCR by FK column (for deletion)
 */
export async function getDocumentOcrByFkColumn(fkColumn: string, documentId: number): Promise<any[]> {
	return runQuery<any>(
		`SELECT id FROM document_ocr WHERE ${fkColumn}=@0`,
		[documentId]
	);
}

/**
 * Delete income verifications by document OCR ID
 */
export async function deleteIncomeVerificationsByOcrId(documentOcrId: number): Promise<void> {
	return runQuery<void>(
		`DELETE FROM income_verifications WHERE document_ocr_id=@0`,
		[documentOcrId]
	);
}

/**
 * Delete document OCR by ID
 */
export async function deleteDocumentOcrById(ocrId: number): Promise<void> {
	return runQuery<void>(
		`DELETE FROM document_ocr WHERE id=@0`,
		[ocrId]
	);
}

/**
 * Get document OCR status by application document ID
 */
export async function getDocumentOcrStatusByDocId(documentId: number): Promise<any[]> {
	return runQuery<any>(
		`SELECT TOP 1 id, status FROM document_ocr WHERE application_document_id=@0`,
		[documentId]
	);
}

/**
 * Get application documents with OCR for integration
 */
export async function getApplicationDocumentsWithOcr(applicationId: number): Promise<any[]> {
	return runQuery<any>(
		`SELECT
			ad.id as document_id,
			ad.doc_key,
			ad.mime_type,
			ad.created_at as uploaded_at,
			ocr.id as ocr_id,
			ocr.status as ocr_status,
			ocr.textract_mode,
			ocr.processed_at,
			ocr.error_message
		FROM application_documents ad
		LEFT JOIN document_ocr ocr ON ocr.application_document_id = ad.id
		WHERE ad.application_id=@0
		ORDER BY ad.created_at DESC`,
		[applicationId]
	);
}

/**
 * Check if application document exists by ID and application_id (for authorization)
 */
export async function checkApplicationDocumentExistsByIdAndAppId(documentId: number, applicationId: number): Promise<any[]> {
	return runQuery<any>(
		`SELECT TOP 1 id, doc_key FROM application_documents WHERE id=@0 AND application_id=@1`,
		[documentId, applicationId]
	);
}

/**
 * Mark OCR records as superseded for an application
 * @param applicationId - Application ID
 * @param docKeys - Optional array of doc_keys to filter
 * @returns Number of rows affected
 */
export async function supersedeOcrRecords(
  applicationId: number,
  docKeys?: string[]
): Promise<{ rowsAffected: number }> {
  // First get the OCR record IDs that will be deleted
  const checkSql = `
    SELECT COUNT(*) as count
    FROM document_ocr 
    WHERE application_document_id IN (
      SELECT id FROM application_documents 
      WHERE application_id = @0
      ${docKeys && docKeys.length > 0 ? `AND doc_key IN (${docKeys.map((_, i) => `@${i + 1}`).join(',')})` : ''}
    )
  `;
  
  const params = docKeys && docKeys.length > 0 ? [applicationId, ...docKeys] : [applicationId];
  const countResult = await runQuery<any>(checkSql, params);
  const rowCount = countResult.length > 0 ? parseInt(countResult[0].count) : 0;
  
  if (rowCount > 0) {
    // First delete income_verifications that reference document_ocr (foreign key constraint)
    const deleteIncomeVerificationsSql = `
      DELETE FROM income_verifications
      WHERE document_ocr_id IN (
        SELECT ocr.id
        FROM document_ocr ocr
        JOIN application_documents ad ON ad.id = ocr.application_document_id
        WHERE ad.application_id = @0
        ${docKeys && docKeys.length > 0 ? `AND ad.doc_key IN (${docKeys.map((_, i) => `@${i + 1}`).join(',')})` : ''}
      )
    `;
    await runQuery<any>(deleteIncomeVerificationsSql, params);
    
    // Second, delete dependent OCR review records (foreign key constraint)
    const deleteReviewsSql = `
      DELETE FROM application_ocr_reviews
      WHERE document_ocr_id IN (
        SELECT ocr.id
        FROM document_ocr ocr
        JOIN application_documents ad ON ad.id = ocr.application_document_id
        WHERE ad.application_id = @0
        ${docKeys && docKeys.length > 0 ? `AND ad.doc_key IN (${docKeys.map((_, i) => `@${i + 1}`).join(',')})` : ''}
      )
    `;
    await runQuery<any>(deleteReviewsSql, params);
    
    // Finally, DELETE old OCR records to allow new PENDING records to be created
    const deleteOcrSql = `
      DELETE FROM document_ocr 
      WHERE application_document_id IN (
        SELECT id FROM application_documents 
        WHERE application_id = @0
        ${docKeys && docKeys.length > 0 ? `AND doc_key IN (${docKeys.map((_, i) => `@${i + 1}`).join(',')})` : ''}
      )
    `;
    await runQuery<any>(deleteOcrSql, params);
  }
  
  return { rowsAffected: rowCount };
}

/**
 * Delete income verifications for an application
 * @param applicationId - Application ID
 * @returns Number of rows affected
 */
export async function deleteIncomeVerifications(
  applicationId: number
): Promise<{ rowsAffected: number }> {
  // First check how many will be deleted
  const countResult = await runQuery<any>(
    `SELECT COUNT(*) as count FROM income_verifications WHERE application_id = @0`,
    [applicationId]
  );
  const rowCount = countResult.length > 0 ? parseInt(countResult[0].count) : 0;
  
  if (rowCount > 0) {
    // Perform the delete
    await runQuery<any>(
      `DELETE FROM income_verifications WHERE application_id = @0`,
      [applicationId]
    );
  }
  
  return { rowsAffected: rowCount };
}

/**
 * Get OCR statistics for an application
 * @param applicationId - Application ID
 * @returns Array of OCR records with doc_key, status, and updated_at
 */
export async function getOcrStatsByApplication(
  applicationId: number
): Promise<Array<{ doc_key: string; status: string; updated_at: Date }>> {
  return runQuery<any>(
    `SELECT 
      ad.doc_key,
      ocr.status,
      ocr.updated_at
    FROM document_ocr ocr
    JOIN application_documents ad ON ad.id = ocr.application_document_id
    WHERE ad.application_id = @0
    ORDER BY ocr.created_at DESC`,
    [applicationId]
  );
}

/**
 * Get uploaded application documents by application ID and doc keys
 * Used for OCR triggering
 */
export async function getApplicationDocumentsByKeys(
	applicationId: number,
	docKeys: string[]
): Promise<any[]> {
	if (!docKeys.length) return [];
	const placeholders = docKeys.map((_, i) => `@${i + 1}`).join(',');
	return runQuery<any[]>(
		`SELECT id, doc_key FROM application_documents WHERE application_id=@0 AND doc_key IN (${placeholders})`,
		[applicationId, ...docKeys]
	);
}

/**
 * Get KYC-related application documents (selfie, id_front, id_back, id_hold)
 * Used for certificate generation
 */
export async function getKycApplicationDocuments(applicationId: number): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT doc_key as [key], doc_key as label, mime_type as mimeType
		 FROM application_documents
		 WHERE application_id=@0 AND doc_key IN ('selfie','id_front','id_back','id_hold')`,
		[applicationId]
	);
}
