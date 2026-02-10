import { AppDataSource } from '../config/typeorm.ops';

async function checkHistory() {
  try {
    await AppDataSource.initialize();
    
    const history = await AppDataSource.query(`
      SELECT * FROM user_deletion_history 
      ORDER BY created_at DESC
    `);
    
    console.log(`\nTotal deletion history records: ${history.length}\n`);
    history.forEach((record: any, index: number) => {
      console.log(`Record ${index + 1}:`);
      console.log(`  ID: ${record.id}`);
      console.log(`  Deleted User ID: ${record.deleted_user_id}`);
      console.log(`  Original Email: ${record.original_email}`);
      console.log(`  Deleted At: ${record.deleted_at}`);
      console.log(`  Restored At: ${record.restored_at}`);
      console.log(`  New User ID: ${record.new_user_id}`);
      console.log(`  Created At: ${record.created_at}`);
      console.log('');
    });
    
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

checkHistory();
