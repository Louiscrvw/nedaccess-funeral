import { runQuery, SqlParams } from './base';
import { LogsDataSource } from '../config/typeorm.logs';
import { AppDataSource } from '../config/typeorm.ops';

/**
 * Get application status counts
 */
export async function getApplicationStatusCounts(): Promise<any[]> {
	const sql = `
		SELECT wi.current_state as status, COUNT(*) AS cnt 
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		GROUP BY wi.current_state
	`;
	return runQuery<any[]>(sql);
}

/**
 * Count all users
 */
export async function countAllUsers(): Promise<{ total: number }[]> {
	const sql = `SELECT COUNT(*) AS total FROM users`;
	return runQuery<{ total: number }[]>(sql);
}

/**
 * Count active KYC users
 */
export async function countActiveKycUsers(): Promise<{ cnt: number }[]> {
	const sql = `SELECT COUNT(*) AS cnt FROM users WHERE kyc_passed_at IS NOT NULL AND (kyc_valid_until IS NULL OR kyc_valid_until >= GETUTCDATE())`;
	return runQuery<{ cnt: number }[]>(sql);
}

/**
 * Count expired KYC users
 */
export async function countExpiredKycUsers(): Promise<{ cnt: number }[]> {
	const sql = `SELECT COUNT(*) AS cnt FROM users WHERE kyc_passed_at IS NOT NULL AND kyc_valid_until IS NOT NULL AND kyc_valid_until < GETUTCDATE()`;
	return runQuery<{ cnt: number }[]>(sql);
}

/**
 * Count failed KYC users (latest session status)
 */
export async function countFailedKycUsers(): Promise<{ cnt: number }[]> {
	const sql = `
		WITH latest AS (
			SELECT user_id, status, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY updated_at DESC) AS rn
			FROM kyc_sessions
		)
		SELECT COUNT(*) AS cnt FROM latest WHERE rn = 1 AND status = 'FAILED'
	`;
	return runQuery<{ cnt: number }[]>(sql);
}

/**
 * Get applications by day (grouped by date and status)
 */
export async function getApplicationsByDay(params: {
	from: Date;
	to: Date;
}): Promise<any[]> {
	const sql = `
		SELECT 
			CAST(a.created_at AS DATE) AS day,
			SUM(CASE WHEN wi.current_state = 'APPLICATION' THEN 1 ELSE 0 END) AS DRAFT,
			SUM(CASE WHEN wi.current_state = 'SUBMITTED' THEN 1 ELSE 0 END) AS SUBMITTED,
			SUM(CASE WHEN wi.current_state = 'APPROVED' THEN 1 ELSE 0 END) AS APPROVED,
			SUM(CASE WHEN wi.current_state = 'CREDIT_DECLINED' THEN 1 ELSE 0 END) AS CREDIT_DECLINED,
			SUM(CASE WHEN wi.current_state = 'COMPLETED' THEN 1 ELSE 0 END) AS COMPLETED
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		WHERE a.created_at BETWEEN @0 AND @1
		GROUP BY CAST(a.created_at AS DATE)
		ORDER BY day ASC
	`;
	const queryParams: SqlParams = [params.from, params.to];
	return runQuery<any[]>(sql, queryParams);
}

/**
 * List applications for reporting (with filters)
 */
export async function listApplicationsForReport(params: {
	status?: string;
	from?: Date;
	to?: Date;
	searchQuery?: string;
	offset: number;
	limit: number;
}): Promise<any[]> {
	const queryParams: SqlParams = [];
	const where: string[] = [];
	
	if (params.status) {
		where.push(`wi.current_state = @${queryParams.length}`);
		queryParams.push(params.status);
	}
	if (params.from) {
		where.push(`a.created_at >= @${queryParams.length}`);
		queryParams.push(params.from);
	}
	if (params.to) {
		where.push(`a.created_at <= @${queryParams.length}`);
		queryParams.push(params.to);
	}
	if (params.searchQuery) {
		const like = params.searchQuery;
		where.push(`(u.email LIKE @${queryParams.length} OR p.name LIKE @${queryParams.length + 1} OR p.key_slug LIKE @${queryParams.length + 2})`);
		queryParams.push(like, like, like);
	}
	
	const whereSql = where.length ? ('WHERE ' + where.join(' AND ')) : '';
	const offsetIdx = queryParams.length;
	const sizeIdx = queryParams.length + 1;
	queryParams.push(params.offset, params.limit);
	
	const sql = `
		SELECT a.id, wi.current_state as status, a.created_at, a.updated_at, a.submitted_at,
			u.email AS user_email, p.name AS product_name, p.key_slug AS product_key
		FROM applications a
		JOIN users u ON u.id = a.user_id
		JOIN products p ON p.id = a.product_id
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		${whereSql}
		ORDER BY a.created_at DESC
		OFFSET @${offsetIdx} ROWS FETCH NEXT @${sizeIdx} ROWS ONLY
	`;
	
	return runQuery<any[]>(sql, queryParams);
}

/**
 * Count applications for reporting (with filters)
 */
export async function countApplicationsForReport(params: {
	status?: string;
	from?: Date;
	to?: Date;
	searchQuery?: string;
}): Promise<{ total: number }[]> {
	const queryParams: SqlParams = [];
	const where: string[] = [];
	
	if (params.status) {
		where.push(`wi.current_state = @${queryParams.length}`);
		queryParams.push(params.status);
	}
	if (params.from) {
		where.push(`a.created_at >= @${queryParams.length}`);
		queryParams.push(params.from);
	}
	if (params.to) {
		where.push(`a.created_at <= @${queryParams.length}`);
		queryParams.push(params.to);
	}
	if (params.searchQuery) {
		const like = params.searchQuery;
		where.push(`(u.email LIKE @${queryParams.length} OR p.name LIKE @${queryParams.length + 1} OR p.key_slug LIKE @${queryParams.length + 2})`);
		queryParams.push(like, like, like);
	}
	
	const whereSql = where.length ? ('WHERE ' + where.join(' AND ')) : '';
	
	const sql = `
		SELECT COUNT(*) AS total
		FROM applications a
		JOIN users u ON u.id = a.user_id
		JOIN products p ON p.id = a.product_id
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		${whereSql}
	`;
	
	return runQuery<{ total: number }[]>(sql, queryParams);
}

