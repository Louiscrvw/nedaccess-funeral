import { QueryRunner } from 'typeorm';
import { runQuery, SqlParams } from './base';

export async function getApplicationById(applicationId: number | string) {
	return runQuery<any>(
		'SELECT TOP 1 id, user_id, product_id, status FROM applications WHERE id=@0',
		[applicationId]
	);
}

export async function getProductKeyById(productId: number | string) {
	return runQuery<any>('SELECT TOP 1 key_slug FROM products WHERE id=@0', [productId]);
}

export async function getProductIdByKey(productKey: string) {
	return runQuery<any>('SELECT TOP 1 id FROM products WHERE key_slug=@0', [productKey]);
}

export async function ensureNoDraftForProduct(userId: string, productId: number) {
	return runQuery<any>(
		`SELECT TOP 1 id, created_at FROM applications WHERE user_id=@0 AND product_id=@1 AND status='DRAFT' ORDER BY created_at DESC`,
		[userId, productId]
	);
}

export async function insertDraftApplication(userId: string, productId: number) {
	return runQuery<any>(
		"INSERT INTO applications (user_id, product_id, status) OUTPUT INSERTED.id VALUES (@0,@1,'DRAFT')",
		[userId, productId]
	);
}

export async function applicationExists(applicationId: number) {
	return runQuery<any>('SELECT TOP 1 id FROM applications WHERE id=@0', [applicationId]);
}

export async function getScalarAnswer(applicationId: number, fieldKey: string) {
	return runQuery<any>(
		'SELECT TOP 1 field_value FROM application_answers WHERE application_id=@0 AND field_key=@1',
		[applicationId, fieldKey]
	);
}

export async function upsertScalarAnswer(
	applicationId: number | string,
	fieldKey: string,
	valueJson: string | null,
	runner: QueryRunner
) {
	const exists = await runQuery<any>(
		'SELECT TOP 1 1 FROM application_answers WHERE application_id=@0 AND field_key=@1',
		[applicationId, fieldKey],
		runner
	);
	if (valueJson === null) {
		// Delete answer if value is null
		if (exists && exists.length) {
			return runQuery<any>(
				'DELETE FROM application_answers WHERE application_id=@0 AND field_key=@1',
				[applicationId, fieldKey],
				runner
			);
		}
		return Promise.resolve([]); // Nothing to delete
	}
	if (exists && exists.length) {
		return runQuery<any>(
			'UPDATE application_answers SET field_value=@2, updated_at=GETUTCDATE() WHERE application_id=@0 AND field_key=@1',
			[applicationId, fieldKey, valueJson],
			runner
		);
	}
	return runQuery<any>(
		'INSERT INTO application_answers (application_id, field_key, field_value) VALUES (@0, @1, @2)',
		[applicationId, fieldKey, valueJson],
		runner
	);
}

/**
 * Get application by ID with status
 * @param applicationId - Application ID
 * @returns Application row with id and status
 */
export async function getApplicationByIdWithStatus(applicationId: number | string) {
	return runQuery<any>(
		'SELECT id, status FROM applications WHERE id = @0',
		[applicationId]
	);
}

/**
 * Get application answers
 * @param applicationId - Application ID
 * @returns Array of answer rows with field_key and field_value
 */
export async function getApplicationAnswers(applicationId: number | string) {
	return runQuery<any>(
		'SELECT field_key, field_value FROM application_answers WHERE application_id = @0',
		[applicationId]
	);
}

/**
 * Get application section answer
 * @param applicationId - Application ID
 * @param sectionKey - Section key
 * @returns Section answer row if exists
 */
export async function getApplicationSectionAnswer(applicationId: number | string, sectionKey: string) {
	return runQuery<any>(
		'SELECT TOP 1 1 FROM application_section_answers WHERE application_id=@0 AND section_key=@1',
		[applicationId, sectionKey]
	);
}

/**
 * Update application section answer
 * @param applicationId - Application ID
 * @param sectionKey - Section key
 * @param sectionJson - Section data (JSON stringified)
 * @param runner - Optional query runner for transactions
 * @returns Updated row count
 */
