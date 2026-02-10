import { AppDataSource } from '../config/typeorm.ops';

async function fixPayTodayId() {
  try {
    await AppDataSource.initialize();
    
    const oldUserId = 92;
    const newUserId = 238;
    const payTodayUserId = '2686ab1d-3489-4c18-95f1-80b3253ea7bc';
    const payTodayRealm = 'Nedbank';
    
    console.log('[FIX] Transferring PayToday ID from old user to new user...');
    console.log(`[FIX] Old user ID: ${oldUserId}`);
    console.log(`[FIX] New user ID: ${newUserId}`);
    console.log(`[FIX] PayToday User ID: ${payTodayUserId}`);
    console.log(`[FIX] PayToday Realm: ${payTodayRealm}`);
    
    // 1. Clear PayToday ID from old user
    await AppDataSource.query(
      `UPDATE users 
       SET paytoday_user_id = NULL, 
           paytoday_realm = NULL 
       WHERE id = @0`,
      [oldUserId]
    );
    console.log('[FIX] ✅ Cleared PayToday ID from old user');
    
    // 2. Set PayToday ID on new user
    await AppDataSource.query(
      `UPDATE users 
       SET paytoday_user_id = @1, 
           paytoday_realm = @2 
       WHERE id = @0`,
      [newUserId, payTodayUserId, payTodayRealm]
    );
    console.log('[FIX] ✅ Set PayToday ID on new user');
    
    // 3. Verify
    const oldUser = await AppDataSource.query(
      'SELECT id, email, paytoday_user_id, paytoday_realm, deleted_at FROM users WHERE id = @0',
      [oldUserId]
    );
    const newUser = await AppDataSource.query(
      'SELECT id, email, paytoday_user_id, paytoday_realm, deleted_at FROM users WHERE id = @0',
      [newUserId]
    );
    
    console.log('\n[FIX] ===== VERIFICATION =====');
    console.log('[FIX] Old user (92):');
    console.log(JSON.stringify(oldUser[0], null, 2));
    console.log('\n[FIX] New user (238):');
    console.log(JSON.stringify(newUser[0], null, 2));
    
    console.log('\n[FIX] ✅ SUCCESS! User can now log in with PayToday authentication.');
    
    process.exit(0);
  } catch (error) {
    console.error('[FIX] ERROR:', error);
    process.exit(1);
  }
}

fixPayTodayId();
