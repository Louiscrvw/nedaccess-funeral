import { AppDataSource } from '../config/typeorm.ops';
import { audit } from '../services/audit';

/**
 * One-time script to restore a PayToday user that was deleted before the restoration system
 * PayToday users don't need passwords - they authenticate via Keycloak
 *
 * Usage: ts-node restorePayTodayUser.ts <email>
 */
async function restorePayTodayUser() {
  const originalEmail = process.argv[2];
  if (!originalEmail) {
    console.error('[RESTORE] ERROR: Email argument is required.');
    console.error('Usage: ts-node restorePayTodayUser.ts <email>');
    process.exit(1);
  }
  
  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    console.log(`[RESTORE] Starting restoration for PayToday user: ${originalEmail}`);

    // 1. Find the deleted user by searching for anonymized emails
    const deletedUsers = await AppDataSource.query(
      `SELECT id, email, deleted_at, roles 
       FROM users 
       WHERE email LIKE 'deleted_user_%@deleted.local' 
       AND deleted_at IS NOT NULL`
    );

    console.log(`[RESTORE] Found ${deletedUsers.length} deleted users`);

    // 2. Check if email is already in use
    const existingUser = await AppDataSource.query(
      'SELECT id FROM users WHERE email = @0',
      [originalEmail]
    );

    if (existingUser.length > 0) {
      console.log(`[RESTORE] ERROR: Email ${originalEmail} is already in use by user ID ${existingUser[0].id}`);
      process.exit(1);
    }

    // 3. Check if we can find a match (you'll need to confirm which ID)
    console.log('\n[RESTORE] Deleted users:');
    deletedUsers.forEach((user: any) => {
      console.log(`  - ID: ${user.id}, Email: ${user.email}, Deleted: ${user.deleted_at}`);
    });

    // Let's assume the most recently deleted user - you can adjust this
    const targetUser = deletedUsers[0];
    
    if (!targetUser) {
      console.log('[RESTORE] ERROR: No deleted users found');
      process.exit(1);
    }

    console.log(`\n[RESTORE] Will restore user ID: ${targetUser.id}`);
    console.log('[RESTORE] Press Ctrl+C to cancel, or continue in 3 seconds...');
    await new Promise(resolve => setTimeout(resolve, 3000));

    // 4. Check if deletion history already exists (prevent duplicates)
    const existingHistory = await AppDataSource.query(
      'SELECT id FROM user_deletion_history WHERE deleted_user_id = @0',
      [targetUser.id]
    );

    if (existingHistory.length > 0) {
      console.log('[RESTORE] Deletion history record already exists (ID: ' + existingHistory[0].id + '), skipping creation');
    } else {
      // Insert deletion history record
      await AppDataSource.query(
        `INSERT INTO user_deletion_history 
         (deleted_user_id, original_email, deletion_reason, deleted_at)
         VALUES (@0, @1, @2, @3)`,
        [targetUser.id, originalEmail, 'Manual restoration of pre-existing deleted user', targetUser.deleted_at]
      );
      console.log('[RESTORE] Created deletion history record');
    }

    // 5. Create new user account (PayToday users authenticate via Keycloak, but we need a dummy password)
    const dummyPasswordHash = '$2a$10$PAYTODAY.USER.NO.LOCAL.PASSWORD.HASH.PLACEHOLDER';
    const newUserResult = await AppDataSource.query(
      `DECLARE @OutputTable TABLE (id BIGINT);
       INSERT INTO users (email, roles, email_verified_at, created_at, password_hash)
       OUTPUT INSERTED.id INTO @OutputTable
       VALUES (@0, @1, GETUTCDATE(), GETUTCDATE(), @2);
       SELECT * FROM @OutputTable`,
      [originalEmail, targetUser.roles || JSON.stringify(['user']), dummyPasswordHash]
    );

    const newUserId = newUserResult[0].id;
    console.log(`[RESTORE] Created new user ID: ${newUserId}`);

    // 6. Update deletion history with restoration info
    await AppDataSource.query(
      `UPDATE user_deletion_history 
       SET restored_at = GETUTCDATE(),
           restored_by_user_id = 1,
           new_user_id = @1
       WHERE deleted_user_id = @0`,
      [targetUser.id, newUserId]
    );

    // 7. Audit log
    await audit({
      actorId: '1',
      action: 'user.restore_manual',
      resourceType: 'user',
      resourceId: String(newUserId),
      ip: 'script',
      meta: {
        originalUserId: targetUser.id,
        newUserId,
        originalEmail,
        restorationMethod: 'manual_paytoday_script'
      },
    });

    console.log(`\n[RESTORE] ✅ SUCCESS!`);
    console.log(`[RESTORE] User restored successfully`);
    console.log(`[RESTORE] Old user ID: ${targetUser.id}`);
    console.log(`[RESTORE] New user ID: ${newUserId}`);
    console.log(`[RESTORE] Email: ${originalEmail}`);
    console.log(`[RESTORE] Auth source: PayToday (Keycloak)`);
    console.log(`\n[RESTORE] The user can now log in with PayToday authentication.`);

    process.exit(0);
  } catch (error) {
    console.error('[RESTORE] ERROR:', error);
    process.exit(1);
  }
}

restorePayTodayUser();