export async function updateApplicationSectionAnswer(
	applicationId: number | string,
	sectionKey: string,
	sectionJson: string,
	runner?: QueryRunner
) {
	return runQuery<any>(
		'UPDATE application_section_answers SET section_data=@2, updated_at=GETUTCDATE() WHERE application_id=@0 AND section_key=@1',
		[applicationId, sectionKey, sectionJson],
		runner
	);
}

/**
 * Insert application section answer
 * @param applicationId - Application ID
 * @param sectionKey - Section key
 * @param sectionJson - Section data (JSON stringified)
 * @param runner - Optional query runner for transactions
 * @returns Inserted row
 */
export async function insertApplicationSectionAnswer(
	applicationId: number | string,
	sectionKey: string,
	sectionJson: string,
	runner?: QueryRunner
) {
	return runQuery<any>(
		'INSERT INTO application_section_answers (application_id, section_key, section_data) VALUES (@0, @1, @2)',
		[applicationId, sectionKey, sectionJson],
		runner
	);
}

/**
 * Update application status and snapshot
 * @param applicationId - Application ID
 * @param snapshot - Computed snapshot (JSON stringified)
 * @param isAgentApplication - Whether this is an agent application
 * @param runner - Optional query runner for transactions
 * @returns Updated row count
 */
export async function updateApplicationSubmission(
	applicationId: number | string,
	snapshot: string,
	isAgentApplication: boolean,
	runner?: QueryRunner
) {
	const tableName = isAgentApplication ? 'agent_applications' : 'applications';
	return runQuery<any>(
		`UPDATE ${tableName} SET status='SUBMITTED', computed_snapshot = @0, updated_at = GETUTCDATE() WHERE id=@1`,
		[snapshot, applicationId],
		runner
	);
}

/**
 * Check if application answer exists
 * @param applicationId - Application ID
 * @param fieldKey - Field key
 * @param isAgentApplication - Whether this is an agent application
 * @param runner - Optional query runner for transactions
 * @returns Answer row if exists
 */
export async function checkApplicationAnswerExists(
	applicationId: number | string,
	fieldKey: string,
	isAgentApplication: boolean,
	runner?: QueryRunner
) {
	const answersTable = isAgentApplication ? 'agent_application_answers' : 'application_answers';
	return runQuery<any>(
		`SELECT TOP 1 1 FROM ${answersTable} WHERE application_id=@0 AND field_key=@1`,
		[applicationId, fieldKey],
		runner
	);
}

/**
 * Update application answer
 * @param applicationId - Application ID
 * @param fieldKey - Field key
 * @param fieldValue - Field value (JSON stringified)
 * @param isAgentApplication - Whether this is an agent application
 * @param runner - Optional query runner for transactions
 * @returns Updated row count
 */
export async function updateApplicationAnswer(
	applicationId: number | string,
	fieldKey: string,
	fieldValue: string,
	isAgentApplication: boolean,
	runner?: QueryRunner
) {
	const answersTable = isAgentApplication ? 'agent_application_answers' : 'application_answers';
	return runQuery<any>(
		`UPDATE ${answersTable} SET field_value=@2, updated_at=GETUTCDATE() WHERE application_id=@0 AND field_key=@1`,
		[applicationId, fieldKey, fieldValue],
		runner
	);
}

/**
 * Insert application answer
 * @param applicationId - Application ID
 * @param fieldKey - Field key
 * @param fieldValue - Field value (JSON stringified)
 * @param isAgentApplication - Whether this is an agent application
 * @param runner - Optional query runner for transactions
 * @returns Inserted row
 */
export async function insertApplicationAnswer(
	applicationId: number | string,
	fieldKey: string,
	fieldValue: string,
	isAgentApplication: boolean,
	runner?: QueryRunner
) {
	const answersTable = isAgentApplication ? 'agent_application_answers' : 'application_answers';
	return runQuery<any>(
		`INSERT INTO ${answersTable} (application_id, field_key, field_value) VALUES (@0, @1, @2)`,
		[applicationId, fieldKey, fieldValue],
		runner
	);
}

/**
 * Get user's draft applications
 * @param userId - User ID
 * @returns Array of draft application rows with product info
 */
