import { QueryRunner } from 'typeorm';
import { runQuery } from './base';

/**
 * Get KYC reviews by status
 * @param status - Review status (PENDING, APPROVED, REJECTED)
 * @param limit - Maximum number of results
 * @param offset - Offset for pagination
 * @returns Array of review rows with user_id
 */
export async function getKycReviewsByStatus(
	status: string,
	limit: number = 200,
	offset: number = 0
) {
	return runQuery<any>(
		`SELECT kr.*, ks.user_id
		 FROM kyc_reviews kr
		 LEFT JOIN kyc_sessions ks ON ks.id = kr.kyc_session_id
		 WHERE kr.review_status = @0
		 ORDER BY kr.updated_at DESC
		 OFFSET @1 ROWS FETCH NEXT @2 ROWS ONLY`,
		[status, offset, limit]
	);
}

/**
 * Check if KYC review exists for a session
 */
export async function checkKycReviewExists(kycSessionId: number, runner?: QueryRunner): Promise<any[]> {
	return runQuery<any[]>('SELECT TOP 1 id FROM kyc_reviews WHERE kyc_session_id=@0', [kycSessionId], runner);
}

/**
 * Update existing KYC review
 */
export async function updateKycReview(
	kycSessionId: number,
	reviewType: string,
	riskLevel: string | null,
	notes: string | null,
	runner?: QueryRunner
): Promise<void> {
	await runQuery<any>(
		`UPDATE kyc_reviews 
		 SET review_type=@1, risk_level=@2, review_notes=@3, updated_at=GETUTCDATE() 
		 WHERE kyc_session_id=@0`,
		[kycSessionId, reviewType, riskLevel, notes],
		runner
	);
}

/**
 * Insert new KYC review
 */
export async function insertKycReview(
	kycSessionId: number,
	reviewStatus: string,
	reviewType: string,
	riskLevel: string | null,
	notes: string | null,
	runner?: QueryRunner
): Promise<any[]> {
	return runQuery<any[]>(
		`INSERT INTO kyc_reviews 
		 (kyc_session_id, review_status, review_type, risk_level, review_notes) 
		 OUTPUT INSERTED.id
		 VALUES (@0, @1, @2, @3, @4)`,
		[kycSessionId, reviewStatus, reviewType, riskLevel, notes],
		runner
	);
}

/**
 * Update KYC review decision
 */
export async function updateKycReviewDecision(
	kycSessionId: number,
	status: string,
	reviewerId: string,
	reason: string | null,
	notes: string | null,
	runner?: QueryRunner
): Promise<void> {
	await runQuery<any>(
		`UPDATE kyc_reviews 
		 SET review_status=@1, reviewer_id=@2, decision_reason=@3, review_notes=@4, 
		     reviewed_at=GETUTCDATE(), updated_at=GETUTCDATE() 
		 WHERE kyc_session_id=@0`,
		[kycSessionId, status, reviewerId, reason, notes],
		runner
	);
}

/**
 * Resolve a risk event
 */
export async function resolveRiskEvent(
	riskEventId: number,
	resolvedBy: string,
	runner?: QueryRunner
): Promise<void> {
	await runQuery<any>(
		`UPDATE risk_events 
		 SET resolved=1, resolved_at=GETUTCDATE(), resolved_by=@1 
		 WHERE id=@0`,
		[riskEventId, resolvedBy],
		runner
	);
}

/**
 * Count recent failed KYC attempts for a user
 */
export async function countRecentFailedAttempts(userId: string, windowHours: number): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT COUNT(*) as count 
		 FROM kyc_sessions 
		 WHERE user_id=@0 
		   AND status='FAILED' 
		   AND created_at >= DATEADD(HOUR, -@1, GETUTCDATE())`,
		[userId, windowHours]
	);
}

/**
 * Check for duplicate identity usage
 */
export async function checkDuplicateIdentity(idNumber: string, excludeUserId?: string): Promise<any[]> {
	if (excludeUserId) {
		return runQuery<any[]>(
			`SELECT DISTINCT i.kyc_session_id, ks.user_id 
			 FROM identities i
			 INNER JOIN kyc_sessions ks ON ks.id = i.kyc_session_id
			 WHERE i.id_number=@0 AND ks.user_id != @1`,
			[idNumber, excludeUserId]
		);
	}
	return runQuery<any[]>(
		`SELECT DISTINCT i.kyc_session_id, ks.user_id 
		 FROM identities i
		 INNER JOIN kyc_sessions ks ON ks.id = i.kyc_session_id
		 WHERE i.id_number=@0`,
		[idNumber]
	);
}

/**
 * Get pending reviews sorted by risk level
 */
export async function getPendingReviews(limit: number): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT TOP (@1)
		   kr.id, kr.kyc_session_id, kr.user_id, kr.review_type, kr.risk_level,
		   kr.review_notes, kr.created_at,
		   ks.status as session_status, ks.document_type
		 FROM kyc_reviews kr
		 LEFT JOIN kyc_sessions ks ON ks.id = kr.kyc_session_id
		 WHERE kr.review_status = @0
		 ORDER BY 
		   CASE kr.risk_level 
		     WHEN 'CRITICAL' THEN 1
		     WHEN 'HIGH' THEN 2
		     WHEN 'MEDIUM' THEN 3
		     WHEN 'LOW' THEN 4
		     ELSE 5
		   END,
		   kr.created_at ASC`,
		['PENDING', limit]
	);
}

/**
 * Get unresolved high-risk events
 */
export async function getUnresolvedHighRiskEvents(limit: number): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT TOP (@1)
		   id, user_id, kyc_session_id, event_type, risk_level, risk_score,
		   description, source, metadata, created_at
		 FROM risk_events
		 WHERE resolved = 0
		   AND risk_level IN ('HIGH', 'CRITICAL')
		 ORDER BY 
		   CASE risk_level 
		     WHEN 'CRITICAL' THEN 1
		     WHEN 'HIGH' THEN 2
		     ELSE 3
		   END,
		   created_at ASC`,
		[limit]
	);
}

/**
 * Insert risk event
 * @param params - Risk event parameters
 * @param runner - Optional query runner for transactions
 * @returns Inserted row with id
 */
export async function insertRiskEvent(params: {
	kycSessionId: number | string;
	eventType: string;
	riskLevel: string;
	riskScore: number;
	description: string;
	source: string;
	metadata: string | null;
}, runner?: QueryRunner) {
	return runQuery<any>(
		`INSERT INTO risk_events (kyc_session_id, event_type, risk_level, risk_score, description, source, metadata)
		 OUTPUT INSERTED.id
		 VALUES (@0, @1, @2, @3, @4, @5, @6)`,
		[
			params.kycSessionId,
			params.eventType,
			params.riskLevel,
			params.riskScore,
			params.description,
			params.source,
			params.metadata,
		],
		runner
	);
}

