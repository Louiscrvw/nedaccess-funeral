const path = require('path');
const appRoot = '/var/www/backend-staging/current';
const { AppDataSource } = require(path.join(appRoot, 'dist/config/typeorm.ops'));

async function test() {
  try {
    await AppDataSource.initialize();
    console.log('✓ Database connected\n');
    
    // Test 1: Query WITH filter (what getUserByEmailForLogin uses)
    console.log('=== Test 1: Query WITH deleted_at IS NULL filter ===');
    const withFilter = await AppDataSource.query(
      'SELECT TOP 1 id, email, deleted_at FROM users WHERE email = @0 AND deleted_at IS NULL',
      ['deleted_user_92@deleted.local']
    );
    console.log('Result count:', withFilter.length);
    console.log('Result:', JSON.stringify(withFilter, null, 2));
    console.log('EXPECTED: 0 rows (user is deleted)\n');
    
    // Test 2: Query WITHOUT filter
    console.log('=== Test 2: Query WITHOUT filter ===');
    const withoutFilter = await AppDataSource.query(
      'SELECT TOP 1 id, email, deleted_at FROM users WHERE email = @0',
      ['deleted_user_92@deleted.local']
    );
    console.log('Result count:', withoutFilter.length);
    if (withoutFilter.length > 0) {
      console.log('User ID:', withoutFilter[0].id);
      console.log('Email:', withoutFilter[0].email);
      console.log('deleted_at:', withoutFilter[0].deleted_at);
      console.log('deleted_at type:', typeof withoutFilter[0].deleted_at);
      console.log('deleted_at === null:', withoutFilter[0].deleted_at === null);
    }
    console.log('\n');
    
    // Test 3: Check IS NULL behavior
    console.log('=== Test 3: SQL IS NULL check ===');
    const nullCheck = await AppDataSource.query(
      `SELECT id, email, deleted_at,
        CASE WHEN deleted_at IS NULL THEN 'YES' ELSE 'NO' END as is_null,
        CASE WHEN deleted_at IS NOT NULL THEN 'YES' ELSE 'NO' END as is_not_null
      FROM users WHERE id = 92`
    );
    console.log('Result:', JSON.stringify(nullCheck, null, 2));
    
    await AppDataSource.destroy();
    process.exit(0);
  } catch (err) {
    console.error('ERROR:', err);
    process.exit(1);
  }
}

test();
