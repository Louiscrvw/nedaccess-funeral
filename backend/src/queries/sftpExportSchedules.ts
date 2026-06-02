import { runQuery, withTransaction, SqlParams } from './base';

export type SftpExportFormat = 'STANDARD' | 'NEDBANK_TCS';

export interface SftpExportScheduleRow {
	id: string;
	sftp_config_id: string;
	product_key: string;
	name: string;
	schedule_cron: string;
	timezone: string;
	status_filter: string | null;
	lookback_mode: 'INCREMENTAL' | 'SNAPSHOT' | 'WINDOW';
	lookback_hours: number | null;
	enabled: boolean;
	export_format: SftpExportFormat;
	file_extension: string;
	file_name_prefix: string | null;
	static_filename: boolean;
	last_run_at: Date | null;
	next_run_at: Date | null;
	last_exported_submitted_at: Date | null;
	last_run_status: string | null;
	last_run_export_id: string | null;
	last_run_row_count: number | null;
	last_run_error: string | null;
	created_at: Date;
	updated_at: Date;
}

const FULL_SELECT = `SELECT s.id, s.sftp_config_id, s.product_key, s.name, s.schedule_cron,
       s.timezone, s.status_filter, s.lookback_mode, s.lookback_hours, s.enabled,
       s.export_format, s.file_extension, s.file_name_prefix, s.static_filename,
       s.last_run_at, s.next_run_at, s.last_exported_submitted_at,
       s.last_run_status, s.last_run_export_id, s.last_run_row_count, s.last_run_error,
       s.created_at, s.updated_at,
       c.name AS sftp_config_name`;

/**
 * List schedules with optional filters.
 */
export async function listSchedules(filters?: {
	enabled?: boolean;
	productKey?: string;
}): Promise<Array<SftpExportScheduleRow & { sftp_config_name: string }>> {
	const where: string[] = [];
	const params: SqlParams = [];

	if (filters?.enabled !== undefined) {
		where.push(`s.enabled = @${params.length}`);
		params.push(filters.enabled ? 1 : 0);
	}
	if (filters?.productKey) {
		where.push(`s.product_key = @${params.length}`);
		params.push(filters.productKey);
	}

	const sql = `${FULL_SELECT}
		FROM sftp_export_schedules s
		LEFT JOIN sftp_configurations c ON s.sftp_config_id = c.id
		${where.length ? 'WHERE ' + where.join(' AND ') : ''}
		ORDER BY s.name ASC`;

	return runQuery(sql, params);
}

export async function getScheduleById(
	id: string
): Promise<Array<SftpExportScheduleRow & { sftp_config_name: string }>> {
	const sql = `${FULL_SELECT}
		FROM sftp_export_schedules s
		LEFT JOIN sftp_configurations c ON s.sftp_config_id = c.id
		WHERE s.id = @0`;
	return runQuery(sql, [id]);
}

export interface CreateScheduleInput {
	sftpConfigId: string;
	productKey: string;
	name: string;
	scheduleCron: string;
	timezone: string;
	statusFilter: string | null;
	lookbackMode: 'INCREMENTAL' | 'SNAPSHOT' | 'WINDOW';
	lookbackHours: number | null;
	enabled: boolean;
	exportFormat: SftpExportFormat;
	fileExtension: string;
	fileNamePrefix: string | null;
	staticFilename: boolean;
	nextRunAt: Date | null;
}

export async function createSchedule(input: CreateScheduleInput): Promise<{ id: string }[]> {
	const sql = `INSERT INTO sftp_export_schedules
		(sftp_config_id, product_key, name, schedule_cron, timezone, status_filter,
		 lookback_mode, lookback_hours, enabled, export_format, file_extension, file_name_prefix, static_filename, next_run_at, last_run_status)
		OUTPUT INSERTED.id
		VALUES (@0, @1, @2, @3, @4, @5, @6, @7, @8, @9, @10, @11, @12, @13, 'IDLE')`;
	return runQuery(sql, [
		input.sftpConfigId,
		input.productKey,
		input.name,
		input.scheduleCron,
		input.timezone,
		input.statusFilter,
		input.lookbackMode,
		input.lookbackHours,
		input.enabled ? 1 : 0,
		input.exportFormat,
		input.fileExtension,
		input.fileNamePrefix ?? null,
		input.staticFilename ? 1 : 0,
		input.nextRunAt,
	]);
}

