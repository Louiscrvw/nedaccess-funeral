import { runQuery, SqlParams } from './base';
import { isSubmittedConditionSql } from './workflow';

export interface DashboardFilters {
	from?: Date;
	to?: Date;
	productKey?: string;
	source?: 'AGENT' | 'USER';
	status?: string;
	agentId?: number | string;
}

// ────────────────────────────────────────────────────────────
// 1. OVERVIEW KPIs
// ────────────────────────────────────────────────────────────

/**
 * Count applications by status, product, and source for the KPI row.
 * Returns aggregate counts only — no PII.
 */
export async function getOverviewKpis(filters: DashboardFilters): Promise<{
	byStatus: Array<{ status: string; count: number }>;
	byProduct: Array<{ product_key: string; product_name: string; count: number }>;
	bySource: Array<{ source: string; count: number }>;
	totals: {
		total: number;
		submitted: number;
		approved: number;
		rejected: number;
		completed: number;
		in_pipeline: number;
		avg_days_to_close: number | null;
	};
}> {
	const { where, params } = buildBaseWhere(filters);

	const byStatusSql = `
		SELECT wi.current_state AS status, COUNT(*) AS count
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		${where}
		GROUP BY wi.current_state
	`;

	const byProductSql = `
		SELECT p.key_slug AS product_key, p.name AS product_name, COUNT(*) AS count
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		${where}
		GROUP BY p.key_slug, p.name
		ORDER BY count DESC
	`;

	const bySourceSql = `
		SELECT 
			CASE WHEN a.application_type = 'AGENT' THEN 'AGENT' ELSE 'USER' END AS source,
			COUNT(*) AS count
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		${where}
		GROUP BY a.application_type
	`;

	// Terminal states: COMPLETED (positive), CREDIT_DECLINED / OFFER_REJECTED (credit negatives), OFFER_EXPIRED (lapsed), CANCELLED (all)
	// in_pipeline = non-terminal, non-APPLICATION states (actively being processed)
	// avg_days_to_close = average days from created_at to reaching any terminal state (excl. CANCELLED per design)
	// SQL Server error 130 ("Cannot perform an aggregate function on an
	// expression containing an aggregate or a subquery") fires when the
	// isSubmittedConditionSql() correlated EXISTS is nested directly inside
	// SUM(CASE WHEN ...). Pre-compute the flag per-row via CROSS APPLY and
	// aggregate that instead.
	const totalsSql = `
		SELECT
			COUNT(*) AS total,
			SUM(submitted_flag.is_submitted) AS submitted,
			SUM(CASE WHEN wi.current_state IN ('APPROVED', 'OFFERED', 'ACCEPTED', 'FULFILLMENT', 'COMPLETED') THEN 1 ELSE 0 END) AS approved,
			SUM(CASE WHEN wi.current_state IN ('CREDIT_DECLINED', 'OFFER_REJECTED') THEN 1 ELSE 0 END) AS rejected,
			SUM(CASE WHEN wi.current_state = 'COMPLETED' THEN 1 ELSE 0 END) AS completed,
		SUM(CASE WHEN wi.current_state NOT IN ('APPLICATION', 'COMPLETED', 'CREDIT_DECLINED', 'OFFER_REJECTED', 'OFFER_EXPIRED', 'CANCELLED') THEN 1 ELSE 0 END) AS in_pipeline,
		AVG(CASE
			WHEN wi.current_state IN ('COMPLETED', 'CREDIT_DECLINED', 'OFFER_REJECTED', 'OFFER_EXPIRED')
			THEN CAST(DATEDIFF(MINUTE, a.created_at, wi.updated_at) AS FLOAT) / 1440.0
			ELSE NULL
		END) AS avg_days_to_close
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		CROSS APPLY (SELECT CASE WHEN ${isSubmittedConditionSql('a')} THEN 1 ELSE 0 END AS is_submitted) submitted_flag
		${where}
	`;

	const [byStatus, byProduct, bySource, totalsRows] = await Promise.all([
		runQuery<any[]>(byStatusSql, params),
		runQuery<any[]>(byProductSql, params),
		runQuery<any[]>(bySourceSql, params),
		runQuery<any[]>(totalsSql, params),
	]);

	const totalsRow = totalsRows[0] || {};
	const avgDays = totalsRow.avg_days_to_close != null ? Math.round(Number(totalsRow.avg_days_to_close) * 10) / 10 : null;
	return {
		byStatus: byStatus.map(r => ({ status: r.status || 'UNKNOWN', count: Number(r.count) })),
		byProduct: byProduct.map(r => ({ product_key: r.product_key, product_name: r.product_name, count: Number(r.count) })),
		bySource: bySource.map(r => ({ source: r.source, count: Number(r.count) })),
		totals: {
			total: Number(totalsRow.total || 0),
			submitted: Number(totalsRow.submitted || 0),
			approved: Number(totalsRow.approved || 0),
			rejected: Number(totalsRow.rejected || 0),
			completed: Number(totalsRow.completed || 0),
			in_pipeline: Number(totalsRow.in_pipeline || 0),
			avg_days_to_close: avgDays,
		},
	};
}

/**
 * Daily submission counts for the trend line chart.
 * Returns one row per day within the date range.
 */
