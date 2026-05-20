/**
 * Fix KYC Status for Users with PASSED Sessions
 * 
 * This script updates the users table to set kyc_status='PASSED' for all users
 * who have a PASSED kyc_session but their kyc_status is still 'NONE'.
 */

import { AppDataSource } from '../config/typeorm.ops';
import { getKycValidityDays } from '../services/featureFlags';

async function fixKycStatus() {
  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    console.log('Starting KYC status fix...');

    // Find users with PASSED sessions but kyc_status = 'NONE'
    const usersToFix = await AppDataSource.query(`
      SELECT DISTINCT u.id, u.kyc_status, u.kyc_passed_at, ks.id as session_id, ks.updated_at as session_updated_at
      FROM users u
      INNER JOIN kyc_sessions ks ON ks.user_id = u.id
      WHERE ks.status = 'PASSED'
        AND (u.kyc_status = 'NONE' OR u.kyc_status IS NULL OR u.kyc_passed_at IS NULL)
      ORDER BY u.id, ks.updated_at DESC
    `);

    console.log(`Found ${usersToFix.length} users to fix`);

    for (const user of usersToFix) {
      console.log(`Fixing user ${user.id} (current status: ${user.kyc_status || 'NULL'})`);

      // Get the latest PASSED session for this user
      const latestSession = await AppDataSource.query(`
        SELECT TOP 1 id, updated_at
        FROM kyc_sessions
        WHERE user_id = @0 AND status = 'PASSED'
        ORDER BY updated_at DESC
      `, [user.id]);

      if (!latestSession.length) {
        console.log(`  No PASSED session found for user ${user.id}, skipping`);
        continue;
      }

      const sessionId = latestSession[0].id;
      const passedAt = latestSession[0].updated_at || new Date();
      const validityDays = await getKycValidityDays();
      const validUntil = new Date(new Date(passedAt).getTime() + validityDays * 24 * 60 * 60 * 1000);

      await AppDataSource.query(`
        UPDATE users
        SET kyc_status = 'PASSED',
            kyc_passed_at = @1,
            kyc_valid_until = @2,
            last_kyc_session_id = @3
        WHERE id = @0
      `, [user.id, passedAt, validUntil, sessionId]);

      console.log(`  ✅ Updated user ${user.id}: status=PASSED, passed_at=${passedAt}, valid_until=${validUntil}`);
    }

    console.log('\n✅ KYC status fix completed successfully');

    await AppDataSource.destroy();
    process.exit(0);
  } catch (error) {
    console.error('❌ Error fixing KYC status:', error);
    process.exit(1);
  }
}

fixKycStatus();

