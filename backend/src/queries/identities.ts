import { QueryRunner } from 'typeorm';
import { runQuery, SqlParams } from './base';

/**
 * Get identity by user ID
 * @param userId - User ID
 * @returns Identity row with id
 */
export async function getIdentityByUserId(userId: string | number) {
  return runQuery<any>(
    'SELECT TOP 1 id, first_name, last_name FROM identities WHERE user_id=@0',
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

/**
 * Get full identity details for KYC prefill (all relevant identity fields)
 */
export async function getIdentityForPrefill(userId: string | number): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT title, first_name, middle_name, last_name, date_of_birth, sex,
		        nationality, place_of_birth, country_of_birth, residence_status,
		        id_type, id_number, passport_issue_date, passport_expiry_date,
		        passport_issue_place, passport_issue_country
		 FROM identities WHERE user_id = @0`,
		[userId]
	);
}

/**
 * Get identity profile fields for profile completeness check
 */
export async function getIdentityProfileByUserId(userId: string | number): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT id, first_name, last_name, middle_name, date_of_birth, sex, nationality, id_number
		 FROM identities WHERE user_id = @0`,
		[userId]
	);
}

/**
 * Partial update of identity fields using dynamic SET clause (column names only, no user data)
 */
export async function updateIdentityPartialFields(
	userId: string | number,
	setClause: string,
	params: any[],
	runner?: QueryRunner
): Promise<void> {
	await runQuery<any>(`UPDATE identities SET ${setClause} WHERE user_id = @0`, params, runner);
}

/**
 * Check if identity exists for a user by user_id
 */
export async function checkIdentityExistsByUserId(userId: string | number, runner?: QueryRunner): Promise<any[]> {
	return runQuery<any[]>('SELECT TOP 1 id, user_id FROM identities WHERE user_id=@0', [userId], runner);
}

/**
 * Check if an ID number belongs to a different user (duplicate check)
 */
export async function checkIdNumberBelongsToOtherUser(
	idNumber: string,
	userId: string | number,
	runner?: QueryRunner
): Promise<any[]> {
	return runQuery<any[]>(
		'SELECT TOP 1 user_id FROM identities WHERE id_number=@0 AND user_id != @1',
		[idNumber, userId],
		runner
	);
}

/**
 * Update identity record with dynamic fields.
 * params must include all SET values plus the identity ID as the last element.
 * whereParamIndex is the @N index for the WHERE id clause.
 */
export async function updateIdentityWithFields(
	setClause: string,
	whereParamIndex: number,
	params: any[],
	runner?: QueryRunner
): Promise<void> {
	await runQuery<any>(
		`UPDATE identities SET ${setClause} WHERE id = @${whereParamIndex}`,
		params,
		runner
	);
}

/**
 * Insert a new identity record
 */
export async function insertIdentity(
	userId: string | number,
	kycSessionId: string | null,
	data: {
		title: string | null;
		firstName: string | null;
		middleName: string | null;
		lastName: string | null;
		dateOfBirth: string | null;
		sex: string | null;
		nationality: string | null;
		placeOfBirth: string | null;
		countryOfBirth: string | null;
		residenceStatus: string | null;
		maritalStatus: string | null;
		qualificationLevel: string | null;
		marriedInCommunityOfProperty: boolean | null;
		spouseFirstName: string | null;
		spouseLastName: string | null;
		spouseIdNumber: string | null;
		spouseDateOfBirth: string | null;
		idType: string | null;
		idNumber: string | null;
		passportIssueDate: string | null;
		passportExpiryDate: string | null;
		passportIssuePlace: string | null;
		passportIssueCountry: string | null;
		hasMultipleCitizenships: boolean | null;
		isUsCitizen: boolean | null;
		hasForeignTaxObligations: boolean | null;
		complianceDetails: string | null;
	},
	verification: {
		verificationSource: string;
		verifiedAt: Date;
		verifiedByAgentId: string | null;
		confidenceScore: number | null;
		extractedDataJson: string | null;
	},
	runner?: QueryRunner
): Promise<void> {
	const now = new Date();
	await runQuery<any>(
		`INSERT INTO identities (
		   user_id, kyc_session_id, title, first_name, middle_name, last_name,
		   date_of_birth, sex, nationality, place_of_birth, country_of_birth, 
		   residence_status, marital_status, qualification_level, married_in_community_of_property,
		   spouse_first_name, spouse_last_name, spouse_id_number, spouse_date_of_birth,
		   id_type, id_number,
		   passport_issue_date, passport_expiry_date, passport_issue_place, passport_issue_country,
		   has_multiple_citizenships, is_us_citizen, has_foreign_tax_obligations, compliance_details,
		   verification_source, verified_at, verified_by_agent_id, confidence_score, 
		   extracted_data_json, created_at, updated_at
		 ) VALUES (
		   @0, @1, @2, @3, @4, @5, @6, @7, @8, @9, @10, @11, @12, @13, @14, @15, @16, @17, @18, @19, @20, @21, @22, @23, @24, @25, @26, @27, @28, @29, @30, @31, @32, @33, @34, @35
		 )`,
		[
			userId, kycSessionId,
			data.title, data.firstName, data.middleName, data.lastName,
			data.dateOfBirth, data.sex, data.nationality, data.placeOfBirth, data.countryOfBirth,
			data.residenceStatus, data.maritalStatus, data.qualificationLevel, data.marriedInCommunityOfProperty,
			data.spouseFirstName, data.spouseLastName, data.spouseIdNumber, data.spouseDateOfBirth,
			data.idType, data.idNumber,
			data.passportIssueDate, data.passportExpiryDate, data.passportIssuePlace, data.passportIssueCountry,
			data.hasMultipleCitizenships, data.isUsCitizen, data.hasForeignTaxObligations, data.complianceDetails,
			verification.verificationSource, verification.verifiedAt,
			verification.verifiedByAgentId, verification.confidenceScore, verification.extractedDataJson,
			now, now,
		],
		runner
	);
}

/**
 * Check if ID number exists (optionally excluding a user)
 */
export async function checkIdNumberExists(
	idNumber: string,
	excludeUserId?: string | number,
	runner?: QueryRunner
): Promise<any[]> {
	if (excludeUserId !== undefined) {
		return runQuery<any[]>(
			'SELECT TOP 1 1 FROM identities WHERE id_number=@0 AND user_id <> @1',
			[idNumber, excludeUserId],
			runner
		);
	}
	return runQuery<any[]>('SELECT TOP 1 1 FROM identities WHERE id_number=@0', [idNumber], runner);
}

/**
 * Get identity by application ID (via kyc_session join), ordered latest first
 */
export async function getIdentityByApplicationId(applicationId: number): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT TOP 1 i.surname, i.first_names, i.id_type, i.id_number, i.dob, i.country
		 FROM identities i
		 JOIN kyc_sessions k ON k.id = i.kyc_session_id
		 WHERE k.application_id = @0
		 ORDER BY i.id DESC`,
		[applicationId]
	);
}