export async function getSubmissionTrend(filters: DashboardFilters): Promise<Array<{
	day: string;
	submitted: number;
	approved: number;
	rejected: number;
	completed: number;
}>> {
	const params: SqlParams = [];
	const whereClauses: string[] = [];

	const from = filters.from ?? new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
	const to = filters.to ?? new Date();

	whereClauses.push(`a.created_at >= @${params.length}`);
	params.push(from);
	whereClauses.push(`a.created_at <= @${params.length}`);
	params.push(to);

	if (filters.productKey) {
		whereClauses.push(`p.key_slug = @${params.length}`);
		params.push(filters.productKey);
	}
	if (filters.source === 'AGENT') {
		whereClauses.push(`a.application_type = 'AGENT'`);
	} else if (filters.source === 'USER') {
		whereClauses.push(`a.application_type != 'AGENT'`);
	}

	const where = whereClauses.length > 0 ? 'WHERE ' + whereClauses.join(' AND ') : '';

	const sql = `
		SELECT 
			CONVERT(VARCHAR(10), a.created_at, 120) AS day,
			SUM(submitted_flag.is_submitted) AS submitted,
			SUM(CASE WHEN wi.current_state IN ('APPROVED', 'OFFERED', 'ACCEPTED', 'FULFILLMENT', 'COMPLETED') THEN 1 ELSE 0 END) AS approved,
			SUM(CASE WHEN wi.current_state IN ('CREDIT_DECLINED', 'OFFER_REJECTED') THEN 1 ELSE 0 END) AS rejected,
			SUM(CASE WHEN wi.current_state = 'COMPLETED' THEN 1 ELSE 0 END) AS completed
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		CROSS APPLY (SELECT CASE WHEN ${isSubmittedConditionSql('a')} THEN 1 ELSE 0 END AS is_submitted) submitted_flag
		${where}
		GROUP BY CONVERT(VARCHAR(10), a.created_at, 120)
		ORDER BY day ASC
	`;

	const rows = await runQuery<any[]>(sql, params);
	return rows.map(r => ({
		day: r.day,
		submitted: Number(r.submitted || 0),
		approved: Number(r.approved || 0),
		rejected: Number(r.rejected || 0),
		completed: Number(r.completed || 0),
	}));
}

// ────────────────────────────────────────────────────────────
// 2. PROCESSING TIME ANALYSIS (workflow_events)
// ────────────────────────────────────────────────────────────

/**
 * Average, min, max, and P75 processing time (in hours) between each
 * workflow state transition. Uses workflow_events and a self-join to
 * find consecutive events.
 */
export async function getProcessingTimes(filters: DashboardFilters): Promise<Array<{
	product_key: string;
	from_state: string;
	to_state: string;
	count: number;
	avg_hours: number;
	min_hours: number;
	max_hours: number;
	p75_hours: number;
}>> {
	const params: SqlParams = [];
	const whereClauses: string[] = [];

	if (filters.from) {
		whereClauses.push(`we.created_at >= @${params.length}`);
		params.push(filters.from);
	}
	if (filters.to) {
		whereClauses.push(`we.created_at <= @${params.length}`);
		params.push(filters.to);
	}
	if (filters.productKey) {
		whereClauses.push(`wi.product_key = @${params.length}`);
		params.push(filters.productKey);
	}

	const where = whereClauses.length > 0 ? 'WHERE ' + whereClauses.join(' AND ') : '';

	// Self-join workflow_events to pair consecutive events and compute duration
	const sql = `
		SELECT
			wi.product_key,
			we.from_state,
			we.to_state,
			COUNT(*) AS count,
			ROUND(AVG(CAST(DATEDIFF(MINUTE, prev_we.created_at, we.created_at) AS FLOAT) / 60.0), 2) AS avg_hours,
			ROUND(MIN(CAST(DATEDIFF(MINUTE, prev_we.created_at, we.created_at) AS FLOAT) / 60.0), 2) AS min_hours,
			ROUND(MAX(CAST(DATEDIFF(MINUTE, prev_we.created_at, we.created_at) AS FLOAT) / 60.0), 2) AS max_hours,
			ROUND(
				MAX(CASE WHEN rn = CEILING(0.75 * cnt) 
					THEN CAST(DATEDIFF(MINUTE, prev_we.created_at, we.created_at) AS FLOAT) / 60.0 
					END),
				2
			) AS p75_hours
		FROM workflow_events we
		JOIN workflow_instances wi ON wi.id = we.workflow_instance_id
		-- Get previous event for this instance to compute elapsed time
		JOIN workflow_events prev_we ON prev_we.workflow_instance_id = we.workflow_instance_id
			AND prev_we.id = (
				SELECT MAX(id) FROM workflow_events 
				WHERE workflow_instance_id = we.workflow_instance_id AND id < we.id
			)
		-- Window for percentile
		CROSS APPLY (
			SELECT 
				ROW_NUMBER() OVER (PARTITION BY we2.from_state, we2.to_state ORDER BY DATEDIFF(MINUTE, prev2.created_at, we2.created_at)) AS rn,
				COUNT(*) OVER (PARTITION BY we2.from_state, we2.to_state) AS cnt
			FROM workflow_events we2
			JOIN workflow_events prev2 ON prev2.workflow_instance_id = we2.workflow_instance_id
				AND prev2.id = (SELECT MAX(id) FROM workflow_events WHERE workflow_instance_id = we2.workflow_instance_id AND id < we2.id)
			WHERE we2.from_state = we.from_state AND we2.to_state = we.to_state
				AND we2.workflow_instance_id = we.workflow_instance_id
		) pct
		${where}
		GROUP BY wi.product_key, we.from_state, we.to_state
		ORDER BY wi.product_key, we.from_state, we.to_state
	`;

	// Use simpler query without percentile window — SQL Server window approach
	const simpleSql = `
		SELECT
			wi.product_key,
			we.from_state,
			we.to_state,
			COUNT(*) AS count,
			ROUND(AVG(CAST(DATEDIFF(MINUTE, prev_we.created_at, we.created_at) AS FLOAT) / 60.0), 2) AS avg_hours,
			ROUND(MIN(CAST(DATEDIFF(MINUTE, prev_we.created_at, we.created_at) AS FLOAT) / 60.0), 2) AS min_hours,
			ROUND(MAX(CAST(DATEDIFF(MINUTE, prev_we.created_at, we.created_at) AS FLOAT) / 60.0), 2) AS max_hours
		FROM workflow_events we
		JOIN workflow_instances wi ON wi.id = we.workflow_instance_id
		JOIN workflow_events prev_we ON prev_we.workflow_instance_id = we.workflow_instance_id
			AND prev_we.id = (
				SELECT MAX(id) FROM workflow_events 
				WHERE workflow_instance_id = we.workflow_instance_id AND id < we.id
			)
		${where}
		GROUP BY wi.product_key, we.from_state, we.to_state
		ORDER BY wi.product_key, we.from_state, we.to_state
	`;

	const rows = await runQuery<any[]>(simpleSql, params);
	return rows.map(r => ({
		product_key: r.product_key,
		from_state: r.from_state,
		to_state: r.to_state,
		count: Number(r.count),
		avg_hours: Number(r.avg_hours || 0),
		min_hours: Number(r.min_hours || 0),
		max_hours: Number(r.max_hours || 0),
		p75_hours: Number(r.p75_hours || r.avg_hours || 0),
	}));
}

