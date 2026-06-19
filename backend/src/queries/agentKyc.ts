import { QueryRunner } from 'typeorm';
import { runQuery } from './base';

export async function ensureClientBelongsToAgent(clientUserId: string, agentId: string) {
	return runQuery<any>(
		`SELECT TOP 1 id FROM users 
		 WHERE id = @0 AND onboarded_by_agent_id = @1`,
		[clientUserId, agentId]
	);
}

export async function insertKycDocument(params: {
	userId: string;
	docKey: string;
	filePath: string;
	mimeType: string;
	sizeBytes: number;
	captureMetaJson: string;
}) {
	return runQuery<any>(
		`INSERT INTO kyc_documents (user_id, doc_key, file_path, mime_type, size_bytes, capture_metadata)
		 OUTPUT INSERTED.id
		 VALUES (@0, @1, @2, @3, @4, @5)`,
		[
			params.userId,
			params.docKey,
			params.filePath,
			params.mimeType,
			params.sizeBytes,
			params.captureMetaJson,
		]
	);
}

export async function createKycSession(userId: string, documentType: string) {
	return runQuery<any>(
		`INSERT INTO kyc_sessions (user_id, kind, status, document_type, session_id)
		 OUTPUT INSERTED.id
		 VALUES (@0, 'KYC', 'CREATED', @1, NEWID())`,
		[userId, documentType]
	);
}

export async function attachDocumentToSession(sessionId: number, role: string, docId: number) {
	// Whitelist allowed column names to prevent SQL injection
	const allowedColumns: Record<string, string> = {
		'selfie': 'selfie_doc_id',
		'id_front': 'id_front_doc_id',
		'id_back': 'id_back_doc_id',
		'id_hold': 'id_hold_doc_id',
		'passport': 'id_front_doc_id',
	};
	
	const roleLower = role.toLowerCase();
	const column = allowedColumns[roleLower];
	
	if (!column) {
		throw new Error(`Invalid role: ${role}. Allowed roles: ${Object.keys(allowedColumns).join(', ')}`);
	}
	
	return runQuery<any>(
		`UPDATE kyc_sessions SET ${column} = @0 WHERE id = @1`,
		[docId, sessionId]
	);
}

export async function markSessionAgentVerified(sessionId: number, documentType: string, agentId?: string, runner?: QueryRunner) {
	return runQuery<any>(
		`UPDATE kyc_sessions 
		 SET 
		   document_type = @0, 
		   status = 'PASSED',
		   verification_method = 'AGENT_MANUAL',
		   agent_verified_by = @2,
		   processed_at = GETUTCDATE()
		 WHERE id = @1`,
		[documentType, sessionId, agentId || null],
		runner
	);
}

// DEPRECATED: KYC data now stored in users table directly
// This function is now a no-op as updateUserKycPassed handles everything
export async function upsertKycProfile(userId: string, expiresAt: Date, agentId: string) {
	// Data is now stored in users table via updateUserKycPassed
	// Keeping this function for backwards compatibility but it does nothing
	return Promise.resolve({ affected: 0 });
}

export async function updateUserKycPassed(userId: string, validUntil: Date, sessionId: number, runner?: QueryRunner) {
	return runQuery<any>(
		`UPDATE users 
		 SET 
		   kyc_status = 'PASSED',
		   kyc_passed_at = GETUTCDATE(),
		   kyc_valid_until = @0,
		   last_kyc_session_id = @1
		 WHERE id = @2`,
		[validUntil, sessionId, userId],
		runner
	);
}

export async function getUserEmail(userId: string) {
	return runQuery<any>(`SELECT TOP 1 email FROM users WHERE id = @0`, [userId]);
}

export async function setSessionPassed(sessionId: number, runner?: QueryRunner) {
	return runQuery<any>(`UPDATE kyc_sessions SET status = 'PASSED' WHERE id = @0`, [sessionId], runner);
}

export async function getKycProfile(userId: string) {
	// Now reads from users table instead of kyc_profiles
	return runQuery<any>(
		`SELECT TOP 1 kyc_passed_at as verified_at, kyc_valid_until as expires_at
		 FROM users
		 WHERE id = @0`,
		[userId]
	);
}

export async function getLatestPassedSession(userId: string) {
	return runQuery<any>(
		`SELECT TOP 1 id 
		 FROM kyc_sessions 
		 WHERE user_id = @0 AND status='PASSED'
		 ORDER BY updated_at DESC`,
		[userId]
	);
}