export interface UpdateScheduleInput {
	id: string;
	sftpConfigId: string;
	productKey: string;
	name: string;
	scheduleCron: string;
	timezone: string;
	statusFilter: string | null;
	lookbackMode: 'INCREMENTAL' | 'SNAPSHOT' | 'WINDOW';
	lookbackHours: number | null;
	enabled: boolean;
	exportFormat: SftpExportFormat;
	fileExtension: string;
	fileNamePrefix: string | null;
	staticFilename: boolean;
	nextRunAt: Date | null;
}

export async function updateSchedule(input: UpdateScheduleInput): Promise<void> {
	const sql = `UPDATE sftp_export_schedules
		SET sftp_config_id = @0,
		    product_key = @1,
		    name = @2,
		    schedule_cron = @3,
		    timezone = @4,
		    status_filter = @5,
		    lookback_mode = @6,
		    lookback_hours = @7,
		    enabled = @8,
		    export_format = @9,
		    file_extension = @10,
		    file_name_prefix = @11,
		    static_filename = @12,
		    next_run_at = @13,
		    updated_at = GETUTCDATE()
		WHERE id = @14`;
	await runQuery(sql, [
		input.sftpConfigId,
		input.productKey,
		input.name,
		input.scheduleCron,
		input.timezone,
		input.statusFilter,
		input.lookbackMode,
		input.lookbackHours,
		input.enabled ? 1 : 0,
		input.exportFormat,
		input.fileExtension,
		input.fileNamePrefix ?? null,
		input.staticFilename ? 1 : 0,
		input.nextRunAt,
		input.id,
	]);
}

export async function deleteSchedule(id: string): Promise<void> {
	// Orphan historical sftp_exports rows (set schedule_id = NULL) so the
	// audit trail of past runs is preserved instead of cascade-deleted.
	// Wrapped in a transaction so we never half-delete.
	await withTransaction(async (runner) => {
		await runQuery(
			'UPDATE sftp_exports SET schedule_id = NULL WHERE schedule_id = @0',
			[id],
			runner
		);
		await runQuery(
			'DELETE FROM sftp_export_schedules WHERE id = @0',
			[id],
			runner
		);
	});
}

/**
 * Set next_run_at to NOW so the next worker tick picks the schedule up. Used
 * by the "Run Now" admin endpoint to keep the concurrency story uniform - we
 * never bypass the worker.
 */
export async function bumpNextRunToNow(id: string): Promise<void> {
	await runQuery(
		`UPDATE sftp_export_schedules
		 SET next_run_at = GETUTCDATE(), updated_at = GETUTCDATE()
		 WHERE id = @0`,
		[id]
	);
}

/**
 * Schedules whose next_run_at is due. Worker calls this every poll tick.
 */
export async function findDueSchedules(now: Date): Promise<SftpExportScheduleRow[]> {
	const sql = `SELECT s.id, s.sftp_config_id, s.product_key, s.name, s.schedule_cron,
	       s.timezone, s.status_filter, s.lookback_mode, s.lookback_hours, s.enabled,
	       s.export_format, s.file_extension, s.file_name_prefix, s.static_filename,
	       s.last_run_at, s.next_run_at, s.last_exported_submitted_at,
	       s.last_run_status, s.last_run_export_id, s.last_run_row_count, s.last_run_error,
	       s.created_at, s.updated_at
		FROM sftp_export_schedules s
		WHERE s.enabled = 1 AND s.next_run_at IS NOT NULL AND s.next_run_at <= @0
		ORDER BY s.next_run_at ASC`;
	return runQuery(sql, [now]);
}

/**
 * Atomically claim a schedule for execution. Returns true if THIS caller won
 * the race (must run it), false if another worker instance already has it OR
 * the schedule was disabled in the meantime. The conditional WHERE on
 * `last_run_status <> 'RUNNING'` is the concurrency primitive.
 */
