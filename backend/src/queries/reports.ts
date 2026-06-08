import { runQuery, SqlParams } from './base';
import { LogsDataSource } from '../config/typeorm.logs';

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
		where.push(`(u.email LIKE @${queryParams.length} OR u.cell_phone LIKE @${queryParams.length + 1})`);
		queryParams.push(`%${params.searchQuery}%`, `%${params.searchQuery}%`);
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
		) ks ON ks.user_id = u.id`;
	
	const sql = `
		SELECT u.id, u.email, u.cell_phone, u.roles, u.created_at,
			${kycStatusExpr} AS kyc_status,
			u.kyc_valid_until,
			u.account_locked_until,
			u.disabled_at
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
		where.push(`(u.email LIKE @${queryParams.length} OR u.cell_phone LIKE @${queryParams.length + 1})`);
		queryParams.push(`%${params.searchQuery}%`, `%${params.searchQuery}%`);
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
		) ks ON ks.user_id = u.id`;
	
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
