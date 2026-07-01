import { AppDataSource } from '../config/typeorm.ops';
import { LogsDataSource } from '../config/typeorm.logs';
import { AuditLog } from '../entities/logs/AuditLog';
import { userCleanup as QUserCleanup, dataDeletion as QDataDeletion } from '../queries';

/**
 * Cleanup Service for Unverified Users
 * 
 * Automatically deletes user accounts that have not verified their email
 * within 24 hours of registration.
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

    const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const unverifiedUsers = await QUserCleanup.getUnverifiedUsersOlderThan(twentyFourHoursAgo);

    console.log(`[CLEANUP] Found ${unverifiedUsers.length} unverified users older than 24 hours`);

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

async function deleteUserAndRelatedData(userId: string, email: string, createdAt: Date): Promise<void> {
  const connection = AppDataSource;

  const queryRunner = connection.createQueryRunner();
  await queryRunner.connect();
  await queryRunner.startTransaction();

  try {
    // 1. Delete user profile
    await QUserCleanup.deleteUserProfileByUserId(userId, queryRunner);
    
    // 2. Delete KYC sessions and related data
    const kycSessions = await QUserCleanup.getKycSessionIdsByUserId(userId, queryRunner);
    for (const session of kycSessions) {
      await QUserCleanup.nullifyKycSessionDocRefs(session.id, queryRunner);
      await QUserCleanup.deleteKycDocumentsBySessionId(session.id, queryRunner);
      await QUserCleanup.deleteIdentitiesBySessionId(session.id, queryRunner);
      await QUserCleanup.deleteSelfieComparisonsBySessionId(session.id, queryRunner);
      await QUserCleanup.deleteKycReviewsBySessionId(session.id, queryRunner);
    }
    
    await QUserCleanup.deleteKycSessionsByUserId(userId, queryRunner);
    
    // 3. Delete applications and related data
    const applications = await QDataDeletion.getApplicationIdsByUserId(userId, queryRunner);
    for (const app of applications) {
      await QUserCleanup.deleteApplicationAnswersByAppId(app.id, queryRunner);
      await QUserCleanup.deleteApplicationAnswerEditsByAppId(app.id, queryRunner);
      await QUserCleanup.deleteApplicationSectionAnswersByAppId(app.id, queryRunner);
      await QUserCleanup.deleteApplicationSectionEditsByAppId(app.id, queryRunner);
      await QUserCleanup.deleteApplicationDocumentsByAppId(app.id, queryRunner);
    }
    
    await QUserCleanup.deleteApplicationsByUserId(userId, queryRunner);
    
    // 4. Delete notifications
    await QUserCleanup.deleteNotificationDeliveriesByUserId(userId, queryRunner);
    await QUserCleanup.deleteNotificationsByUserId(userId, queryRunner);
    
    // 5. Delete risk events (via kyc_sessions)
    await QUserCleanup.deleteRiskEventsByUserId(userId, queryRunner);
    
    // 6. Finally, delete the user
    await QUserCleanup.deleteUserById(userId, queryRunner);
    
    await queryRunner.commitTransaction();
    
    await logUserDeletion(userId, email, createdAt, 'Unverified user cleanup (24h)');
    
  } catch (error) {
    await queryRunner.rollbackTransaction();
    throw error;
  } finally {
    await queryRunner.release();
  }
}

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
    console.error('[CLEANUP] Failed to log user deletion to audit log:', error);
  }
}

export function scheduleCleanup(intervalMinutes: number = 60): NodeJS.Timeout {
  console.log(`[CLEANUP] Scheduling unverified user cleanup every ${intervalMinutes} minutes`);
  
  setTimeout(() => {
    cleanupUnverifiedUsers().catch(error => {
      console.error('[CLEANUP] Initial cleanup failed:', error);
    });
  }, 5000);
  
  const interval = setInterval(() => {
    cleanupUnverifiedUsers().catch(error => {
      console.error('[CLEANUP] Scheduled cleanup failed:', error);
    });
  }, intervalMinutes * 60 * 1000);
  
  return interval;
}

export function stopCleanup(interval: NodeJS.Timeout): void {
  clearInterval(interval);
  console.log('[CLEANUP] Stopped unverified user cleanup scheduler');
}

export async function getUnverifiedUserStats(): Promise<{
  total: number;
  eligibleForDeletion: number;
  byAge: Array<{ ageHours: number; count: number }>;
}> {
  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    const [totalResult] = await QUserCleanup.countTotalUnverifiedUsers();
    const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [eligibleResult] = await QUserCleanup.countEligibleUnverifiedUsers(twentyFourHoursAgo);
    const byAge = await QUserCleanup.getUnverifiedUsersByAge();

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
