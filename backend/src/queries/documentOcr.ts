import { runQuery } from './base';
import type { QueryRunner } from 'typeorm';

/**
 * Insert a document OCR result record
 */
export async function insertDocumentOcrResult(params: {
	applicationDocumentId: number;
	textractMode: string;
	pageCount: number | null;
	text: string | null;
	kvPairs: string | null;
	features: string | null;
}): Promise<void> {
	await runQuery<any>(
		`INSERT INTO document_ocr (application_document_id, textract_mode, page_count, text, kv_pairs, features)
		 VALUES (@0, @1, @2, @3, @4, @5)`,
		[
			params.applicationDocumentId,
			params.textractMode,
			params.pageCount,
			params.text,
			params.kvPairs,
			params.features,
		]
	);
}

/**
 * Get document OCR record by application document ID
 */
export async function getDocumentOcrByApplicationDocumentId(
	applicationDocumentId: number
): Promise<any[]> {
	return runQuery<any[]>(
		'SELECT TOP 1 * FROM document_ocr WHERE application_document_id = @0 ORDER BY created_at DESC',
		[applicationDocumentId]
	);
}

/**
 * Check if document OCR record exists for a document (by FK column)
 */
export async function checkDocumentOcrExists(
	applicationDocumentId: number,
	isAgentDocument: boolean = false
): Promise<any[]> {
	const fkColumn = isAgentDocument ? 'agent_application_document_id' : 'application_document_id';
	return runQuery<any[]>(
		`SELECT id FROM document_ocr WHERE ${fkColumn}=@0`,
		[applicationDocumentId]
	);
}

/**
 * Insert document OCR record for text extraction (PROCESSING status)
 */
export async function insertDocumentOcrForTextExtraction(
	applicationDocumentId: number,
	isAgentDocument: boolean,
	docKey: string | null,
	applicationId: number | null
): Promise<any[]> {
	const fkColumn = isAgentDocument ? 'agent_application_document_id' : 'application_document_id';
	return runQuery<any[]>(
		`INSERT INTO document_ocr 
		 (${fkColumn}, textract_mode, status, doc_key, application_id, created_at, updated_at)
		 OUTPUT INSERTED.id
		 VALUES (@0, @1, @2, @3, @4, GETUTCDATE(), GETUTCDATE())`,
		[applicationDocumentId, 'DETECT_TEXT', 'PROCESSING', docKey, applicationId]
	);
}

/**
 * Update document OCR to COMPLETED with text content
 */
export async function updateDocumentOcrCompleted(
	ocrId: number,
	pageCount: number,
	text: string
): Promise<void> {
	await runQuery<any>(
		`UPDATE document_ocr 
		 SET status=@0, page_count=@1, text=@2, processed_at=GETUTCDATE(), updated_at=GETUTCDATE()
		 WHERE id=@3`,
		['COMPLETED', pageCount, text, ocrId]
	);
}

/**
 * Update document OCR to FAILED by FK column (for text extraction errors)
 */
export async function updateDocumentOcrFailedByFk(
	applicationDocumentId: number,
	isAgentDocument: boolean,
	errorMessage: string
): Promise<void> {
	const fkColumn = isAgentDocument ? 'agent_application_document_id' : 'application_document_id';
	await runQuery<any>(
		`UPDATE document_ocr 
		 SET status=@0, error_message=@1, processed_at=GETUTCDATE(), updated_at=GETUTCDATE()
		 WHERE ${fkColumn}=@2`,
		['FAILED', errorMessage, applicationDocumentId]
	);
}

/**
 * Get document OCR status by document ID (supports both regular and agent document FKs)
 */
export async function getDocumentOcrStatusByDocumentId(
	applicationDocumentId: number,
	isAgentDocument: boolean = false
): Promise<any[]> {
	const fkColumn = isAgentDocument ? 'agent_application_document_id' : 'application_document_id';
	return runQuery<any[]>(
		`SELECT TOP 1 status FROM document_ocr WHERE ${fkColumn}=@0`,
		[applicationDocumentId]
	);
}

/**
 * Update document OCR to FAILED status (guarded: won't overwrite existing FAILED)
 */
export async function updateDocumentOcrFailed(
	applicationDocumentId: number,
	isAgentDocument: boolean,
	errorMessage: string
): Promise<void> {
	const fkColumn = isAgentDocument ? 'agent_application_document_id' : 'application_document_id';
	await runQuery<any>(
		`UPDATE document_ocr SET status='FAILED', error_message=@0, processed_at=GETUTCDATE(), updated_at=GETUTCDATE() WHERE ${fkColumn}=@1 AND status != 'FAILED'`,
		[errorMessage, applicationDocumentId]
	);
}

/**
 * Update document OCR to FAILED (final — only if not yet COMPLETED or FAILED)
 */
export async function updateDocumentOcrFailedFinal(
	applicationDocumentId: number,
	isAgentDocument: boolean,
	errorMessage: string
): Promise<void> {
	const fkColumn = isAgentDocument ? 'agent_application_document_id' : 'application_document_id';
	await runQuery<any>(
		`UPDATE document_ocr SET status='FAILED', error_message=@0, processed_at=GETUTCDATE(), updated_at=GETUTCDATE() WHERE ${fkColumn}=@1 AND status NOT IN ('COMPLETED', 'FAILED')`,
		[errorMessage, applicationDocumentId]
	);
}

/**
 * Get all document OCR jobs in PROCESSING status with a job_id (for textract polling)
 */
export async function getProcessingDocumentOcrJobs(maxAgeHours: number): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT id, application_document_id, job_id, textract_mode, queries, created_at, doc_key, application_id, s3_bucket, s3_key
		 FROM document_ocr
		 WHERE status = 'PROCESSING'
		   AND job_id IS NOT NULL
		   AND created_at > DATEADD(hour, -@0, GETUTCDATE())
		 ORDER BY created_at ASC`,
		[maxAgeHours]
	);
}

/**
 * Update document OCR record with completed results from Textract
 */
export async function updateDocumentOcrCompletedWithResults(
	jobId: number,
	pageCount: number,
	text: string | null,
	kvPairs: string | null,
	queryResults: string | null,
	features: string | null
): Promise<void> {
	await runQuery<any>(
		`UPDATE document_ocr
		 SET status = 'COMPLETED',
		     page_count = @0,
		     text = @1,
		     kv_pairs = @2,
		     query_results = @3,
		     features = @4,
		     processed_at = GETUTCDATE(),
		     updated_at = GETUTCDATE()
		 WHERE id = @5`,
		[pageCount, text, kvPairs, queryResults, features, jobId]
	);
}

/**
 * Update document OCR record with failed status
 */
export async function updateDocumentOcrJobFailed(jobId: number, errorMessage: string): Promise<void> {
	await runQuery<any>(
		`UPDATE document_ocr
		 SET status = 'FAILED',
		     error_message = @0,
		     processed_at = GETUTCDATE(),
		     updated_at = GETUTCDATE()
		 WHERE id = @1`,
		[errorMessage, jobId]
	);
}

/**
 * Update document OCR status/result
 */
export async function updateDocumentOcrStatus(
	ocrId: number,
	status: string,
	runner?: QueryRunner
): Promise<void> {
	await runQuery<any>(
		'UPDATE document_ocr SET status = @0, updated_at = GETUTCDATE() WHERE id = @1',
		[status, ocrId],
		runner
	);
}
