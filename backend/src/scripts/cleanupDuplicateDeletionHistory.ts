import { AppDataSource } from '../config/typeorm.ops';

async function cleanupDuplicates() {
  try {
    await AppDataSource.initialize();
    
    console.log('[CLEANUP] Starting cleanup of duplicate deletion history records...');
    
    // Check current state
    const before = await AppDataSource.query('SELECT COUNT(*) as count FROM user_deletion_history');
    console.log(`[CLEANUP] Current records: ${before[0].count}`);
    
    // Show duplicates
    const duplicates = await AppDataSource.query(`
      SELECT deleted_user_id, COUNT(*) as count
      FROM user_deletion_history
      GROUP BY deleted_user_id
      HAVING COUNT(*) > 1
    `);
    
    console.log(`[CLEANUP] Users with duplicate records: ${duplicates.length}`);
    duplicates.forEach((dup: any) => {
      console.log(`  - User ID ${dup.deleted_user_id}: ${dup.count} records`);
    });
    
    // For each user with duplicates, keep only the OLDEST record (lowest ID)
    for (const dup of duplicates) {
      const userId = dup.deleted_user_id;
      
      // Get all records for this user
      const records = await AppDataSource.query(
        'SELECT id, created_at FROM user_deletion_history WHERE deleted_user_id = @0 ORDER BY id ASC',
        [userId]
      );
      
      if (records.length > 1) {
        const keepId = records[0].id;
        const deleteIds = records.slice(1).map((r: any) => r.id);
        
        console.log(`[CLEANUP] User ${userId}: Keeping record ${keepId}, deleting ${deleteIds.join(', ')}`);
        
        // Delete duplicates
        for (const deleteId of deleteIds) {
          await AppDataSource.query('DELETE FROM user_deletion_history WHERE id = @0', [deleteId]);
        }
      }
    }
    
    // Check final state
    const after = await AppDataSource.query('SELECT COUNT(*) as count FROM user_deletion_history');
    console.log(`\n[CLEANUP] ✅ Cleanup complete`);
    console.log(`[CLEANUP] Records before: ${before[0].count}`);
    console.log(`[CLEANUP] Records after: ${after[0].count}`);
    console.log(`[CLEANUP] Deleted: ${before[0].count - after[0].count}`);
    
    process.exit(0);
  } catch (error) {
    console.error('[CLEANUP] ERROR:', error);
    process.exit(1);
  }
}

cleanupDuplicates();
