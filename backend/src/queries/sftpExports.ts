import { runQuery, SqlParams } from './base';

/**
 * Insert SFTP export record
 * @param applicationId - Application ID
 * @param productKey - Product key
 * @param status - Export status
 * @param csvFilename - CSV filename
 * @param zipFilename - ZIP filename
 * @param maxAttempts - Max retry attempts
 * @returns Insert result with id
 */
export async function insertSftpExport(
	applicationId: number,
	productKey: string,
	status: string,
	csvFilename: string,
	zipFilename: string,
	maxAttempts: number
) {
	return runQuery<any>(
		`INSERT INTO sftp_exports
		 (application_id, product_key, status, csv_filename, zip_filename, max_attempts, attempt_count)
		 OUTPUT INSERTED.id
		 VALUES (@0, @1, @2, @3, @4, @5, 0)`,
		[applicationId, productKey, status, csvFilename, zipFilename, maxAttempts]
	);
}

/**
 * Update SFTP export status
 * @param exportId - Export ID
 * @param status - New status
 * @param errorMessage - Error message (if any)
 * @returns Update result
 */
export async function updateSftpExportStatus(
	exportId: string,
	status: string,
	errorMessage: string | null
) {
	return runQuery<any>(
		`UPDATE sftp_exports
		 SET status = @0, error_message = @1, last_attempt_at = GETUTCDATE(), updated_at = GETUTCDATE()
		 WHERE id = @2`,
		[status, errorMessage, exportId]
	);
}

/**
 * Update SFTP export with remote paths
 * @param exportId - Export ID
 * @param status - New status
 * @param remoteCsvPath - Remote CSV path
 * @param remoteZipPath - Remote ZIP path
 * @param fileSize - File size in bytes
 * @returns Update result
 */
export async function updateSftpExportWithPaths(
	exportId: string,
	status: string,
	remoteCsvPath: string,
	remoteZipPath: string,
	fileSize: number
) {
	return runQuery<any>(
		`UPDATE sftp_exports
		 SET status = @0,
		     remote_csv_path = @1,
		     remote_zip_path = @2,
		     file_size_bytes = @3,
		     exported_at = GETUTCDATE(),
		     updated_at = GETUTCDATE()
		 WHERE id = @4`,
		[status, remoteCsvPath, remoteZipPath, fileSize, exportId]
	);
}

/**
 * Get SFTP export retry info
 * @param exportId - Export ID
 * @returns Export record with attempt_count, max_attempts, retry_interval_minutes, sftp_config_id
 */
export async function getSftpExportRetryInfo(exportId: string) {
	return runQuery<any>(
		`SELECT attempt_count, max_attempts, retry_interval_minutes, sftp_config_id
		 FROM sftp_exports e
		 LEFT JOIN sftp_configurations c ON e.sftp_config_id = c.id
		 WHERE e.id = @0`,
		[exportId]
	);
}

/**
 * Update SFTP export retry attempt
 * @param exportId - Export ID
 * @param status - Status (RETRYING or FAILED)
 * @param attemptCount - New attempt count
 * @param errorMessage - Error message
 * @param nextRetryAt - Next retry timestamp (null if max attempts reached)
 * @returns Update result
 */
export async function updateSftpExportRetryAttempt(
	exportId: string,
	status: string,
	attemptCount: number,
	errorMessage: string,
	nextRetryAt: Date | null
) {
	return runQuery<any>(
		`UPDATE sftp_exports
		 SET status = @0,
		     attempt_count = @1,
		     error_message = @2,
		     next_retry_at = @3,
		     last_attempt_at = GETUTCDATE(),
		     updated_at = GETUTCDATE()
		 WHERE id = @4`,
		[status, attemptCount, errorMessage, nextRetryAt, exportId]
	);
}

/**
 * Update SFTP export to mark notification sent
 * @param exportId - Export ID
 * @returns Update result
 */
export async function markSftpExportNotificationSent(exportId: string) {
	return runQuery<any>(
		`UPDATE sftp_exports SET notification_sent = 1 WHERE id = @0`,
		[exportId]
	);
}

