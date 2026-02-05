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