/**
 * List users for reporting (with filters)
 */
export async function listUsersForReport(params: {
	kycStatus?: string;
	role?: string;
	searchQuery?: string;
	locked?: boolean;
	offset: number;
	limit: number;
}): Promise<any[]> {
	const queryParams: SqlParams = [];
	const where: string[] = [];
	
	if (params.role) {
		where.push(`u.roles LIKE @${queryParams.length}`);
		queryParams.push(`%"${params.role}"%`);
	}
	if (params.searchQuery) {
		const idx = queryParams.length;
		where.push(`(u.email LIKE @${idx} OR u.cell_phone LIKE @${idx} OR u.first_name LIKE @${idx} OR u.last_name LIKE @${idx} OR i.first_name LIKE @${idx} OR i.last_name LIKE @${idx})`);
		queryParams.push(`%${params.searchQuery}%`);
	}
	if (params.locked) {
		where.push(`(u.account_locked_until IS NOT NULL AND u.account_locked_until > GETUTCDATE())`);
	}
	
	const kycStatusExpr = `CASE 
		WHEN u.kyc_passed_at IS NOT NULL AND (u.kyc_valid_until IS NULL OR u.kyc_valid_until >= GETUTCDATE()) THEN 'ACTIVE'
		WHEN u.kyc_passed_at IS NOT NULL AND u.kyc_valid_until IS NOT NULL AND u.kyc_valid_until < GETUTCDATE() THEN 'EXPIRED'
		WHEN COALESCE(ks.status, '') = 'FAILED' THEN 'FAILED'
		ELSE 'NONE'
	END`;
	
	if (params.kycStatus === 'ACTIVE') where.push(`${kycStatusExpr} = 'ACTIVE'`);
	else if (params.kycStatus === 'EXPIRED') where.push(`${kycStatusExpr} = 'EXPIRED'`);
	else if (params.kycStatus === 'FAILED') where.push(`${kycStatusExpr} = 'FAILED'`);
	else if (params.kycStatus === 'NONE') where.push(`${kycStatusExpr} = 'NONE'`);
	
	const whereSql = where.length ? ('WHERE ' + where.join(' AND ')) : '';
	const offsetIdx = queryParams.length;
	const sizeIdx = queryParams.length + 1;
	queryParams.push(params.offset, params.limit);
	
	const baseFrom = `FROM users u
		LEFT JOIN (
			SELECT user_id, status
			FROM (
				SELECT user_id, status, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY updated_at DESC) AS rn
				FROM kyc_sessions
			) s WHERE rn = 1
		) ks ON ks.user_id = u.id
		LEFT JOIN identities i ON i.user_id = u.id`;
	
	const sql = `
		SELECT u.id, u.email, u.cell_phone, u.roles, u.created_at,
			${kycStatusExpr} AS kyc_status,
			u.kyc_valid_until,
			u.account_locked_until,
			u.disabled_at,
			COALESCE(i.first_name, u.first_name) as first_name,
			COALESCE(i.last_name, u.last_name) as last_name
		${baseFrom}
		${whereSql}
		ORDER BY u.created_at DESC
		OFFSET @${offsetIdx} ROWS FETCH NEXT @${sizeIdx} ROWS ONLY
	`;
	
	return runQuery<any[]>(sql, queryParams);
}

/**
 * Count users for reporting (with filters)
 */
export async function countUsersForReport(params: {
	kycStatus?: string;
	role?: string;
	searchQuery?: string;
	locked?: boolean;
}): Promise<{ total: number }[]> {
	const queryParams: SqlParams = [];
	const where: string[] = [];
	
	if (params.role) {
		where.push(`u.roles LIKE @${queryParams.length}`);
		queryParams.push(`%"${params.role}"%`);
	}
	if (params.searchQuery) {
		const idx = queryParams.length;
		where.push(`(u.email LIKE @${idx} OR u.cell_phone LIKE @${idx} OR u.first_name LIKE @${idx} OR u.last_name LIKE @${idx} OR i.first_name LIKE @${idx} OR i.last_name LIKE @${idx})`);
		queryParams.push(`%${params.searchQuery}%`);
	}
	if (params.locked) {
		where.push(`(u.account_locked_until IS NOT NULL AND u.account_locked_until > GETUTCDATE())`);
	}
	
	const kycStatusExpr = `CASE 
		WHEN u.kyc_passed_at IS NOT NULL AND (u.kyc_valid_until IS NULL OR u.kyc_valid_until >= GETUTCDATE()) THEN 'ACTIVE'
		WHEN u.kyc_passed_at IS NOT NULL AND u.kyc_valid_until IS NOT NULL AND u.kyc_valid_until < GETUTCDATE() THEN 'EXPIRED'
		WHEN COALESCE(ks.status, '') = 'FAILED' THEN 'FAILED'
		ELSE 'NONE'
	END`;
	
	if (params.kycStatus === 'ACTIVE') where.push(`${kycStatusExpr} = 'ACTIVE'`);
	else if (params.kycStatus === 'EXPIRED') where.push(`${kycStatusExpr} = 'EXPIRED'`);
	else if (params.kycStatus === 'FAILED') where.push(`${kycStatusExpr} = 'FAILED'`);
	else if (params.kycStatus === 'NONE') where.push(`${kycStatusExpr} = 'NONE'`);
	
	const whereSql = where.length ? ('WHERE ' + where.join(' AND ')) : '';
	
	const baseFrom = `FROM users u
		LEFT JOIN (
			SELECT user_id, status
			FROM (
				SELECT user_id, status, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY updated_at DESC) AS rn
				FROM kyc_sessions
			) s WHERE rn = 1
		) ks ON ks.user_id = u.id
		LEFT JOIN identities i ON i.user_id = u.id`;
	
	const sql = `
		SELECT COUNT(*) AS total
		${baseFrom}
		${whereSql}
	`;
	
	return runQuery<{ total: number }[]>(sql, queryParams);
}

/**
 * List KYC sessions for reporting (with filters)
 */
