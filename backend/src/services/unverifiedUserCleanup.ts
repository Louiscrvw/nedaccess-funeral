import { AppDataSource } from '../config/typeorm.ops';
import { LogsDataSource } from '../config/typeorm.logs';
import { AuditLog } from '../entities/logs/AuditLog';

/**
 * Cleanup Service for Unverified Users
 * 
 * Automatically deletes user accounts that have not verified their email
 * within 24 hours of registration.
 * 
 * Safety Measures:
 * - Only deletes users where email_verified_at IS NULL
 * - Only deletes users created more than 24 hours ago
 * - Excludes agent accounts (agents are auto-verified)
 * - Logs all deletions to audit log
 * - CASCADE deletes related records (profiles, sessions, etc.)
 */

export interface CleanupResult {
  deletedCount: number;
  deletedUsers: Array<{
    id: string;
    email: string;
    createdAt: Date;
  }>;
  errors: Array<{
    userId: string;
    email: string;
    error: string;
  }>;
}

/**
 * Delete unverified users older than 24 hours
 */
export async function cleanupUnverifiedUsers(): Promise<CleanupResult> {
  const result: CleanupResult = {
    deletedCount: 0,
    deletedUsers: [],
    errors: []
  };

  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    // Find unverified users older than 24 hours
    // Exclude agents (they are auto-verified on creation)
    const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    
    const unverifiedUsers = await AppDataSource.query(`
      SELECT 
        id, 
        email, 
        created_at,
        roles
      FROM users
      WHERE email_verified_at IS NULL
        AND created_at < @0
        AND roles NOT LIKE '%agent%'
      ORDER BY created_at ASC
    `, [twentyFourHoursAgo]);

    console.log(`[CLEANUP] Found ${unverifiedUsers.length} unverified users older than 24 hours`);

    // Delete each user and their related data
    for (const user of unverifiedUsers) {
      try {
        await deleteUserAndRelatedData(user.id, user.email, user.created_at);
        
        result.deletedUsers.push({
          id: user.id,
          email: user.email,
          createdAt: user.created_at
        });
        
        result.deletedCount++;
        
        console.log(`[CLEANUP] Deleted unverified user: ${user.email} (ID: ${user.id})`);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        
        result.errors.push({
          userId: user.id,
          email: user.email,
          error: errorMessage
        });
        
        console.error(`[CLEANUP] Failed to delete user ${user.email}:`, error);
      }
    }

    console.log(`[CLEANUP] Cleanup complete. Deleted ${result.deletedCount} users, ${result.errors.length} errors`);
    
    return result;
  } catch (error) {
    console.error('[CLEANUP] Fatal error during cleanup:', error);
    throw error;
  }
}

/**
 * Delete a user and all related data
 * CASCADE deletes are handled by database foreign keys where configured
 */
async function deleteUserAndRelatedData(userId: string, email: string, createdAt: Date): Promise<void> {
  const connection = AppDataSource;

  // Start a transaction for data consistency
  const queryRunner = connection.createQueryRunner();
  await queryRunner.connect();
  await queryRunner.startTransaction();

  try {
    // 1. Delete user profile
    await queryRunner.query('DELETE FROM user_profiles WHERE user_id = @0', [userId]);
    
    // 2. Delete KYC sessions and related data
    const kycSessions = await queryRunner.query('SELECT id FROM kyc_sessions WHERE user_id = @0', [userId]);
    for (const session of kycSessions) {
      // NULL out document references in kyc_sessions to avoid foreign key constraint violations
      await queryRunner.query(`
        UPDATE kyc_sessions 
        SET id_front_doc_id = NULL, 
            id_back_doc_id = NULL, 
            selfie_doc_id = NULL,
            id_hold_doc_id = NULL
        WHERE id = @0
      `, [session.id]);
      
      // Delete KYC documents
      await queryRunner.query('DELETE FROM kyc_documents WHERE kyc_session_id = @0', [session.id]);
      
      // Delete identities
      await queryRunner.query('DELETE FROM identities WHERE kyc_session_id = @0', [session.id]);
      
      // Delete selfie comparisons
      await queryRunner.query('DELETE FROM selfie_comparisons WHERE kyc_session_id = @0', [session.id]);
      
      // Delete KYC reviews
      await queryRunner.query('DELETE FROM kyc_reviews WHERE kyc_session_id = @0', [session.id]);
    }
    
    // Delete KYC sessions
    await queryRunner.query('DELETE FROM kyc_sessions WHERE user_id = @0', [userId]);
    
    // 3. Delete applications and related data
    const applications = await queryRunner.query('SELECT id FROM applications WHERE user_id = @0', [userId]);
    for (const app of applications) {
      // Delete application answers
      await queryRunner.query('DELETE FROM application_answers WHERE application_id = @0', [app.id]);
      
      // Delete application answer edits
      await queryRunner.query('DELETE FROM application_answer_edits WHERE application_id = @0', [app.id]);
      
      // Delete application section answers
      await queryRunner.query('DELETE FROM application_section_answers WHERE application_id = @0', [app.id]);
      
      // Delete application section edits
      await queryRunner.query('DELETE FROM application_section_edits WHERE application_id = @0', [app.id]);
      
      // Delete application documents
      await queryRunner.query('DELETE FROM application_documents WHERE application_id = @0', [app.id]);
    }
    
    // Delete applications
    await queryRunner.query('DELETE FROM applications WHERE user_id = @0', [userId]);
    
    // 4. Delete FATCA records (tables dropped in migration 20251012000001)
    // FATCA tables no longer exist - skip cleanup
    
    // 5. Delete notifications
    await queryRunner.query('DELETE FROM notification_deliveries WHERE notification_id IN (SELECT id FROM notifications WHERE user_id = @0)', [userId]);
    await queryRunner.query('DELETE FROM notifications WHERE user_id = @0', [userId]);
    
    // 6. Delete risk events (via kyc_sessions - risk_events has no user_id column)
    await queryRunner.query('DELETE FROM risk_events WHERE kyc_session_id IN (SELECT id FROM kyc_sessions WHERE user_id = @0)', [userId]);
    
    // 7. Finally, delete the user
    await queryRunner.query('DELETE FROM users WHERE id = @0', [userId]);
    
    // Commit transaction
    await queryRunner.commitTransaction();
    
    // Log to audit log (separate from transaction)
    await logUserDeletion(userId, email, createdAt, 'Unverified user cleanup (24h)');
    
  } catch (error) {
    // Rollback on error
    await queryRunner.rollbackTransaction();
    throw error;
  } finally {
    // Release query runner
    await queryRunner.release();
  }
}