/**
 * Verify temp upload belongs to client
 */
export async function verifyTempUploadBelongsToClient(tempId: number, userId: number | string): Promise<any[]> {
	return runQuery<any>(
		`SELECT TOP 1 id FROM kyc_documents WHERE id=@0 AND user_id=@1 AND doc_key=@2`,
		[tempId, userId, 'temp_upload']
	);
}

/**
 * Verify multiple temp uploads exist (for pre-flight check before advancing wizard step)
 */
export async function verifyTempUploadsByIds(tempIds: number[]): Promise<{ id: number }[]> {
	if (tempIds.length === 0) return [];
	const placeholders = tempIds.map((_, i) => `@${i}`).join(', ');
	return runQuery<any>(
		`SELECT id FROM kyc_documents WHERE id IN (${placeholders}) AND doc_key = 'temp_upload'`,
		tempIds
	);
}

/**
 * Delete all temp uploads for a client+role so a replacement becomes the sole entry
 */
export async function deleteTempUploadsByUserAndRole(userId: number | string, role: string): Promise<void> {
	await runQuery<any>(
		`DELETE FROM kyc_documents
		WHERE user_id = @0
			AND doc_key = 'temp_upload'
			AND JSON_VALUE(capture_metadata, '$.role') = @1`,
		[userId, role]
	);
}

/**
 * Get temp uploads for client (last 24 hours)
 */
export async function getTempUploadsByClientUserId(userId: number | string): Promise<any[]> {
	return runQuery<any>(
		`SELECT 
			id as tempId,
			mime_type as mimeType,
			size_bytes as sizeBytes,
			capture_metadata as metadata,
			created_at as createdAt
		FROM kyc_documents
		WHERE user_id = @0 
			AND doc_key = 'temp_upload'
			AND created_at > DATEADD(hour, -24, GETUTCDATE())
		ORDER BY created_at DESC`,
		[userId]
	);
}

/**
 * Get single temp upload by ID with file content
 */
export async function getTempUploadById(tempId: number): Promise<any[]> {
	return runQuery<any>(
		`SELECT 
			id as tempId,
			user_id as clientUserId,
			file_content as fileContent,
			mime_type as mimeType,
			size_bytes as sizeBytes,
			capture_metadata as metadata,
			created_at as createdAt
		FROM kyc_documents
		WHERE id = @0 AND doc_key = 'temp_upload'`,
		[tempId]
	);
}

/**
 * Insert KYC document with file content (for agent uploads)
 */
export async function insertKycDocumentWithContent(params: {
	userId: number | string;
	docKey: string;
	filePath: string;
	fileContent: Buffer;
	mimeType: string;
	sizeBytes: number;
	captureMetadata: string;
}): Promise<{ id: number }[]> {
	return runQuery<any>(
		`INSERT INTO kyc_documents (user_id, doc_key, file_path, file_content, mime_type, size_bytes, capture_metadata, created_at)
		OUTPUT INSERTED.id
		VALUES (@0, @1, @2, @3, @4, @5, @6, GETUTCDATE())`,
		[
			params.userId,
			params.docKey,
			params.filePath,
			params.fileContent,
			params.mimeType,
			params.sizeBytes,
			params.captureMetadata
		] as any
	);
}

/**
 * Check if ID number exists for different user
 */
export async function checkIdNumberExistsForDifferentUser(idNumber: string, excludeUserId: number | string): Promise<any[]> {
	return runQuery<any>(
		`SELECT i.id, i.user_id, u.email, u.first_name, u.last_name, u.kyc_status
		FROM identities i 
		JOIN users u ON i.user_id = u.id 
		WHERE i.id_number = @0 AND i.user_id != @1`,
		[idNumber, excludeUserId]
	);
}

/**
 * Get client verification details (for verify existing client flow)
 * Joins user, identity, documents, and addresses
 */
