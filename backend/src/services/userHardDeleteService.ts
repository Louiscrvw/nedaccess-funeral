import { AppDataSource } from '../config/typeorm.ops';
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
    
    // Find users deleted more than 180 days ago
    const expiredUsers = await connection.query(
      `SELECT u.id, dh.id as deletion_history_id, dh.original_email
       FROM users u
       INNER JOIN user_deletion_history dh ON u.id = dh.deleted_user_id
       WHERE u.deleted_at IS NOT NULL
         AND dh.hard_deleted_at IS NULL
         AND DATEDIFF(day, dh.deleted_at, GETUTCDATE()) >= 180`
    );
    
    logger.info(`[HARD_DELETE] Found ${expiredUsers.length} users eligible for hard deletion (180+ days old)`);
    
    for (const user of expiredUsers) {
      const queryRunner = connection.createQueryRunner();
      await queryRunner.connect();
      await queryRunner.startTransaction();
      
      try {
        logger.info(`[HARD_DELETE] Processing user ${user.id} (${user.original_email})`);
        
        // 1. Delete user record completely
        await queryRunner.query('DELETE FROM users WHERE id = @0', [user.id]);
        
        // 2. Mark deletion history as hard deleted (keep history for audit)
        await queryRunner.query(
          `UPDATE user_deletion_history 
           SET hard_deleted_at = GETUTCDATE() 
           WHERE id = @0`,
          [user.deletion_history_id]
        );
        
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