export async function listKycSessionsForReport(params: {
	status?: string;
	from?: Date;
	to?: Date;
	offset: number;
	limit: number;
}): Promise<any[]> {
	const queryParams: SqlParams = [];
	const where: string[] = [];
	
	if (params.status) {
		where.push(`ks.status = @${queryParams.length}`);
		queryParams.push(params.status);
	}
	if (params.from) {
		where.push(`ks.created_at >= @${queryParams.length}`);
		queryParams.push(params.from);
	}
	if (params.to) {
		where.push(`ks.created_at <= @${queryParams.length}`);
		queryParams.push(params.to);
	}
	
	const whereSql = where.length ? ('WHERE ' + where.join(' AND ')) : '';
	const offsetIdx = queryParams.length;
	const sizeIdx = queryParams.length + 1;
	queryParams.push(params.offset, params.limit);
	
	const sql = `
		SELECT ks.id, ks.user_id, ks.kind, ks.document_type, ks.status, ks.created_at, ks.updated_at
		FROM kyc_sessions ks
		${whereSql}
		ORDER BY ks.created_at DESC
		OFFSET @${offsetIdx} ROWS FETCH NEXT @${sizeIdx} ROWS ONLY
	`;
	
	return runQuery<any[]>(sql, queryParams);
}

/**
 * Count KYC sessions for reporting (with filters)
 */
export async function countKycSessionsForReport(params: {
	status?: string;
	from?: Date;
	to?: Date;
}): Promise<{ total: number }[]> {
	const queryParams: SqlParams = [];
	const where: string[] = [];
	
	if (params.status) {
		where.push(`ks.status = @${queryParams.length}`);
		queryParams.push(params.status);
	}
	if (params.from) {
		where.push(`ks.created_at >= @${queryParams.length}`);
		queryParams.push(params.from);
	}
	if (params.to) {
		where.push(`ks.created_at <= @${queryParams.length}`);
		queryParams.push(params.to);
	}
	
	const whereSql = where.length ? ('WHERE ' + where.join(' AND ')) : '';
	
	const sql = `
		SELECT COUNT(*) AS total
		FROM kyc_sessions ks
		${whereSql}
	`;
	
	return runQuery<{ total: number }[]>(sql, queryParams);
}

/**
 * Get performance report from audit_log (LogsDataSource)
 * Note: This uses LogsDataSource, not AppDataSource
 */
export async function getPerformanceReport(params: {
	from: Date;
	to: Date;
	route?: string;
}): Promise<any[]> {
	if (!LogsDataSource.isInitialized) await LogsDataSource.initialize();
	
	const queryParams: any[] = [params.from, params.to];
	let where = 'WHERE created_at BETWEEN @0 AND @1';
	if (params.route) {
		where += " AND JSON_VALUE(meta, '$.route') = @2";
		queryParams.push(params.route);
	}
	
	const sql = `
		SELECT route,
			COUNT(*) AS count,
			ROUND(AVG(duration), 2) AS avg_ms,
			ROUND(MAX(duration), 2) AS max_ms,
			ROUND(MAX(CASE WHEN rn = CEILING(0.95 * cnt) THEN duration END), 2) AS p95_ms,
			ROUND(MAX(CASE WHEN rn = CEILING(0.99 * cnt) THEN duration END), 2) AS p99_ms
		FROM (
			SELECT 
				JSON_VALUE(meta, '$.route') AS route,
				CAST(JSON_VALUE(meta, '$.duration_ms') AS DECIMAL(16,6)) AS duration,
				ROW_NUMBER() OVER (
					PARTITION BY JSON_VALUE(meta, '$.route')
					ORDER BY CAST(JSON_VALUE(meta, '$.duration_ms') AS DECIMAL(16,6))
				) AS rn,
				COUNT(*) OVER (PARTITION BY JSON_VALUE(meta, '$.route')) AS cnt
			FROM audit_log
			${where}
		) AS t
		GROUP BY route
		ORDER BY count DESC
		OFFSET 0 ROWS FETCH NEXT 100 ROWS ONLY
	`;
	
	return (LogsDataSource.query as any)(sql, queryParams);
}

/**
 * Get time on task report from audit_log (LogsDataSource)
 * Note: This uses LogsDataSource, not AppDataSource
 */
export async function getTimeOnTaskReport(params: {
	from: Date;
	to: Date;
}): Promise<{ forms: any[]; kyc: any[] }> {
	if (!LogsDataSource.isInitialized) await LogsDataSource.initialize();
	
	const queryParams: any[] = [params.from, params.to];
	
	const formsSql = `
		SELECT application_id, seconds
		FROM (
			SELECT a.resource_id AS application_id,
				DATEDIFF(SECOND,
					MIN(CASE WHEN a.action IN ('answers.upsert','section.save','applications.create') THEN a.created_at END),
					MAX(CASE WHEN a.action = 'application.submit' THEN a.created_at END)
				) AS seconds
			FROM audit_log a
			WHERE a.created_at BETWEEN @0 AND @1
			GROUP BY a.resource_id
		) x
		WHERE seconds IS NOT NULL AND seconds >= 0
		ORDER BY seconds DESC
		OFFSET 0 ROWS FETCH NEXT 500 ROWS ONLY
	`;
	
	const kycSql = `
		SELECT user_or_session, seconds
		FROM (
			SELECT a.resource_id AS user_or_session,
				DATEDIFF(SECOND,
					MIN(CASE WHEN a.action = 'kyc.create' THEN a.created_at END),
					MAX(CASE WHEN a.action IN ('kyc.liveness.result','kyc.certificate.generate') THEN a.created_at END)
				) AS seconds
			FROM audit_log a
			WHERE a.created_at BETWEEN @0 AND @1
			GROUP BY a.resource_id
		) x
		WHERE seconds IS NOT NULL AND seconds >= 0
		ORDER BY seconds DESC
		OFFSET 0 ROWS FETCH NEXT 500 ROWS ONLY
	`;
	
	const [forms, kyc] = await Promise.all([
		(LogsDataSource.query as any)(formsSql, queryParams),
		(LogsDataSource.query as any)(kycSql, queryParams)
	]);
	
	return { forms, kyc };
}

// ─── Agent Dormant Clients (onboarded, KYC passed, no applications) ───────────

interface DormantClientsParams {
	fromDate?: Date;
	toDate?: Date;
	agentId?: string;
	kycStatus?: string;
	productId?: string;
	authorizedProductIds?: string[];
}