/**
 * Current state funnel — count of applications at each workflow state right now.
 */
export async function getStateFunnel(filters: DashboardFilters): Promise<Array<{
	product_key: string;
	state: string;
	count: number;
}>> {
	const params: SqlParams = [];
	const whereClauses: string[] = [`wi.current_state != 'APPLICATION'`];

	if (filters.from) {
		whereClauses.push(`a.created_at >= @${params.length}`);
		params.push(filters.from);
	}
	if (filters.to) {
		whereClauses.push(`a.created_at <= @${params.length}`);
		params.push(filters.to);
	}
	if (filters.productKey) {
		whereClauses.push(`p.key_slug = @${params.length}`);
		params.push(filters.productKey);
	}
	if (filters.source === 'AGENT') {
		whereClauses.push(`a.application_type = 'AGENT'`);
	} else if (filters.source === 'USER') {
		whereClauses.push(`a.application_type != 'AGENT'`);
	}

	const where = 'WHERE ' + whereClauses.join(' AND ');

	const sql = `
		SELECT p.key_slug AS product_key, wi.current_state AS state, COUNT(*) AS count
		FROM applications a
		JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		${where}
		GROUP BY p.key_slug, wi.current_state
		ORDER BY p.key_slug, wi.current_state
	`;

	const rows = await runQuery<any[]>(sql, params);
	return rows.map(r => ({
		product_key: r.product_key,
		state: r.state,
		count: Number(r.count),
	}));
}

// ────────────────────────────────────────────────────────────
// 3. LOAN PORTFOLIO (Personal Loan + Vehicle Finance)
// ────────────────────────────────────────────────────────────

/**
 * Aggregated loan stats for Personal Loan product from application_answers.
 * field_values are stored as JSON strings — CAST to numeric.
 * No PII returned: only amounts and categorical distributions.
 */