/**
 * Get SFTP export status by ID
 * @param exportId - Export ID
 * @returns Export record
 */
export async function getSftpExportStatus(exportId: string) {
	return runQuery<any>(
		`SELECT * FROM sftp_exports WHERE id = @0`,
		[exportId]
	);
}

/**
 * Get application ID from SFTP export
 * @param exportId - Export ID
 * @returns Export record with application_id
 */
export async function getApplicationIdFromSftpExport(exportId: string) {
	return runQuery<any>(
		`SELECT application_id FROM sftp_exports WHERE id = @0`,
		[exportId]
	);
}

/**
 * Reset SFTP export for retry
 * @param exportId - Export ID
 * @param status - New status (PENDING)
 * @returns Update result
 */
export async function resetSftpExportForRetry(exportId: string, status: string) {
	return runQuery<any>(
		`UPDATE sftp_exports
		 SET status = @0,
		     error_message = NULL,
		     next_retry_at = NULL,
		     updated_at = GETUTCDATE()
		 WHERE id = @1`,
		[status, exportId]
	);
}

/**
 * List SFTP exports with filters
 */
export async function listSftpExports(params: {
	status?: string;
	productKey?: string;
	offset: number;
	limit: number;
}): Promise<any[]> {
	let where = '1=1';
	const queryParams: SqlParams = [];
	
	if (params.status) {
		where += ` AND e.status = @${queryParams.length}`;
		queryParams.push(params.status);
	}
	if (params.productKey) {
		where += ` AND e.product_key = @${queryParams.length}`;
		queryParams.push(params.productKey);
	}

	// SQL Server requires `OFFSET ... FETCH NEXT ... ROWS ONLY` to receive an
	// integer-typed argument. The mssql/tedious driver binds JS numbers as
	// types that SQL Server rejects in this position ("Invalid usage of the
	// option NEXT in the FETCH statement."). Both values are validated as
	// numbers in the route layer; we coerce + clamp them here and inline
	// them into the SQL string. No injection risk - they are guaranteed
	// integers in a fixed range.
	const safeOffset = Math.max(0, Math.trunc(Number(params.offset) || 0));
	const safeLimit = Math.max(1, Math.min(1000, Math.trunc(Number(params.limit) || 20)));

	const sql = `
		SELECT
			e.id,
			e.application_id        AS [applicationId],
			e.product_key           AS [productKey],
			e.status,
			e.csv_filename          AS [csvFilename],
			e.zip_filename          AS [zipFilename],
			e.remote_csv_path       AS [remoteCsvPath],
			e.remote_zip_path       AS [remoteZipPath],
			e.file_size_bytes       AS [fileSizeBytes],
			e.attempt_count         AS [attemptCount],
			e.max_attempts          AS [maxAttempts],
			e.last_attempt_at       AS [lastAttemptAt],
			e.next_retry_at         AS [nextRetryAt],
			e.error_message         AS [errorMessage],
			e.exported_at           AS [exportedAt],
			e.created_at            AS [createdAt],
			e.updated_at            AS [updatedAt],
			e.schedule_id           AS [scheduleId],
			e.is_batch              AS [isBatch],
			e.row_count             AS [rowCount],
			e.sftp_config_id        AS [sftpConfigId],
			a.user_id               AS [userId],
			u.email                 AS [userEmail]
		FROM sftp_exports e
		LEFT JOIN applications a ON e.application_id = a.id
		LEFT JOIN users u ON a.user_id = u.id
		WHERE ${where}
		ORDER BY e.created_at DESC
		OFFSET ${safeOffset} ROWS FETCH NEXT ${safeLimit} ROWS ONLY
	`;

	return runQuery<any[]>(sql, queryParams);
}

/**
 * Count SFTP exports with filters
 */