function buildDormantClientsWhere(params: DormantClientsParams): { whereSql: string; queryParams: SqlParams } {
	const queryParams: SqlParams = [];
	const where: string[] = [
		'u.onboarded_by_agent_id IS NOT NULL',
		`NOT EXISTS (SELECT 1 FROM applications a WHERE CAST(u.id AS VARCHAR(64)) = a.user_id)`,
	];

	if (params.fromDate) {
		where.push(`u.created_at >= @${queryParams.length}`);
		queryParams.push(params.fromDate);
	}
	if (params.toDate) {
		where.push(`u.created_at < @${queryParams.length}`);
		queryParams.push(params.toDate);
	}
	if (params.kycStatus) {
		where.push(`u.kyc_status = @${queryParams.length}`);
		queryParams.push(params.kycStatus);
	}
	if (params.agentId) {
		where.push(`agent.id = @${queryParams.length}`);
		queryParams.push(params.agentId);
	}
	if (params.productId) {
		where.push(`agent.id IN (SELECT user_id FROM user_product_access WHERE product_id = @${queryParams.length})`);
		queryParams.push(params.productId);
	} else if (params.authorizedProductIds && params.authorizedProductIds.length > 0) {
		const placeholders = params.authorizedProductIds.map((_, i) => `@${queryParams.length + i}`).join(', ');
		where.push(`agent.id IN (SELECT user_id FROM user_product_access WHERE product_id IN (${placeholders}))`);
		queryParams.push(...params.authorizedProductIds);
	}

	return { whereSql: 'WHERE ' + where.join(' AND '), queryParams };
}

const DORMANT_CLIENTS_FROM = `
	FROM users u
	JOIN users agent ON agent.id = u.onboarded_by_agent_id
`;

/**
 * List agent-onboarded clients with no applications (detail rows, paginated)
 */
export async function listAgentDormantClients(params: DormantClientsParams & { offset: number; limit: number }): Promise<any[]> {
	const { whereSql, queryParams } = buildDormantClientsWhere(params);
	const offsetIdx = queryParams.length;
	const limitIdx = queryParams.length + 1;
	queryParams.push(params.offset, params.limit);

	const sql = `
		SELECT
			u.id AS client_id,
			COALESCE(NULLIF(RTRIM(ISNULL(u.first_name, '') + ' ' + ISNULL(u.last_name, '')), ''), u.email) AS client_name,
			u.email AS client_email,
			u.id_number,
			u.kyc_status,
			u.kyc_passed_at,
			u.created_at AS onboarded_at,
			agent.id AS agent_id,
			COALESCE(NULLIF(RTRIM(ISNULL(agent.first_name, '') + ' ' + ISNULL(agent.last_name, '')), ''), agent.email) AS agent_name,
			agent.email AS agent_email
		${DORMANT_CLIENTS_FROM}
		${whereSql}
		ORDER BY u.created_at DESC
		OFFSET @${offsetIdx} ROWS FETCH NEXT @${limitIdx} ROWS ONLY
	`;
	return runQuery<any[]>(sql, queryParams);
}

/**
 * Count agent-onboarded clients with no applications
 */
export async function countAgentDormantClients(params: DormantClientsParams): Promise<{ total: number }[]> {
	const { whereSql, queryParams } = buildDormantClientsWhere(params);
	const sql = `SELECT COUNT(*) AS total ${DORMANT_CLIENTS_FROM} ${whereSql}`;
	return runQuery<{ total: number }[]>(sql, queryParams);
}

/**
 * Summarize dormant clients grouped by agent
 */
export async function summarizeAgentDormantClients(params: DormantClientsParams): Promise<any[]> {
	const { whereSql, queryParams } = buildDormantClientsWhere(params);
	const sql = `
		SELECT
			agent.id AS agent_id,
			COALESCE(NULLIF(RTRIM(ISNULL(agent.first_name, '') + ' ' + ISNULL(agent.last_name, '')), ''), agent.email) AS agent_name,
			agent.email AS agent_email,
			COUNT(*) AS dormant_clients
		${DORMANT_CLIENTS_FROM}
		${whereSql}
		GROUP BY agent.id, agent.first_name, agent.last_name, agent.email
		ORDER BY dormant_clients DESC
	`;
	return runQuery<any[]>(sql, queryParams);
}

// ─── Draft Applications Per Agent ─────────────────────────────────────────────

interface DraftAppsParams {
	fromDate?: Date;
	toDate?: Date;
	productId?: string;
	agentId?: string;
	authorizedProductIds?: string[];
}

function buildDraftAppsWhere(params: DraftAppsParams): { whereSql: string; queryParams: SqlParams } {
	const queryParams: SqlParams = [];
	const where: string[] = [
		`wi.current_state = 'APPLICATION'`,
		`a.created_by_agent_id IS NOT NULL`,
	];

	if (params.fromDate) {
		where.push(`a.created_at >= @${queryParams.length}`);
		queryParams.push(params.fromDate);
	}
	if (params.toDate) {
		where.push(`a.created_at < @${queryParams.length}`);
		queryParams.push(params.toDate);
	}
	if (params.productId) {
		where.push(`a.product_id = @${queryParams.length}`);
		queryParams.push(params.productId);
	} else if (params.authorizedProductIds && params.authorizedProductIds.length > 0) {
		const placeholders = params.authorizedProductIds.map((_, i) => `@${queryParams.length + i}`).join(', ');
		where.push(`a.product_id IN (${placeholders})`);
		queryParams.push(...params.authorizedProductIds);
	}
	if (params.agentId) {
		where.push(`a.created_by_agent_id = @${queryParams.length}`);
		queryParams.push(params.agentId);
	}

	return { whereSql: 'WHERE ' + where.join(' AND '), queryParams };
}

const DRAFT_APPS_FROM = `
	FROM applications a
	JOIN products p ON p.id = a.product_id
	JOIN workflow_instances wi ON wi.application_id = a.id
	JOIN users agent ON agent.id = a.created_by_agent_id
	JOIN users client ON CAST(client.id AS VARCHAR(64)) = a.user_id
`;

/**
 * List in-progress (APPLICATION state) applications created by agents (detail rows, paginated)
 */