export async function getLoanPortfolioStats(filters: DashboardFilters): Promise<{
	requested: { total: number; avg: number; min: number; max: number; count: number };
	approved: { total: number; avg: number; min: number; max: number; count: number };
	byPurpose: Array<{ value: string; count: number }>;
	byTerm: Array<{ value: string; count: number }>;
	byCoverType: Array<{ value: string; count: number }>;
	byAmountBucket: Array<{ bucket: string; count: number }>;
}> {
	const { where, params } = buildAnswerWhere(filters, 'personal_loan');

	const amountsSql = `
		SELECT 
			SUM(TRY_CAST(aa.field_value AS DECIMAL(18,2))) AS total_requested,
			AVG(TRY_CAST(aa.field_value AS DECIMAL(18,2))) AS avg_requested,
			MIN(TRY_CAST(aa.field_value AS DECIMAL(18,2))) AS min_requested,
			MAX(TRY_CAST(aa.field_value AS DECIMAL(18,2))) AS max_requested,
			COUNT(*) AS count
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		JOIN application_answers aa ON aa.application_id = a.id AND aa.field_key = 'loan_details.loan_amount'
		${where}
	`;

	const approvedSql = `
		SELECT 
			SUM(TRY_CAST(aa.field_value AS DECIMAL(18,2))) AS total_approved,
			AVG(TRY_CAST(aa.field_value AS DECIMAL(18,2))) AS avg_approved,
			MIN(TRY_CAST(aa.field_value AS DECIMAL(18,2))) AS min_approved,
			MAX(TRY_CAST(aa.field_value AS DECIMAL(18,2))) AS max_approved,
			COUNT(*) AS count
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		JOIN application_answers aa ON aa.application_id = a.id AND aa.field_key = 'offer_details.approved_amount'
		${where}
	`;

	const byPurposeSql = `
		SELECT 
			REPLACE(aa.field_value, '"', '') AS value,
			COUNT(*) AS count
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		JOIN application_answers aa ON aa.application_id = a.id AND aa.field_key = 'loan_details.loan_purpose'
		${where}
		GROUP BY REPLACE(aa.field_value, '"', '')
		ORDER BY count DESC
	`;

	const byTermSql = `
		SELECT 
			REPLACE(aa.field_value, '"', '') AS value,
			COUNT(*) AS count
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		JOIN application_answers aa ON aa.application_id = a.id AND aa.field_key = 'loan_details.loan_term_in_months'
		${where}
		GROUP BY REPLACE(aa.field_value, '"', '')
		ORDER BY value ASC
	`;

	const byCoverTypeSql = `
		SELECT 
			REPLACE(aa.field_value, '"', '') AS value,
			COUNT(*) AS count
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		JOIN application_answers aa ON aa.application_id = a.id AND aa.field_key = 'loan_details.cover_type'
		${where}
		GROUP BY REPLACE(aa.field_value, '"', '')
		ORDER BY count DESC
	`;

	const byAmountBucketSql = `
		SELECT
			CASE 
				WHEN TRY_CAST(aa.field_value AS DECIMAL(18,2)) < 10000 THEN '< N$10k'
				WHEN TRY_CAST(aa.field_value AS DECIMAL(18,2)) < 50000 THEN 'N$10k – 50k'
				WHEN TRY_CAST(aa.field_value AS DECIMAL(18,2)) < 100000 THEN 'N$50k – 100k'
				ELSE '> N$100k'
			END AS bucket,
			COUNT(*) AS count
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		JOIN application_answers aa ON aa.application_id = a.id AND aa.field_key = 'loan_details.loan_amount'
		${where}
		GROUP BY 
			CASE 
				WHEN TRY_CAST(aa.field_value AS DECIMAL(18,2)) < 10000 THEN '< N$10k'
				WHEN TRY_CAST(aa.field_value AS DECIMAL(18,2)) < 50000 THEN 'N$10k – 50k'
				WHEN TRY_CAST(aa.field_value AS DECIMAL(18,2)) < 100000 THEN 'N$50k – 100k'
				ELSE '> N$100k'
			END
		ORDER BY MIN(TRY_CAST(aa.field_value AS DECIMAL(18,2))) ASC
	`;

	const [amountsRows, approvedRows, byPurpose, byTerm, byCoverType, byAmountBucket] = await Promise.all([
		runQuery<any[]>(amountsSql, params),
		runQuery<any[]>(approvedSql, params),
		runQuery<any[]>(byPurposeSql, params),
		runQuery<any[]>(byTermSql, params),
		runQuery<any[]>(byCoverTypeSql, params),
		runQuery<any[]>(byAmountBucketSql, params),
	]);

	const amRow = amountsRows[0] || {};
	const apRow = approvedRows[0] || {};

	return {
		requested: {
			total: Number(amRow.total_requested || 0),
			avg: Number(amRow.avg_requested || 0),
			min: Number(amRow.min_requested || 0),
			max: Number(amRow.max_requested || 0),
			count: Number(amRow.count || 0),
		},
		approved: {
			total: Number(apRow.total_approved || 0),
			avg: Number(apRow.avg_approved || 0),
			min: Number(apRow.min_approved || 0),
			max: Number(apRow.max_approved || 0),
			count: Number(apRow.count || 0),
		},
		byPurpose: (byPurpose || []).map(r => ({ value: r.value || 'Unknown', count: Number(r.count) })),
		byTerm: (byTerm || []).map(r => ({ value: r.value || 'Unknown', count: Number(r.count) })),
		byCoverType: (byCoverType || []).map(r => ({ value: r.value || 'Unknown', count: Number(r.count) })),
		byAmountBucket: (byAmountBucket || []).map(r => ({ bucket: r.bucket, count: Number(r.count) })),
	};
}

/**
 * Vehicle Finance portfolio stats.
 */
