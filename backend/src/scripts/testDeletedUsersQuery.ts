import { AppDataSource } from '../config/typeorm.ops';

async function testQuery() {
  try {
    await AppDataSource.initialize();
    
    const result = await AppDataSource.query(`
      SELECT 
        u.id,
        u.email as anonymized_email,
        dh.original_email,
        dh.deleted_at,
        dh.deletion_reason,
        dh.restored_at,
        dh.new_user_id,
        dh.hard_deleted_at,
        DATEDIFF(day, dh.deleted_at, GETUTCDATE()) as days_since_deletion
      FROM users u
      INNER JOIN user_deletion_history dh ON u.id = dh.deleted_user_id
      WHERE u.deleted_at IS NOT NULL
      ORDER BY dh.deleted_at DESC
    `);
    
    console.log('\nDeleted users in admin UI:');
    console.log('Total:', result.length);
    console.log('\n', JSON.stringify(result, null, 2));
    
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

testQuery();