export async function listDraftApplicationsPerAgent(params: DraftAppsParams & { offset: number; limit: number }): Promise<any[]> {
	const { whereSql, queryParams } = buildDraftAppsWhere(params);
	const offsetIdx = queryParams.length;
	const limitIdx = queryParams.length + 1;
	queryParams.push(params.offset, params.limit);

	const sql = `
		SELECT
			a.id AS application_id,
			a.created_at,
			p.name AS product_name,
			p.key_slug AS product_key,
			wi.current_state AS status,
			agent.id AS agent_id,
			COALESCE(NULLIF(RTRIM(ISNULL(agent.first_name, '') + ' ' + ISNULL(agent.last_name, '')), ''), agent.email) AS agent_name,
			agent.email AS agent_email,
			COALESCE(NULLIF(RTRIM(ISNULL(client.first_name, '') + ' ' + ISNULL(client.last_name, '')), ''), client.email) AS client_name,
			client.email AS client_email
		${DRAFT_APPS_FROM}
		${whereSql}
		ORDER BY a.created_at DESC
		OFFSET @${offsetIdx} ROWS FETCH NEXT @${limitIdx} ROWS ONLY
	`;
	return runQuery<any[]>(sql, queryParams);
}

/**
 * Count in-progress agent applications
 */
export async function countDraftApplicationsPerAgent(params: DraftAppsParams): Promise<{ total: number }[]> {
	const { whereSql, queryParams } = buildDraftAppsWhere(params);
	const sql = `SELECT COUNT(*) AS total ${DRAFT_APPS_FROM} ${whereSql}`;
	return runQuery<{ total: number }[]>(sql, queryParams);
}

/**
 * Summarize draft agent applications grouped by agent and product
 */
export async function summarizeDraftApplicationsPerAgent(params: DraftAppsParams): Promise<any[]> {
	const { whereSql, queryParams } = buildDraftAppsWhere(params);
	const sql = `
		SELECT
			agent.id AS agent_id,
			COALESCE(NULLIF(RTRIM(ISNULL(agent.first_name, '') + ' ' + ISNULL(agent.last_name, '')), ''), agent.email) AS agent_name,
			agent.email AS agent_email,
			p.key_slug AS product_key,
			p.name AS product_name,
			COUNT(*) AS draft_count
		${DRAFT_APPS_FROM}
		${whereSql}
		GROUP BY agent.id, agent.first_name, agent.last_name, agent.email, p.id, p.key_slug, p.name
		ORDER BY draft_count DESC
	`;
	return runQuery<any[]>(sql, queryParams);
}

// ─── Existing audit log function ──────────────────────────────────────────────

/**
 * Get recent audit log entries (LogsDataSource)
 * Note: This uses LogsDataSource, not AppDataSource
 */
export async function getRecentAuditLogs(params: {
	action?: string;
	userId?: string;
	limit: number;
}): Promise<any[]> {
	if (!LogsDataSource.isInitialized) await LogsDataSource.initialize();
	
	const queryParams: any[] = [];
	let where = '';
	if (params.action) {
		where += (where ? ' AND ' : ' WHERE ') + `action LIKE @${queryParams.length}`;
		queryParams.push(`${params.action}%`);
	}
	if (params.userId) {
		where += (where ? ' AND ' : ' WHERE ') + `actor_id = @${queryParams.length}`;
		queryParams.push(params.userId);
	}
	
	const limitIdx = queryParams.length;
	queryParams.push(params.limit);
	
	const sql = `
		SELECT id, created_at, actor_id, action, resource_type, resource_id, application_id, meta
		FROM audit_log
		${where}
		ORDER BY created_at DESC
		OFFSET 0 ROWS FETCH NEXT @${limitIdx} ROWS ONLY
	`;
	
	return (LogsDataSource.query as any)(sql, queryParams);
}

// ─── Agent Search (autocomplete) ─────────────────────────────────────────────

/**
 * Search agents by name or email for autocomplete fields.
 * Returns up to 20 results.
 */
export async function searchAgents(q: string): Promise<Array<{ id: number; name: string; email: string }>> {
	const like = `%${q}%`;
	const sql = `
		SELECT TOP 20
			id,
			COALESCE(NULLIF(RTRIM(ISNULL(first_name, '') + ' ' + ISNULL(last_name, '')), ''), email) AS name,
			email
		FROM users
		WHERE roles LIKE '%"agent"%'
		  AND (
			ISNULL(first_name, '') + ' ' + ISNULL(last_name, '') LIKE @0
			OR email LIKE @1
		  )
		ORDER BY first_name, last_name
	`;
	return runQuery<Array<{ id: number; name: string; email: string }>>(sql, [like, like]);
}

// ─── Stuck Applications ───────────────────────────────────────────────────────

const ACTIVE_STATES = [
	'APPLICATION', 'SUBMITTED', 'PENDING_CORRECTION', 'UNDER_REVIEW',
	'PENDING_CREDIT_APPROVAL', 'OFFERED', 'ACCEPTED', 'FULFILLMENT',
];

interface StuckAppsParams {
	states?: string[];
	productId?: string;
	agentId?: string;
	authorizedProductIds?: string[];
}

function buildStuckAppsWhere(params: StuckAppsParams): { whereSql: string; queryParams: SqlParams } {
	const queryParams: SqlParams = [];
	const activeStates = (params.states && params.states.length > 0) ? params.states : ACTIVE_STATES;
	const statePlaceholders = activeStates.map((_, i) => `@${queryParams.length + i}`).join(', ');
	queryParams.push(...activeStates);
	const where: string[] = [`wi.current_state IN (${statePlaceholders})`];

	if (params.productId) {
		where.push(`a.product_id = @${queryParams.length}`);
		queryParams.push(params.productId);
	} else if (params.authorizedProductIds && params.authorizedProductIds.length > 0) {
		const placeholders = params.authorizedProductIds.map((_, i) => `@${queryParams.length + i}`).join(', ');
		where.push(`a.product_id IN (${placeholders})`);
		queryParams.push(...params.authorizedProductIds);
	}
	if (params.agentId) {
		where.push(`a.created_by_agent_id = @${queryParams.length}`);
		queryParams.push(params.agentId);
	}

	return { whereSql: 'WHERE ' + where.join(' AND '), queryParams };
}

