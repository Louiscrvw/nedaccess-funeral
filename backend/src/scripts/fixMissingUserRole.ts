/**
 * Fix missing user role for user ID 239
 */

import { AppDataSource } from '../config/typeorm.ops';

async function fixMissingUserRole() {
  console.log('🔧 Fixing missing user role for user 239\n');
  
  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }
    
    // Check user exists
    const userResult = await AppDataSource.query(
      'SELECT id, email, roles FROM users WHERE id = 239'
    );
    
    if (!userResult.length) {
      console.log('❌ User 239 not found');
      return;
    }
    
    console.log(`User: ${userResult[0].email}`);
    console.log(`Old roles: ${userResult[0].roles}\n`);
    
    // Get 'user' role ID
    const roleResult = await AppDataSource.query(
      `SELECT id, [key] FROM roles WHERE [key] = 'user'`
    );
    
    if (!roleResult.length) {
      console.log('❌ User role not found in roles table');
      return;
    }
    
    console.log(`User role ID: ${roleResult[0].id}\n`);
    
    // Check if already exists
    const existing = await AppDataSource.query(
      'SELECT * FROM user_roles WHERE user_id = 239 AND role_id = @0',
      [roleResult[0].id]
    );
    
    if (existing.length > 0) {
      console.log('✅ Role already exists in user_roles table');
      return;
    }
    
    // Insert into user_roles table
    await AppDataSource.query(
      'INSERT INTO user_roles (user_id, role_id, granted_by, granted_at) VALUES (@0, @1, NULL, GETUTCDATE())',
      [239, roleResult[0].id]
    );
    
    console.log('✅ Successfully inserted user role into user_roles table');
    
  } catch (error) {
    console.error('❌ Failed to fix user role:', error);
    throw error;
  } finally {
    if (AppDataSource.isInitialized) {
      await AppDataSource.destroy();
    }
  }
}

if (require.main === module) {
  fixMissingUserRole()
    .then(() => {
      console.log('\n✅ Script completed');
      process.exit(0);
    })
    .catch((error) => {
      console.error('\n❌ Script failed:', error);
      process.exit(1);
    });
}

export { fixMissingUserRole };