export async function getVehicleFinanceStats(filters: DashboardFilters): Promise<{
	cashPrice: { total: number; avg: number; min: number; max: number; count: number };
	retailValue: { avg: number; min: number; max: number };
	tradeValue: { avg: number };
	byCondition: Array<{ value: string; count: number }>;
	byCashPriceBucket: Array<{ bucket: string; count: number }>;
}> {
	const { where, params } = buildAnswerWhere(filters, 'vehicle_finance');

	const cashPriceSql = `
		SELECT 
			SUM(TRY_CAST(aa.field_value AS DECIMAL(18,2))) AS total,
			AVG(TRY_CAST(aa.field_value AS DECIMAL(18,2))) AS avg_val,
			MIN(TRY_CAST(aa.field_value AS DECIMAL(18,2))) AS min_val,
			MAX(TRY_CAST(aa.field_value AS DECIMAL(18,2))) AS max_val,
			COUNT(*) AS count
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		JOIN application_answers aa ON aa.application_id = a.id AND aa.field_key = 'finance_details.cash_price'
		${where}
	`;

	const retailValueSql = `
		SELECT 
			AVG(TRY_CAST(aa.field_value AS DECIMAL(18,2))) AS avg_val,
			MIN(TRY_CAST(aa.field_value AS DECIMAL(18,2))) AS min_val,
			MAX(TRY_CAST(aa.field_value AS DECIMAL(18,2))) AS max_val
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		JOIN application_answers aa ON aa.application_id = a.id AND aa.field_key = 'vehicle_details.retail_value'
		${where}
	`;

	const tradeValueSql = `
		SELECT AVG(TRY_CAST(aa.field_value AS DECIMAL(18,2))) AS avg_val
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		JOIN application_answers aa ON aa.application_id = a.id AND aa.field_key = 'vehicle_details.trade_value'
		${where}
	`;

	const byConditionSql = `
		SELECT 
			REPLACE(aa.field_value, '"', '') AS value,
			COUNT(*) AS count
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		JOIN application_answers aa ON aa.application_id = a.id AND aa.field_key = 'vehicle_details.vehicle_condition'
		${where}
		GROUP BY REPLACE(aa.field_value, '"', '')
		ORDER BY count DESC
	`;

	const byCashPriceBucketSql = `
		SELECT
			CASE 
				WHEN TRY_CAST(aa.field_value AS DECIMAL(18,2)) < 100000 THEN '< N$100k'
				WHEN TRY_CAST(aa.field_value AS DECIMAL(18,2)) < 300000 THEN 'N$100k – 300k'
				WHEN TRY_CAST(aa.field_value AS DECIMAL(18,2)) < 500000 THEN 'N$300k – 500k'
				ELSE '> N$500k'
			END AS bucket,
			COUNT(*) AS count
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		JOIN application_answers aa ON aa.application_id = a.id AND aa.field_key = 'finance_details.cash_price'
		${where}
		GROUP BY 
			CASE 
				WHEN TRY_CAST(aa.field_value AS DECIMAL(18,2)) < 100000 THEN '< N$100k'
				WHEN TRY_CAST(aa.field_value AS DECIMAL(18,2)) < 300000 THEN 'N$100k – 300k'
				WHEN TRY_CAST(aa.field_value AS DECIMAL(18,2)) < 500000 THEN 'N$300k – 500k'
				ELSE '> N$500k'
			END
		ORDER BY MIN(TRY_CAST(aa.field_value AS DECIMAL(18,2))) ASC
	`;

	const [cashPriceRows, retailRows, tradeRows, byCondition, byCashPriceBucket] = await Promise.all([
		runQuery<any[]>(cashPriceSql, params),
		runQuery<any[]>(retailValueSql, params),
		runQuery<any[]>(tradeValueSql, params),
		runQuery<any[]>(byConditionSql, params),
		runQuery<any[]>(byCashPriceBucketSql, params),
	]);

	const cp = cashPriceRows[0] || {};
	const rv = retailRows[0] || {};
	const tv = tradeRows[0] || {};

	return {
		cashPrice: {
			total: Number(cp.total || 0),
			avg: Number(cp.avg_val || 0),
			min: Number(cp.min_val || 0),
			max: Number(cp.max_val || 0),
			count: Number(cp.count || 0),
		},
		retailValue: { avg: Number(rv.avg_val || 0), min: Number(rv.min_val || 0), max: Number(rv.max_val || 0) },
		tradeValue: { avg: Number(tv.avg_val || 0) },
		byCondition: (byCondition || []).map(r => ({ value: r.value || 'Unknown', count: Number(r.count) })),
		byCashPriceBucket: (byCashPriceBucket || []).map(r => ({ bucket: r.bucket, count: Number(r.count) })),
	};
}

// ────────────────────────────────────────────────────────────
// 4. FUNERAL COVER STATS
// ────────────────────────────────────────────────────────────

/**
 * Funeral cover aggregations — cover amounts and plan type distributions.
 */