const STUCK_APPS_FROM = `
	FROM applications a
	JOIN products p ON p.id = a.product_id
	JOIN workflow_instances wi ON wi.application_id = a.id
	JOIN users client ON CAST(client.id AS VARCHAR(64)) = a.user_id
	LEFT JOIN users agent ON agent.id = a.created_by_agent_id
`;

/**
 * List active-state applications ordered by time in current state (longest first).
 */
export async function listStuckApplications(params: StuckAppsParams & { offset: number; limit: number }): Promise<any[]> {
	const { whereSql, queryParams } = buildStuckAppsWhere(params);
	const offsetIdx = queryParams.length;
	const limitIdx = queryParams.length + 1;
	queryParams.push(params.offset, params.limit);

	const sql = `
		SELECT
			a.id AS application_id,
			a.created_at,
			wi.current_state AS status,
			wi.updated_at AS state_entered_at,
			DATEDIFF(DAY, wi.updated_at, GETUTCDATE()) AS days_in_state,
			p.name AS product_name,
			p.key_slug AS product_key,
			COALESCE(NULLIF(RTRIM(ISNULL(client.first_name, '') + ' ' + ISNULL(client.last_name, '')), ''), client.email) AS client_name,
			client.email AS client_email,
			agent.id AS agent_id,
			COALESCE(NULLIF(RTRIM(ISNULL(agent.first_name, '') + ' ' + ISNULL(agent.last_name, '')), ''), agent.email) AS agent_name,
			agent.email AS agent_email
		${STUCK_APPS_FROM}
		${whereSql}
		ORDER BY days_in_state DESC
		OFFSET @${offsetIdx} ROWS FETCH NEXT @${limitIdx} ROWS ONLY
	`;
	return runQuery<any[]>(sql, queryParams);
}

/**
 * Count active-state applications.
 */
export async function countStuckApplications(params: StuckAppsParams): Promise<{ total: number }[]> {
	const { whereSql, queryParams } = buildStuckAppsWhere(params);
	const sql = `SELECT COUNT(*) AS total ${STUCK_APPS_FROM} ${whereSql}`;
	return runQuery<{ total: number }[]>(sql, queryParams);
}

// ─── Agent Activity Summary ───────────────────────────────────────────────────

interface AgentActivityParams {
	fromDate?: Date;
	toDate?: Date;
	productId?: string;
	agentId?: string;
	authorizedProductIds?: string[];
}

/**
 * Summarize agent activity: one row per agent with aggregate metrics.
 */
export async function summarizeAgentActivity(params: AgentActivityParams): Promise<any[]> {
	const queryParams: SqlParams = [];
	const appWhere: string[] = [];
	const clientWhere: string[] = [`agent.roles LIKE '%"agent"%'`];

	if (params.fromDate) {
		appWhere.push(`a.created_at >= @${queryParams.length}`);
		queryParams.push(params.fromDate);
	}
	if (params.toDate) {
		appWhere.push(`a.created_at < @${queryParams.length}`);
		queryParams.push(params.toDate);
	}
	if (params.productId) {
		appWhere.push(`a.product_id = @${queryParams.length}`);
		queryParams.push(params.productId);
	} else if (params.authorizedProductIds && params.authorizedProductIds.length > 0) {
		const placeholders = params.authorizedProductIds.map((_, i) => `@${queryParams.length + i}`).join(', ');
		appWhere.push(`a.product_id IN (${placeholders})`);
		queryParams.push(...params.authorizedProductIds);
	}
	if (params.agentId) {
		clientWhere.push(`agent.id = @${queryParams.length}`);
		queryParams.push(params.agentId);
	}

	const appWhereSql = appWhere.length ? 'AND ' + appWhere.join(' AND ') : '';
	const clientWhereSql = 'WHERE ' + clientWhere.join(' AND ');

	// SQL Server error 130: cannot use AVG(subquery). Pre-compute per-application
	// decision time in a CTE, then aggregate with AVG over the pre-computed column.
	const sql = `
		WITH app_times AS (
			SELECT
				a.id AS application_id,
				DATEDIFF(MINUTE,
					(SELECT TOP 1 we_sub.created_at FROM workflow_events we_sub
					 JOIN workflow_instances wi_sub ON wi_sub.id = we_sub.workflow_instance_id
					 WHERE wi_sub.application_id = a.id AND we_sub.to_state = 'SUBMITTED'
					 ORDER BY we_sub.id ASC),
					(SELECT TOP 1 we_dec.created_at FROM workflow_events we_dec
					 JOIN workflow_instances wi_dec ON wi_dec.id = we_dec.workflow_instance_id
					 WHERE wi_dec.application_id = a.id
					   AND we_dec.to_state IN ('APPROVED','CREDIT_DECLINED','OFFER_REJECTED')
					 ORDER BY we_dec.id ASC)
				) AS minutes_to_decision
			FROM applications a
		)
		SELECT
			agent.id AS agent_id,
			COALESCE(NULLIF(RTRIM(ISNULL(agent.first_name, '') + ' ' + ISNULL(agent.last_name, '')), ''), agent.email) AS agent_name,
			agent.email AS agent_email,
			COUNT(DISTINCT client.id) AS clients_onboarded,
			COUNT(DISTINCT a.id) AS apps_total,
			SUM(CASE WHEN a.id IS NOT NULL AND wi.current_state NOT IN ('APPLICATION') THEN 1 ELSE 0 END) AS apps_submitted,
			SUM(CASE WHEN wi.current_state IN ('APPROVED','OFFERED','ACCEPTED','FULFILLMENT','COMPLETED') THEN 1 ELSE 0 END) AS apps_approved,
			SUM(CASE WHEN wi.current_state IN ('CREDIT_DECLINED','OFFER_REJECTED') THEN 1 ELSE 0 END) AS apps_rejected,
			AVG(CAST(at2.minutes_to_decision AS FLOAT) / 60.0) AS avg_hours_to_decision
		FROM users agent
		JOIN users client ON client.onboarded_by_agent_id = agent.id
		LEFT JOIN applications a ON CAST(client.id AS VARCHAR(64)) = a.user_id ${appWhereSql}
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		LEFT JOIN app_times at2 ON at2.application_id = a.id
		${clientWhereSql}
		GROUP BY agent.id, agent.first_name, agent.last_name, agent.email
		ORDER BY clients_onboarded DESC
	`;
	return runQuery<any[]>(sql, queryParams);
}