export async function countSftpExports(params: {
	status?: string;
	productKey?: string;
}): Promise<{ cnt: number }[]> {
	let where = '1=1';
	const queryParams: SqlParams = [];
	
	if (params.status) {
		where += ` AND e.status = @${queryParams.length}`;
		queryParams.push(params.status);
	}
	if (params.productKey) {
		where += ` AND e.product_key = @${queryParams.length}`;
		queryParams.push(params.productKey);
	}
	
	const sql = `SELECT COUNT(*) as cnt FROM sftp_exports e WHERE ${where}`;
	return runQuery<{ cnt: number }[]>(sql, queryParams);
}

/**
 * Get SFTP export by ID (with joins)
 */
export async function getSftpExportById(exportId: string): Promise<any[]> {
	const sql = `
		SELECT
			e.id,
			e.application_id        AS [applicationId],
			e.product_key           AS [productKey],
			e.status,
			e.csv_filename          AS [csvFilename],
			e.zip_filename          AS [zipFilename],
			e.remote_csv_path       AS [remoteCsvPath],
			e.remote_zip_path       AS [remoteZipPath],
			e.file_size_bytes       AS [fileSizeBytes],
			e.attempt_count         AS [attemptCount],
			e.max_attempts          AS [maxAttempts],
			e.last_attempt_at       AS [lastAttemptAt],
			e.next_retry_at         AS [nextRetryAt],
			e.error_message         AS [errorMessage],
			e.exported_at           AS [exportedAt],
			e.created_at            AS [createdAt],
			e.updated_at            AS [updatedAt],
			e.schedule_id           AS [scheduleId],
			e.is_batch              AS [isBatch],
			e.row_count             AS [rowCount],
			e.sftp_config_id        AS [sftpConfigId],
			a.user_id               AS [userId],
			u.email                 AS [userEmail],
			c.name                  AS [configName]
		FROM sftp_exports e
		LEFT JOIN applications a ON e.application_id = a.id
		LEFT JOIN users u ON a.user_id = u.id
		LEFT JOIN sftp_configurations c ON e.sftp_config_id = c.id
		WHERE e.id = @0
	`;
	return runQuery<any[]>(sql, [exportId]);
}

/**
 * List SFTP configurations
 */
export async function listSftpConfigurations(): Promise<any[]> {
	const sql = `
		SELECT id, name,
			product_key              AS productKey,
			host, port, username,
			root_path                AS rootPath,
			enabled,
			use_password_auth        AS usePasswordAuth,
			retry_interval_minutes   AS retryIntervalMinutes,
			max_retry_attempts       AS maxRetryAttempts,
			failure_notification_email AS failureNotificationEmail,
			success_notification_email AS successNotificationEmail,
			created_at               AS createdAt,
			updated_at               AS updatedAt
		FROM sftp_configurations
		ORDER BY created_at DESC
	`;
	return runQuery<any[]>(sql);
}

/**
 * Get SFTP configuration by ID
 */
export async function getSftpConfigurationById(configId: string): Promise<any[]> {
	const sql = 'SELECT * FROM sftp_configurations WHERE id = @0';
	return runQuery<any[]>(sql, [configId]);
}

/**
 * Create SFTP configuration
 */
export async function createSftpConfiguration(params: {
	name: string;
	productKey: string | null;
	host: string;
	port: number;
	username: string;
	password: string | null;
	privateKey: string | null;
	rootPath: string;
	enabled: number;
	usePasswordAuth: number;
	retryIntervalMinutes: number;
	maxRetryAttempts: number;
	failureNotificationEmail: string | null;
	successNotificationEmail: string | null;
	ipWhitelist: string | null;
}): Promise<{ id: string }[]> {
	const sql = `
		INSERT INTO sftp_configurations
		(name, product_key, host, port, username, password, private_key, root_path,
		 enabled, use_password_auth, retry_interval_minutes, max_retry_attempts,
		 failure_notification_email, success_notification_email, ip_whitelist)
		OUTPUT INSERTED.id
		VALUES (@0, @1, @2, @3, @4, @5, @6, @7, @8, @9, @10, @11, @12, @13, @14)
	`;
	const queryParams: SqlParams = [
		params.name, params.productKey, params.host, params.port, params.username,
		params.password, params.privateKey, params.rootPath, params.enabled,
		params.usePasswordAuth, params.retryIntervalMinutes, params.maxRetryAttempts,
		params.failureNotificationEmail, params.successNotificationEmail, params.ipWhitelist
	];
	return runQuery<{ id: string }[]>(sql, queryParams);
}

