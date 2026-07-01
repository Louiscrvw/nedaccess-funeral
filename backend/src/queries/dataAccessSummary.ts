import { runQuery } from './base';

/**
 * Record a data access event using MERGE (upsert by user/resource/date)
 */
export async function mergeDataAccessSummary(
	userId: string | number,
	resourceType: string,
	accessDate: string,
	accessType: 'view' | 'download'
): Promise<void> {
	await runQuery<any>(
		`MERGE data_access_summary AS target
		 USING (SELECT @0 AS user_id, @1 AS resource_type, @2 AS access_date) AS source
		 ON target.user_id = source.user_id 
		    AND target.resource_type = source.resource_type 
		    AND target.access_date = source.access_date
		 WHEN MATCHED THEN
		   UPDATE SET
		     view_count = view_count + CASE WHEN @3 = 'view' THEN 1 ELSE 0 END,
		     download_count = download_count + CASE WHEN @3 = 'download' THEN 1 ELSE 0 END,
		     last_accessed_at = GETUTCDATE()
		 WHEN NOT MATCHED THEN
		   INSERT (user_id, resource_type, access_date, view_count, download_count, last_accessed_at)
		   VALUES (source.user_id, source.resource_type, source.access_date, 
		           CASE WHEN @3 = 'view' THEN 1 ELSE 0 END,
		           CASE WHEN @3 = 'download' THEN 1 ELSE 0 END,
		           GETUTCDATE());`,
		[userId, resourceType, accessDate, accessType]
	);
}

/**
 * Get data access report for a user within a date range
 */
export async function getDataAccessReport(
	userId: string | number,
	dateFrom: string,
	dateTo: string
): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT 
		   resource_type as resourceType,
		   SUM(view_count) as totalViews,
		   SUM(download_count) as totalDownloads,
		   MAX(last_accessed_at) as lastAccess
		 FROM data_access_summary
		 WHERE user_id = @0
		   AND access_date BETWEEN @1 AND @2
		 GROUP BY resource_type
		 ORDER BY MAX(last_accessed_at) DESC`,
		[userId, dateFrom, dateTo]
	);
}

/**
 * Get all users accessing a specific resource type on a given date
 */
export async function getUsersAccessingResource(
	resourceType: string,
	accessDate: string
): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT 
		   u.id,
		   u.email,
		   das.view_count,
		   das.download_count,
		   das.last_accessed_at
		 FROM data_access_summary das
		 INNER JOIN users u ON das.user_id = u.id
		 WHERE das.resource_type = @0
		   AND das.access_date = @1
		 ORDER BY das.last_accessed_at DESC`,
		[resourceType, accessDate]
	);
}

/**
 * Get summary statistics for all resource types within a date range
 */
export async function getAccessStatistics(dateFrom: string, dateTo: string): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT 
		   resource_type,
		   COUNT(DISTINCT user_id) as uniqueUsers,
		   SUM(view_count) as totalViews,
		   SUM(download_count) as totalDownloads
		 FROM data_access_summary
		 WHERE access_date BETWEEN @0 AND @1
		 GROUP BY resource_type
		 ORDER BY SUM(view_count) + SUM(download_count) DESC`,
		[dateFrom, dateTo]
	);
}

/**
 * Delete data access summary records older than a given date
 */
export async function deleteOldAccessSummary(cutoffDate: string): Promise<any> {
	return runQuery<any>(
		`DELETE FROM data_access_summary WHERE access_date < @0`,
		[cutoffDate]
	);
}
