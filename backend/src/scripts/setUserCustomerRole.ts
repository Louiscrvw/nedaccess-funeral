/**
 * Local/test helper: set a user to customer (user) role with KYC PASSED.
 * Usage: npx ts-node src/scripts/setUserCustomerRole.ts --email louisviljoen007@gmail.com
 */
import { AppDataSource } from '../config/typeorm.ops';

function parseEmail(): string {
  const idx = process.argv.indexOf('--email');
  if (idx === -1) {
    console.error('Usage: ts-node src/scripts/setUserCustomerRole.ts --email <email>');
    process.exit(1);
  }
  const value = process.argv[idx + 1];
  if (!value) {
    console.error('Usage: ts-node src/scripts/setUserCustomerRole.ts --email <email>');
    process.exit(1);
  }
  return value.toLowerCase();
}

async function markKycPassed(userId: number): Promise<void> {
  const validityDays = 365;
  const validUntil = new Date(Date.now() + validityDays * 24 * 60 * 60 * 1000);
  const sessionKey = `local-seed-${userId}`;

  let sessionId: number;
  const existingSession = await AppDataSource.query(
    'SELECT TOP 1 id FROM kyc_sessions WHERE user_id=@0 AND session_id=@1',
    [userId, sessionKey]
  );

  if (existingSession.length) {
    sessionId = Number(existingSession[0].id);
    await AppDataSource.query(
      `UPDATE kyc_sessions SET status='PASSED', expires_at=@0, updated_at=GETUTCDATE() WHERE id=@1`,
      [validUntil, sessionId]
    );
  } else {
    const inserted = await AppDataSource.query(
      `INSERT INTO kyc_sessions (user_id, session_id, kind, status, document_type, expires_at)
       OUTPUT INSERTED.id
       VALUES (@0, @1, 'KYC', 'PASSED', 'NATIONAL_ID', @2)`,
      [userId, sessionKey, validUntil]
    );
    sessionId = Number(inserted[0].id);
  }

  const existingIdentity = await AppDataSource.query(
    'SELECT TOP 1 id FROM identities WHERE user_id=@0',
    [userId]
  );

  if (existingIdentity.length) {
    await AppDataSource.query(
      `UPDATE identities
       SET kyc_session_id=@0, title='MR', first_name='Louis', last_name='Viljoen',
           date_of_birth='1990-01-15', sex='M', nationality='Namibian',
           id_type='NATIONAL_ID', id_number='90011500123',
           verification_source='AWS', verified_at=GETUTCDATE(), updated_at=GETUTCDATE()
       WHERE user_id=@1`,
      [sessionId, userId]
    );
  } else {
    await AppDataSource.query(
      `INSERT INTO identities (
         user_id, kyc_session_id, title, first_name, last_name,
         date_of_birth, sex, nationality, id_type, id_number,
         verification_source, verified_at, created_at, updated_at
       ) VALUES (
         @0, @1, 'MR', 'Louis', 'Viljoen', '1990-01-15', 'M', 'Namibian',
         'NATIONAL_ID', '90011500123', 'AWS', GETUTCDATE(), GETUTCDATE(), GETUTCDATE()
       )`,
      [userId, sessionId]
    );
  }

  await AppDataSource.query(
    `UPDATE users
     SET kyc_status='PASSED',
         kyc_passed_at=GETUTCDATE(),
         kyc_valid_until=@0,
         last_kyc_session_id=@1,
         email_verified_at=COALESCE(email_verified_at, GETUTCDATE()),
         updated_at=GETUTCDATE()
     WHERE id=@2`,
    [validUntil, sessionId, userId]
  );
}

async function main(): Promise<void> {
  const email = parseEmail();
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  const users = await AppDataSource.query(
    'SELECT TOP 1 id, email, roles, kyc_status FROM users WHERE email=@0 AND deleted_at IS NULL',
    [email]
  );
  if (!users.length) {
    throw new Error(`User not found: ${email}`);
  }

  const userId = Number(users[0].id);
  console.log('Before:', users[0]);

  await AppDataSource.query(
    'UPDATE users SET roles=@0, updated_at=GETUTCDATE() WHERE id=@1',
    [JSON.stringify(['user']), userId]
  );

  await markKycPassed(userId);

  const after = await AppDataSource.query(
    'SELECT id, email, roles, kyc_status, email_verified_at FROM users WHERE id=@0',
    [userId]
  );
  console.log('After:', after[0]);
  console.log(`Done — ${email} is now a customer (user role) with KYC PASSED.`);

  await AppDataSource.destroy();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