/**
 * Update SFTP configuration
 */
export async function updateSftpConfiguration(params: {
	id: string;
	name: string;
	productKey: string | null;
	host: string;
	port: number;
	username: string;
	password: string | null;
	privateKey: string | null;
	rootPath: string;
	enabled: number;
	usePasswordAuth: number;
	retryIntervalMinutes: number;
	maxRetryAttempts: number;
	failureNotificationEmail: string | null;
	successNotificationEmail: string | null;
	ipWhitelist: string | null;
}): Promise<void> {
	const sql = `
		UPDATE sftp_configurations
		SET name = @0, product_key = @1, host = @2, port = @3, username = @4,
			password = CASE WHEN @5 IS NOT NULL THEN @5 ELSE password END,
			private_key = CASE WHEN @6 IS NOT NULL THEN @6 ELSE private_key END,
			root_path = @7, enabled = @8, use_password_auth = @9,
			retry_interval_minutes = @10, max_retry_attempts = @11,
			failure_notification_email = @12, success_notification_email = @13,
			ip_whitelist = @14,
			updated_at = GETUTCDATE()
		WHERE id = @15
	`;
	const queryParams: SqlParams = [
		params.name, params.productKey, params.host, params.port, params.username,
		params.password, params.privateKey, params.rootPath, params.enabled,
		params.usePasswordAuth, params.retryIntervalMinutes, params.maxRetryAttempts,
		params.failureNotificationEmail, params.successNotificationEmail, params.ipWhitelist, params.id
	];
	return runQuery<void>(sql, queryParams);
}

/**
 * Delete SFTP configuration
 */
export async function deleteSftpConfiguration(configId: string): Promise<void> {
	const sql = 'DELETE FROM sftp_configurations WHERE id = @0';
	return runQuery<void>(sql, [configId]);
}

// ============================================================================
// Batch (schedule-driven) export helpers
// ============================================================================

/**
 * Insert an sftp_exports row representing a scheduled batch CSV upload.
 * Unlike per-application exports this row has application_id NULL,
 * is_batch=1, and a schedule_id pointing back at sftp_export_schedules.
 */
export async function insertBatchSftpExport(params: {
	scheduleId: string;
	productKey: string;
	csvFilename: string;
	maxAttempts: number;
	rowCount: number;
	sftpConfigId: string;
}): Promise<{ id: string }[]> {
	const sql = `INSERT INTO sftp_exports
		(application_id, product_key, status, csv_filename, zip_filename,
		 max_attempts, attempt_count, schedule_id, is_batch, row_count, sftp_config_id)
		OUTPUT INSERTED.id
		VALUES (NULL, @0, 'PENDING', @1, NULL, @2, 0, @3, 1, @4, @5)`;
	return runQuery<{ id: string }[]>(sql, [
		params.productKey,
		params.csvFilename,
		params.maxAttempts,
		params.scheduleId,
		params.rowCount,
		params.sftpConfigId,
	]);
}

/**
 * Mark a batch export as successfully uploaded (no zip path - CSV-only).
 */
export async function markBatchSftpExportSuccess(params: {
	exportId: string;
	remoteCsvPath: string;
	fileSize: number;
}): Promise<void> {
	const sql = `UPDATE sftp_exports
		 SET status = 'SUCCESS',
		     remote_csv_path = @0,
		     file_size_bytes = @1,
		     exported_at = GETUTCDATE(),
		     updated_at = GETUTCDATE()
		 WHERE id = @2`;
	await runQuery<void>(sql, [params.remoteCsvPath, params.fileSize, params.exportId]);
}

/**
 * Mark a batch export as failed. Increments attempt_count and sets status
 * directly to FAILED. Batch exports cannot be auto-retried by SftpRetryWorker
 * (which only handles per-application exports); re-runs must be triggered via
 * the schedule "Run Now" action.
 */