/**
 * List individual clients for a given agent (detail drill-down).
 */
export async function listAgentActivityDetail(params: AgentActivityParams & { offset: number; limit: number }): Promise<any[]> {
	const queryParams: SqlParams = [];
	const where: string[] = [`agent.roles LIKE '%"agent"%'`];

	if (params.fromDate) {
		where.push(`client.created_at >= @${queryParams.length}`);
		queryParams.push(params.fromDate);
	}
	if (params.toDate) {
		where.push(`client.created_at < @${queryParams.length}`);
		queryParams.push(params.toDate);
	}
	if (params.agentId) {
		where.push(`agent.id = @${queryParams.length}`);
		queryParams.push(params.agentId);
	}
	if (params.productId) {
		where.push(`agent.id IN (SELECT user_id FROM user_product_access WHERE product_id = @${queryParams.length})`);
		queryParams.push(params.productId);
	} else if (params.authorizedProductIds && params.authorizedProductIds.length > 0) {
		const placeholders = params.authorizedProductIds.map((_, i) => `@${queryParams.length + i}`).join(', ');
		where.push(`agent.id IN (SELECT user_id FROM user_product_access WHERE product_id IN (${placeholders}))`);
		queryParams.push(...params.authorizedProductIds);
	}

	const whereSql = 'WHERE ' + where.join(' AND ');
	const offsetIdx = queryParams.length;
	const limitIdx = queryParams.length + 1;
	queryParams.push(params.offset, params.limit);

	const sql = `
		SELECT
			client.id AS client_id,
			COALESCE(NULLIF(RTRIM(ISNULL(client.first_name, '') + ' ' + ISNULL(client.last_name, '')), ''), client.email) AS client_name,
			client.email AS client_email,
			client.kyc_status,
			client.created_at AS onboarded_at,
			agent.id AS agent_id,
			COALESCE(NULLIF(RTRIM(ISNULL(agent.first_name, '') + ' ' + ISNULL(agent.last_name, '')), ''), agent.email) AS agent_name,
			agent.email AS agent_email,
			(SELECT COUNT(*) FROM applications a2 WHERE CAST(client.id AS VARCHAR(64)) = a2.user_id) AS app_count,
			(SELECT TOP 1 wi2.current_state
			 FROM applications a2
			 JOIN workflow_instances wi2 ON wi2.application_id = a2.id
			 WHERE CAST(client.id AS VARCHAR(64)) = a2.user_id
			 ORDER BY a2.created_at DESC) AS latest_app_status
		FROM users client
		JOIN users agent ON agent.id = client.onboarded_by_agent_id
		${whereSql}
		ORDER BY client.created_at DESC
		OFFSET @${offsetIdx} ROWS FETCH NEXT @${limitIdx} ROWS ONLY
	`;
	return runQuery<any[]>(sql, queryParams);
}

/**
 * Count individual clients for agent activity detail.
 */
export async function countAgentActivityDetail(params: AgentActivityParams): Promise<{ total: number }[]> {
	const queryParams: SqlParams = [];
	const where: string[] = [`agent.roles LIKE '%"agent"%'`];

	if (params.fromDate) {
		where.push(`client.created_at >= @${queryParams.length}`);
		queryParams.push(params.fromDate);
	}
	if (params.toDate) {
		where.push(`client.created_at < @${queryParams.length}`);
		queryParams.push(params.toDate);
	}
	if (params.agentId) {
		where.push(`agent.id = @${queryParams.length}`);
		queryParams.push(params.agentId);
	}
	if (params.productId) {
		where.push(`agent.id IN (SELECT user_id FROM user_product_access WHERE product_id = @${queryParams.length})`);
		queryParams.push(params.productId);
	} else if (params.authorizedProductIds && params.authorizedProductIds.length > 0) {
		const placeholders = params.authorizedProductIds.map((_, i) => `@${queryParams.length + i}`).join(', ');
		where.push(`agent.id IN (SELECT user_id FROM user_product_access WHERE product_id IN (${placeholders}))`);
		queryParams.push(...params.authorizedProductIds);
	}

	const whereSql = 'WHERE ' + where.join(' AND ');
	const sql = `
		SELECT COUNT(*) AS total
		FROM users client
		JOIN users agent ON agent.id = client.onboarded_by_agent_id
		${whereSql}
	`;
	return runQuery<{ total: number }[]>(sql, queryParams);
}

/**
 * Email collision report — users matched via email by more than one distinct agent.
 * Uses two queries to avoid a cross-database join: first fetches flagged user_ids from
 * audit_log (LogsDataSource), then fetches user details from users (AppDataSource).
 * Returns rows ordered by distinct_agents DESC.
 */
export async function getEmailCollisionReport(): Promise<{
	user_id: string;
	email: string | null;
	first_name: string | null;
	last_name: string | null;
	distinct_agents: number;
	total_matches: number;
}[]> {
	if (!LogsDataSource.isInitialized) await LogsDataSource.initialize();
	if (!AppDataSource.isInitialized) await AppDataSource.initialize();

	// Step 1: Fetch flagged user_ids + counts from the logs DB.
	const logsSql = `
		SELECT resource_id AS user_id,
		       COUNT(DISTINCT actor_id) AS distinct_agents,
		       COUNT(*) AS total_matches
		FROM audit_log
		WHERE resource_type = 'user'
		  AND action = 'agent_client_upsert'
		  AND meta LIKE '%"match_by":"email"%'
		GROUP BY resource_id
		HAVING COUNT(DISTINCT actor_id) > 1
		ORDER BY COUNT(DISTINCT actor_id) DESC
	`;
	const flaggedRows: { user_id: string; distinct_agents: number; total_matches: number }[] =
		await (LogsDataSource.query as any)(logsSql);

	if (!flaggedRows.length) return [];

	// Step 2: Fetch user details for those user_ids from the ops DB.
	const userIds = flaggedRows.map((r) => r.user_id);
	const placeholders = userIds.map((_, i) => `@${i}`).join(', ');
	const usersSql = `
		SELECT id, email, first_name, last_name
		FROM users
		WHERE id IN (${placeholders}) AND deleted_at IS NULL
	`;
	const userRows: { id: string; email: string | null; first_name: string | null; last_name: string | null }[] =
		await (AppDataSource.query as any)(usersSql, userIds);

	const userMap = new Map(userRows.map((u) => [String(u.id), u]));

	return flaggedRows.map((r) => {
		const u = userMap.get(String(r.user_id));
		return {
			user_id: r.user_id,
			email: u?.email ?? null,
			first_name: u?.first_name ?? null,
			last_name: u?.last_name ?? null,
			distinct_agents: Number(r.distinct_agents),
			total_matches: Number(r.total_matches),
		};
	});
}

