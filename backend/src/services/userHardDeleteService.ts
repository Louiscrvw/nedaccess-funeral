import { AppDataSource } from '../config/typeorm.ops';
import { users as QUsers } from '../queries';
import { logger } from '../utils/logger';

/**
 * Permanently delete user data after 180 days
 * Removes anonymized user records and marks deletion history as hard deleted
 */
export async function hardDeleteExpiredUsers(): Promise<{
  deletedCount: number;
  errors: number;
}> {
  const connection = AppDataSource;
  let deletedCount = 0;
  let errors = 0;
  
  try {
    if (!connection.isInitialized) {
      await connection.initialize();
    }
    
    const expiredUsers = await QUsers.getExpiredUsersForHardDeletion();
    
    logger.info(`[HARD_DELETE] Found ${expiredUsers.length} users eligible for hard deletion (180+ days old)`);
    
    for (const user of expiredUsers) {
      const queryRunner = connection.createQueryRunner();
      await queryRunner.connect();
      await queryRunner.startTransaction();
      
      try {
        logger.info(`[HARD_DELETE] Processing user ${user.id} (${user.original_email})`);
        
        await QUsers.hardDeleteUserById(user.id, queryRunner);
        await QUsers.markUserHardDeleted(user.deletion_history_id, queryRunner);
        
        await queryRunner.commitTransaction();
        deletedCount++;
        
        logger.info(`[HARD_DELETE] Successfully hard deleted user ${user.id}`);
      } catch (err) {
        await queryRunner.rollbackTransaction();
        logger.error(`[HARD_DELETE] Failed to hard delete user ${user.id}`, { error: err });
        errors++;
      } finally {
        await queryRunner.release();
      }
    }
    
    logger.info(`[HARD_DELETE] Completed: ${deletedCount} deleted, ${errors} errors`);
    
    return { deletedCount, errors };
  } catch (error) {
    logger.error('[HARD_DELETE] Process failed', { error });
    throw error;
  }
}
