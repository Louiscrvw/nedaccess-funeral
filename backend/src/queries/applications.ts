import { QueryRunner } from 'typeorm';
import { runQuery, SqlParams } from './base';

// ============================================================================
// SPECIFIC QUERY FUNCTIONS - Properly encapsulated, no SQL leakage
// ============================================================================

/**
 * Check if application exists
 */
export async function applicationExists(applicationId: number): Promise<boolean> {
	const rows = await runQuery<Array<{ '': number }>>(
		'SELECT TOP 1 1 FROM applications WHERE id = @0',
		[applicationId]
	);
	return rows.length > 0;
}

/**
 * Get basic application info - id, status, application_type
 */
export async function getApplicationBasicInfo(applicationId: number) {
	return runQuery<any>(
		`SELECT a.id, wi.current_state AS status, a.application_type
		 FROM applications a
		 LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		 WHERE a.id = @0`,
		[applicationId]
	);
}

/**
 * Get application with product info - id, product_id, application_type
 */
export async function getApplicationProductInfo(applicationId: number) {
	return runQuery<any>(
		`SELECT a.id, a.product_id, a.application_type
		 FROM applications a
		 WHERE a.id = @0`,
		[applicationId]
	);
}

/**
 * Get application with status - id, product_id, status, application_type
 */
export async function getApplicationWithStatus(applicationId: number) {
	return runQuery<any>(
		`SELECT a.id, a.product_id, wi.current_state AS status, a.application_type
		 FROM applications a
		 LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		 WHERE a.id = @0`,
		[applicationId]
	);
}

/**
 * Get application ownership info - id, user_id, application_type
 */
export async function getApplicationOwnership(applicationId: number) {
	return runQuery<any>(
		`SELECT a.id, a.user_id, a.created_by_agent_id, a.application_type
		 FROM applications a
		 WHERE a.id = @0`,
		[applicationId]
	);
}

/**
 * Get application for workflow transitions - id, user_id, product_id, status, application_type
 */
export async function getApplicationForWorkflow(applicationId: number) {
	return runQuery<any>(
		`SELECT a.id, a.user_id, a.product_id, wi.current_state AS status, a.application_type
		 FROM applications a
		 LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		 WHERE a.id = @0`,
		[applicationId]
	);
}

/**
 * Get application for offer creation - id, user_id, product_id, status, timestamps
 */
export async function getApplicationForOffer(applicationId: number) {
	return runQuery<any>(
		`SELECT a.id, a.user_id, a.product_id, wi.current_state AS status, 
		        a.created_at, a.updated_at
		 FROM applications a
		 LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		 WHERE a.id = @0`,
		[applicationId]
	);
}

/**
 * Get application metadata - id, user_id, api_metadata, application_type
 */
export async function getApplicationMetadata(applicationId: number) {
	return runQuery<any>(
		`SELECT a.id, a.user_id, a.api_metadata, a.application_type
		 FROM applications a
		 WHERE a.id = @0`,
		[applicationId]
	);
}

/**
 * Get application for orchestration - id, user_id, product_id, status, api_metadata
 */
export async function getApplicationForOrchestration(applicationId: number) {
	return runQuery<any>(
		`SELECT a.id, a.user_id, a.product_id, wi.current_state AS status, a.api_metadata
		 FROM applications a
		 LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		 WHERE a.id = @0`,
		[applicationId]
	);
}

/**
 * Get application type info - id, application_type
 */
export async function getApplicationTypeInfo(applicationId: number) {
	return runQuery<any>(
		`SELECT a.id, a.application_type
		 FROM applications a
		 WHERE a.id = @0`,
		[applicationId]
	);
}

/**
 * Get only product_id (performance optimized)
 */
export async function getApplicationProductIdOnly(applicationId: number): Promise<number | null> {
	const rows = await runQuery<any>(
		'SELECT product_id FROM applications WHERE id = @0',
		[applicationId]
	);
	return rows.length > 0 ? rows[0].product_id : null;
}

/**
 * Get application for integration details - comprehensive data
 */
export async function getApplicationForIntegrationDetails(applicationId: number) {
	return runQuery<any>(
		`SELECT a.id, a.user_id, a.product_id, wi.current_state AS status, a.created_at
		 FROM applications a
		 LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		 WHERE a.id = @0`,
		[applicationId]
	);
}

/**
 * Get application's product_id only (for authorization checks)
 * @param applicationId - Application ID
 * @returns Array with product_id or empty array if not found
 */
export async function getApplicationProductId(applicationId: number | string): Promise<Array<{ product_id: string }>> {
	return runQuery<Array<{ product_id: string }>>(
		'SELECT TOP 1 product_id FROM applications WHERE id = @0',
		[applicationId]
	);
}

/**
 * Get application by ID with product information (for user form editing)
 * @param applicationId - Application ID
 * @returns Application with product details (camelCase fields)
 */
export async function getApplicationByIdWithProduct(applicationId: number): Promise<any[]> {
	const sql = `
		SELECT 
			a.id,
			a.user_id,
			a.product_id,
			wi.current_state AS status,
			a.created_at,
			a.updated_at,
			a.submitted_at,
			p.key_slug as productKey,
			p.name as productName
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		WHERE a.id = @0
	`;
	return runQuery<any[]>(sql, [applicationId]);
}

/**
 * Get applications created by a specific agent (with product and client details).
 * Replaces old QAgentApplications.listAgentApplicationsByAgentId()
 * 
 * @param agentId - Agent's user ID
 * @returns Array of applications created by the agent with product name and client info
 */
interface AgentAppFilters {
	productKey?: string;
	status?: string;
	fromDate?: string;
	toDate?: string;
	clientName?: string;
}

function buildAgentAppsWhere(
	agentId: number | string,
	filters?: AgentAppFilters
): { where: string; params: any[]; paramIndex: number } {
	let where = `a.created_by_agent_id = @0`;
	const params: any[] = [agentId];
	let paramIndex = 1;

	if (filters?.productKey) {
		where += ` AND p.key_slug = @${paramIndex}`;
		params.push(filters.productKey);
		paramIndex++;
	}

	if (filters?.status) {
		where += ` AND wi.current_state = @${paramIndex}`;
		params.push(filters.status);
		paramIndex++;
	}

	if (filters?.fromDate) {
		where += ` AND a.created_at >= @${paramIndex}`;
		params.push(filters.fromDate);
		paramIndex++;
	}

	if (filters?.toDate) {
		where += ` AND a.created_at <= @${paramIndex}`;
		params.push(filters.toDate);
		paramIndex++;
	}

	if (filters?.clientName) {
		where += ` AND (u.first_name LIKE @${paramIndex} OR u.last_name LIKE @${paramIndex} OR u.email LIKE @${paramIndex})`;
		params.push(`%${filters.clientName}%`);
		paramIndex++;
	}

	where += ` AND NOT (wi.current_state IN ('COMPLETED', 'OFFER_REJECTED', 'CREDIT_DECLINED', 'CANCELLED') AND a.created_at < DATEADD(day, -30, GETDATE()))`;

	return { where, params, paramIndex };
}