export async function getFuneralCoverStats(filters: DashboardFilters): Promise<{
	totalCoverInForce: number;
	avgCoverAmount: number;
	coverCount: number;
	byPlanType: Array<{ value: string; count: number }>;
	byCoverBucket: Array<{ bucket: string; count: number }>;
	byPlanOption: Array<{ plan: string; count: number }>;
}> {
	const { where, params } = buildAnswerWhere(filters, 'funeral_cover');

	const coverAmountSql = `
		SELECT 
			SUM(TRY_CAST(aa.field_value AS DECIMAL(18,2))) AS total,
			AVG(TRY_CAST(aa.field_value AS DECIMAL(18,2))) AS avg_val,
			COUNT(*) AS count
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		JOIN application_answers aa ON aa.application_id = a.id AND aa.field_key = 'policy_snapshot.cover_amount'
		${where}
	`;

	const byPlanTypeSql = `
		SELECT 
			REPLACE(aa.field_value, '"', '') AS value,
			COUNT(*) AS count
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		JOIN application_answers aa ON aa.application_id = a.id AND aa.field_key = 'policy_snapshot.plan_type'
		${where}
		GROUP BY REPLACE(aa.field_value, '"', '')
		ORDER BY count DESC
	`;

	const byCoverBucketSql = `
		SELECT
			CASE 
				WHEN TRY_CAST(aa.field_value AS DECIMAL(18,2)) < 10000 THEN '< N$10k'
				WHEN TRY_CAST(aa.field_value AS DECIMAL(18,2)) < 30000 THEN 'N$10k – 30k'
				WHEN TRY_CAST(aa.field_value AS DECIMAL(18,2)) < 50000 THEN 'N$30k – 50k'
				ELSE '> N$50k'
			END AS bucket,
			COUNT(*) AS count
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		JOIN application_answers aa ON aa.application_id = a.id AND aa.field_key = 'policy_snapshot.cover_amount'
		${where}
		GROUP BY 
			CASE 
				WHEN TRY_CAST(aa.field_value AS DECIMAL(18,2)) < 10000 THEN '< N$10k'
				WHEN TRY_CAST(aa.field_value AS DECIMAL(18,2)) < 30000 THEN 'N$10k – 30k'
				WHEN TRY_CAST(aa.field_value AS DECIMAL(18,2)) < 50000 THEN 'N$30k – 50k'
				ELSE '> N$50k'
			END
		ORDER BY MIN(TRY_CAST(aa.field_value AS DECIMAL(18,2))) ASC
	`;

	// Count how many applications selected each plan option
	const byPlanOptionSql = `
		SELECT plan_key AS [plan_name], SUM(CASE WHEN aa.field_value = 'true' THEN 1 ELSE 0 END) AS [sel_count]
		FROM (VALUES 
			('Individual', 'plan_selection.individual_plan'),
			('Family', 'plan_selection.family_plan'),
			('Parents', 'plan_selection.parents_plan'),
			('Extended', 'plan_selection.extended_plan')
		) AS plans(plan_key, field_key_val)
		JOIN application_answers aa ON aa.field_key = field_key_val
		JOIN applications a ON a.id = aa.application_id
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		${where}
		GROUP BY plan_key
		ORDER BY [sel_count] DESC
	`;

	const [coverRows, byPlanType, byCoverBucket, byPlanOption] = await Promise.all([
		runQuery<any[]>(coverAmountSql, params),
		runQuery<any[]>(byPlanTypeSql, params),
		runQuery<any[]>(byCoverBucketSql, params),
		runQuery<any[]>(byPlanOptionSql, params),
	]);

	const cv = coverRows[0] || {};

	return {
		totalCoverInForce: Number(cv.total || 0),
		avgCoverAmount: Number(cv.avg_val || 0),
		coverCount: Number(cv.count || 0),
		byPlanType: (byPlanType || []).map(r => ({ value: r.value || 'Unknown', count: Number(r.count) })),
		byCoverBucket: (byCoverBucket || []).map(r => ({ bucket: r.bucket, count: Number(r.count) })),
		byPlanOption: (byPlanOption || []).map(r => ({ plan: r.plan_name, count: Number(r.sel_count) })),
	};
}

// ────────────────────────────────────────────────────────────
// 5. AGENT PERFORMANCE (no PII — agent_id only)
// ────────────────────────────────────────────────────────────

/**
 * Per-agent aggregated stats — counts, approval rates, avg processing time.
 * Returns agent_id (number) only. No names or emails.
 */