export async function claimDueSchedule(id: string): Promise<boolean> {
	const result = await runQuery<any>(
		`UPDATE sftp_export_schedules
		 SET last_run_status = 'RUNNING',
		     last_run_at = GETUTCDATE(),
		     updated_at = GETUTCDATE()
		 OUTPUT INSERTED.id
		 WHERE id = @0
		   AND enabled = 1
		   AND (last_run_status IS NULL OR last_run_status <> 'RUNNING')`,
		[id]
	);
	return Array.isArray(result) && result.length > 0;
}

export interface MarkScheduleResultInput {
	id: string;
	status: 'SUCCESS' | 'FAILED';
	rowCount: number | null;
	exportId: string | null;
	watermarkSubmittedAt: Date | null;
	nextRunAt: Date | null;
	error: string | null;
}

export async function markScheduleResult(input: MarkScheduleResultInput): Promise<void> {
	// Only advance the watermark on SUCCESS, and only if the new value is not
	// null (i.e. the batch contained at least one row). Otherwise leave it
	// alone so an empty INCREMENTAL run doesn't lose its position.
	const advanceWatermark =
		input.status === 'SUCCESS' && input.watermarkSubmittedAt !== null;

	const sql = `UPDATE sftp_export_schedules
		SET last_run_status = @0,
		    last_run_row_count = @1,
		    last_run_export_id = @2,
		    last_exported_submitted_at = CASE WHEN @3 = 1 THEN @4 ELSE last_exported_submitted_at END,
		    next_run_at = @5,
		    last_run_error = @6,
		    updated_at = GETUTCDATE()
		WHERE id = @7`;
	await runQuery(sql, [
		input.status,
		input.rowCount,
		input.exportId,
		advanceWatermark ? 1 : 0,
		input.watermarkSubmittedAt,
		input.nextRunAt,
		input.error,
		input.id,
	]);
}

/**
 * Recent run history for a schedule (most-recent first). Powers the schedule
 * detail dialog in the admin UI.
 */
export async function getRecentRunsForSchedule(
	scheduleId: string,
	limit = 5
): Promise<any[]> {
	const sql = `SELECT TOP (${limit}) e.id, e.status, e.row_count, e.error_message,
	       e.csv_filename, e.remote_csv_path, e.attempt_count,
	       e.last_attempt_at, e.exported_at, e.created_at
		FROM sftp_exports e
		WHERE e.schedule_id = @0
		ORDER BY e.created_at DESC`;
	return runQuery(sql, [scheduleId]);
}

/**
 * Paginated list of all batch export runs across all schedules (or filtered
 * to a single schedule). Used by the admin "Run Logs" tab.
 */
export async function listBatchExportRuns(params: {
	scheduleId?: string;
	status?: string;
	page: number;
	size: number;
}): Promise<{ items: any[]; total: number }> {
	const { page, size } = params;
	const safeSize = Math.min(Math.max(1, size), 100);
	const safeOffset = (Math.max(1, page) - 1) * safeSize;

	const conditions: string[] = ['e.is_batch = 1', 'e.schedule_id IS NOT NULL'];
	const queryParams: (string | number | boolean | Date | null)[] = [];
	let idx = 0;

	if (params.scheduleId) {
		conditions.push(`e.schedule_id = @${idx++}`);
		queryParams.push(params.scheduleId);
	}
	if (params.status) {
		conditions.push(`e.status = @${idx++}`);
		queryParams.push(params.status);
	}

	const where = `WHERE ${conditions.join(' AND ')}`;

	const countSql = `SELECT COUNT(*) AS total FROM sftp_exports e ${where}`;
	const countResult = await runQuery<{ total: number }[]>(countSql, queryParams);
	const total = Number(countResult[0]?.total ?? 0);

	const dataSql = `
		SELECT e.id, e.status, e.row_count, e.csv_filename, e.remote_csv_path,
		       e.error_message, e.created_at, e.exported_at, e.attempt_count,
		       e.last_attempt_at,
		       s.id   AS schedule_id,
		       s.name AS schedule_name
		FROM sftp_exports e
		JOIN sftp_export_schedules s ON s.id = e.schedule_id
		${where}
		ORDER BY e.created_at DESC
		OFFSET ${safeOffset} ROWS FETCH NEXT ${safeSize} ROWS ONLY`;

	const items = await runQuery<any[]>(dataSql, queryParams);
	return { items, total };
}
