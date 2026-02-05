/**
 * Data Access Summary Service
 * 
 * Tracks data access patterns for compliance reporting (GDPR Article 15)
 * Aggregates daily access statistics per user and resource type
 */

import { AppDataSource } from '../config/typeorm.ops';
import { logger } from '../utils/logger';

export interface DataAccessReport {
  resourceType: string;
  totalViews: number;
  totalDownloads: number;
  lastAccess: Date;
}

/**
 * Record a data access event
 * Uses MERGE to update existing record or insert new one
 */
export async function recordDataAccess(
  userId: string | number,
  resourceType: string,
  accessType: 'view' | 'download'
): Promise<void> {
  try {
    const accessDate = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
    
    await AppDataSource.query(`
      MERGE data_access_summary AS target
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
                GETUTCDATE());
    `, [userId, resourceType, accessDate, accessType]);
  } catch (err) {
    // Don't fail request if summary recording fails
    logger.warn('Failed to record data access summary', {
      error: err,
      userId: String(userId),
      resourceType,
      accessType,
    });
  }
}

/**
 * Get data access report for a user within a date range
 * Used for GDPR/POPIA compliance reports
 */
export async function getDataAccessReport(
  userId: string | number,
  dateFrom: Date,
  dateTo: Date
): Promise<DataAccessReport[]> {
  const results = await AppDataSource.query(`
    SELECT 
      resource_type as resourceType,
      SUM(view_count) as totalViews,
      SUM(download_count) as totalDownloads,
      MAX(last_accessed_at) as lastAccess
    FROM data_access_summary
    WHERE user_id = @0
      AND access_date BETWEEN @1 AND @2
    GROUP BY resource_type
    ORDER BY MAX(last_accessed_at) DESC
  `, [
    userId, 
    dateFrom.toISOString().split('T')[0], 
    dateTo.toISOString().split('T')[0]
  ]);
  
  return results;
}

/**
 * Get all users who accessed a specific resource type on a given date
 * Used for audit and compliance investigations
 */
export async function getUsersAccessingResource(
  resourceType: string,
  accessDate: Date
): Promise<any[]> {
  return await AppDataSource.query(`
    SELECT 
      u.id,
      u.email,
      das.view_count,
      das.download_count,
      das.last_accessed_at
    FROM data_access_summary das
    INNER JOIN users u ON das.user_id = u.id
    WHERE das.resource_type = @0
      AND das.access_date = @1
    ORDER BY das.last_accessed_at DESC
  `, [resourceType, accessDate.toISOString().split('T')[0]]);
}

/**
 * Get summary statistics for all resource types
 * Used for compliance dashboards
 */
export async function getAccessStatistics(
  dateFrom: Date,
  dateTo: Date
): Promise<any[]> {
  return await AppDataSource.query(`
    SELECT 
      resource_type,
      COUNT(DISTINCT user_id) as uniqueUsers,
      SUM(view_count) as totalViews,
      SUM(download_count) as totalDownloads
    FROM data_access_summary
    WHERE access_date BETWEEN @0 AND @1
    GROUP BY resource_type
    ORDER BY SUM(view_count) + SUM(download_count) DESC
  `, [
    dateFrom.toISOString().split('T')[0], 
    dateTo.toISOString().split('T')[0]
  ]);
}

/**
 * Clean up old access summary records (GDPR retention policy)
 * Run this periodically to remove records older than retention period
 */
export async function cleanupOldAccessSummary(retentionDays: number = 365): Promise<number> {
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - retentionDays);
  
  const result = await AppDataSource.query(`
    DELETE FROM data_access_summary
    WHERE access_date < @0
  `, [cutoffDate.toISOString().split('T')[0]]);
  
  const deletedCount = result.rowsAffected || 0;
  
  logger.info('Cleaned up old data access summary records', {
    cutoffDate: cutoffDate.toISOString(),
    deletedCount,
  });
  
  return deletedCount;
}