export async function getAgentCreatedApplications(
	agentId: number | string,
	filters?: AgentAppFilters,
	offset: number = 0,
	size: number = 25
) {
	const { where, params, paramIndex } = buildAgentAppsWhere(agentId, filters);

	const sql = `SELECT 
			a.id,
			a.user_id,
			a.product_id,
			a.form_definition_id,
			wi.current_state AS status,
			a.submitted_at,
			a.rejection_reason,
			a.created_at,
			a.updated_at,
			a.api_metadata,
			a.computed_snapshot,
			a.created_by_agent_id,
			a.application_type,
			p.name as product_name,
			p.key_slug as product_key,
			u.first_name as client_first_name,
			u.last_name as client_last_name,
			u.email as client_email,
			u.cell_phone as client_phone
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		LEFT JOIN products p ON p.id = a.product_id
		LEFT JOIN users u ON u.id = a.user_id
		WHERE ${where}
		ORDER BY a.created_at DESC
		OFFSET @${paramIndex} ROWS FETCH NEXT @${paramIndex + 1} ROWS ONLY`;

	params.push(offset, size);
	return runQuery<any>(sql, params);
}

export async function countAgentCreatedApplications(
	agentId: number | string,
	filters?: AgentAppFilters
): Promise<number> {
	const { where, params } = buildAgentAppsWhere(agentId, filters);

	const sql = `SELECT COUNT(*) as total
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		LEFT JOIN products p ON p.id = a.product_id
		LEFT JOIN users u ON u.id = a.user_id
		WHERE ${where}`;

	const rows = await runQuery<any>(sql, params);
	return rows[0]?.total ?? 0;
}

export async function getApplicationById(applicationId: number | string) {
	return runQuery<any>(
		`SELECT TOP 1 a.id, a.user_id, a.product_id, wi.current_state AS status 
		 FROM applications a
		 LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		 WHERE a.id=@0`,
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
		`SELECT TOP 1 a.id, a.created_at 
		 FROM applications a
		 LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		 WHERE a.user_id=@0 AND a.product_id=@1 AND wi.current_state='APPLICATION' 
		 ORDER BY a.created_at DESC`,
		[userId, productId]
	);
}

/**
 * Get existing draft application for agent/client/product
 */
export async function getExistingDraftApplication(agentId: number | string, clientUserId: number | string, productId: number): Promise<any[]> {
	return runQuery<any>(
		`SELECT TOP 1 a.id, a.created_at 
		 FROM applications a
		 LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		 WHERE a.created_by_agent_id=@0 AND a.user_id=@1 AND a.product_id=@2 AND wi.current_state='APPLICATION' 
		 ORDER BY a.created_at DESC`,
		[agentId, clientUserId, productId]
	);
}

/**
 * Create agent application (INSERT into unified applications table)
 */
export async function createAgentApplication(params: {
	userId: number | string;
	productId: number;
	formDefinitionId: number;
	agentId: number | string;
}): Promise<{ id: number }[]> {
	// Note: status removed - workflow instance will be created with initial state
	return runQuery<any>(
		`INSERT INTO applications (user_id, product_id, form_definition_id, application_type, created_by_agent_id) OUTPUT INSERTED.id VALUES (@0,@1,@2,'AGENT',@3)`,
		[params.userId, params.productId, params.formDefinitionId, params.agentId]
	);
}

/**
 * Get application by ID with client info (for agents)
 */
export async function getApplicationByIdWithClientInfo(applicationId: number, agentId: number | string): Promise<any[]> {
	return runQuery<any>(
		`SELECT 
			a.id, 
			a.user_id, 
			a.product_id, 
			wi.current_state AS status, 
			a.created_by_agent_id, 
			a.application_type, 
			CONVERT(VARCHAR(33), a.created_at, 127) as created_at, 
			CONVERT(VARCHAR(33), a.updated_at, 127) as updated_at, 
			CONVERT(VARCHAR(33), a.submitted_at, 127) as submitted_at,
			p.name as product_name, 
			p.key_slug as product_key,
			u.email as client_email, 
			u.cell_phone as client_phone
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		LEFT JOIN users u ON u.id = a.user_id
		WHERE a.id = @0 AND a.created_by_agent_id = @1`,
		[applicationId, agentId]
	);
}

/**
 * Get applications by client ID (for agent)
 */
export async function getApplicationsByClientId(agentId: number | string, clientId: number | string): Promise<any[]> {
	return runQuery<any>(
		`SELECT 
			a.id,
			wi.current_state AS status,
			a.submitted_at,
			a.created_at,
			a.updated_at,
			u.email as client_email,
			u.cell_phone as client_phone,
			p.name as product_name,
			p.key_slug as product_key
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN users u ON u.id = a.user_id
		JOIN products p ON p.id = a.product_id
		WHERE a.created_by_agent_id = @0 AND a.user_id = @1
		ORDER BY a.created_at DESC`,
		[agentId, clientId]
	);
}

/**
 * List applications for integration (with filters)
 */
export async function listApplicationsForIntegration(params: {
	status?: string;
	productId?: number;
	productKey?: string;
	userEmail?: string;
	dateFrom?: string;
	dateTo?: string;
	offset: number;
	limit: number;
}): Promise<{ items: any[]; total: number }> {
	const whereClauses: string[] = [];
	const queryParams: any[] = [];
	let paramIndex = 0;

	if (params.status) {
		whereClauses.push(`wi.current_state = @${paramIndex}`);
		queryParams.push(params.status);
		paramIndex++;
	}
	if (params.productId) {
		whereClauses.push(`a.product_id = @${paramIndex}`);
		queryParams.push(params.productId);
		paramIndex++;
	}
	if (params.productKey) {
		whereClauses.push(`p.key_slug = @${paramIndex}`);
		queryParams.push(params.productKey);
		paramIndex++;
	}
	if (params.userEmail) {
		whereClauses.push(`u.email = @${paramIndex}`);
		queryParams.push(params.userEmail);
		paramIndex++;
	}
	if (params.dateFrom) {
		whereClauses.push(`a.created_at >= @${paramIndex}`);
		queryParams.push(params.dateFrom);
		paramIndex++;
	}
	if (params.dateTo) {
		whereClauses.push(`a.created_at <= @${paramIndex}`);
		queryParams.push(params.dateTo);
		paramIndex++;
	}

	const whereClause = whereClauses.length > 0 ? 'WHERE ' + whereClauses.join(' AND ') : '';

	// Count query
	const countQuery = `
		SELECT COUNT(*) as total
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		LEFT JOIN users u ON u.id = a.user_id
		LEFT JOIN products p ON p.id = a.product_id
		${whereClause}
	`;

	const countResult = await runQuery<any>(countQuery, queryParams);
	const total = Number(countResult[0]?.total || 0);

	// Data query
	const offsetIdx = paramIndex;
	const limitIdx = paramIndex + 1;
	const dataQuery = `
		SELECT 
			a.id, 
			a.user_id, 
			a.product_id, 
			wi.current_state AS status, 
			a.created_at, 
			a.updated_at,
			u.email as user_email,
			p.name as product_name,
			p.key_slug as product_key,
			a.application_type
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		LEFT JOIN users u ON u.id = a.user_id
		LEFT JOIN products p ON p.id = a.product_id
		${whereClause}
		ORDER BY a.created_at DESC
		OFFSET @${offsetIdx} ROWS
		FETCH NEXT @${limitIdx} ROWS ONLY
	`;

	const items = await runQuery<any>(dataQuery, [...queryParams, params.offset, params.limit]);

	return { items, total };
}

