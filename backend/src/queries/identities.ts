import { QueryRunner } from 'typeorm';
import { runQuery, SqlParams } from './base';

/**
 * Get identity by user ID
 * @param userId - User ID
 * @returns Identity row with id
 */
export async function getIdentityByUserId(userId: string | number) {
  return runQuery<any>(
    'SELECT TOP 1 id FROM identities WHERE user_id=@0',
    [userId]
  );
}

/**
 * Get identity by KYC session ID (all fields)
 * @param sessionId - KYC session ID
 * @returns Array of identity rows ordered by id DESC
 */
export async function getIdentityBySessionId(sessionId: number | string) {
  return runQuery<any>(
    'SELECT * FROM identities WHERE kyc_session_id=@0 ORDER BY id DESC',
    [sessionId]
  );
}

/**
 * Get identity by KYC session ID (formatted fields)
 * @param sessionId - KYC session ID
 * @returns Identity row with formatted field names (surname, first_names, id_type, etc.)
 */
export async function getIdentityFormattedBySessionId(sessionId: number | string) {
  return runQuery<any>(
    `SELECT TOP 1 last_name AS surname, first_name AS first_names, id_type, id_number, date_of_birth AS dob, nationality AS country, sex AS gender FROM identities WHERE kyc_session_id=@0`,
    [sessionId]
  );
}

/**
 * Get identity details by user ID (full fields for agent client management)
 */
export async function getIdentityDetailsByUserId(userId: number | string): Promise<any[]> {
	return runQuery<any>(
		`SELECT TOP 1
			title,
			first_name,
			middle_name,
			last_name,
			date_of_birth,
			sex,
			nationality,
			place_of_birth,
			country_of_birth,
			residence_status,
			marital_status,
			married_in_community_of_property,
			spouse_first_name,
			spouse_last_name,
			spouse_id_number,
			spouse_date_of_birth,
			id_type,
			id_number,
			cis_number,
			verification_source,
			verified_at,
			extracted_data_json
		FROM identities
		WHERE user_id = @0
		ORDER BY created_at DESC`,
		[userId]
	);
}

/**
 * Get identity for integration (with formatted field names)
 */
export async function getIdentityForIntegration(userId: number | string): Promise<any[]> {
	return runQuery<any>(
		`SELECT TOP 1 
			last_name AS surname, 
			first_name AS first_names, 
			middle_name, 
			title, 
			id_type, 
			id_number, 
			date_of_birth AS dob, 
			sex AS gender, 
			nationality AS country, 
			place_of_birth, 
			country_of_birth, 
			residence_status, 
			qualification_level, 
			has_multiple_citizenships, 
			is_us_citizen, 
			has_foreign_tax_obligations, 
			compliance_details, 
			passport_issue_date, 
			passport_expiry_date, 
			passport_issue_place, 
			passport_issue_country, 
			verification_source, 
			verified_at, 
			verified_by_agent_id, 
			confidence_score, 
			marital_status, 
			married_in_community_of_property, 
			spouse_first_name, 
			spouse_last_name, 
			spouse_id_number, 
			spouse_date_of_birth, 
			kyc_session_id, 
			created_at, 
			updated_at 
		FROM identities 
		WHERE user_id=@0 
		ORDER BY id DESC`,
		[userId]
	);
}

/**
 * Get identity for profile (normalized fields)
 */
export async function getIdentityForProfile(userId: number | string): Promise<any[]> {
	return runQuery<any>(
		`SELECT TOP 1
			id, title, first_name, middle_name, last_name, date_of_birth, sex,
			nationality, place_of_birth, country_of_birth, residence_status,
			id_type, id_number, passport_issue_date, passport_expiry_date,
			passport_issue_place, passport_issue_country,
			verification_source, verified_at, confidence_score, created_at, updated_at,
			marital_status, married_in_community_of_property,
			spouse_first_name, spouse_last_name, spouse_id_number, spouse_date_of_birth,
			qualification_level, has_multiple_citizenships, is_us_citizen,
			has_foreign_tax_obligations, compliance_details
		FROM identities 
		WHERE user_id=@0
		ORDER BY created_at DESC`,
		[userId]
	);
}

/**
 * Delete all identity rows for a user (used in KYC reset).
 * Caller is responsible for NULLing kyc_session_id FK first.
 */
export async function deleteIdentityByUserId(userId: string | number, runner?: QueryRunner): Promise<void> {
	await runQuery(
		`DELETE FROM identities WHERE user_id = @0`,
		[userId],
		runner
	);
}

/**
 * Backfill Nedbank CIS number on the user's latest identity row when not yet stored.
 * No-op when `cis_number` already has a value.
 */
export async function setCisNumberIfMissing(userId: number | string, cisNumber: string): Promise<void> {
	const trimmed = cisNumber.trim();
	if (!trimmed) return;
	await runQuery(
		`UPDATE identities SET cis_number = @1, updated_at = GETUTCDATE()
		 WHERE user_id = @0 AND (cis_number IS NULL OR cis_number = N'')`,
		[userId, trimmed]
	);
}