export async function markBatchSftpExportFailed(params: {
	exportId: string;
	errorMessage: string;
}): Promise<void> {
	const sql = `UPDATE sftp_exports
		 SET status = 'FAILED',
		     attempt_count = attempt_count + 1,
		     error_message = @0,
		     last_attempt_at = GETUTCDATE(),
		     updated_at = GETUTCDATE()
		 WHERE id = @1`;
	await runQuery<void>(sql, [params.errorMessage.slice(0, 4000), params.exportId]);
}

/**
 * Recover orphaned per-application UPLOADING exports stuck due to server restart
 */
export async function recoverOrphanedUploadingExports(): Promise<void> {
	await runQuery<void>(
		`UPDATE sftp_exports
		 SET status = 'RETRYING',
		     next_retry_at = GETUTCDATE(),
		     updated_at    = GETUTCDATE()
		 WHERE status = 'UPLOADING'
		   AND application_id IS NOT NULL
		   AND last_attempt_at < DATEADD(MINUTE, -10, GETUTCDATE())`
	);
}

/**
 * Mark orphaned batch UPLOADING exports as FAILED
 */
export async function markOrphanedBatchUploadingFailed(): Promise<void> {
	await runQuery<void>(
		`UPDATE sftp_exports
		 SET status        = 'FAILED',
		     error_message = 'Orphaned: server restarted mid-upload (batch export cannot be retried by retry worker)',
		     updated_at    = GETUTCDATE()
		 WHERE status = 'UPLOADING'
		   AND is_batch = 1`
	);
}

/**
 * Mark batch RETRYING exports as FAILED (batch exports cannot be auto-retried)
 */
export async function markOrphanedBatchRetryingFailed(): Promise<void> {
	await runQuery<void>(
		`UPDATE sftp_exports
		 SET status        = 'FAILED',
		     error_message = COALESCE(error_message, 'Upload failed (batch export cannot be auto-retried; use Run Now on the schedule)'),
		     updated_at    = GETUTCDATE()
		 WHERE status = 'RETRYING'
		   AND is_batch = 1`
	);
}

/**
 * Get per-application exports ready for retry
 */
export async function getPendingRetryExports(): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT id, application_id, attempt_count, max_attempts 
		 FROM sftp_exports 
		 WHERE status = 'RETRYING'
		   AND application_id IS NOT NULL
		   AND next_retry_at <= GETUTCDATE()`
	);
}

/**
 * Update SFTP export to UPLOADING status for retry
 */
export async function markSftpExportAsUploading(exportId: number | string): Promise<void> {
	await runQuery<void>(
		`UPDATE sftp_exports 
		 SET status = 'UPLOADING', last_attempt_at = GETUTCDATE(), updated_at = GETUTCDATE()
		 WHERE id = @0`,
		[exportId]
	);
}

/**
 * Reset a stuck UPLOADING export back to RETRYING after a failed retry attempt
 */
export async function resetStuckUploadingToRetrying(exportId: number | string, errorMessage: string): Promise<void> {
	await runQuery<void>(
		`UPDATE sftp_exports
		 SET status        = 'RETRYING',
		     next_retry_at = DATEADD(MINUTE, 10, GETUTCDATE()),
		     error_message = @0,
		     updated_at    = GETUTCDATE()
		 WHERE id = @1 AND status = 'UPLOADING'`,
		[errorMessage.slice(0, 4000), exportId]
	);
}

/**
 * Get failed exports that need failure notification emails
 */
export async function getFailedExportsForNotification(): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT e.id, e.application_id, e.product_key, e.error_message, 
		        e.attempt_count, e.last_attempt_at, c.failure_notification_email
		 FROM sftp_exports e
		 LEFT JOIN sftp_configurations c ON e.sftp_config_id = c.id
		 WHERE e.status = 'FAILED' AND e.notification_sent = 0`
	);
}

/**
 * Mark SFTP export notification as sent
 */
export async function markSftpExportNotificationSentById(exportId: number | string): Promise<void> {
	await runQuery<void>(`UPDATE sftp_exports SET notification_sent = 1 WHERE id = @0`, [exportId]);
}