// ─── Approval Decisions Report ────────────────────────────────────────────────

export interface ApprovalDecisionRow {
	event_id: string;
	application_id: string;
	product_name: string;
	product_key: string;
	applicant_email: string | null;
	applicant_name: string | null;
	decision: string;
	action: string | null;
	actor_id: string;
	actor_name: string | null;
	actor_email: string | null;
	actor_roles_json: string;
	is_integration: boolean;
	integration_key_name: string | null;
	snapshot_json: string | null;
	decided_at: Date;
}

export interface ApprovalDecisionsResult {
	items: ApprovalDecisionRow[];
	total: number;
}

/**
 * List credit-decision workflow events (APPROVED / CREDIT_DECLINED / REFERRED)
 * across all products, joined to user and product data.
 * Integration-API actors are detected via actor_roles_json containing 'integration_api'.
 */
export async function getApprovalDecisions(params: {
	from: Date;
	to: Date;
	productId?: number;
	decision?: string;
	actorId?: string;
	authorizedProductIds?: number[];
	offset: number;
	limit: number;
}): Promise<ApprovalDecisionsResult> {
	const { from, to, productId, decision, actorId, authorizedProductIds, offset, limit } = params;

	// Build dynamic WHERE clauses
	const conditions: string[] = [
		`we.to_state IN ('APPROVED', 'CREDIT_DECLINED', 'REFERRED')`,
		`we.created_at >= @0`,
		`we.created_at <= @1`,
	];
	const sqlParams: (Date | number | string)[] = [from, to];
	let pi = 2;

	if (productId) {
		conditions.push(`p.id = @${pi++}`);
		sqlParams.push(productId);
	}

	if (authorizedProductIds && authorizedProductIds.length > 0) {
		const placeholders = authorizedProductIds.map(() => `@${pi++}`).join(', ');
		conditions.push(`p.id IN (${placeholders})`);
		sqlParams.push(...authorizedProductIds);
	}

	if (decision) {
		conditions.push(`we.to_state = @${pi++}`);
		sqlParams.push(decision);
	}

	if (actorId) {
		conditions.push(`we.actor_id = @${pi++}`);
		sqlParams.push(actorId);
	}

	const whereClause = conditions.join(' AND ');

	const countSql = `
		SELECT COUNT(*) AS cnt
		FROM workflow_events we
		JOIN workflow_instances wi ON wi.id = we.workflow_instance_id
		JOIN applications a       ON a.id  = wi.application_id
		JOIN products p           ON p.id  = a.product_id
		WHERE ${whereClause}
	`;

	const countRows = await runQuery<Array<{ cnt: number }>>(countSql, sqlParams);
	const total = Number(countRows[0]?.cnt ?? 0);

	if (total === 0) return { items: [], total: 0 };

	// Data query: join applicant user + approver user; mark integration rows
	const offsetParam = pi++;
	const limitParam = pi++;
	sqlParams.push(offset, limit);

	const dataSql = `
		SELECT
			we.id                                    AS event_id,
			a.id                                     AS application_id,
			p.name                                   AS product_name,
			p.key_slug                               AS product_key,
			applicant.email                          AS applicant_email,
			CONCAT(
				COALESCE(ai.first_name, ''),
				CASE WHEN ai.first_name IS NOT NULL AND ai.last_name IS NOT NULL THEN ' ' ELSE '' END,
				COALESCE(ai.last_name, '')
			)                                        AS applicant_name,
			we.to_state                              AS decision,
			we.action                                AS action,
			we.actor_id                              AS actor_id,
			CONCAT(
				COALESCE(approver_id.first_name, ''),
				CASE WHEN approver_id.first_name IS NOT NULL AND approver_id.last_name IS NOT NULL THEN ' ' ELSE '' END,
				COALESCE(approver_id.last_name, '')
			)                                        AS actor_name,
			approver.email                           AS actor_email,
			we.actor_roles_json                      AS actor_roles_json,
			CAST(
				CASE WHEN we.actor_roles_json LIKE '%integration_api%' THEN 1 ELSE 0 END
				AS BIT
			)                                        AS is_integration,
			ak.name                                  AS integration_key_name,
			we.snapshot_json                         AS snapshot_json,
			we.created_at                            AS decided_at
		FROM workflow_events we
		JOIN workflow_instances wi  ON wi.id  = we.workflow_instance_id
		JOIN applications a         ON a.id   = wi.application_id
		JOIN products p             ON p.id   = a.product_id
		JOIN users applicant        ON applicant.id = a.user_id
		LEFT JOIN identities ai     ON ai.user_id   = a.user_id
		-- Approver join only works when actor_id is a numeric users.id (i.e. not integration)
		LEFT JOIN users approver    ON approver.id  = we.actor_id
			AND we.actor_roles_json NOT LIKE '%integration_api%'
		LEFT JOIN identities approver_id ON approver_id.user_id = approver.id
		-- Integration actor: try to resolve actor_id as an api_keys.id
		LEFT JOIN api_keys ak       ON CAST(ak.id AS NVARCHAR) = we.actor_id
			AND we.actor_roles_json LIKE '%integration_api%'
		WHERE ${whereClause}
		ORDER BY we.created_at DESC
		OFFSET @${offsetParam} ROWS FETCH NEXT @${limitParam} ROWS ONLY
	`;

	const rows = await runQuery<ApprovalDecisionRow[]>(dataSql, sqlParams);

	return {
		items: rows.map((r) => ({
			...r,
			is_integration: Boolean(r.is_integration),
		})),
		total,
	};
}
