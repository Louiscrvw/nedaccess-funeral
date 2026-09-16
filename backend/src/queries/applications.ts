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
 * Get application with status - id, product_id, status, application_type, correction_count
 */
export async function getApplicationWithStatus(applicationId: number) {
	return runQuery<any>(
		`SELECT a.id, a.product_id, wi.current_state AS status, a.application_type, a.correction_count
		 FROM applications a
		 LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		 WHERE a.id = @0`,
		[applicationId]
	);
}

/**
 * Increment the correction_count for an application by 1.
 * Use within a transaction (qr) when called from a workflow transition
 * so the bump is atomic with the state change.
 */
export async function incrementCorrectionCount(applicationId: number | string, qr?: QueryRunner) {
	const sql = 'UPDATE applications SET correction_count = correction_count + 1 WHERE id = @0';
	return runQuery<any>(sql, [applicationId], qr);
}

/**
 * Read the current correction_count for an application.
 * Returns 0 when the application does not exist or the column is null
 * (e.g., legacy rows pre-migration default backfill).
 */
export async function getCorrectionCount(applicationId: number | string, runner?: QueryRunner): Promise<number> {
	const rows = await runQuery<Array<{ correction_count: number | null }>>(
		'SELECT TOP 1 correction_count FROM applications WHERE id = @0',
		[applicationId],
		runner
	);
	return Number(rows[0]?.correction_count ?? 0);
}

/**
 * Update the rejection_reason on an application (used when transitioning to CREDIT_DECLINED)
 */
export async function updateApplicationRejectionReason(
	applicationId: number | string,
	reason: string
): Promise<void> {
	await runQuery<any>(
		'UPDATE applications SET rejection_reason = @0 WHERE id = @1',
		[reason, applicationId]
	);
}

/**
 * Get the product key_slug for an application (via join to products)
 */