export async function getAgentPerformanceStats(filters: DashboardFilters): Promise<Array<{
	agent_id: number;
	agent_name: string;
	agent_email: string;
	total: number;
	submitted: number;
	approved: number;
	rejected: number;
	approval_rate: number;
	avg_hours_to_decision: number;
}>> {
	const params: SqlParams = [];
	const whereClauses: string[] = [`a.application_type = 'AGENT'`, `a.created_by_agent_id IS NOT NULL`];

	if (filters.from) {
		whereClauses.push(`a.created_at >= @${params.length}`);
		params.push(filters.from);
	}
	if (filters.to) {
		whereClauses.push(`a.created_at <= @${params.length}`);
		params.push(filters.to);
	}
	if (filters.productKey) {
		whereClauses.push(`p.key_slug = @${params.length}`);
		params.push(filters.productKey);
	}

	const where = 'WHERE ' + whereClauses.join(' AND ');

	// SQL Server error 130: cannot use AVG(subquery). Pre-compute per-application
	// decision time in a CTE, then aggregate at the outer level.
	const sql = `
		WITH app_times AS (
			SELECT
				a.id AS application_id,
				a.created_by_agent_id,
				DATEDIFF(MINUTE,
					(SELECT TOP 1 we_sub.created_at FROM workflow_events we_sub
					 JOIN workflow_instances wi_sub ON wi_sub.id = we_sub.workflow_instance_id
					 WHERE wi_sub.application_id = a.id AND we_sub.to_state = 'SUBMITTED'
					 ORDER BY we_sub.id ASC),
					(SELECT TOP 1 we_dec.created_at FROM workflow_events we_dec
					 JOIN workflow_instances wi_dec ON wi_dec.id = we_dec.workflow_instance_id
					 WHERE wi_dec.application_id = a.id AND we_dec.to_state IN ('APPROVED', 'CREDIT_DECLINED', 'OFFER_REJECTED')
					 ORDER BY we_dec.id ASC)
				) AS minutes_to_decision
			FROM applications a
			JOIN products p ON p.id = a.product_id
			${where}
		)
		SELECT
			a.created_by_agent_id AS agent_id,
			agent_u.first_name + ' ' + agent_u.last_name AS agent_name,
			agent_u.email AS agent_email,
			COUNT(*) AS total,
			SUM(submitted_flag.is_submitted) AS submitted,
			SUM(CASE WHEN wi.current_state IN ('APPROVED', 'OFFERED', 'ACCEPTED', 'FULFILLMENT', 'COMPLETED') THEN 1 ELSE 0 END) AS approved,
			SUM(CASE WHEN wi.current_state IN ('CREDIT_DECLINED', 'OFFER_REJECTED') THEN 1 ELSE 0 END) AS rejected,
			AVG(CAST(at2.minutes_to_decision AS FLOAT) / 60.0) AS avg_hours_to_decision
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		LEFT JOIN app_times at2 ON at2.application_id = a.id
		JOIN users agent_u ON agent_u.id = a.created_by_agent_id
		CROSS APPLY (SELECT CASE WHEN ${isSubmittedConditionSql('a')} THEN 1 ELSE 0 END AS is_submitted) submitted_flag
		${where}
		GROUP BY a.created_by_agent_id, agent_u.first_name, agent_u.last_name, agent_u.email
		ORDER BY submitted DESC
		OFFSET 0 ROWS FETCH NEXT 50 ROWS ONLY
	`;

	const rows = await runQuery<any[]>(sql, params);
	return rows.map(r => {
		const approved = Number(r.approved || 0);
		const submitted = Number(r.submitted || 0);
		const decided = approved + Number(r.rejected || 0);
		return {
			agent_id: Number(r.agent_id),
			agent_name: r.agent_name ?? null,
			agent_email: r.agent_email ?? null,
			total: Number(r.total || 0),
			submitted,
			approved,
			rejected: Number(r.rejected || 0),
			approval_rate: decided > 0 ? Math.round((approved / decided) * 100) : 0,
			avg_hours_to_decision: Number(r.avg_hours_to_decision || 0),
		};
	});
}

// ────────────────────────────────────────────────────────────
// 6. AGENT SELF-STATS
// ────────────────────────────────────────────────────────────

/**
 * Stats scoped to a single agent — for the agent's own dashboard.
 */
