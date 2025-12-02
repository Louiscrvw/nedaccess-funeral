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
 * @param isAgentApplication - Whether this is an agent application
 * @returns Array of document rows with id, doc_key, mime_type, size_bytes, created_at
 */
export async function getApplicationDocuments(applicationId: number | string, isAgentApplication: boolean = false) {
  const table = isAgentApplication ? 'agent_application_documents' : 'application_documents';
  return runQuery<any>(
    `SELECT id, doc_key, mime_type, size_bytes, created_at FROM ${table} WHERE application_id=@0 ORDER BY created_at DESC`,
    [applicationId]
  );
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
 * Get application document by ID for content serving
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
 * Get application documents with content
 * @param applicationId - Application ID
 * @param isAgentApplication - Whether this is an agent application
 * @returns Array of document rows with doc_key, file_path, file_content, mime_type
 */
export async function getApplicationDocumentsWithContent(applicationId: number, isAgentApplication: boolean = false) {
	const table = isAgentApplication ? 'agent_application_documents' : 'application_documents';
	return runQuery<any>(
		`SELECT doc_key, file_path, file_content, mime_type FROM ${table} WHERE application_id=@0`,
		[applicationId]
	);
}

