/**
 * Data Access Summary Service
 * 
 * Tracks data access patterns for compliance reporting (GDPR Article 15)
 * Aggregates daily access statistics per user and resource type
 */

import { dataAccessSummary as QDataAccessSummary } from '../queries';
import { logger } from '../utils/logger';

export interface DataAccessReport {
  resourceType: string;
  totalViews: number;
  totalDownloads: number;
  lastAccess: Date;
}

function toDateStr(d: Date): string {
  return d.toISOString().split('T')[0] ?? d.toISOString().slice(0, 10);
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
    const accessDate = toDateStr(new Date());
    await QDataAccessSummary.mergeDataAccessSummary(userId, resourceType, accessDate, accessType);
  } catch (err) {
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
  return QDataAccessSummary.getDataAccessReport(userId, toDateStr(dateFrom), toDateStr(dateTo));
}

/**
 * Get all users who accessed a specific resource type on a given date
 * Used for audit and compliance investigations
 */
export async function getUsersAccessingResource(
  resourceType: string,
  accessDate: Date
): Promise<any[]> {
  return QDataAccessSummary.getUsersAccessingResource(resourceType, toDateStr(accessDate));
}

/**
 * Get summary statistics for all resource types
 * Used for compliance dashboards
 */
export async function getAccessStatistics(
  dateFrom: Date,
  dateTo: Date
): Promise<any[]> {
  return QDataAccessSummary.getAccessStatistics(toDateStr(dateFrom), toDateStr(dateTo));
}

/**
 * Clean up old access summary records (GDPR retention policy)
 * Run this periodically to remove records older than retention period
 */
export async function cleanupOldAccessSummary(retentionDays: number = 365): Promise<number> {
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - retentionDays);
  
  const result = await QDataAccessSummary.deleteOldAccessSummary(toDateStr(cutoffDate));
  
  const deletedCount = result?.rowsAffected || 0;
  
  logger.info('Cleaned up old data access summary records', {
    cutoffDate: cutoffDate.toISOString(),
    deletedCount,
  });
  
  return deletedCount;
}