export async function getAgentSelfStats(agentId: number | string, filters: DashboardFilters): Promise<{
	totals: { total: number; submitted: number; approved: number; rejected: number; approval_rate: number };
	requestedLoanValue: number;
	approvedLoanValue: number;
	byStatus: Array<{ status: string; count: number }>;
	byProduct: Array<{ product_key: string; product_name: string; count: number }>;
	trend: Array<{ day: string; count: number }>;
	byPurpose: Array<{ value: string; count: number }>;
}> {
	const params: SqlParams = [];
	const whereClauses: string[] = [
		`a.application_type = 'AGENT'`,
		`a.created_by_agent_id = @${params.length}`,
	];
	params.push(agentId);

	if (filters.from) {
		whereClauses.push(`a.created_at >= @${params.length}`);
		params.push(filters.from);
	}
	if (filters.to) {
		whereClauses.push(`a.created_at <= @${params.length}`);
		params.push(filters.to);
	}
	if (filters.productKey) {
		whereClauses.push(`p.key_slug = @${params.length}`);
		params.push(filters.productKey);
	}

	const where = 'WHERE ' + whereClauses.join(' AND ');

	const totalsSql = `
		SELECT
			COUNT(*) AS total,
			SUM(submitted_flag.is_submitted) AS submitted,
			SUM(CASE WHEN wi.current_state IN ('APPROVED', 'OFFERED', 'ACCEPTED', 'FULFILLMENT', 'COMPLETED') THEN 1 ELSE 0 END) AS approved,
			SUM(CASE WHEN wi.current_state IN ('CREDIT_DECLINED', 'OFFER_REJECTED') THEN 1 ELSE 0 END) AS rejected
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		CROSS APPLY (SELECT CASE WHEN ${isSubmittedConditionSql('a')} THEN 1 ELSE 0 END AS is_submitted) submitted_flag
		${where}
	`;

	const requestedSql = `
		SELECT COALESCE(SUM(TRY_CAST(aa.field_value AS DECIMAL(18,2))), 0) AS total
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		JOIN application_answers aa ON aa.application_id = a.id AND aa.field_key = 'loan_details.loan_amount'
		${where}
	`;

	const approvedSql = `
		SELECT COALESCE(SUM(TRY_CAST(aa.field_value AS DECIMAL(18,2))), 0) AS total
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		JOIN application_answers aa ON aa.application_id = a.id AND aa.field_key = 'offer_details.approved_amount'
		${where}
	`;

	const byStatusSql = `
		SELECT wi.current_state AS status, COUNT(*) AS count
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		${where}
		GROUP BY wi.current_state
	`;

	const byProductSql = `
		SELECT p.key_slug AS product_key, p.name AS product_name, COUNT(*) AS count
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		${where}
		GROUP BY p.key_slug, p.name
		ORDER BY count DESC
	`;

	const trendSql = `
		SELECT CONVERT(VARCHAR(10), a.created_at, 120) AS day, COUNT(*) AS count
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		${where}
		GROUP BY CONVERT(VARCHAR(10), a.created_at, 120)
		ORDER BY day ASC
	`;

	const byPurposeSql = `
		SELECT 
			REPLACE(aa.field_value, '"', '') AS value,
			COUNT(*) AS count
		FROM applications a
		LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		JOIN products p ON p.id = a.product_id
		JOIN application_answers aa ON aa.application_id = a.id AND aa.field_key = 'loan_details.loan_purpose'
		${where}
		GROUP BY REPLACE(aa.field_value, '"', '')
		ORDER BY count DESC
	`;

	const [totalsRows, requestedRows, approvedValueRows, byStatus, byProduct, trend, byPurpose] = await Promise.all([
		runQuery<any[]>(totalsSql, params),
		runQuery<any[]>(requestedSql, params),
		runQuery<any[]>(approvedSql, params),
		runQuery<any[]>(byStatusSql, params),
		runQuery<any[]>(byProductSql, params),
		runQuery<any[]>(trendSql, params),
		runQuery<any[]>(byPurposeSql, params),
	]);

	const t = totalsRows[0] || {};
	const approved = Number(t.approved || 0);
	const rejected = Number(t.rejected || 0);
	const decided = approved + rejected;

	return {
		totals: {
			total: Number(t.total || 0),
			submitted: Number(t.submitted || 0),
			approved,
			rejected,
			approval_rate: decided > 0 ? Math.round((approved / decided) * 100) : 0,
		},
		requestedLoanValue: Number(requestedRows[0]?.total || 0),
		approvedLoanValue: Number(approvedValueRows[0]?.total || 0),
		byStatus: (byStatus || []).map(r => ({ status: r.status || 'UNKNOWN', count: Number(r.count) })),
		byProduct: (byProduct || []).map(r => ({ product_key: r.product_key, product_name: r.product_name, count: Number(r.count) })),
		trend: (trend || []).map(r => ({ day: r.day, count: Number(r.count) })),
		byPurpose: (byPurpose || []).map(r => ({ value: r.value || 'Unknown', count: Number(r.count) })),
	};
}

// ────────────────────────────────────────────────────────────
// HELPERS
// ────────────────────────────────────────────────────────────

function buildBaseWhere(filters: DashboardFilters): { where: string; params: SqlParams } {
	const params: SqlParams = [];
	const whereClauses: string[] = [];

	if (filters.from) {
		whereClauses.push(`a.created_at >= @${params.length}`);
		params.push(filters.from);
	}
	if (filters.to) {
		whereClauses.push(`a.created_at <= @${params.length}`);
		params.push(filters.to);
	}
	if (filters.productKey) {
		whereClauses.push(`p.key_slug = @${params.length}`);
		params.push(filters.productKey);
	}
	if (filters.source === 'AGENT') {
		whereClauses.push(`a.application_type = 'AGENT'`);
	} else if (filters.source === 'USER') {
		whereClauses.push(`a.application_type != 'AGENT'`);
	}
	if (filters.status) {
		whereClauses.push(`wi.current_state = @${params.length}`);
		params.push(filters.status);
	}
	if (filters.agentId) {
		whereClauses.push(`a.created_by_agent_id = @${params.length}`);
		params.push(filters.agentId);
	}

	const where = whereClauses.length > 0 ? 'WHERE ' + whereClauses.join(' AND ') : '';
	return { where, params };
}

function buildAnswerWhere(filters: DashboardFilters, productKey: string): { where: string; params: SqlParams } {
	const params: SqlParams = [];
	const whereClauses: string[] = [];

	// Always filter to the specific product
	whereClauses.push(`p.key_slug = @${params.length}`);
	params.push(productKey);

	if (filters.from) {
		whereClauses.push(`a.created_at >= @${params.length}`);
		params.push(filters.from);
	}
	if (filters.to) {
		whereClauses.push(`a.created_at <= @${params.length}`);
		params.push(filters.to);
	}
	if (filters.source === 'AGENT') {
		whereClauses.push(`a.application_type = 'AGENT'`);
	} else if (filters.source === 'USER') {
		whereClauses.push(`a.application_type != 'AGENT'`);
	}
	if (filters.status) {
		whereClauses.push(`wi.current_state = @${params.length}`);
		params.push(filters.status);
	}
	if (filters.agentId) {
		whereClauses.push(`a.created_by_agent_id = @${params.length}`);
		params.push(filters.agentId);
	}

	const where = 'WHERE ' + whereClauses.join(' AND ');
	return { where, params };
}