/**
 * Get application details for integration (answers, sections, documents, KYC data)
 * Note: This function uses dynamic imports to avoid circular dependencies
 */
export async function getApplicationDetailsForIntegration(applicationId: number): Promise<{
	answers: any[];
	sections: any[];
	documents: any[];
	kycSession: any[];
	identity: any[];
	selfieComparisons: any[];
	kycDocuments: any[];
	addresses: any[];
	employment: any[];
	contact: any[];
}> {
	const app = await getApplicationById(applicationId);
	const userId = app && app.length > 0 ? app[0].user_id : null;

	// Dynamic imports to avoid circular dependencies
	const { getSelfieComparisonsByUserId } = await import('./kycSessions');
	const { getIdentityForIntegration } = await import('./identities');

	const [answers, sections, documents, kycSession, identity, selfieComparisons, kycDocuments, addresses, employment, contact] = await Promise.all([
		runQuery<any>(`SELECT field_key, field_value FROM application_answers WHERE application_id=@0`, [applicationId]),
		runQuery<any>(`SELECT section_key, section_data FROM application_section_answers WHERE application_id=@0`, [applicationId]),
		runQuery<any>(`SELECT id, doc_key, file_path, mime_type, size_bytes, created_at FROM application_documents WHERE application_id=@0`, [applicationId]),
		userId ? runQuery<any>('SELECT TOP 1 id, status, notes, created_at FROM kyc_sessions WHERE user_id=@0 ORDER BY created_at DESC', [userId]) : Promise.resolve([]),
		userId ? getIdentityForIntegration(userId) : Promise.resolve([]),
		userId ? getSelfieComparisonsByUserId(userId) : Promise.resolve([]),
		userId ? (async () => {
			const { getUserKycDocuments } = await import('./kycDocuments');
			const docs = await getUserKycDocuments(userId);
			return (docs || []).filter((d: any) => d.doc_key !== 'temp_upload');
		})() : Promise.resolve([]),
		userId ? runQuery<any>('SELECT * FROM addresses WHERE user_id=@0 ORDER BY is_primary DESC, created_at DESC', [userId]) : Promise.resolve([]),
		userId ? runQuery<any>('SELECT TOP 1 * FROM employment_details WHERE user_id=@0 ORDER BY created_at DESC', [userId]) : Promise.resolve([]),
		userId ? runQuery<any>('SELECT TOP 1 mobile_country_code, mobile_number, email, allow_email, allow_sms, allow_phone, allow_direct_mail, created_at, updated_at FROM contact_details WHERE user_id=@0', [userId]) : Promise.resolve([]),
	]);

	return {
		answers,
		sections,
		documents,
		kycSession,
		identity,
		selfieComparisons,
		kycDocuments,
		addresses,
		employment,
		contact
	};
}

/**
 * Check if application exists (simple check)
 */
export async function checkApplicationExists(applicationId: number): Promise<any[]> {
	return runQuery<any>(
		'SELECT TOP 1 1 FROM applications WHERE id=@0',
		[applicationId]
	);
}

/**
 * Create application (for integration)
 */
export async function createApplicationForIntegration(params: {
	userId: number;
	productId: number;
	formDefinitionId: number;
}): Promise<{ id: number }[]> {
	// Note: status removed - workflow instance will be created with initial state
	return runQuery<any>(
		'INSERT INTO applications (user_id, product_id, form_definition_id) OUTPUT INSERTED.id VALUES (@0, @1, @2)',
		[params.userId, params.productId, params.formDefinitionId]
	);
}

/**
 * @deprecated DO NOT USE - Status is now managed via workflow_instances.current_state
 * Use transitionWorkflowInTransaction from workflow service instead
 * This function is kept temporarily for backward compatibility but will be removed
 */
export async function updateApplicationStatusForIntegration(applicationId: number, status: string): Promise<void> {
	throw new Error('updateApplicationStatusForIntegration is deprecated - use workflow transitions instead');
}

/**
 * Check if user has any active (non-terminal) application for a product
 * Terminal states: COMPLETED, REJECTED, CANCELLED, DISBURSEMENT, DECLINED, ONBOARDED
 */
export async function getActiveApplicationForProduct(userId: string, productId: number) {
	return runQuery<any>(
		`SELECT TOP 1 a.id, wi.current_state AS status, a.created_at 
		 FROM applications a
		 LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		 WHERE a.user_id=@0 AND a.product_id=@1 
		   AND wi.current_state NOT IN ('COMPLETED', 'CREDIT_DECLINED', 'CANCELLED', 'DISBURSEMENT', 'OFFER_REJECTED', 'ONBOARDED')
		 ORDER BY a.created_at DESC`,
		[userId, productId]
	);
}