export async function getUserDraftApplications(userId: number | string) {
	return runQuery<any>(
		`SELECT TOP 1 a.id, a.product_id, a.status, a.created_at, a.updated_at,
		        p.key_slug AS product_key, p.name AS product_name, p.short_description AS product_short_description
		 FROM applications a
		 JOIN products p ON p.id = a.product_id
		 WHERE a.user_id=@0 AND a.status='DRAFT'
		 ORDER BY a.created_at DESC`,
		[userId]
	);
}

/**
 * List user applications with pagination
 * @param userId - User ID
 * @param status - Optional status filter
 * @param offset - Pagination offset
 * @param limit - Pagination limit
 * @returns Array of application rows with product info
 */
export async function listUserApplications(
	userId: number | string,
	status?: string,
	offset: number = 0,
	limit: number = 25
) {
	const where = status ? 'a.user_id=@0 AND a.status=@1' : 'a.user_id=@0';
	const params = status ? [userId, status, offset, limit] : [userId, offset, limit];
	const offsetParamIndex = status ? 2 : 1;
	const sizeParamIndex = status ? 3 : 2;
	
	return runQuery<any>(
		`SELECT a.id, a.product_id, a.status, a.created_at, a.updated_at,
		        p.key_slug AS product_key, p.name AS product_name, p.short_description AS product_short_description
		 FROM applications a
		 JOIN products p ON p.id = a.product_id
		 WHERE ${where}
		 ORDER BY a.created_at DESC
		 OFFSET @${offsetParamIndex} ROWS FETCH NEXT @${sizeParamIndex} ROWS ONLY`,
		params
	);
}

/**
 * Count user applications
 * @param userId - User ID
 * @param status - Optional status filter
 * @returns Count of applications
 */
export async function countUserApplications(userId: number | string, status?: string) {
	const where = status ? 'a.user_id=@0 AND a.status=@1' : 'a.user_id=@0';
	const params = status ? [userId, status] : [userId];
	
	return runQuery<any>(
		`SELECT COUNT(*) as cnt FROM applications a WHERE ${where}`,
		params
	);
}

/**
 * Get agent ID from agent application
 * @param applicationId - Agent application ID
 * @returns Agent ID
 */
export async function getAgentIdFromAgentApplication(applicationId: number | string) {
	return runQuery<any>(
		'SELECT agent_id FROM agent_applications WHERE id = @0',
		[applicationId]
	);
}

/**
 * Update application metadata
 * @param applicationId - Application ID
 * @param metadata - Metadata object (will be JSON stringified)
 * @param isAgentApplication - Whether this is an agent application
 * @param runner - Optional query runner for transactions
 * @returns Updated row count
 */
export async function updateApplicationMetadata(
	applicationId: number | string,
	metadata: Record<string, any>,
	isAgentApplication: boolean,
	runner?: QueryRunner
) {
	const tableName = isAgentApplication ? 'agent_applications' : 'applications';
	return runQuery<any>(
		`UPDATE ${tableName} SET api_metadata = @0 WHERE id = @1`,
		[JSON.stringify(metadata), applicationId],
		runner
	);
}

/**
 * Clear application metadata
 * @param applicationId - Application ID
 * @param isAgentApplication - Whether this is an agent application
 * @param runner - Optional query runner for transactions
 * @returns Updated row count
 */
export async function clearApplicationMetadata(
	applicationId: number | string,
	isAgentApplication: boolean,
	runner?: QueryRunner
) {
	const tableName = isAgentApplication ? 'agent_applications' : 'applications';
	return runQuery<any>(
		`UPDATE ${tableName} SET api_metadata = NULL WHERE id = @0`,
		[applicationId],
		runner
	);
}

/**
 * Update application status
 * @param applicationId - Application ID
 * @param status - New status
 * @param isAgentApplication - Whether this is an agent application
 * @param runner - Optional query runner for transactions
 * @returns Updated row count
 */
export async function updateApplicationStatus(
	applicationId: number | string,
	status: string,
	isAgentApplication: boolean,
	runner?: QueryRunner
) {
	const tableName = isAgentApplication ? 'agent_applications' : 'applications';
	return runQuery<any>(
		`UPDATE ${tableName} SET status=@1, updated_at=GETUTCDATE() WHERE id=@0`,
		[applicationId, status],
		runner
	);
}