/**
 * Log user deletion to audit log
 */
async function logUserDeletion(userId: string, email: string, createdAt: Date, reason: string): Promise<void> {
  try {
    if (!LogsDataSource.isInitialized) {
      await LogsDataSource.initialize();
    }

    const auditLog = new AuditLog();
    auditLog.actorId = 'system';
    auditLog.action = 'user_deleted';
    auditLog.resourceType = 'user';
    auditLog.resourceId = userId;
    auditLog.applicationId = null;
    auditLog.ip = null;
    auditLog.meta = {
      email,
      createdAt: createdAt.toISOString(),
      deletedAt: new Date().toISOString(),
      reason,
      automated: true
    };

    const auditRepo = LogsDataSource.getRepository(AuditLog);
    await auditRepo.save(auditLog);
  } catch (error) {
    // Don't fail the cleanup if audit logging fails
    console.error('[CLEANUP] Failed to log user deletion to audit log:', error);
  }
}

/**
 * Schedule cleanup to run periodically
 * Returns an interval ID that can be used to stop the cleanup
 */
export function scheduleCleanup(intervalMinutes: number = 60): NodeJS.Timeout {
  console.log(`[CLEANUP] Scheduling unverified user cleanup every ${intervalMinutes} minutes`);
  
  // Run immediately on startup
  setTimeout(() => {
    cleanupUnverifiedUsers().catch(error => {
      console.error('[CLEANUP] Initial cleanup failed:', error);
    });
  }, 5000); // Wait 5 seconds after server start
  
  // Then run periodically
  const interval = setInterval(() => {
    cleanupUnverifiedUsers().catch(error => {
      console.error('[CLEANUP] Scheduled cleanup failed:', error);
    });
  }, intervalMinutes * 60 * 1000);
  
  return interval;
}

/**
 * Stop scheduled cleanup
 */
export function stopCleanup(interval: NodeJS.Timeout): void {
  clearInterval(interval);
  console.log('[CLEANUP] Stopped unverified user cleanup scheduler');
}

/**
 * Get statistics about unverified users
 */
export async function getUnverifiedUserStats(): Promise<{
  total: number;
  eligibleForDeletion: number;
  byAge: Array<{ ageHours: number; count: number }>;
}> {
  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    // Total unverified users
    const [totalResult] = await AppDataSource.query(`
      SELECT COUNT(*) as count
      FROM users
      WHERE email_verified_at IS NULL
        AND roles NOT LIKE '%agent%'
    `);

    // Eligible for deletion (> 24 hours old)
    const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [eligibleResult] = await AppDataSource.query(`
      SELECT COUNT(*) as count
      FROM users
      WHERE email_verified_at IS NULL
        AND created_at < @0
        AND roles NOT LIKE '%agent%'
    `, [twentyFourHoursAgo]);

    // By age brackets
    const byAge = await AppDataSource.query(`
      SELECT 
        CASE 
          WHEN DATEDIFF(HOUR, created_at, GETUTCDATE()) < 1 THEN 1
          WHEN DATEDIFF(HOUR, created_at, GETUTCDATE()) < 6 THEN 6
          WHEN DATEDIFF(HOUR, created_at, GETUTCDATE()) < 12 THEN 12
          WHEN DATEDIFF(HOUR, created_at, GETUTCDATE()) < 24 THEN 24
          WHEN DATEDIFF(HOUR, created_at, GETUTCDATE()) < 48 THEN 48
          ELSE 72
        END as age_hours,
        COUNT(*) as count
      FROM users
      WHERE email_verified_at IS NULL
        AND roles NOT LIKE '%agent%'
      GROUP BY 
        CASE 
          WHEN DATEDIFF(HOUR, created_at, GETUTCDATE()) < 1 THEN 1
          WHEN DATEDIFF(HOUR, created_at, GETUTCDATE()) < 6 THEN 6
          WHEN DATEDIFF(HOUR, created_at, GETUTCDATE()) < 12 THEN 12
          WHEN DATEDIFF(HOUR, created_at, GETUTCDATE()) < 24 THEN 24
          WHEN DATEDIFF(HOUR, created_at, GETUTCDATE()) < 48 THEN 48
          ELSE 72
        END
      ORDER BY age_hours
    `);

    return {
      total: parseInt(totalResult.count),
      eligibleForDeletion: parseInt(eligibleResult.count),
      byAge: byAge.map((row: any) => ({
        ageHours: row.age_hours,
        count: parseInt(row.count)
      }))
    };
  } catch (error) {
    console.error('[CLEANUP] Failed to get stats:', error);
    throw error;
  }
}