export async function getApplicationProductKeySlug(applicationId: number | string): Promise<{ key_slug: string }[]> {
	return runQuery<any>(
		'SELECT p.key_slug FROM products p JOIN applications a ON a.product_id = p.id WHERE a.id = @0',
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
 * Get application ownership + workflow status (for ownership/status middleware)
 */
export async function getApplicationForOwnershipCheck(applicationId: number) {
	return runQuery<any>(
		`SELECT a.id, a.user_id, a.created_by_agent_id, a.application_type, wi.current_state as status
		 FROM applications a
		 LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		 WHERE a.id = @0`,
		[applicationId]
	);
}

/**
 * Get application user_id and product key_slug (for profile policy middleware)
 */
export async function getApplicationWithProductKey(applicationId: number) {
	return runQuery<any>(
		`SELECT TOP 1 a.user_id, p.key_slug as product_key
		 FROM applications a
		 LEFT JOIN products p ON p.id = a.product_id
		 WHERE a.id = @0`,
		[applicationId]
	);
}

/**
 * Get application for workflow transitions - id, user_id, product_id, status, application_type
 */
export async function getApplicationForWorkflow(applicationId: number) {
	return runQuery<any>(
		`SELECT a.id, a.user_id, a.product_id, wi.current_state AS status, a.application_type, a.created_by_agent_id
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
		`SELECT a.id, a.user_id, a.product_id, wi.current_state AS status, a.created_at, a.created_by_agent_id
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
			a.correction_count,
			p.key_slug as productKey,
			p.name as productName,
			ident.cis_number AS cisNumber
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		OUTER APPLY (
			SELECT TOP 1 cis_number
			FROM identities
			WHERE user_id = a.user_id
			ORDER BY id DESC
		) ident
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

	if (filters?.status === 'CANCELLED') {
		// When explicitly requesting CANCELLED, show all regardless of age
		// (don't apply the terminal-hide clause)
	} else {
		// Default: exclude CANCELLED entirely; hide other old terminal states after 30 days
		if (!filters?.status) {
			where += ` AND (wi.current_state IS NULL OR wi.current_state <> 'CANCELLED')`;
		}
		where += ` AND NOT (wi.current_state IN ('COMPLETED', 'OFFER_REJECTED', 'OFFER_EXPIRED', 'CREDIT_DECLINED', 'CANCELLED') AND a.created_at < DATEADD(day, -30, GETDATE()))`;
	}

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
	/** Snapshot of the agent's group at creation time for historical reporting. */
	groupId?: string | null;
}): Promise<Array<{ id: number }>> {
	// Note: status removed - workflow instance will be created with initial state
	return runQuery<Array<{ id: number }>>(
		`INSERT INTO applications (user_id, product_id, form_definition_id, application_type, created_by_agent_id, group_id)
		 OUTPUT INSERTED.id
		 VALUES (@0, @1, @2, 'AGENT', @3, @4)`,
		[params.userId, params.productId, params.formDefinitionId, params.agentId, params.groupId ?? null],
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
			a.correction_count,
			CONVERT(VARCHAR(33), a.created_at, 127) as created_at,
			CONVERT(VARCHAR(33), a.updated_at, 127) as updated_at,
			CONVERT(VARCHAR(33), a.submitted_at, 127) as submitted_at,
			p.name as product_name,
			p.key_slug as product_key,
			u.email as client_email,
			u.cell_phone as client_phone,
			ident.cis_number AS cis_number
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		LEFT JOIN users u ON u.id = a.user_id
		OUTER APPLY (
			SELECT TOP 1 cis_number
			FROM identities
			WHERE user_id = a.user_id
			ORDER BY id DESC
		) ident
		WHERE a.id = @0 AND a.created_by_agent_id = @1`,
		[applicationId, agentId]
	);
}

/**
 * Get applications by client ID (for agent)
 */
export async function getApplicationsByClientId(
	agentId: number | string,
	clientId: number | string,
	includeCancelled = false
): Promise<any[]> {
	const cancelledClause = includeCancelled
		? ''
		: `AND (wi.current_state IS NULL OR wi.current_state <> 'CANCELLED')`;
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
		WHERE a.created_by_agent_id = @0 AND a.user_id = @1 ${cancelledClause}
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
	/**
	 * 'complete' = latest income_verifications.outcome IN ('CLEAR','CONTINUE_FLAGGED') AND the
	 * row is no older than the current submission — the only states in which RPA should pick up
	 * the application. The freshness check matters on resubmission: a returned-for-corrections
	 * application keeps its previous verification row until the re-triggered OCR finishes, and
	 * without it RPA could pick the application up on a verification of the old answers.
	 * 'pending' is the exact inverse (no row yet, a row that hasn't resolved to
	 * CLEAR/CONTINUE_FLAGGED, or a row that predates the current submission). Applications with
	 * no income verification at all (other products, or none run yet) count as pending.
	 */
	incomeVerification?: 'complete' | 'pending';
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
	// Verification must be no older than the current submission — see `incomeVerification` above.
	const verificationIsFresh = `(a.submitted_at IS NULL OR iv.resolved_at >= a.submitted_at)`;
	if (params.incomeVerification === 'complete') {
		whereClauses.push(`(iv.outcome IN ('CLEAR', 'CONTINUE_FLAGGED') AND ${verificationIsFresh})`);
	} else if (params.incomeVerification === 'pending') {
		whereClauses.push(`(iv.outcome IS NULL OR iv.outcome NOT IN ('CLEAR', 'CONTINUE_FLAGGED') OR NOT ${verificationIsFresh})`);
	}

	const whereClause = whereClauses.length > 0 ? 'WHERE ' + whereClauses.join(' AND ') : '';

	// Latest income_verifications row per application (personal loan's routing outcome).
	const latestVerificationJoin = `
		LEFT JOIN (
			SELECT application_id, status, outcome, flags,
			       COALESCE(updated_at, created_at) AS resolved_at,
			       ROW_NUMBER() OVER (PARTITION BY application_id ORDER BY created_at DESC) AS rn
			FROM income_verifications
			WHERE application_id IS NOT NULL
		) iv ON iv.application_id = a.id AND iv.rn = 1
	`;

	// Count query
	const countQuery = `
		SELECT COUNT(*) as total
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		LEFT JOIN users u ON u.id = a.user_id
		LEFT JOIN products p ON p.id = a.product_id
		${latestVerificationJoin}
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
			a.application_type,
			iv.status AS income_verification_status,
			iv.outcome AS income_verification_outcome,
			iv.flags AS income_verification_flags
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		LEFT JOIN users u ON u.id = a.user_id
		LEFT JOIN products p ON p.id = a.product_id
		${latestVerificationJoin}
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
		   AND wi.current_state NOT IN ('COMPLETED', 'CREDIT_DECLINED', 'CANCELLED', 'DISBURSEMENT', 'OFFER_REJECTED', 'OFFER_EXPIRED', 'ONBOARDED')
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
 * Delete a single scalar answer row.
 * Called by the hidden-field cleanup after visibility re-evaluation.
 */
export async function deleteScalarAnswer(
	applicationId: number | string,
	fieldKey: string,
	runner: QueryRunner
): Promise<void> {
	await runQuery<any>(
		'DELETE FROM application_answers WHERE application_id=@0 AND field_key=@1',
		[applicationId, fieldKey],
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
 * @param runner - Optional query runner (pass to read uncommitted in-transaction writes)
 * @returns Array of answer rows with field_key and field_value
 */
export async function getApplicationAnswers(applicationId: number | string, runner?: QueryRunner) {
	return runQuery<any>(
		'SELECT field_key, field_value FROM application_answers WHERE application_id = @0',
		[applicationId],
		runner
	);
}

/**
 * Check whether an application section answer row exists (existence check only).
 * @param applicationId - Application ID
 * @param sectionKey - Section key
 * @returns Non-empty array if the row exists
 */
export async function getApplicationSectionAnswer(applicationId: number | string, sectionKey: string) {
	return runQuery<any>(
		'SELECT TOP 1 1 FROM application_section_answers WHERE application_id=@0 AND section_key=@1',
		[applicationId, sectionKey]
	);
}

/**
 * Read the JSON rows stored in an application section (e.g. dependants, children).
 * Returns a parsed array of row objects, or an empty array when the section is absent.
 * @param applicationId - Application ID
 * @param sectionKey - Section key (e.g. 'dependants', 'children')
 */
export async function getApplicationSection(
	applicationId: number | string,
	sectionKey: string
): Promise<any[]> {
	const rows = await runQuery<Array<{ section_data: string }>>(
		'SELECT TOP 1 section_data FROM application_section_answers WHERE application_id=@0 AND section_key=@1',
		[applicationId, sectionKey]
	);
	if (!rows || rows.length === 0) return [];
	try {
		const parsed = JSON.parse(rows[0]!.section_data);
		return Array.isArray(parsed) ? parsed : [];
	} catch {
		return [];
	}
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
			where = 'a.user_id=@0 AND wi.current_state IN (@1, @2) AND a.application_type=\'USER\' AND NOT (wi.current_state IN (\'COMPLETED\', \'OFFER_REJECTED\', \'OFFER_EXPIRED\', \'CREDIT_DECLINED\', \'CANCELLED\') AND a.updated_at < DATEADD(day, -30, GETDATE()))';
			params = [userId, 'APPROVED', 'OFFERED', offset, limit];
			offsetParamIndex = 3;
			sizeParamIndex = 4;
		} else if (status === 'CANCELLED') {
			// When explicitly requesting CANCELLED, show all (no 30-day age hide)
			where = 'a.user_id=@0 AND wi.current_state=@1 AND a.application_type=\'USER\'';
			params = [userId, status, offset, limit];
			offsetParamIndex = 2;
			sizeParamIndex = 3;
		} else {
			where = 'a.user_id=@0 AND wi.current_state=@1 AND a.application_type=\'USER\' AND NOT (wi.current_state IN (\'COMPLETED\', \'OFFER_REJECTED\', \'OFFER_EXPIRED\', \'CREDIT_DECLINED\', \'CANCELLED\') AND a.updated_at < DATEADD(day, -30, GETDATE()))';
			params = [userId, status, offset, limit];
			offsetParamIndex = 2;
			sizeParamIndex = 3;
		}
	} else {
		// Default: exclude CANCELLED entirely (only show on explicit request via status=CANCELLED)
		where = 'a.user_id=@0 AND a.application_type=\'USER\' AND (wi.current_state IS NULL OR wi.current_state <> \'CANCELLED\') AND NOT (wi.current_state IN (\'COMPLETED\', \'OFFER_REJECTED\', \'OFFER_EXPIRED\', \'CREDIT_DECLINED\') AND a.updated_at < DATEADD(day, -30, GETDATE()))';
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
		// Default: exclude CANCELLED (only returned on explicit status=CANCELLED request)
		where = 'a.user_id=@0 AND a.application_type=\'USER\' AND (wi.current_state IS NULL OR wi.current_state <> \'CANCELLED\')';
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
		SELECT a.id, a.user_id, a.product_id, wi.current_state AS status,
		       COALESCE(a.submitted_at, a.created_at) as submitted_at,
		       a.created_at, a.updated_at,
		       u.email AS user_email,
		       p.key_slug AS product_key, p.name AS product_name,
		       CASE WHEN a.application_type = 'AGENT' THEN 'agent' ELSE 'user' END as source
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN users u ON u.id = a.user_id
		JOIN products p ON p.id = a.product_id
		${whereSql}
		ORDER BY COALESCE(a.submitted_at, a.updated_at) DESC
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
	const isExplicitlyCancelled = statuses && statuses.length === 1 && statuses[0] === 'CANCELLED';
	if (statuses && statuses.length > 0) {
		const statusPlaceholders = statuses.map((_, i) => `@${params.length + i}`).join(',');
		statuses.forEach(s => params.push(s));
		statusFilter = `wi.current_state IN (${statusPlaceholders})`;
	} else {
		// Default: exclude APPLICATION (draft) and CANCELLED
		params.push('APPLICATION');
		params.push('CANCELLED');
		statusFilter = `wi.current_state NOT IN (@${params.length - 2}, @${params.length - 1})`;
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
	
	// Hide other terminal applications older than 30 days (not CANCELLED — handled above)
	if (!isExplicitlyCancelled) {
		whereSql += ` AND NOT (wi.current_state IN ('COMPLETED', 'OFFER_REJECTED', 'OFFER_EXPIRED', 'CREDIT_DECLINED') AND a.updated_at < DATEADD(day, -30, GETDATE()))`;
	}
	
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
		// Default: exclude APPLICATION (draft) and CANCELLED
		params.push('APPLICATION');
		params.push('CANCELLED');
		statusFilter = `wi.current_state NOT IN (@${params.length - 2}, @${params.length - 1})`;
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
			a.correction_count,
			p.key_slug as product_key, p.name as product_name,
			u.email as user_email,
			COALESCE(
				u.cell_phone,
				CASE
					WHEN cd.mobile_country_code IS NOT NULL AND cd.mobile_number IS NOT NULL
					THEN cd.mobile_country_code + cd.mobile_number
					ELSE NULL
				END
			) as user_cell_phone,
			u.kyc_status,
			u.onboarded_by_agent_id,
			agent.email as agent_email,
			-- Identity data
			i.first_name, i.last_name, i.middle_name, i.id_number, i.id_type,
			i.date_of_birth, i.sex, i.nationality, i.title,
			i.marital_status, i.married_in_community_of_property,
			i.spouse_first_name, i.spouse_last_name, i.spouse_id_number,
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
		LEFT JOIN contact_details cd ON cd.user_id = u.id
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
			a.correction_count,
			p.key_slug as product_key, p.name as product_name,
			u.email as user_email,
			COALESCE(
				u.cell_phone,
				CASE
					WHEN cd.mobile_country_code IS NOT NULL AND cd.mobile_number IS NOT NULL
					THEN cd.mobile_country_code + cd.mobile_number
					ELSE NULL
				END
			) as user_cell_phone,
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
		LEFT JOIN contact_details cd ON cd.user_id = u.id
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
		loan_term_months?: number;
		monthly_payment?: number;
		expires_at: string;
	},
	runner?: QueryRunner
) {
	const fields: Array<{ key: string; value: string }> = [
		{ key: 'offer_details.approved_amount', value: JSON.stringify(offerData.approved_amount) },
		{ key: 'offer_details.interest_rate', value: JSON.stringify(offerData.interest_rate) },
		{ key: 'offer_details.expires_at', value: JSON.stringify(offerData.expires_at) },
	];
	if (offerData.loan_term_months != null) {
		fields.push({ key: 'offer_details.loan_term_months', value: JSON.stringify(offerData.loan_term_months) });
	}
	if (offerData.monthly_payment != null) {
		fields.push({ key: 'offer_details.monthly_payment', value: JSON.stringify(offerData.monthly_payment) });
	}
	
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
	// Default: exclude APPLICATION (draft) and CANCELLED; show CANCELLED only when explicitly requested
	const whereClauses: string[] = ["wi.current_state <> 'APPLICATION'"];
	let paramIdx = 0;
	
	if (filters.status) {
		whereClauses.push(`wi.current_state = @${paramIdx}`);
		params.push(filters.status);
		paramIdx++;
	} else {
		// No explicit status requested: hide CANCELLED from default view
		whereClauses.push("wi.current_state <> 'CANCELLED'");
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
	
	// Hide other terminal applications older than 30 days (not CANCELLED — handled above)
	if (filters.status !== 'CANCELLED') {
		whereClauses.push(`NOT (wi.current_state IN ('COMPLETED', 'OFFER_REJECTED', 'OFFER_EXPIRED', 'CREDIT_DECLINED') AND COALESCE(a.submitted_at, a.created_at) < DATEADD(day, -30, GETDATE()))`);
	}
	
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
	// Default: exclude APPLICATION (draft) and CANCELLED; show CANCELLED only when explicitly requested
	const whereClauses: string[] = ["wi.current_state <> 'APPLICATION'"];
	let paramIdx = 0;
	
	if (filters.status) {
		whereClauses.push(`wi.current_state = @${paramIdx}`);
		params.push(filters.status);
		paramIdx++;
	} else {
		// No explicit status requested: hide CANCELLED from default count
		whereClauses.push("wi.current_state <> 'CANCELLED'");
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

/**
 * Select applications for a scheduled batch SFTP export.
 *
 * Returns a denormalized row per application with the joined user/product
 * fields. Ordered by submitted_at ASC, id ASC so that watermarking
 * (last_exported_submitted_at) is deterministic across runs.
 *
 * `productKey` filters by `products.key_slug`. `statusList` filters by
 * `workflow_instances.current_state` - if empty, no status filter is applied.
 * `sinceSubmittedAt` (exclusive) drives INCREMENTAL/WINDOW modes; pass null
 * for SNAPSHOT/first-INCREMENTAL run.
 */
export async function selectApplicationsForBatchExport(opts: {
	productKey: string;
	statusList: string[];
	sinceSubmittedAt: Date | null;
	untilSubmittedAt: Date | null;
	limit: number;
}): Promise<Array<{
	application_id: string;
	user_id: string | null;
	user_email: string | null;
	user_first_name: string | null;
	user_last_name: string | null;
	user_full_name: string | null;
	user_cell_phone: string | null;
	user_id_number: string | null;
	product_key: string | null;
	product_name: string | null;
	status: string | null;
	application_type: string | null;
	submitted_at: Date | null;
	created_at: Date;
	updated_at: Date | null;
}>> {
	const params: SqlParams = [];
	const where: string[] = ['p.key_slug = @0'];
	params.push(opts.productKey);

	if (opts.statusList.length > 0) {
		const placeholders = opts.statusList.map((s) => {
			params.push(s);
			return `@${params.length - 1}`;
		});
		where.push(`wi.current_state IN (${placeholders.join(',')})`);
	}

	if (opts.sinceSubmittedAt) {
		where.push(`a.submitted_at > @${params.length}`);
		params.push(opts.sinceSubmittedAt);
	}
	if (opts.untilSubmittedAt) {
		where.push(`a.submitted_at <= @${params.length}`);
		params.push(opts.untilSubmittedAt);
	}

	// Always require submitted_at to be set so SNAPSHOT/INCREMENTAL only sees
	// actually submitted applications - drafts have submitted_at IS NULL.
	where.push('a.submitted_at IS NOT NULL');

	const sql = `
		SELECT TOP (${Math.max(1, Math.min(opts.limit, 50000))})
		       a.id AS application_id,
		       a.user_id,
		       u.email AS user_email,
		       u.first_name AS user_first_name,
		       u.last_name AS user_last_name,
		       LTRIM(RTRIM(CONCAT(ISNULL(u.first_name, ''), ' ', ISNULL(u.last_name, '')))) AS user_full_name,
		       u.cell_phone AS user_cell_phone,
		       i.id_number AS user_id_number,
		       p.key_slug AS product_key,
		       p.name AS product_name,
		       wi.current_state AS status,
		       a.application_type,
		       a.submitted_at,
		       a.created_at,
		       a.updated_at
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		LEFT JOIN users u ON u.id = a.user_id
		LEFT JOIN identities i ON i.user_id = u.id
		LEFT JOIN products p ON p.id = a.product_id
		WHERE ${where.join(' AND ')}
		ORDER BY a.submitted_at ASC, a.id ASC
	`;

	return runQuery(sql, params);
}

/**
 * Wide denormalized batch select used by the scheduled SFTP export.
 *
 * Adds joined columns from:
 *   - identities (one row per user)
 *   - addresses (primary RESIDENTIAL + primary POSTAL via OUTER APPLY)
 *   - employment_details (latest row via OUTER APPLY)
 *   - kyc_sessions + liveness_verifications + latest selfie_comparison
 *
 * Multi-row tables (addresses, employment_details, selfie_comparisons) are
 * collapsed to a single "current" row per application so the CSV stays flat.
 * Columns are explicitly aliased with prefixes (identity_*, residential_*,
 * postal_*, employment_*, kyc_*, liveness_*, latest_selfie_*, user_*, product_id)
 * so the JS row object is unambiguous.
 *
 * The same filtering / ordering / paging contract as `selectApplicationsForBatchExport`
 * (kept side-by-side so per-row exports can keep using the lighter query if
 * they need it).
 */
export async function selectApplicationsForBatchExportV2(opts: {
	productKeys: string[];
	statusList: string[];
	sinceSubmittedAt: Date | null;
	untilSubmittedAt: Date | null;
	limit: number;
}): Promise<any[]> {
	const params: SqlParams = [];
	const keyPlaceholders = opts.productKeys.map((k) => {
		params.push(k);
		return `@${params.length - 1}`;
	});
	const where: string[] = [`p.key_slug IN (${keyPlaceholders.join(',')})`];

	if (opts.statusList.length > 0) {
		const placeholders = opts.statusList.map((s) => {
			params.push(s);
			return `@${params.length - 1}`;
		});
		where.push(`wi.current_state IN (${placeholders.join(',')})`);
	}

	// Effective submitted_at = best-known "moment this app entered SUBMITTED",
	// resilient to historical NULLs. Order:
	//   1) applications.submitted_at (the canonical denormalized stamp)
	//   2) earliest workflow_events row whose to_state = 'SUBMITTED' for this app
	//   3) applications.updated_at (last-resort proxy)
	// After the Phase 1+2 fixes this almost always reduces to (1); the rest is
	// belt-and-braces for legacy rows and any future regression in the
	// transition writers.
	const effectiveSubmittedAtExpr = `COALESCE(
		a.submitted_at,
		(
		  SELECT MIN(we.created_at)
		  FROM workflow_events we
		  INNER JOIN workflow_instances wi2 ON wi2.id = we.workflow_instance_id
		  WHERE wi2.application_id = a.id
		    AND we.to_state = 'SUBMITTED'
		),
		a.updated_at
	)`;

	if (opts.sinceSubmittedAt) {
		where.push(`${effectiveSubmittedAtExpr} > @${params.length}`);
		params.push(opts.sinceSubmittedAt);
	}
	if (opts.untilSubmittedAt) {
		where.push(`${effectiveSubmittedAtExpr} <= @${params.length}`);
		params.push(opts.untilSubmittedAt);
	}

	// Workflow source-of-truth: anything past APPLICATION counts as "submitted".
	// This matches the admin "submitted applications" view definition and avoids
	// the previous strict `submitted_at IS NOT NULL` filter which silently
	// dropped rows whose stamp was missed by a writer loophole.
	where.push("wi.current_state IS NOT NULL AND wi.current_state <> 'APPLICATION'");

	const safeTop = Math.max(1, Math.min(opts.limit, 50000));

	const sql = `
		SELECT TOP (${safeTop})
		       a.id                                          AS application_id,
		       a.user_id                                     AS user_id,
		       a.product_id                                  AS product_id,
		       a.application_type                            AS application_type,
		       a.submitted_at                                AS submitted_at,
		       ${effectiveSubmittedAtExpr}                   AS effective_submitted_at,
		       a.created_at                                  AS created_at,
		       a.updated_at                                  AS updated_at,
		       i.kyc_session_id                              AS kyc_session_id,

		       p.key_slug                                    AS product_key,
		       p.name                                        AS product_name,
		       wi.current_state                              AS status,

		       u.email                                       AS user_email,
		       u.first_name                                  AS user_first_name,
		       u.last_name                                   AS user_last_name,
		       LTRIM(RTRIM(CONCAT(ISNULL(u.first_name, ''), ' ', ISNULL(u.last_name, '')))) AS user_full_name,
		       u.cell_phone                                  AS user_cell_phone,
		       u.kyc_status                                  AS user_kyc_status,
		       u.kyc_passed_at                               AS user_kyc_passed_at,

		       i.id_number                                   AS user_id_number,

		       i.title                                       AS identity_title,
		       i.first_name                                  AS identity_first_name,
		       i.middle_name                                 AS identity_middle_name,
		       i.last_name                                   AS identity_last_name,
		       i.date_of_birth                               AS identity_date_of_birth,
		       i.sex                                         AS identity_sex,
		       i.nationality                                 AS identity_nationality,
		       i.place_of_birth                              AS identity_place_of_birth,
		       i.country_of_birth                            AS identity_country_of_birth,
		       i.residence_status                            AS identity_residence_status,
		       i.marital_status                              AS identity_marital_status,
		       i.married_in_community_of_property            AS identity_married_in_community_of_property,
		       i.spouse_first_name                           AS identity_spouse_first_name,
		       i.spouse_last_name                            AS identity_spouse_last_name,
		       i.spouse_id_number                            AS identity_spouse_id_number,
		       i.spouse_date_of_birth                        AS identity_spouse_date_of_birth,
		       i.qualification_level                         AS identity_qualification_level,
		       i.has_multiple_citizenships                   AS identity_has_multiple_citizenships,
		       i.is_us_citizen                               AS identity_is_us_citizen,
		       i.has_foreign_tax_obligations                 AS identity_has_foreign_tax_obligations,
		       i.compliance_details                          AS identity_compliance_details,
		       i.id_type                                     AS identity_id_type,
		       i.id_number                                   AS identity_id_number,
		       i.cis_number                                  AS identity_cis_number,
		       i.passport_issue_date                         AS identity_passport_issue_date,
		       i.passport_expiry_date                        AS identity_passport_expiry_date,
		       i.passport_issue_place                        AS identity_passport_issue_place,
		       i.passport_issue_country                      AS identity_passport_issue_country,
		       i.verification_source                         AS identity_verification_source,
		       i.verified_at                                 AS identity_verified_at,
		       i.verified_by_agent_id                        AS identity_verified_by_agent_id,
		       i.confidence_score                            AS identity_confidence_score,

		       ra.unit_number                                AS residential_unit_number,
		       ra.building_name                              AS residential_building_name,
		       ra.street_number                              AS residential_street_number,
		       ra.street_name                                AS residential_street_name,
		       ra.address_line_1                             AS residential_address_line_1,
		       ra.address_line_2                             AS residential_address_line_2,
		       ra.suburb                                     AS residential_suburb,
		       ra.city                                       AS residential_city,
		       ra.region                                     AS residential_region,
		       ra.postal_code                                AS residential_postal_code,
		       ra.country                                    AS residential_country,
		       ra.is_primary                                 AS residential_is_primary,

		       pa.unit_number                                AS postal_unit_number,
		       pa.building_name                              AS postal_building_name,
		       pa.street_number                              AS postal_street_number,
		       pa.street_name                                AS postal_street_name,
		       pa.address_line_1                             AS postal_address_line_1,
		       pa.address_line_2                             AS postal_address_line_2,
		       pa.suburb                                     AS postal_suburb,
		       pa.city                                       AS postal_city,
		       pa.region                                     AS postal_region,
		       pa.postal_code                                AS postal_postal_code,
		       pa.country                                    AS postal_country,
		       pa.is_primary                                 AS postal_is_primary,

		       ed.employment_status                          AS employment_status,
		       ed.income_sources                             AS employment_income_sources,
		       ed.occupation                                 AS employment_occupation,
		       ed.designation                                AS employment_designation,
		       ed.employer_name                              AS employment_employer_name,
		       ed.income_frequency                           AS employment_income_frequency,
		       ed.total_monthly_income                       AS employment_total_monthly_income,
		       ed.married_in_community_of_property           AS employment_married_in_community_of_property,
		       ed.srcfunds_salary                            AS employment_srcfunds_salary,
		       ed.srcfunds_business                          AS employment_srcfunds_business,
		       ed.srcfunds_investment                        AS employment_srcfunds_investment,
		       ed.srcfunds_pension                           AS employment_srcfunds_pension,
		       ed.srcfunds_other                             AS employment_srcfunds_other,
		       ed.srcfunds_other_description                 AS employment_srcfunds_other_description,

		       ks.session_id                                 AS kyc_session_external_id,
		       ks.kind                                       AS kyc_kind,
		       ks.document_type                              AS kyc_document_type,
		       ks.status                                     AS kyc_status,
		       ks.processed_at                               AS kyc_processed_at,
		       ks.notes                                      AS kyc_notes,

		       lv.aws_session_id                             AS liveness_aws_session_id,
		       lv.status                                     AS liveness_status,
		       lv.confidence_score                           AS liveness_confidence_score,
		       lv.confidence_threshold                       AS liveness_confidence_threshold,
		       lv.selfie_similarity                          AS liveness_selfie_similarity,
		       lv.id_front_similarity                        AS liveness_id_front_similarity,
		       lv.verified_at                                AS liveness_verified_at,

		       sc.compared_to                                AS latest_selfie_compared_to,
		       sc.similarity                                 AS latest_selfie_similarity,
		       sc.threshold                                  AS latest_selfie_threshold,
		       sc.passed                                     AS latest_selfie_passed,

		       cd.mobile_country_code                        AS contact_mobile_country_code,
		       cd.mobile_number                              AS contact_mobile_number
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		LEFT JOIN users u              ON u.id = a.user_id
		LEFT JOIN identities i         ON i.user_id = u.id
		LEFT JOIN products p           ON p.id = a.product_id
		LEFT JOIN kyc_sessions ks      ON ks.id = i.kyc_session_id
		LEFT JOIN liveness_verifications lv ON lv.kyc_session_id = ks.id
		OUTER APPLY (
		  SELECT TOP 1 ra1.*
		  FROM addresses ra1
		  WHERE ra1.user_id = u.id AND ra1.address_type = 'RESIDENTIAL'
		  ORDER BY ra1.is_primary DESC, ra1.created_at DESC
		) ra
		OUTER APPLY (
		  SELECT TOP 1 pa1.*
		  FROM addresses pa1
		  WHERE pa1.user_id = u.id AND pa1.address_type = 'POSTAL'
		  ORDER BY pa1.is_primary DESC, pa1.created_at DESC
		) pa
		OUTER APPLY (
		  SELECT TOP 1 ed1.*
		  FROM employment_details ed1
		  WHERE ed1.user_id = u.id
		  ORDER BY ed1.created_at DESC
		) ed
		OUTER APPLY (
		  SELECT TOP 1 sc1.*
		  FROM selfie_comparisons sc1
		  WHERE sc1.kyc_session_id = ks.id
		  ORDER BY sc1.id DESC
		) sc
		OUTER APPLY (
		  SELECT TOP 1 cd1.mobile_country_code, cd1.mobile_number
		  FROM contact_details cd1
		  WHERE cd1.user_id = u.id
		  ORDER BY cd1.created_at DESC
		) cd
		WHERE ${where.join(' AND ')}
		ORDER BY ${effectiveSubmittedAtExpr} ASC, a.id ASC
	`;

	return runQuery<any[]>(sql, params);
}

/**
 * Bulk fetch flat application_answers for many applications. Returns a
 * Map<applicationId, Record<fieldKey, parsedValue>>. Field values that
 * look like JSON are JSON.parsed; everything else is returned as-is.
 */
export async function fetchAnswersForApplications(
	applicationIds: Array<number | string>
): Promise<Map<string, Record<string, unknown>>> {
	const out = new Map<string, Record<string, unknown>>();
	if (!applicationIds || applicationIds.length === 0) return out;

	const placeholders = applicationIds.map((_, idx) => `@${idx}`).join(',');
	const rows = await runQuery<Array<{ application_id: string; field_key: string; field_value: string | null }>>(
		`SELECT application_id, field_key, field_value
		 FROM application_answers
		 WHERE application_id IN (${placeholders})`,
		applicationIds as SqlParams
	);

	for (const r of rows || []) {
		const appId = String(r.application_id);
		let bucket = out.get(appId);
		if (!bucket) {
			bucket = {};
			out.set(appId, bucket);
		}
		bucket[r.field_key] = parseAnswerValue(r.field_value);
	}

	return out;
}

/**
 * Bulk fetch section_data blobs for many applications and flatten them
 * into the same Map<applicationId, Record<fieldKey, value>> shape.
 *
 * Section data is stored as a JSON object whose keys are field keys for
 * that section; we spread those keys into the flat map. If a flat
 * application_answer also exists for the same key the caller is expected
 * to overlay it (caller responsibility - we only return the section view).
 */
export async function fetchSectionAnswersForApplications(
	applicationIds: Array<number | string>
): Promise<Map<string, Record<string, unknown>>> {
	const out = new Map<string, Record<string, unknown>>();
	if (!applicationIds || applicationIds.length === 0) return out;

	const placeholders = applicationIds.map((_, idx) => `@${idx}`).join(',');
	const rows = await runQuery<Array<{ application_id: string; section_key: string; section_data: string | null }>>(
		`SELECT application_id, section_key, section_data
		 FROM application_section_answers
		 WHERE application_id IN (${placeholders})`,
		applicationIds as SqlParams
	);

	for (const r of rows || []) {
		const appId = String(r.application_id);
		let bucket = out.get(appId);
		if (!bucket) {
			bucket = {};
			out.set(appId, bucket);
		}
		// Always carry the raw section blob too so repeater columns
		// (`<section_key>_items`) can pick it up.
		const parsed = parseAnswerValue(r.section_data);
		if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
			Object.assign(bucket, parsed as Record<string, unknown>);
		}
		bucket[`__section__${r.section_key}`] = parsed;
	}

	return out;
}

/**
 * Aggregate risk_events per kyc_session for export. Returns a map of
 * sessionId -> { count, maxScore, summary[] } so the export row can render
 * three compact columns instead of joining the raw row stream.
 */
export async function fetchRiskAggregatesBySession(
	sessionIds: Array<number | string>
): Promise<Map<string, { count: number; maxScore: number; summary: Array<Record<string, unknown>> }>> {
	const out = new Map<string, { count: number; maxScore: number; summary: Array<Record<string, unknown>> }>();
	if (!sessionIds || sessionIds.length === 0) return out;

	const placeholders = sessionIds.map((_, idx) => `@${idx}`).join(',');
	const rows = await runQuery<Array<{
		kyc_session_id: string;
		event_type: string;
		risk_level: string;
		risk_score: number | null;
		resolved: boolean | number | null;
		created_at: Date;
	}>>(
		`SELECT kyc_session_id, event_type, risk_level, risk_score, resolved, created_at
		 FROM risk_events
		 WHERE kyc_session_id IN (${placeholders})
		 ORDER BY created_at DESC`,
		sessionIds as SqlParams
	);

	for (const r of rows || []) {
		const sid = String(r.kyc_session_id);
		let agg = out.get(sid);
		if (!agg) {
			agg = { count: 0, maxScore: 0, summary: [] };
			out.set(sid, agg);
		}
		agg.count += 1;
		const score = Number(r.risk_score ?? 0);
		if (Number.isFinite(score) && score > agg.maxScore) agg.maxScore = score;
		agg.summary.push({
			event_type: r.event_type,
			risk_level: r.risk_level,
			risk_score: score,
			resolved: !!r.resolved,
			created_at: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
		});
	}

	return out;
}

/**
 * Best-effort JSON parse used by the answer fetchers. Treats a leading
 * `{` / `[` / numeric / boolean string as parseable; otherwise returns the
 * raw string. Mirrors the pattern in `applicationExportService.fetchApplicationData`.
 */
function parseAnswerValue(raw: string | null | undefined): unknown {
	if (raw === null || raw === undefined) return null;
	if (typeof raw !== 'string') return raw;
	const trimmed = raw.trim();
	if (trimmed === '') return '';
	const first = trimmed.charAt(0);
	// Only attempt JSON.parse for values that are actually JSON-shaped.
	// Do NOT treat codes like "0_5999" / "6000_10000" as numbers — a leading
	// digit alone is not enough (JSON.parse would fail, and parseFloat would
	// wrongly coerce "0_5999" → 0).
	const isJsonLike =
		first === '{' ||
		first === '[' ||
		first === '"' ||
		trimmed === 'true' ||
		trimmed === 'false' ||
		trimmed === 'null' ||
		/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(trimmed);
	if (isJsonLike) {
		try {
			return JSON.parse(trimmed);
		} catch {
			return raw;
		}
	}
	return raw;
}

/**
 * Clear quote-derived answer fields and stored quote data when an application
 * is flagged for corrections. Applies to Funeral TCS, Funeral Fixed and MyCover Life.
 *
 * Wiped fields:
 *   - review_quote.tracking_id       (Nedbank quote reference number)
 *   - review_quote.accept_tcs        (agent affordability attestation)
 *   - review_quote.gross_premium / discount_amount / discount_percentage / admin_fee / total_premium
 *   - review_quote.coverages         (per-benefit premium breakdown)
 *   - declaration.signature / signature_date / confirm
 *   - consultant.signature / signature_date
 *   - applications.api_metadata      (raw Nedbank quote API response)
 *   - applications.computed_snapshot (point-in-time form snapshot)
 */
export async function clearFuneralQuoteAnswers(
	applicationId: number | string,
	runner?: QueryRunner
): Promise<void> {
	await runQuery<any>(
		`DELETE FROM application_answers
		 WHERE application_id = @0
		   AND field_key IN (
		     'review_quote.tracking_id',
		     'review_quote.accept_tcs',
		     'review_quote.gross_premium',
		     'review_quote.discount_amount',
		     'review_quote.discount_percentage',
		     'review_quote.admin_fee',
		     'review_quote.total_premium',
		     'review_quote.coverages',
		     'review_quote.dependants_fingerprint',
		     'declaration.signature',
		     'declaration.signature_date',
		     'declaration.confirm',
		     'consultant.signature',
		     'consultant.signature_date'
		   )`,
		[applicationId],
		runner
	);
	await runQuery<any>(
		`UPDATE applications
		 SET api_metadata = NULL, computed_snapshot = NULL, updated_at = GETUTCDATE()
		 WHERE id = @0`,
		[applicationId],
		runner
	);
}

/**
 * Get application with user, product, kyc and workflow data (for download package)
 */
export async function getApplicationDataForDownload(applicationId: string | number): Promise<any[]> {
	return runQuery<any[]>(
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
		 FROM applications a
		 INNER JOIN users u ON a.user_id = u.id
		 LEFT JOIN products p ON a.product_key = p.key_slug
		 LEFT JOIN kyc_sessions k ON a.kyc_session_id = k.id
		 LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		 WHERE a.id = @0`,
		[applicationId]
	);
}

/**
 * Get application details for signature document generation/preview
 */
export async function getApplicationForSignatureDocuments(applicationId: number): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT a.id, wi.current_state as status, a.created_at, a.created_by_agent_id, p.name as product_name, a.api_metadata
		 FROM applications a
		 JOIN products p ON p.id = a.product_id
		 LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		 WHERE a.id = @0`,
		[applicationId]
	);
}

/**
 * Get vehicle form data for invoice verification
 */
export async function getVehicleFormDataForVerification(applicationId: number): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT
		   aa_make.field_value   AS vehicle_make,
		   aa_model.field_value  AS vehicle_model,
		   aa_year.field_value   AS vehicle_year,
		   aa_price.field_value  AS cash_price,
		   aa_supp.field_value   AS supplier
		 FROM applications a
		 LEFT JOIN application_answers aa_make  ON aa_make.application_id  = a.id AND aa_make.field_key  = 'vehicle_details.vehicle_make'
		 LEFT JOIN application_answers aa_model ON aa_model.application_id = a.id AND aa_model.field_key = 'vehicle_details.vehicle_model'
		 LEFT JOIN application_answers aa_year  ON aa_year.application_id  = a.id AND aa_year.field_key  = 'vehicle_details.vehicle_year'
		 LEFT JOIN application_answers aa_price ON aa_price.application_id = a.id AND aa_price.field_key = 'finance_details.cash_price'
		 LEFT JOIN application_answers aa_supp  ON aa_supp.application_id  = a.id AND aa_supp.field_key  = 'vehicle_details.supplier_dealership'
		 WHERE a.id = @0`,
		[applicationId]
	);
}

/**
 * Get application user_id and agent_id for KYC prefill
 */
export async function getApplicationUserForPrefill(applicationId: number): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT TOP 1 a.user_id, u.onboarded_by_agent_id
		 FROM applications a
		 JOIN users u ON u.id = a.user_id
		 WHERE a.id = @0`,
		[applicationId]
	);
}

/**
 * Get application ID, workflow status and product key slug (for certificate generation)
 */
export async function getApplicationStatusWithProductKey(applicationId: number): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT TOP 1 a.id, wi.current_state AS status, p.key_slug as product_key
		 FROM applications a
		 JOIN products p ON p.id = a.product_id
		 LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		 WHERE a.id = @0`,
		[applicationId]
	);
}

/**
 * Set the credit-check enrichment status on an application. Enrichment only —
 * never a workflow transition (see docs/credit info/00-overview.md hard boundaries).
 * Values: 'Pending' | 'Complete' | 'NotFound' | 'Failed'.
 */
export async function updateApplicationCreditCheckStatus(
	applicationId: number | string,
	status: 'Pending' | 'Complete' | 'NotFound' | 'Failed',
	runner?: QueryRunner
): Promise<void> {
	await runQuery<any>(
		'UPDATE applications SET credit_check_status = @1 WHERE id = @0',
		[applicationId, status],
		runner
	);
}

/**
 * Get the credit-check enrichment status + userId for an application.
 */
export async function getApplicationCreditCheckStatus(applicationId: number | string): Promise<any[]> {
	return runQuery<any[]>(
		'SELECT TOP 1 id, user_id, credit_check_status FROM applications WHERE id = @0',
		[applicationId]
	);
}

/**
 * Get personal loan and overdraft applications currently in OFFERED state that have a stored
 * offer_details.expires_at answer. The worker parses the JSON value and decides
 * which rows have actually passed their expiry — SQL cannot reliably parse the
 * JSON-encoded datetime stored in field_value.
 */
export async function getOfferedPersonalLoanApplicationsWithExpiry(): Promise<Array<{
	id: number;
	application_type: string;
	product_key: string;
	expires_at_value: string | null;
}>> {
	return runQuery<any[]>(
		`SELECT a.id, a.application_type, p.key_slug AS product_key, aa.field_value AS expires_at_value
		 FROM applications a
		 JOIN products p ON p.id = a.product_id AND p.key_slug IN ('personal_loan', 'overdraft')
		 JOIN workflow_instances wi ON wi.application_id = a.id AND wi.current_state = 'OFFERED'
		 LEFT JOIN application_answers aa
		   ON aa.application_id = a.id AND aa.field_key = 'offer_details.expires_at'`
	);
}

/**
 * Personal-loan and overdraft applications stuck in SUBMITTED whose income verification
 * never completed (no result row, or only a row still 'PENDING') more than
 * `cutoffHours` after they were submitted. Used by incomeVerificationTimeoutWorker
 * to bounce applications whose bank-statement OCR/verification silently stalled —
 * the single clock is AWS_TEXTRACT_MAX_JOB_AGE_HOURS plus a grace window, so this
 * never races the Textract poller's own failure handling.
 *
 * A verification only counts as completed if it is no older than the current
 * submission. Resubmitting re-triggers OCR and refreshes `submitted_at`, so
 * without that check a stalled *re*-verification would look complete forever on
 * the strength of the previous submission's row and never get bounced.
 */
export async function getSubmittedPersonalLoanApplicationsAwaitingVerification(
	cutoffHours: number
): Promise<Array<{
	id: number;
	application_type: string;
	product_key: string;
}>> {
	return runQuery<any[]>(
		`SELECT a.id, a.application_type, p.key_slug AS product_key
		 FROM applications a
		 JOIN products p ON p.id = a.product_id AND p.key_slug IN ('personal_loan', 'overdraft')
		 JOIN workflow_instances wi ON wi.application_id = a.id AND wi.current_state = 'SUBMITTED'
		 WHERE a.submitted_at IS NOT NULL
		   AND a.submitted_at < DATEADD(hour, -@0, GETUTCDATE())
		   AND NOT EXISTS (
		     SELECT 1 FROM income_verifications iv
		     WHERE iv.application_id = a.id
		       AND iv.status <> 'PENDING'
		       AND COALESCE(iv.updated_at, iv.created_at) >= a.submitted_at
		   )`,
		[cutoffHours]
	);
}

/**
 * NedAccess-side existing cover totals for MyCover Life cover-over-max checks.
 * Life: other life_cover apps' death benefit.
 * Funeral: Life funeral rider/main + funeral_cover_tcs (BYO) only.
 * Explicitly excludes funeral_fixed / Fixed R30k products from the N$100k funeral aggregate.
 * Upstream BaNCS in-force totals (when available) should be added on top by the caller.
 */
export async function getExistingLifeAndFuneralCoverForUser(
	userId: number | string,
	excludeApplicationId?: number | null,
): Promise<{ existingLifeCover: number; existingFuneralCover: number; source: 'nedaccess_applications' }> {
	const detailed = await runQuery<Array<{ application_id: number; product_key: string; field_key: string; field_value: string }>>(
		`SELECT a.id AS application_id, p.key_slug AS product_key, aa.field_key, aa.field_value
		 FROM applications a
		 JOIN products p ON p.id = a.product_id
		 JOIN application_answers aa ON aa.application_id = a.id
		 LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		 WHERE a.user_id = @0
		   AND (@1 IS NULL OR a.id <> @1)
		   AND ISNULL(wi.current_state, '') NOT IN ('CANCELLED')
		   AND p.key_slug IN ('life_cover', 'funeral_cover_tcs')
		   AND aa.field_key IN (
		     'death_cover.death_cover_amount',
		     'death_cover.funeral_rider_cover_amount',
		     'death_cover.add_funeral_rider',
		     'funeral_main.cover_amount',
		     'funeral_main.include_funeral_main',
		     'setup_plan.self_cover_amount'
		   )`,
		[userId, excludeApplicationId ?? null],
	);

	const parseNum = (raw: string | undefined): number => {
		if (raw == null) return 0;
		try {
			const v = JSON.parse(String(raw));
			const n = Number(v);
			return Number.isFinite(n) ? n : 0;
		} catch {
			const n = Number(raw);
			return Number.isFinite(n) ? n : 0;
		}
	};
	const parseTruthy = (raw: string | undefined): boolean => {
		if (raw == null) return false;
		try {
			const v = JSON.parse(String(raw));
			return v === true || v === 'true' || v === 1 || v === '1' || v === 'yes';
		} catch {
			const s = String(raw).trim().toLowerCase();
			return s === 'true' || s === '1' || s === 'yes';
		}
	};

	const byApp = new Map<number, { product_key: string; answers: Record<string, string> }>();
	for (const r of detailed) {
		const id = Number(r.application_id);
		if (!byApp.has(id)) byApp.set(id, { product_key: r.product_key, answers: {} });
		byApp.get(id)!.answers[r.field_key] = r.field_value;
	}

	let existingLifeCover = 0;
	let existingFuneralCover = 0;
	for (const { product_key, answers } of byApp.values()) {
		if (product_key === 'life_cover') {
			existingLifeCover += parseNum(answers['death_cover.death_cover_amount']);
			if (parseTruthy(answers['death_cover.add_funeral_rider'])) {
				existingFuneralCover += parseNum(answers['death_cover.funeral_rider_cover_amount']);
			}
			if (parseTruthy(answers['funeral_main.include_funeral_main'])) {
				existingFuneralCover += parseNum(answers['funeral_main.cover_amount']);
			}
		} else if (product_key === 'funeral_cover_tcs') {
			// BYO only — funeral_fixed deliberately omitted from this query
			existingFuneralCover += parseNum(answers['setup_plan.self_cover_amount']);
		}
	}

	return { existingLifeCover, existingFuneralCover, source: 'nedaccess_applications' };
}
