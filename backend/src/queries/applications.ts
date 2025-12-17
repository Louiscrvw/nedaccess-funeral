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

/**
 * Check if user has any active (non-terminal) application for a product
 * Terminal states: COMPLETED, REJECTED, CANCELLED, DISBURSEMENT, DECLINED, ONBOARDED
 */
export async function getActiveApplicationForProduct(userId: string, productId: number) {
	return runQuery<any>(
		`SELECT TOP 1 id, status, created_at 
		 FROM applications 
		 WHERE user_id=@0 AND product_id=@1 
		   AND status NOT IN ('COMPLETED', 'REJECTED', 'CANCELLED', 'DISBURSEMENT', 'DECLINED', 'ONBOARDED')
		 ORDER BY created_at DESC`,
		[userId, productId]
	);
}

export async function insertDraftApplication(userId: string, productId: number, formDefinitionId: number) {
	return runQuery<any>(
		"INSERT INTO applications (user_id, product_id, form_definition_id, status) OUTPUT INSERTED.id VALUES (@0,@1,@2,'DRAFT')",
		[userId, productId, formDefinitionId]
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

/**
 * Update application status with dynamic table name
 * @param tableName - Table name (applications or agent_applications)
 * @param applicationId - Application ID
 * @param status - New status
 * @returns Updated row count
 */
export async function updateApplicationStatusByTable(
	tableName: string,
	applicationId: number,
	status: string
) {
	return runQuery<any>(
		`UPDATE ${tableName} SET status=@1, updated_at=GETUTCDATE() WHERE id=@0`,
		[applicationId, status]
	);
}

/**
 * Get submitted applications with pagination and search
 * @param searchQuery - Optional search query (LIKE pattern)
 * @param offset - Pagination offset
 * @param size - Page size
 * @returns Array of submitted application rows
 */
export async function getSubmittedApplicationsWithPagination(
	searchQuery: string | null,
	offset: number,
	size: number,
	statuses?: string[]
) {
	const params: any[] = [];
	
	// Default to all post-submission statuses if not specified
	const statusList = statuses || ['SUBMITTED', 'UNDER_REVIEW', 'OFFERED', 'APPROVED', 'REJECTED', 'PENDING_DOCUMENTS', 'PENDING_INFORMATION', 'COMPLETED', 'ONBOARDED'];
	
	// Build status IN clause
	const statusPlaceholders = statusList.map((_, i) => `@${params.length + i}`).join(',');
	params.push(...statusList);
	
	let whereSql = `WHERE a.status IN (${statusPlaceholders})`;
	
	if (searchQuery) {
		const emailIdx = params.length;
		params.push(searchQuery);
		const nameIdx = params.length;
		params.push(searchQuery);
		const keyIdx = params.length;
		params.push(searchQuery);
		whereSql += ` AND (u.email LIKE @${emailIdx} OR p.name LIKE @${nameIdx} OR p.key_slug LIKE @${keyIdx})`;
	}
	
	const offsetIdx = params.length;
	params.push(offset);
	const sizeIdx = params.length;
	params.push(size);
	
	const userAppsQuery = `
		SELECT a.id, a.user_id, a.product_id, a.status, a.created_at, a.updated_at,
		       u.email AS user_email,
		       p.key_slug AS product_key, p.name AS product_name,
		       'user' as source
		FROM applications a
		JOIN users u ON u.id = a.user_id
		JOIN products p ON p.id = a.product_id
		${whereSql}
	`;
	
	const agentAppsQuery = `
		SELECT aa.id, aa.client_id as user_id, aa.product_id, aa.status, aa.created_at, aa.updated_at,
		       u.email AS user_email,
		       p.key_slug AS product_key, p.name AS product_name,
		       'agent' as source
		FROM agent_applications aa
		JOIN users u ON u.id = aa.client_id
		JOIN products p ON p.id = aa.product_id
		${whereSql.replace(/a\.status/g, 'aa.status')}
	`;
	
	const combinedQuery = `
		SELECT * FROM (
			${userAppsQuery}
			UNION ALL
			${agentAppsQuery}
		) combined
		ORDER BY updated_at DESC
		OFFSET @${offsetIdx} ROWS FETCH NEXT @${sizeIdx} ROWS ONLY
	`;
	
	return runQuery<any>(combinedQuery, params);
}

/**
 * Count submitted applications with search
 * @param searchQuery - Optional search query (LIKE pattern)
 * @param statuses - Optional array of statuses to filter by
 * @returns Count of submitted applications
 */
export async function countSubmittedApplications(searchQuery: string | null, statuses?: string[]) {
	const params: any[] = [];
	
	// Default to all post-submission statuses if not specified
	const statusList = statuses || ['SUBMITTED', 'UNDER_REVIEW', 'OFFERED', 'APPROVED', 'REJECTED', 'PENDING_DOCUMENTS', 'PENDING_INFORMATION', 'COMPLETED', 'ONBOARDED'];
	
	// Build status IN clause
	const statusPlaceholders = statusList.map((_, i) => `@${params.length + i}`).join(',');
	params.push(...statusList);
	
	let whereSql = `WHERE a.status IN (${statusPlaceholders})`;
	
	if (searchQuery) {
		const emailIdx = params.length;
		params.push(searchQuery);
		const nameIdx = params.length;
		params.push(searchQuery);
		const keyIdx = params.length;
		params.push(searchQuery);
		whereSql += ` AND (u.email LIKE @${emailIdx} OR p.name LIKE @${nameIdx} OR p.key_slug LIKE @${keyIdx})`;
	}
	
	const countQuery = `
		SELECT COUNT(*) AS cnt FROM (
			SELECT a.id FROM applications a
			JOIN users u ON u.id = a.user_id
			JOIN products p ON p.id = a.product_id
			${whereSql}
			UNION ALL
			SELECT aa.id FROM agent_applications aa
			JOIN users u ON u.id = aa.client_id
			JOIN products p ON p.id = aa.product_id
			${whereSql.replace(/a\.status/g, 'aa.status')}
		) combined
	`;
	
	return runQuery<any>(countQuery, params);
}

/**
 * Get full application data (answers, sections, documents)
 * @param answersTable - Answers table name
 * @param sectionsTable - Sections table name
 * @param applicationId - Application ID
 * @param isAgentApplication - Whether this is an agent application
 * @returns Object with answers, sections, and documents arrays
 */
export async function getApplicationFullData(
	answersTable: string,
	sectionsTable: string,
	applicationId: number,
	isAgentApplication: boolean = false
) {
	const docsTable = isAgentApplication ? 'agent_application_documents' : 'application_documents';
	const [answers, sections, documents] = await Promise.all([
		runQuery<any>(`SELECT field_key, field_value FROM ${answersTable} WHERE application_id=@0`, [applicationId]),
		runQuery<any>(`SELECT section_key, section_data FROM ${sectionsTable} WHERE application_id=@0`, [applicationId]),
		runQuery<any>(`SELECT id, doc_key, file_path, mime_type, size_bytes, created_at FROM ${docsTable} WHERE application_id=@0`, [applicationId])
	]);
	
	return { answers, sections, documents };
}

/**
 * Get product key_slug by product ID
 * @param productId - Product ID
 * @returns Product row with key_slug
 */
export async function getProductKeySlugById(productId: number) {
	return runQuery<any>(
		'SELECT TOP 1 key_slug FROM products WHERE id=@0',
		[productId]
	);
}

/**
 * Get user_id or client_id from an application
 * @param applicationId - Application ID
 * @returns Array with user_id or client_id field
 */
export async function getUserIdFromApplication(applicationId: number) {
	return runQuery<any>(
		'SELECT user_id FROM applications WHERE id=@0 UNION SELECT client_id FROM agent_applications WHERE id=@0',
		[applicationId]
	);
}

/**
 * Get applications with status filter and pagination
 * @param statuses - Array of statuses to filter by (null or empty = all non-draft)
 * @param searchQuery - Optional search query (LIKE pattern)
 * @param offset - Pagination offset
 * @param size - Page size
 * @returns Array of application rows
 */
export async function getApplicationsWithStatusFilter(
	statuses: string[] | null,
	searchQuery: string | null,
	offset: number,
	size: number
) {
	const params: any[] = [];
	
	// Build status filter
	let statusFilter: string;
	if (statuses && statuses.length > 0) {
		const statusPlaceholders = statuses.map((_, i) => `@${params.length + i}`).join(',');
		statuses.forEach(s => params.push(s));
		statusFilter = `a.status IN (${statusPlaceholders})`;
	} else {
		// Default: exclude DRAFT
		params.push('DRAFT');
		statusFilter = `a.status <> @${params.length - 1}`;
	}
	
	let whereSql = `WHERE ${statusFilter}`;
	
	if (searchQuery) {
		const emailIdx = params.length;
		params.push(searchQuery);
		const nameIdx = params.length;
		params.push(searchQuery);
		const keyIdx = params.length;
		params.push(searchQuery);
		whereSql += ` AND (u.email LIKE @${emailIdx} OR p.name LIKE @${nameIdx} OR p.key_slug LIKE @${keyIdx})`;
	}
	
	const offsetIdx = params.length;
	params.push(offset);
	const sizeIdx = params.length;
	params.push(size);
	
	// Build status filter for agent applications
	let agentStatusFilter: string;
	if (statuses && statuses.length > 0) {
		const statusPlaceholders = statuses.map((_, i) => `@${i}`).join(',');
		agentStatusFilter = `aa.status IN (${statusPlaceholders})`;
	} else {
		agentStatusFilter = `aa.status <> @0`;
	}
	
	const userAppsQuery = `
		SELECT a.id, a.user_id, a.product_id, a.status, a.submitted_at, a.created_at, a.updated_at,
		       u.email AS user_email,
		       p.key_slug AS product_key, p.name AS product_name,
		       'user' as source
		FROM applications a
		JOIN users u ON u.id = a.user_id
		JOIN products p ON p.id = a.product_id
		${whereSql}
	`;
	
	const agentAppsQuery = `
		SELECT aa.id, aa.client_id as user_id, aa.product_id, aa.status, aa.submitted_at, aa.created_at, aa.updated_at,
		       u.email AS user_email,
		       p.key_slug AS product_key, p.name AS product_name,
		       'agent' as source
		FROM agent_applications aa
		JOIN users u ON u.id = aa.client_id
		JOIN products p ON p.id = aa.product_id
		${whereSql.replace(/a\.status/g, 'aa.status')}
	`;
	
	const combinedQuery = `
		SELECT * FROM (
			${userAppsQuery}
			UNION ALL
			${agentAppsQuery}
		) combined
		ORDER BY updated_at DESC
		OFFSET @${offsetIdx} ROWS FETCH NEXT @${sizeIdx} ROWS ONLY
	`;
	
	return runQuery<any>(combinedQuery, params);
}

/**
 * Count applications with status filter
 * @param statuses - Array of statuses to filter by (null or empty = all non-draft)
 * @param searchQuery - Optional search query (LIKE pattern)
 * @returns Count of applications
 */
export async function countApplicationsWithStatusFilter(
	statuses: string[] | null,
	searchQuery: string | null
) {
	const params: any[] = [];
	
	// Build status filter
	let statusFilter: string;
	if (statuses && statuses.length > 0) {
		const statusPlaceholders = statuses.map((_, i) => `@${params.length + i}`).join(',');
		statuses.forEach(s => params.push(s));
		statusFilter = `a.status IN (${statusPlaceholders})`;
	} else {
		// Default: exclude DRAFT
		params.push('DRAFT');
		statusFilter = `a.status <> @${params.length - 1}`;
	}
	
	let whereSql = `WHERE ${statusFilter}`;
	
	if (searchQuery) {
		const emailIdx = params.length;
		params.push(searchQuery);
		const nameIdx = params.length;
		params.push(searchQuery);
		const keyIdx = params.length;
		params.push(searchQuery);
		whereSql += ` AND (u.email LIKE @${emailIdx} OR p.name LIKE @${nameIdx} OR p.key_slug LIKE @${keyIdx})`;
	}
	
	const countQuery = `
		SELECT COUNT(*) AS cnt FROM (
			SELECT a.id FROM applications a
			JOIN users u ON u.id = a.user_id
			JOIN products p ON p.id = a.product_id
			${whereSql}
			UNION ALL
			SELECT aa.id FROM agent_applications aa
			JOIN users u ON u.id = aa.client_id
			JOIN products p ON p.id = aa.product_id
			${whereSql.replace(/a\.status/g, 'aa.status')}
		) combined
	`;
	
	return runQuery<any>(countQuery, params);
}

/**
 * Get application with full details including user, identity, and KYC data
 * For regular applications
 * @param applicationId - Application ID
 * @returns Application row with all related data or empty array
 */
export async function getApplicationFullWithIdentity(applicationId: number) {
	return runQuery<any>(
		`SELECT TOP 1 
			a.id, a.user_id, a.product_id, a.status,
			CONVERT(VARCHAR(33), a.created_at, 127) as created_at,
			CONVERT(VARCHAR(33), a.updated_at, 127) as updated_at,
			CONVERT(VARCHAR(33), a.submitted_at, 127) as submitted_at,
			p.key_slug as product_key, p.name as product_name,
			u.email as user_email, u.cell_phone as user_cell_phone,
			u.kyc_status,
			u.onboarded_by_agent_id,
			agent.email as agent_email,
			-- Identity data
			i.first_name, i.last_name, i.middle_name, i.id_number, i.id_type,
			i.date_of_birth, i.sex, i.nationality, i.title,
			CONVERT(VARCHAR(33), i.created_at, 127) as identity_created_at,
			i.kyc_session_id,
			-- KYC Session data
			ks.status as kyc_session_status, 
			CONVERT(VARCHAR(33), ks.created_at, 127) as kyc_session_created_at,
			CONVERT(VARCHAR(33), ks.updated_at, 127) as kyc_session_updated_at,
			'user' as source
		FROM applications a
		JOIN users u ON u.id = a.user_id
		JOIN products p ON p.id = a.product_id
		LEFT JOIN users agent ON agent.id = u.onboarded_by_agent_id
		LEFT JOIN identities i ON i.user_id = u.id
		LEFT JOIN kyc_sessions ks ON ks.id = i.kyc_session_id
		WHERE a.id = @0`,
		[applicationId]
	);
}

/**
 * Get agent application with full details including client, identity, and KYC data
 * For agent-created applications
 * @param applicationId - Application ID
 * @returns Application row with all related data or empty array
 */
export async function getAgentApplicationFullWithIdentity(applicationId: number) {
	return runQuery<any>(
		`SELECT TOP 1 
			aa.id, aa.client_id as user_id, aa.product_id, aa.status,
			CONVERT(VARCHAR(33), aa.created_at, 127) as created_at,
			CONVERT(VARCHAR(33), aa.updated_at, 127) as updated_at,
			CONVERT(VARCHAR(33), aa.submitted_at, 127) as submitted_at,
			p.key_slug as product_key, p.name as product_name,
			u.email as user_email, u.cell_phone as user_cell_phone,
			u.kyc_status,
			aa.agent_id as onboarded_by_agent_id,
			agent.email as agent_email,
			-- Identity data
			i.first_name, i.last_name, i.middle_name, i.id_number, i.id_type,
			i.date_of_birth, i.sex, i.nationality, i.title,
			CONVERT(VARCHAR(33), i.created_at, 127) as identity_created_at,
			i.kyc_session_id,
			-- KYC Session data
			ks.status as kyc_session_status,
			CONVERT(VARCHAR(33), ks.created_at, 127) as kyc_session_created_at,
			CONVERT(VARCHAR(33), ks.updated_at, 127) as kyc_session_updated_at,
			'agent' as source
		FROM agent_applications aa
		JOIN users u ON u.id = aa.client_id
		JOIN products p ON p.id = aa.product_id
		LEFT JOIN users agent ON agent.id = aa.agent_id
		LEFT JOIN identities i ON i.user_id = u.id
		LEFT JOIN kyc_sessions ks ON ks.id = i.kyc_session_id
		WHERE aa.id = @0`,
		[applicationId]
	);
}

/**
 * Save loan offer to application answers
 * @param applicationId - Application ID
 * @param offerData - Offer details to save
 * @param runner - Optional query runner for transactions
 */
export async function saveOfferToApplication(
	applicationId: number,
	offerData: {
		approved_amount: number;
		interest_rate: number;
		loan_term_months: number;
		monthly_payment: number;
		expires_at: string;
	},
	runner?: QueryRunner
) {
	const fields = [
		{ key: 'offer.approved_amount', value: JSON.stringify(offerData.approved_amount) },
		{ key: 'offer.interest_rate', value: JSON.stringify(offerData.interest_rate) },
		{ key: 'offer.loan_term_months', value: JSON.stringify(offerData.loan_term_months) },
		{ key: 'offer.monthly_payment', value: JSON.stringify(offerData.monthly_payment) },
		{ key: 'offer.expires_at', value: JSON.stringify(offerData.expires_at) },
	];
	
	for (const field of fields) {
		await runQuery(
			`MERGE application_answers AS target
			 USING (SELECT @0 AS application_id, @1 AS field_key) AS source
			 ON target.application_id = source.application_id AND target.field_key = source.field_key
			 WHEN MATCHED THEN
			   UPDATE SET field_value = @2, updated_at = GETUTCDATE()
			 WHEN NOT MATCHED THEN
			   INSERT (application_id, field_key, field_value, created_at, updated_at)
			   VALUES (@0, @1, @2, GETUTCDATE(), GETUTCDATE());`,
			[applicationId, field.key, field.value],
			runner
		);
	}
}

/**
 * Get loan offer details from application answers
 * @param applicationId - Application ID
 * @param runner - Optional query runner
 * @returns Offer data or null if no offer exists
 */
export async function getOfferFromApplication(
	applicationId: number,
	runner?: QueryRunner
): Promise<{
	approved_amount: number | null;
	interest_rate: number | null;
	loan_term_months: number | null;
	monthly_payment: number | null;
	expires_at: string | null;
	user_decision: string | null;
	decided_at: string | null;
} | null> {
	const rows = await runQuery<any[]>(
		`SELECT field_key, field_value
		 FROM application_answers
		 WHERE application_id = @0 AND field_key LIKE 'offer.%'`,
		[applicationId],
		runner
	);
	
	if (rows.length === 0) {
		return null;
	}
	
	const offer: any = {
		approved_amount: null,
		interest_rate: null,
		loan_term_months: null,
		monthly_payment: null,
		expires_at: null,
		user_decision: null,
		decided_at: null,
	};
	
	for (const row of rows) {
		const key = row.field_key.replace('offer.', '');
		try {
			offer[key] = row.field_value ? JSON.parse(row.field_value) : null;
		} catch {
			offer[key] = row.field_value;
		}
	}
	
	return offer;
}

/**
 * Save client's offer decision
 * @param applicationId - Application ID
 * @param decision - ACCEPT or REJECT
 * @param runner - Optional query runner
 */
export async function saveOfferDecision(
	applicationId: number,
	decision: 'ACCEPT' | 'REJECT',
	runner?: QueryRunner
) {
	const decidedAt = new Date().toISOString();
	
	const fields = [
		{ key: 'offer.user_decision', value: JSON.stringify(decision) },
		{ key: 'offer.decided_at', value: JSON.stringify(decidedAt) },
	];
	
	for (const field of fields) {
		await runQuery(
			`MERGE application_answers AS target
			 USING (SELECT @0 AS application_id, @1 AS field_key) AS source
			 ON target.application_id = source.application_id AND target.field_key = source.field_key
			 WHEN MATCHED THEN
			   UPDATE SET field_value = @2, updated_at = GETUTCDATE()
			 WHEN NOT MATCHED THEN
			   INSERT (application_id, field_key, field_value, created_at, updated_at)
			   VALUES (@0, @1, @2, GETUTCDATE(), GETUTCDATE());`,
			[applicationId, field.key, field.value],
			runner
		);
	}
}

/**
 * Check if application has complete offer data
 * @param applicationId - Application ID
 * @param runner - Optional query runner
 * @returns True if all required offer fields exist
 */
export async function hasCompleteOffer(
	applicationId: number,
	runner?: QueryRunner
): Promise<boolean> {
	const requiredKeys = [
		'offer.approved_amount',
		'offer.interest_rate',
		'offer.loan_term_months',
		'offer.monthly_payment',
		'offer.expires_at'
	];
	
	const sql = `
		SELECT COUNT(DISTINCT field_key) as count
		FROM application_answers
		WHERE application_id = @0
			AND field_key IN (@1, @2, @3, @4, @5)
			AND field_value IS NOT NULL
			AND field_value != 'null'
	`;
	
	const rows = await runQuery<{ count: number }[]>(
		sql,
		[applicationId, ...requiredKeys],
		runner
	);
	
	return rows[0]?.count === requiredKeys.length;
}


