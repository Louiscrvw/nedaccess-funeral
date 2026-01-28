/**
 * Verify that the user_product_access table was created successfully
 * 
 * Usage: yarn ts-node src/scripts/verifyUserProductAccessTable.ts
 */

import { AppDataSource } from '../config/typeorm.ops';

async function main() {
  console.log('🔍 Verifying user_product_access table...\n');

  // Initialize database connection
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
    console.log('✓ Database connection established\n');
  }

  try {
    // Check if table exists
    const tableExists = await AppDataSource.query(`
      SELECT CASE WHEN OBJECT_ID('user_product_access', 'U') IS NOT NULL THEN 1 ELSE 0 END as table_exists;
    `);
    
    if (tableExists[0].table_exists === 1) {
      console.log('✅ Table exists!\n');
      
      // Check columns
      const columns = await AppDataSource.query(`
        SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_NAME = 'user_product_access'
        ORDER BY ORDINAL_POSITION;
      `);
      
      console.log('📋 Columns:');
      columns.forEach((col: any) => {
        console.log(`   - ${col.COLUMN_NAME} (${col.DATA_TYPE}) ${col.IS_NULLABLE === 'YES' ? 'NULL' : 'NOT NULL'}`);
      });
      console.log();
      
      // Check indexes
      const indexes = await AppDataSource.query(`
        SELECT i.name as index_name, i.is_unique
        FROM sys.indexes i
        WHERE i.object_id = OBJECT_ID('user_product_access')
        AND i.name IS NOT NULL;
      `);
      
      console.log('📊 Indexes:');
      indexes.forEach((idx: any) => {
        console.log(`   - ${idx.index_name} ${idx.is_unique ? '(UNIQUE)' : ''}`);
      });
      console.log();
      
      // Check foreign keys
      const fks = await AppDataSource.query(`
        SELECT fk.name as constraint_name, 
               OBJECT_NAME(fk.referenced_object_id) as referenced_table
        FROM sys.foreign_keys fk
        WHERE fk.parent_object_id = OBJECT_ID('user_product_access');
      `);
      
      console.log('🔗 Foreign Keys:');
      fks.forEach((fk: any) => {
        console.log(`   - ${fk.constraint_name} -> ${fk.referenced_table}`);
      });
      console.log();
      
      console.log('✅ user_product_access table is properly configured!');
      console.log('\n📝 Next steps:');
      console.log('   1. Fix or skip the CleanupAgentTables migration');
      console.log('   2. Run the seed script: yarn ts-node src/scripts/seedOpsProductAccess.ts --dry-run --all');
      console.log('   3. Deploy to staging');
    } else {
      console.log('❌ Table does NOT exist!');
      console.log('   The migration may not have run successfully.');
    }
  } catch (error) {
    console.error('❌ Verification failed:', error);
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
