import { QueryRunner } from 'typeorm';
import { runQuery, SqlParams } from './base';

/**
 * Insert liveness verification (bypass mode)
 */
export async function insertLivenessVerificationBypass(params: {
	kycSessionId: number;
	confidenceScore: number;
	confidenceThreshold: number;
}): Promise<void> {
	return runQuery<void>(
		`INSERT INTO liveness_verifications (kyc_session_id, status, confidence_score, confidence_threshold, verified_at)
		VALUES (@0, 'SUCCEEDED', @1, @2, GETUTCDATE())`,
		[params.kycSessionId, params.confidenceScore, params.confidenceThreshold]
	);
}

/**
 * Insert liveness verification (AWS session)
 */
export async function insertLivenessVerification(params: {
	kycSessionId: number;
	awsSessionId: string;
	confidenceThreshold: number;
}): Promise<void> {
	return runQuery<void>(
		`INSERT INTO liveness_verifications (kyc_session_id, aws_session_id, status, confidence_threshold)
		VALUES (@0, @1, 'IN_PROGRESS', @2)`,
		[params.kycSessionId, params.awsSessionId, params.confidenceThreshold]
	);
}

/**
 * Update liveness verification status to EXPIRED
 */
export async function updateLivenessVerificationExpired(kycSessionId: number | string): Promise<void> {
	return runQuery<void>(
		`UPDATE liveness_verifications SET status='EXPIRED', updated_at=GETUTCDATE() WHERE kyc_session_id=@0`,
		[kycSessionId]
	);
}

/**
 * Get liveness verification by KYC session ID
 */
export async function getLivenessVerificationByKycSessionId(kycSessionId: number | string): Promise<any[]> {
	return runQuery<any>(
		`SELECT TOP 1 * FROM liveness_verifications WHERE kyc_session_id=@0 ORDER BY created_at DESC`,
		[kycSessionId]
	);
}
