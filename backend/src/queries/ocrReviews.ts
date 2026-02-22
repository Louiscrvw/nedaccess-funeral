import { runQuery, SqlParams } from './base';

/**
 * List OCR reviews with filters
 */
export async function listOcrReviews(params: {
	status: string;
	limit: number;
	offset: number;
}): Promise<any[]> {
	const sql = `
		SELECT 
			r.id as review_id,
			r.application_id,
			r.review_status,
			r.confidence_score,
			r.created_at,
			r.reviewed_at,
			r.reviewer_id,
			wi.current_state as application_status,
			p.name as product_name,
			p.key_slug as product_key,
			u.email as user_email
		FROM application_ocr_reviews r
		JOIN applications a ON a.id = r.application_id
		JOIN products p ON p.id = a.product_id
		JOIN users u ON u.id = a.user_id
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		WHERE r.review_status = @0
		ORDER BY r.created_at DESC
		OFFSET @1 ROWS FETCH NEXT @2 ROWS ONLY
	`;
	const queryParams: SqlParams = [params.status, params.offset, params.limit];
	return runQuery<any[]>(sql, queryParams);
}

/**
 * Count OCR reviews by status
 */
export async function countOcrReviewsByStatus(status: string): Promise<{ total: number }[]> {
	const sql = 'SELECT COUNT(*) as total FROM application_ocr_reviews WHERE review_status=@0';
	return runQuery<{ total: number }[]>(sql, [status]);
}

/**
 * Get application details for OCR review
 */
export async function getApplicationDetailsForOcrReview(applicationId: number): Promise<any[]> {
	const sql = `
		SELECT TOP 1
			a.id,
			a.user_id,
			a.product_id,
			wi.current_state as status,
			p.name as product_name,
			p.key_slug as product_key,
			u.email as user_email
		FROM applications a
		JOIN products p ON p.id = a.product_id
		JOIN users u ON u.id = a.user_id
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		WHERE a.id=@0
	`;
	return runQuery<any[]>(sql, [applicationId]);
}

/**
 * Get OCR review by application ID
 */
export async function getOcrReviewByApplicationId(applicationId: number): Promise<any[]> {
	const sql = `
		SELECT TOP 1
			id,
			document_ocr_id,
			review_status,
			confidence_score,
			reviewer_id,
			review_notes,
			original_data,
			corrected_data,
			reviewed_at,
			created_at
		FROM application_ocr_reviews
		WHERE application_id=@0
		ORDER BY created_at DESC
	`;
	return runQuery<any[]>(sql, [applicationId]);
}

/**
 * Get OCR review by application ID (for update - id and document_ocr_id)
 */
export async function getOcrReviewForUpdate(applicationId: number): Promise<any[]> {
	const sql = 'SELECT TOP 1 id, document_ocr_id FROM application_ocr_reviews WHERE application_id=@0 ORDER BY created_at DESC';
	return runQuery<any[]>(sql, [applicationId]);
}

/**
 * Get OCR documents with results for application
 */
export async function getOcrDocumentsForApplication(applicationId: number): Promise<any[]> {
	const sql = `
		SELECT 
			ad.id as document_id,
			ad.doc_key,
			ad.file_path,
			ad.mime_type,
			ocr.id as ocr_id,
			ocr.query_results,
			ocr.textract_mode,
			ocr.status,
			ocr.processed_at
		FROM application_documents ad
		JOIN document_ocr ocr ON ocr.application_document_id = ad.id
		WHERE ad.application_id=@0 AND ocr.status='COMPLETED'
	`;
	return runQuery<any[]>(sql, [applicationId]);
}

/**
 * Update OCR review
 */
export async function updateOcrReview(params: {
	reviewId: number;
	status: string;
	reviewerId: string;
	notes: string | null;
	correctedData: string | null;
}): Promise<void> {
	const sql = `
		UPDATE application_ocr_reviews
		SET review_status=@0,
			reviewer_id=@1,
			review_notes=@2,
			corrected_data=@3,
			reviewed_at=GETUTCDATE(),
			updated_at=GETUTCDATE()
		WHERE id=@4
	`;
	const queryParams: SqlParams = [params.status, params.reviewerId, params.notes, params.correctedData, params.reviewId];
	return runQuery<void>(sql, queryParams);
}

/**
 * Get OCR review statistics
 */
export async function getOcrReviewStats(): Promise<any[]> {
	const sql = `
		SELECT 
			review_status,
			COUNT(*) as count,
			AVG(confidence_score) as avg_confidence
		FROM application_ocr_reviews
		GROUP BY review_status
	`;
	return runQuery<any[]>(sql);
}

/**
 * Get average OCR review time
 */
export async function getOcrReviewAverageTime(): Promise<{ avg_minutes: number }[]> {
	const sql = `
		SELECT AVG(DATEDIFF(MINUTE, created_at, reviewed_at)) as avg_minutes
		FROM application_ocr_reviews
		WHERE reviewed_at IS NOT NULL
	`;
	return runQuery<{ avg_minutes: number }[]>(sql);
}