export async function getClientVerificationDetails(clientUserId: number | string): Promise<any[]> {
	return runQuery<any>(
		`SELECT 
			-- User fields
			u.id as userId,
			u.email,
			u.cell_phone as cellPhone,
			u.kyc_status as kycStatus,
			u.kyc_passed_at as kycPassedAt,
			u.kyc_valid_until as kycValidUntil,
			u.onboarded_by_agent_id as onboardedByAgentId,
			-- Agent name (if client was onboarded by an agent)
			agent.first_name + ' ' + agent.last_name as onboardedByAgentName,
			-- KYC session (document type lives here)
			ks.document_type as documentType,
			-- Identity fields (columns from identities table)
			i.title,
			i.first_name as firstName,
			i.last_name as lastName,
			i.middle_name as middleName,
			i.date_of_birth as dateOfBirth,
			i.sex,
			i.nationality,
			i.id_type as idType,
			i.id_number as idNumber,
			i.marital_status as maritalStatus,
			i.married_in_community_of_property as marriedInCommunityOfProperty,
			i.spouse_first_name as spouseFirstName,
			i.spouse_last_name as spouseLastName,
			i.spouse_id_number as spouseIdNumber,
			i.spouse_date_of_birth as spouseDateOfBirth,
			i.place_of_birth as placeOfBirth,
			i.country_of_birth as countryOfBirth,
			i.residence_status as residenceStatus,
			i.qualification_level as qualificationLevel,
			i.has_multiple_citizenships as hasMultipleCitizenships,
			i.is_us_citizen as isUsCitizen,
			i.has_foreign_tax_obligations as hasForeignTaxObligations,
			i.compliance_details as complianceDetails,
			i.passport_issue_date as passportIssueDate,
			i.passport_expiry_date as passportExpiryDate,
			i.passport_issue_place as passportIssuePlace,
			i.passport_issue_country as passportIssueCountry
		FROM users u
		LEFT JOIN identities i ON u.id = i.user_id
		LEFT JOIN users agent ON u.onboarded_by_agent_id = agent.id
		LEFT JOIN kyc_sessions ks ON u.last_kyc_session_id = ks.id
		WHERE u.id = @0`,
		[clientUserId]
	);
}

/**
 * Get client's KYC documents for verification
 */
export async function getClientKycDocuments(clientUserId: number | string): Promise<any[]> {
	return runQuery<any>(
		`SELECT 
			id,
			CASE doc_key
				WHEN 'kyc_id_front' THEN 'id_front'
				WHEN 'kyc_id_back'  THEN 'id_back'
				ELSE doc_key
			END as docKey,
			mime_type as mimeType,
			size_bytes as sizeBytes,
			created_at as createdAt
		FROM kyc_documents
		WHERE user_id = @0
		  AND doc_key IN ('id_front', 'id_back', 'kyc_id_front', 'kyc_id_back')
		ORDER BY created_at DESC`,
		[clientUserId]
	);
}

/**
 * Get client's KYC document content for viewing
 */
export async function getClientKycDocumentContent(clientUserId: number | string, docKey: string): Promise<any[]> {
	return runQuery<any>(
		`SELECT TOP 1
			id,
			doc_key as docKey,
			file_content as fileContent,
			mime_type as mimeType
		FROM kyc_documents
		WHERE user_id = @0
		  AND doc_key IN (@1, 'kyc_' + @1)
		ORDER BY created_at DESC`,
		[clientUserId, docKey]
	);
}

/**
 * Get client's addresses
 */
export async function getClientAddresses(clientUserId: number | string): Promise<any[]> {
	return runQuery<any>(
		`SELECT 
			address_type as addressType,
			unit_number as unitNumber,
			building_name as buildingName,
			street_number as streetNumber,
			street_name as streetName,
			address_line_1 as addressLine1,
			address_line_2 as addressLine2,
			suburb,
			city,
			region,
			postal_code as postalCode,
			country
		FROM addresses
		WHERE user_id = @0`,
		[clientUserId]
	);
}

/**
 * Link client to agent (or update existing agent assignment)
 */
export async function linkClientToAgent(clientUserId: number | string, agentId: number | string): Promise<any> {
	return runQuery<any>(
		`UPDATE users SET onboarded_by_agent_id = @1, updated_at = GETUTCDATE() WHERE id = @0`,
		[clientUserId, agentId]
	);
}

/**
 * Update client's cell phone number
 */
export async function updateClientCellPhone(clientUserId: number | string, cellPhone: string): Promise<any> {
	return runQuery<any>(
		`UPDATE users SET cell_phone = @1, updated_at = GETUTCDATE() WHERE id = @0`,
		[clientUserId, cellPhone]
	);
}