export async function insertDraftApplication(userId: string, productId: number, formDefinitionId: number) {
	// Note: status removed - workflow instance will be created with initial state
	return runQuery<any>(
		"INSERT INTO applications (user_id, product_id, form_definition_id) OUTPUT INSERTED.id VALUES (@0,@1,@2)",
		[userId, productId, formDefinitionId]
	);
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
		`SELECT a.id, wi.current_state AS status 
		 FROM applications a
		 LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		 WHERE a.id = @0`,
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
	// NOTE: status field removed - workflow instance now handles state transitions
	// This function only updates snapshot and submitted_at timestamp
	return runQuery<any>(
		`UPDATE applications 
		 SET computed_snapshot = @0, 
		     submitted_at = GETUTCDATE(),
		     updated_at = GETUTCDATE() 
		 WHERE id=@1`,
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
	// Always use unified application_answers table (isAgentApplication kept for backward compatibility but ignored)
	return runQuery<any>(
		`SELECT TOP 1 1 FROM application_answers WHERE application_id=@0 AND field_key=@1`,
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
	// Always use unified application_answers table (isAgentApplication kept for backward compatibility but ignored)
	return runQuery<any>(
		`UPDATE application_answers SET field_value=@2, updated_at=GETUTCDATE() WHERE application_id=@0 AND field_key=@1`,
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
	// Always use unified application_answers table (agent and user applications are now unified)
	return runQuery<any>(
		`INSERT INTO application_answers (application_id, field_key, field_value) VALUES (@0, @1, @2)`,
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
		`SELECT TOP 1 a.id, a.product_id, wi.current_state AS status, a.created_at, a.updated_at,
		        p.key_slug AS product_key, p.name AS product_name, p.short_description AS product_short_description
		 FROM applications a
		 LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		 JOIN products p ON p.id = a.product_id
		 WHERE a.user_id=@0 AND wi.current_state='APPLICATION' AND a.application_type='USER'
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
	let where: string;
	let params: any[];
	let offsetParamIndex: number;
	let sizeParamIndex: number;
	
	if (status) {
		// Include both APPROVED and OFFERED when filtering for "OFFERED"
		if (status === 'OFFERED') {
			where = 'a.user_id=@0 AND wi.current_state IN (@1, @2) AND a.application_type=\'USER\' AND NOT (wi.current_state IN (\'COMPLETED\', \'OFFER_REJECTED\', \'CREDIT_DECLINED\', \'CANCELLED\') AND a.updated_at < DATEADD(day, -30, GETDATE()))';
			params = [userId, 'APPROVED', 'OFFERED', offset, limit];
			offsetParamIndex = 3;
			sizeParamIndex = 4;
		} else {
			where = 'a.user_id=@0 AND wi.current_state=@1 AND a.application_type=\'USER\' AND NOT (wi.current_state IN (\'COMPLETED\', \'OFFER_REJECTED\', \'CREDIT_DECLINED\', \'CANCELLED\') AND a.updated_at < DATEADD(day, -30, GETDATE()))';
			params = [userId, status, offset, limit];
			offsetParamIndex = 2;
			sizeParamIndex = 3;
		}
	} else {
		where = 'a.user_id=@0 AND a.application_type=\'USER\' AND NOT (wi.current_state IN (\'COMPLETED\', \'OFFER_REJECTED\', \'CREDIT_DECLINED\', \'CANCELLED\') AND a.updated_at < DATEADD(day, -30, GETDATE()))';
		params = [userId, offset, limit];
		offsetParamIndex = 1;
		sizeParamIndex = 2;
	}
	
	return runQuery<any>(
		`SELECT a.id, a.product_id, wi.current_state AS status, a.created_at, a.updated_at,
		        p.key_slug AS product_key, p.name AS product_name, p.short_description AS product_short_description
		 FROM applications a
		 LEFT JOIN workflow_instances wi ON wi.application_id = a.id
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
	let where: string;
	let params: any[];
	
	if (status) {
		// Include both APPROVED and OFFERED when filtering for "OFFERED"
		if (status === 'OFFERED') {
			where = 'a.user_id=@0 AND wi.current_state IN (@1, @2) AND a.application_type=\'USER\'';
			params = [userId, 'APPROVED', 'OFFERED'];
		} else {
			where = 'a.user_id=@0 AND wi.current_state=@1 AND a.application_type=\'USER\'';
			params = [userId, status];
		}
	} else {
		where = 'a.user_id=@0 AND a.application_type=\'USER\'';
		params = [userId];
	}
	
	return runQuery<any>(
		`SELECT COUNT(*) as cnt 
		 FROM applications a 
		 LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		 WHERE ${where}`,
		params
	);
}

/**
 * Get agent ID from agent application
 * @param applicationId - Agent application ID
 * @returns Agent ID
 */
export async function getAgentIdFromAgentApplication(applicationId: number | string) {
	// Try unified table first, fallback to old table for backward compatibility
	const unifiedResult = await runQuery<any>(
		'SELECT created_by_agent_id as agent_id FROM applications WHERE id = @0 AND application_type = \'AGENT\'',
		[applicationId]
	);
	if (unifiedResult.length > 0) {
		return unifiedResult;
	}
	// Fallback to old table if not found
	return runQuery<any>(
		'SELECT agent_id FROM agent_applications WHERE id = @0',
		[applicationId]
	);
}

/**
 * Verify that an agent owns an application
 * @param applicationId - Agent application ID
 * @param agentId - Agent user ID to verify
 * @returns Array with id if agent owns the application, empty array otherwise
 */
export async function verifyAgentOwnsApplication(applicationId: number | string, agentId: number | string) {
	return runQuery<any>(
		'SELECT TOP 1 id FROM applications WHERE id = @0 AND created_by_agent_id = @1 AND application_type = \'AGENT\'',
		[applicationId, agentId]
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
	// Always use unified applications table (isAgentApplication kept for backward compatibility but ignored)
	return runQuery<any>(
		`UPDATE applications SET api_metadata = @0 WHERE id = @1`,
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
	// Always use unified applications table
	return runQuery<any>(
		`UPDATE applications SET api_metadata = NULL WHERE id = @0`,
		[applicationId],
		runner
	);
}

/**
 * @deprecated DO NOT USE - Status is now managed via workflow_instances.current_state
 * Use transitionWorkflowInTransaction from workflow service instead
 * This function is kept temporarily for backward compatibility but will be removed
 */
export async function updateApplicationStatus(
	applicationId: number | string,
	status: string,
	isAgentApplication: boolean,
	runner?: QueryRunner
) {
	throw new Error('updateApplicationStatus is deprecated - use workflow transitions instead');
}

/**
 * @deprecated DO NOT USE - Status is now managed via workflow_instances.current_state
 * Use transitionWorkflowInTransaction from workflow service instead
 * This function is kept temporarily for backward compatibility but will be removed
 */
export async function updateApplicationStatusByTable(
	tableName: string,
	applicationId: number,
	status: string
) {
	throw new Error('updateApplicationStatusByTable is deprecated - use workflow transitions instead');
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
	const statusList = statuses || ['SUBMITTED', 'UNDER_REVIEW', 'OFFERED', 'APPROVED', 'CREDIT_DECLINED', 'PENDING_DOCUMENTS', 'PENDING_INFORMATION', 'COMPLETED', 'ONBOARDED'];
	
	// Build status IN clause
	const statusPlaceholders = statusList.map((_, i) => `@${params.length + i}`).join(',');
	params.push(...statusList);
	
	let whereSql = `WHERE wi.current_state IN (${statusPlaceholders})`;
	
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
	
	const combinedQuery = `
		SELECT a.id, a.user_id, a.product_id, wi.current_state AS status, a.created_at, a.updated_at,
		       u.email AS user_email,
		       p.key_slug AS product_key, p.name AS product_name,
		       CASE WHEN a.application_type = 'AGENT' THEN 'agent' ELSE 'user' END as source
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN users u ON u.id = a.user_id
		JOIN products p ON p.id = a.product_id
		${whereSql}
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
	const statusList = statuses || ['SUBMITTED', 'UNDER_REVIEW', 'OFFERED', 'APPROVED', 'CREDIT_DECLINED', 'PENDING_DOCUMENTS', 'PENDING_INFORMATION', 'COMPLETED', 'ONBOARDED'];

	// Build status IN clause
	const statusPlaceholders = statusList.map((_, i) => `@${params.length + i}`).join(',');
	params.push(...statusList);

	let whereSql = `WHERE wi.current_state IN (${statusPlaceholders})`;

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
		SELECT COUNT(*) AS cnt FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN users u ON u.id = a.user_id
		JOIN products p ON p.id = a.product_id
		${whereSql}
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
		'SELECT user_id FROM applications WHERE id=@0',
		[applicationId]
	);
}

/**
 * Get applications with status filter and pagination
 * @param statuses - Array of statuses to filter by (null or empty = all non-draft)
 * @param searchQuery - Optional search query (LIKE pattern)
 * @param offset - Pagination offset
 * @param size - Page size
 * @param authorizedProductIds - Optional array of product IDs for OPS users (undefined = all products for admins)
 * @returns Array of application rows
 */
export async function getApplicationsWithStatusFilter(
	statuses: string[] | null,
	searchQuery: string | null,
	offset: number,
	size: number,
	authorizedProductIds?: string[]
) {
	const params: any[] = [];
	
	// Build status filter
	let statusFilter: string;
	if (statuses && statuses.length > 0) {
		const statusPlaceholders = statuses.map((_, i) => `@${params.length + i}`).join(',');
		statuses.forEach(s => params.push(s));
		statusFilter = `wi.current_state IN (${statusPlaceholders})`;
	} else {
		// Default: exclude APPLICATION (was DRAFT)
		params.push('APPLICATION');
		statusFilter = `wi.current_state <> @${params.length - 1}`;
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
	
	// Add product filter for OPS users
	if (authorizedProductIds !== undefined && authorizedProductIds.length > 0) {
		const productPlaceholders = authorizedProductIds.map((_, i) => `@${params.length + i}`).join(',');
		authorizedProductIds.forEach(pid => params.push(pid));
		whereSql += ` AND a.product_id IN (${productPlaceholders})`;
	} else if (authorizedProductIds !== undefined && authorizedProductIds.length === 0) {
		// OPS user with no product access - return empty result
		whereSql += ` AND 1=0`;
	}
	
	// Hide completed applications older than 30 days
	whereSql += ` AND NOT (wi.current_state IN ('COMPLETED', 'OFFER_REJECTED', 'CREDIT_DECLINED', 'CANCELLED') AND a.updated_at < DATEADD(day, -30, GETDATE()))`;
	
	const offsetIdx = params.length;
	params.push(offset);
	const sizeIdx = params.length;
	params.push(size);
	
	const combinedQuery = `
		SELECT a.id, a.user_id, a.product_id, wi.current_state AS status, a.submitted_at, a.created_at, a.updated_at,
		       u.email AS user_email,
		       p.key_slug AS product_key, p.name AS product_name,
		       CASE WHEN a.application_type = 'AGENT' THEN 'agent' ELSE 'user' END as source
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN users u ON u.id = a.user_id
		JOIN products p ON p.id = a.product_id
		${whereSql}
		ORDER BY a.updated_at DESC
		OFFSET @${offsetIdx} ROWS FETCH NEXT @${sizeIdx} ROWS ONLY
	`;
	
	return runQuery<any>(combinedQuery, params);
}

/**
 * Count applications with status filter
 * @param statuses - Array of statuses to filter by (null or empty = all non-draft)
 * @param searchQuery - Optional search query (LIKE pattern)
 * @param authorizedProductIds - Optional array of product IDs for OPS users
 * @returns Count of applications
 */
export async function countApplicationsWithStatusFilter(
	statuses: string[] | null,
	searchQuery: string | null,
	authorizedProductIds?: string[]
) {
	const params: any[] = [];
	
	// Build status filter
	let statusFilter: string;
	if (statuses && statuses.length > 0) {
		const statusPlaceholders = statuses.map((_, i) => `@${params.length + i}`).join(',');
		statuses.forEach(s => params.push(s));
		statusFilter = `wi.current_state IN (${statusPlaceholders})`;
	} else {
		// Default: exclude APPLICATION (was DRAFT)
		params.push('APPLICATION');
		statusFilter = `wi.current_state <> @${params.length - 1}`;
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
	
	// Add product filter for OPS users
	if (authorizedProductIds !== undefined && authorizedProductIds.length > 0) {
		const productPlaceholders = authorizedProductIds.map((_, i) => `@${params.length + i}`).join(',');
		authorizedProductIds.forEach(pid => params.push(pid));
		whereSql += ` AND a.product_id IN (${productPlaceholders})`;
	} else if (authorizedProductIds !== undefined && authorizedProductIds.length === 0) {
		// OPS user with no product access - return zero
		whereSql += ` AND 1=0`;
	}
	
	const countQuery = `
		SELECT COUNT(*) AS cnt FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN users u ON u.id = a.user_id
		JOIN products p ON p.id = a.product_id
		${whereSql}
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
			a.id, a.user_id, a.product_id, wi.current_state AS status,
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
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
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
			a.id, a.user_id, a.product_id, wi.current_state AS status,
			CONVERT(VARCHAR(33), a.created_at, 127) as created_at,
			CONVERT(VARCHAR(33), a.updated_at, 127) as updated_at,
			CONVERT(VARCHAR(33), a.submitted_at, 127) as submitted_at,
			p.key_slug as product_key, p.name as product_name,
			u.email as user_email, u.cell_phone as user_cell_phone,
			u.kyc_status,
			a.created_by_agent_id as onboarded_by_agent_id,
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
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN users u ON u.id = a.user_id
		JOIN products p ON p.id = a.product_id
		LEFT JOIN users agent ON agent.id = a.created_by_agent_id
		LEFT JOIN identities i ON i.user_id = u.id
		LEFT JOIN kyc_sessions ks ON ks.id = i.kyc_session_id
		WHERE a.id = @0 AND a.application_type = 'AGENT'`,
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
		{ key: 'offer_details.approved_amount', value: JSON.stringify(offerData.approved_amount) },
		{ key: 'offer_details.interest_rate', value: JSON.stringify(offerData.interest_rate) },
		{ key: 'offer_details.loan_term_months', value: JSON.stringify(offerData.loan_term_months) },
		{ key: 'offer_details.monthly_payment', value: JSON.stringify(offerData.monthly_payment) },
		{ key: 'offer_details.expires_at', value: JSON.stringify(offerData.expires_at) },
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
} | null> {
	const rows = await runQuery<any[]>(
		`SELECT field_key, field_value
		 FROM application_answers
		 WHERE application_id = @0
		   AND field_key IN ('offer_details.approved_amount','offer_details.interest_rate','offer_details.loan_term_months','offer_details.monthly_payment','offer_details.expires_at')`,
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
	};
	
	for (const row of rows) {
		const key = row.field_key.replace('offer_details.', '');
		try {
			offer[key] = row.field_value ? JSON.parse(row.field_value) : null;
		} catch {
			offer[key] = row.field_value;
		}
	}
	
	return offer;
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
		'offer_details.approved_amount',
		'offer_details.interest_rate',
		'offer_details.loan_term_months',
		'offer_details.monthly_payment',
		'offer_details.expires_at'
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



/**
 * Get application export data with user info
 * @param applicationId - Application ID
 * @returns Application row with user email, product_key, status, timestamps
 */
export async function getApplicationExportData(applicationId: number) {
	return runQuery<any>(
		`SELECT
		  a.id as application_id,
		  a.user_id,
		  u.email as user_email,
		  a.product_key,
		  wi.current_state as application_status,
		  a.submitted_at,
		  a.created_at,
		  a.updated_at
		 FROM applications a
		 LEFT JOIN users u ON a.user_id = u.id
		 LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		 WHERE a.id = @0`,
		[applicationId]
	);
}

/**
 * Get agent applications for CSV export with optional filters
 * @param filters - Filter options (productKey, agentId)
 * @returns Array of agent application rows with client and product details
 */
export async function getAgentApplicationsForExport(filters: { productKey?: string; agentId?: number | string; fromDate?: string; toDate?: string }) {
	const params: any[] = [];
	const whereClauses: string[] = [
		"wi.current_state IN ('SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'CREDIT_DECLINED', 'PENDING_DOCUMENTS', 'PENDING_INFORMATION')",
		"a.application_type = 'AGENT'"
	];
	
	let paramIdx = 0;
	if (filters.productKey) {
		whereClauses.push(`p.key_slug = @${paramIdx}`);
		params.push(filters.productKey);
		paramIdx++;
	}
	if (filters.agentId) {
		whereClauses.push(`a.created_by_agent_id = @${paramIdx}`);
		params.push(filters.agentId);
		paramIdx++;
	}
	if (filters.fromDate) {
		whereClauses.push(`COALESCE(a.submitted_at, a.created_at) >= @${paramIdx}`);
		params.push(filters.fromDate);
		paramIdx++;
	}
	if (filters.toDate) {
		whereClauses.push(`COALESCE(a.submitted_at, a.created_at) <= @${paramIdx}`);
		params.push(filters.toDate);
		paramIdx++;
	}
	
	const sql = `
		SELECT 
			a.id,
			wi.current_state AS status,
			a.submitted_at,
			a.created_at,
			a.updated_at,
			u.email as client_email,
			u.cell_phone as client_phone,
			p.name as product_name,
			p.key_slug as product_key,
			fd.json_schema
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN users u ON u.id = a.user_id
		JOIN products p ON p.id = a.product_id
		LEFT JOIN form_definitions fd ON fd.product_id = a.product_id AND fd.is_active = 1
		WHERE ${whereClauses.join(' AND ')}
		ORDER BY a.created_at DESC
	`;
	
	return runQuery<any>(sql, params);
}

/**
 * Get user applications for CSV export with optional filters
 * @param filters - Filter options (productKey)
 * @returns Array of user application rows with client and product details
 */
export async function getUserApplicationsForExport(filters: { productKey?: string; fromDate?: string; toDate?: string }) {
	const params: any[] = [];
	const whereClauses: string[] = [
		"wi.current_state IN ('SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'CREDIT_DECLINED', 'PENDING_DOCUMENTS', 'PENDING_INFORMATION')",
		"(a.application_type IS NULL OR a.application_type != 'AGENT')" // ✅ Exclude agent applications to prevent duplication
	];
	
	let paramIdx = 0;
	if (filters.productKey) {
		whereClauses.push(`p.key_slug = @${paramIdx}`);
		params.push(filters.productKey);
		paramIdx++;
	}
	if (filters.fromDate) {
		whereClauses.push(`COALESCE(a.submitted_at, a.created_at) >= @${paramIdx}`);
		params.push(filters.fromDate);
		paramIdx++;
	}
	if (filters.toDate) {
		whereClauses.push(`COALESCE(a.submitted_at, a.created_at) <= @${paramIdx}`);
		params.push(filters.toDate);
		paramIdx++;
	}
	
	const sql = `
		SELECT 
			a.id,
			wi.current_state AS status,
			a.submitted_at,
			a.created_at,
			a.updated_at,
			u.email as client_email,
			u.cell_phone as client_phone,
			p.name as product_name,
			p.key_slug as product_key,
			fd.json_schema
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN users u ON u.id = a.user_id
		JOIN products p ON p.id = a.product_id
		LEFT JOIN form_definitions fd ON fd.product_id = a.product_id AND fd.is_active = 1
		WHERE ${whereClauses.join(' AND ')}
		ORDER BY a.created_at DESC
	`;
	
	return runQuery<any>(sql, params);
}

/**
 * Get agent application answers for multiple application IDs (CSV export)
 * @param applicationIds - Array of application IDs
 * @returns Array of answer rows with application_id, field_key, field_value
 */
export async function getAgentApplicationAnswersForExport(applicationIds: (number | string)[]): Promise<any[]> {
	if (applicationIds.length === 0) return [];
	
	const placeholders = applicationIds.map((_, i) => `@${i}`).join(',');
	const sql = `
		SELECT application_id, field_key, field_value
		FROM application_answers
		WHERE application_id IN (${placeholders})
	`;
	
	return runQuery<any[]>(sql, applicationIds);
}

/**
 * Get user application answers for multiple application IDs (CSV export)
 * @param applicationIds - Array of application IDs
 * @returns Array of answer rows with application_id, field_key, field_value
 */
export async function getUserApplicationAnswersForExport(applicationIds: (number | string)[]): Promise<any[]> {
	if (applicationIds.length === 0) return [];
	
	const placeholders = applicationIds.map((_, i) => `@${i}`).join(',');
	const sql = `
		SELECT application_id, field_key, field_value
		FROM application_answers
		WHERE application_id IN (${placeholders})
	`;
	
	return runQuery<any[]>(sql, applicationIds);
}

/**
 * Get agent application section answers for multiple application IDs (CSV export)
 * @param applicationIds - Array of application IDs
 * @returns Array of section answer rows with application_id, section_key, section_data
 */
export async function getAgentApplicationSectionAnswersForExport(applicationIds: (number | string)[]): Promise<any[]> {
	if (applicationIds.length === 0) return [];
	
	const placeholders = applicationIds.map((_, i) => `@${i}`).join(',');
	const sql = `
		SELECT application_id, section_key, section_data
		FROM agent_application_section_answers
		WHERE application_id IN (${placeholders})
	`;
	
	return runQuery<any[]>(sql, applicationIds);
}

/**
 * Get user application section answers for multiple application IDs (CSV export)
 * @param applicationIds - Array of application IDs
 * @returns Array of section answer rows with application_id, section_key, section_data
 */
export async function getUserApplicationSectionAnswersForExport(applicationIds: (number | string)[]): Promise<any[]> {
	if (applicationIds.length === 0) return [];
	
	const placeholders = applicationIds.map((_, i) => `@${i}`).join(',');
	const sql = `
		SELECT application_id, section_key, section_data
		FROM application_section_answers
		WHERE application_id IN (${placeholders})
	`;
	
	return runQuery<any[]>(sql, applicationIds);
}

/**
 * Get application documents for multiple application IDs (CSV export)
 * @param applicationIds - Array of application IDs
 * @returns Array of document rows with application_id, doc_key, file_path, size_bytes, created_at
 */
export async function getApplicationDocumentsBulkForExport(applicationIds: (number | string)[]): Promise<any[]> {
	if (applicationIds.length === 0) return [];
	
	const placeholders = applicationIds.map((_, i) => `@${i}`).join(',');
	const sql = `
		SELECT application_id, doc_key, file_path, size_bytes, created_at
		FROM application_documents
		WHERE application_id IN (${placeholders})
	`;
	
	return runQuery<any[]>(sql, applicationIds);
}

/**
 * Get agent applications for export (old function for backward compatibility)
 * @param agentId - Agent ID
 * @param productKey - Optional product key filter
 * @returns Array of agent application rows
 */
export async function getAgentApplicationsForExportOld(agentId: number | string, productKey?: string) {
	const params: any[] = [agentId];
	const whereClauses: string[] = ['a.created_by_agent_id = @0', "a.application_type = 'AGENT'"];
	
	if (productKey) {
		whereClauses.push('p.key_slug = @1');
		params.push(productKey);
	}
	
	const sql = `
		SELECT 
			a.id,
			wi.current_state AS status,
			a.submitted_at,
			a.created_at,
			a.updated_at,
			u.email as client_email,
			u.cell_phone as client_phone,
			p.name as product_name,
			p.key_slug as product_key,
			fd.json_schema
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN users u ON u.id = a.user_id
		JOIN products p ON p.id = a.product_id
		LEFT JOIN form_definitions fd ON fd.product_id = a.product_id AND fd.is_active = 1
		WHERE ${whereClauses.join(' AND ')}
		ORDER BY a.created_at DESC
	`;
	
	return runQuery<any>(sql, params);
}

/**
 * Get application answers for export
 * @param applicationId - Application ID
 * @param tableName - Answers table name
 * @returns Array of answer rows with field_key, value_json
 */
export async function getApplicationAnswersForExport(applicationId: number, tableName: string) {
	return runQuery<any>(
		`SELECT field_key, field_value as value_json FROM ${tableName} WHERE application_id = @0`,
		[applicationId]
	);
}

/**
 * Check if application was initiated by an agent
 * @param applicationId - Application ID
 * @returns true if application_type='AGENT', false otherwise
 */
export async function isAgentInitiatedApplication(applicationId: number): Promise<boolean> {
	const result = await runQuery<{application_type: string}[]>(
		'SELECT application_type FROM applications WHERE id = @0',
		[applicationId]
	);
	return result[0]?.application_type === 'AGENT';
}

/**
 * Get application documents for export
 * @param applicationId - Application ID
 * @returns Array of document rows with doc_key, file_path, mime_type, size_bytes
 */
export async function getApplicationDocumentsForExport(applicationId: number) {
	return runQuery<any>(
		`SELECT doc_key, file_path, mime_type, size_bytes, created_at FROM application_documents WHERE application_id = @0`,
		[applicationId]
	);
}

/**
 * Get application section answers for export
 */
export async function getApplicationSectionAnswersForExport(applicationId: number) {
	return runQuery<any>(
		`SELECT section_key, section_data FROM application_section_answers WHERE application_id = @0`,
		[applicationId]
	);
}

/**
 * Get all applications for a user (for data export)
 */
export async function getApplicationsByUserId(userId: number) {
	return runQuery<any>(
		`SELECT 
			a.id,
			a.user_id,
			a.product_id,
			wi.current_state AS status,
			a.created_at,
			a.updated_at,
			a.submitted_at,
			a.application_type
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		WHERE a.user_id = @0 
		ORDER BY a.created_at DESC`,
		[userId]
	);
}
/**
 * Get application data for SFTP export with extended details
 * @param applicationId - Application ID
 * @param tableName - Applications table name
 * @returns Application row with product name, KYC status, user email
 */
export async function getApplicationForSftpExport(applicationId: number, tableName: string) {
	return runQuery<any>(
		`SELECT 
		  a.id as application_id,
		  a.user_id,
		  u.email as user_email,
		  a.product_key,
		  p.name as product_name,
		  wi.current_state as status,
		  a.submitted_at,
		  a.created_at,
		  k.status as kyc_status,
		  k.passed_at as kyc_passed_at
		 FROM {tableName} a
		 INNER JOIN users u ON a.user_id = u.id
		 LEFT JOIN products p ON a.product_key = p.key_slug
		 LEFT JOIN kyc_sessions k ON a.kyc_session_id = k.id
		 LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		 WHERE a.id = @0`,
		[applicationId]
	);
}

/**
 * Get submitted applications with filters
 * @param filters - Filter object
 * @param offset - Pagination offset
 * @param size - Page size
 * @returns Array of application rows
 */
export async function getSubmittedApplicationsWithFilters(
	filters: {
		searchQuery?: string | null;
		status?: string;
		productKey?: string;
		agentId?: string;
		clientName?: string;
		fromDate?: string;
		toDate?: string;
		authorizedProductIds?: string[];
	},
	offset: number,
	size: number
) {
	const params: any[] = [];
	// Default: show all non-draft applications (exclude APPLICATION/in-progress state only)
	const whereClauses: string[] = ["wi.current_state <> 'APPLICATION'"];
	let paramIdx = 0;
	
	if (filters.status) {
		whereClauses.push(`wi.current_state = @${paramIdx}`);
		params.push(filters.status);
		paramIdx++;
	}
	
	if (filters.productKey) {
		whereClauses.push(`p.key_slug = @${paramIdx}`);
		params.push(filters.productKey);
		paramIdx++;
	}
	
	if (filters.agentId) {
		whereClauses.push(`a.created_by_agent_id = @${paramIdx}`);
		params.push(filters.agentId);
		paramIdx++;
	}
	
	if (filters.clientName) {
		whereClauses.push(`(u.first_name LIKE @${paramIdx} OR u.last_name LIKE @${paramIdx} OR u.email LIKE @${paramIdx})`);
		params.push(`%${filters.clientName}%`);
		paramIdx++;
	}
	
	if (filters.fromDate) {
		whereClauses.push(`COALESCE(a.submitted_at, a.created_at) >= @${paramIdx}`);
		params.push(filters.fromDate);
		paramIdx++;
	}
	
	if (filters.toDate) {
		whereClauses.push(`COALESCE(a.submitted_at, a.created_at) <= @${paramIdx}`);
		params.push(filters.toDate);
		paramIdx++;
	}
	
	if (filters.searchQuery) {
		whereClauses.push(`(u.email LIKE @${paramIdx} OR u.first_name LIKE @${paramIdx} OR u.last_name LIKE @${paramIdx})`);
		params.push(filters.searchQuery);
		paramIdx++;
	}
	
	// Add product filter for OPS users
	if (filters.authorizedProductIds !== undefined && filters.authorizedProductIds.length > 0) {
		const productPlaceholders: string[] = [];
		filters.authorizedProductIds.forEach(pid => {
			productPlaceholders.push(`@${paramIdx}`);
			params.push(pid);
			paramIdx++;
		});
		whereClauses.push(`a.product_id IN (${productPlaceholders.join(',')})`);
	} else if (filters.authorizedProductIds !== undefined && filters.authorizedProductIds.length === 0) {
		// OPS user with no product access - return empty result
		whereClauses.push('1=0');
	}
	
	// Hide completed applications older than 30 days
	whereClauses.push(`NOT (wi.current_state IN ('COMPLETED', 'OFFER_REJECTED', 'CREDIT_DECLINED', 'CANCELLED') AND COALESCE(a.submitted_at, a.created_at) < DATEADD(day, -30, GETDATE()))`);
	
	params.push(offset, size);
	
	return runQuery<any>(`
		SELECT a.id, a.user_id, a.product_id, wi.current_state AS status,
		       COALESCE(a.submitted_at, a.created_at) as submitted_at,
		       a.created_at, a.updated_at,
		       u.email AS user_email,
		       u.first_name AS user_first_name,
		       u.last_name AS user_last_name,
		       p.key_slug AS product_key, p.name AS product_name,
		       CASE WHEN a.application_type = 'AGENT' THEN 'agent' ELSE 'user' END as source,
		       ag.email as agent_email,
		       ag.first_name as agent_first_name,
		       ag.last_name as agent_last_name
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		LEFT JOIN users u ON u.id = a.user_id
		LEFT JOIN products p ON p.id = a.product_id
		LEFT JOIN users ag ON ag.id = a.created_by_agent_id
		WHERE ${whereClauses.join(' AND ')}
		ORDER BY a.id DESC
		OFFSET @${paramIdx} ROWS FETCH NEXT @${paramIdx + 1} ROWS ONLY
	`, params);
}

/**
 * Count submitted applications with filters
 * @param filters - Filter object
 * @returns Count result
 */
export async function countSubmittedApplicationsWithFilters(filters: {
	searchQuery?: string | null;
	status?: string;
	productKey?: string;
	agentId?: string;
	clientName?: string;
	fromDate?: string;
	toDate?: string;
	authorizedProductIds?: string[];
}) {
	const params: any[] = [];
	// Default: show all non-draft applications (exclude APPLICATION/in-progress state only)
	const whereClauses: string[] = ["wi.current_state <> 'APPLICATION'"];
	let paramIdx = 0;
	
	if (filters.status) {
		whereClauses.push(`wi.current_state = @${paramIdx}`);
		params.push(filters.status);
		paramIdx++;
	}
	
	if (filters.productKey) {
		whereClauses.push(`p.key_slug = @${paramIdx}`);
		params.push(filters.productKey);
		paramIdx++;
	}
	
	if (filters.agentId) {
		whereClauses.push(`a.created_by_agent_id = @${paramIdx}`);
		params.push(filters.agentId);
		paramIdx++;
	}
	
	if (filters.clientName) {
		whereClauses.push(`(u.first_name LIKE @${paramIdx} OR u.last_name LIKE @${paramIdx} OR u.email LIKE @${paramIdx})`);
		params.push(`%${filters.clientName}%`);
		paramIdx++;
	}
	
	if (filters.fromDate) {
		whereClauses.push(`COALESCE(a.submitted_at, a.created_at) >= @${paramIdx}`);
		params.push(filters.fromDate);
		paramIdx++;
	}
	
	if (filters.toDate) {
		whereClauses.push(`COALESCE(a.submitted_at, a.created_at) <= @${paramIdx}`);
		params.push(filters.toDate);
		paramIdx++;
	}
	
	if (filters.searchQuery) {
		whereClauses.push(`(u.email LIKE @${paramIdx} OR u.first_name LIKE @${paramIdx} OR u.last_name LIKE @${paramIdx})`);
		params.push(filters.searchQuery);
		paramIdx++;
	}
	
	// Add product filter for OPS users
	if (filters.authorizedProductIds !== undefined && filters.authorizedProductIds.length > 0) {
		const productPlaceholders: string[] = [];
		filters.authorizedProductIds.forEach(pid => {
			productPlaceholders.push(`@${paramIdx}`);
			params.push(pid);
			paramIdx++;
		});
		whereClauses.push(`a.product_id IN (${productPlaceholders.join(',')})`);
	} else if (filters.authorizedProductIds !== undefined && filters.authorizedProductIds.length === 0) {
		// OPS user with no product access - return zero
		whereClauses.push('1=0');
	}
	
	return runQuery<any>(`
		SELECT COUNT(*) as cnt
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		LEFT JOIN users u ON u.id = a.user_id
		LEFT JOIN products p ON p.id = a.product_id
		WHERE ${whereClauses.join(' AND ')}
	`, params);
}
