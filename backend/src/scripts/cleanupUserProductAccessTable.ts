/**
 * Cleanup script to drop the partially created user_product_access table
 * Run this before re-running the migration if the migration failed partway through
 * 
 * Usage: yarn ts-node src/scripts/cleanupUserProductAccessTable.ts
 */

import { AppDataSource } from '../config/typeorm.ops';

async function main() {
  console.log('🧹 Cleaning up user_product_access table...\n');

  // Initialize database connection
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
    console.log('✓ Database connection established\n');
  }

  try {
    // Drop the table if it exists
    console.log('Dropping user_product_access table...');
    await AppDataSource.query(`
      IF OBJECT_ID('user_product_access', 'U') IS NOT NULL
        DROP TABLE user_product_access;
    `);
    console.log('✅ Table dropped successfully\n');

    // Also remove the migration record if it exists
    console.log('Removing migration record...');
    await AppDataSource.query(`
      DELETE FROM migrations 
      WHERE name IN ('AddUserProductAccess20250128000001', 'AddUserProductAccess20251220000001');
    `);
    console.log('✅ Migration record removed\n');

    console.log('✅ Cleanup complete! You can now run the migration again.');
  } catch (error) {
    console.error('❌ Cleanup failed:', error);
    throw error;
  } finally {
    await AppDataSource.destroy();
  }
}

// Run the script
main()
  .then(() => {
    process.exit(0);
  })
  .catch((error) => {
    console.error('\n❌ Script failed:', error);
    process.exit(1);
  });
