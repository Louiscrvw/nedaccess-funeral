import { LogsDataSource } from '../config/typeorm.logs';

async function ensureLogsDataSource(): Promise<void> {
	if (!LogsDataSource.isInitialized) await LogsDataSource.initialize();
}

// ---------------------------------------------------------------------------
// External API Call Logs
// ---------------------------------------------------------------------------

export interface ExternalApiLogFilters {
	serviceKey?: string;
	environment?: string;
	operation?: string;
	applicationId?: number;
	trackingId?: string;
	from?: string;
	to?: string;
}

function buildExternalApiWhereClause(filters: ExternalApiLogFilters): { whereSql: string; params: any[] } {
	const where: string[] = [];
	const params: any[] = [];

	if (filters.serviceKey) { where.push(`service_key=@${params.length}`); params.push(filters.serviceKey); }
	if (filters.environment) { where.push(`environment=@${params.length}`); params.push(filters.environment); }
	if (filters.operation) { where.push(`operation=@${params.length}`); params.push(filters.operation); }
	if (filters.applicationId != null) { where.push(`application_id=@${params.length}`); params.push(filters.applicationId); }
	if (filters.trackingId) { where.push(`tracking_id=@${params.length}`); params.push(filters.trackingId); }
	if (filters.from) { where.push(`created_at>=@${params.length}`); params.push(filters.from); }
	if (filters.to) { where.push(`created_at<=@${params.length}`); params.push(filters.to); }

	return {
		whereSql: where.length ? `WHERE ${where.join(' AND ')}` : '',
		params,
	};
}

export async function listExternalApiLogs(
	filters: ExternalApiLogFilters,
	limit: number,
	offset: number
): Promise<any[]> {
	await ensureLogsDataSource();
	const { whereSql, params } = buildExternalApiWhereClause(filters);
	return LogsDataSource.query(
		`SELECT
			id, created_at, service_key, environment, operation, method, url, correlation_id,
			application_id, actor_user_id, tracking_id,
			status_code, duration_ms,
			query_json, request_headers_json, request_body_json,
			response_headers_json, response_body_json,
			error_json
		FROM external_api_call_logs
		${whereSql}
		ORDER BY created_at DESC
		OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY`,
		params
	);
}

export async function countExternalApiLogs(filters: ExternalApiLogFilters): Promise<number> {
	await ensureLogsDataSource();
	const { whereSql, params } = buildExternalApiWhereClause(filters);
	const rows = await LogsDataSource.query(
		`SELECT COUNT(1) as total FROM external_api_call_logs ${whereSql}`,
		params
	);
	return Number(rows?.[0]?.total ?? 0);
}

// ---------------------------------------------------------------------------
// Security / Audit Events
// ---------------------------------------------------------------------------

export interface SecurityEventFilters {
	eventType?: string;
	userId?: string;
	dateFrom?: Date;
	dateTo?: Date;
}

const SECURITY_ACTION_FILTER =
	"(action LIKE 'auth.%' OR action LIKE 'authz.%' OR action LIKE 'account.%' OR action LIKE 'token.%' OR action LIKE 'rate_limit.%' OR action LIKE 'suspicious.%')";

const SUMMARY_ACTION_FILTER =
	"(action LIKE 'auth.%' OR action LIKE 'authz.%' OR action LIKE 'account.%')";

function buildSecurityWhereClause(
	filters: SecurityEventFilters,
	baseFilter: string
): { whereSql: string; params: any[] } {
	const params: any[] = [];
	let whereSql = `WHERE ${baseFilter}`;

	if (filters.eventType) { whereSql += ` AND action = @${params.length}`; params.push(filters.eventType); }
	if (filters.userId) { whereSql += ` AND actor_id = @${params.length}`; params.push(filters.userId); }
	if (filters.dateFrom) { whereSql += ` AND created_at >= @${params.length}`; params.push(filters.dateFrom); }
	if (filters.dateTo) { whereSql += ` AND created_at <= @${params.length}`; params.push(filters.dateTo); }

	return { whereSql, params };
}

export async function listSecurityEvents(
	filters: SecurityEventFilters,
	offset: number,
	limit: number
): Promise<any[]> {
	await ensureLogsDataSource();
	const { whereSql, params } = buildSecurityWhereClause(filters, SECURITY_ACTION_FILTER);
	return LogsDataSource.query(
		`SELECT
			id,
			actor_id as actorId,
			action,
			resource_type as resourceType,
			resource_id as resourceId,
			ip,
			meta,
			created_at as createdAt
		FROM audit_log
		${whereSql}
		ORDER BY created_at DESC
		OFFSET @${params.length} ROWS FETCH NEXT @${params.length + 1} ROWS ONLY`,
		[...params, offset, limit]
	);
}

export async function countSecurityEvents(filters: SecurityEventFilters): Promise<number> {
	await ensureLogsDataSource();
	const { whereSql, params } = buildSecurityWhereClause(filters, SECURITY_ACTION_FILTER);
	const rows = await LogsDataSource.query(
		`SELECT COUNT(*) as total FROM audit_log ${whereSql}`,
		params
	);
	return Number(rows?.[0]?.total ?? 0);
}

export async function getSecurityEventSummary(filters: Pick<SecurityEventFilters, 'dateFrom' | 'dateTo'>): Promise<any[]> {
	await ensureLogsDataSource();
	const { whereSql, params } = buildSecurityWhereClause(filters, SUMMARY_ACTION_FILTER);
	return LogsDataSource.query(
		`SELECT
			action as eventType,
			COUNT(*) as count,
			COUNT(DISTINCT actor_id) as uniqueUsers,
			MAX(created_at) as lastOccurrence
		FROM audit_log
		${whereSql}
		GROUP BY action
		ORDER BY COUNT(*) DESC`,
		params
	);
}
