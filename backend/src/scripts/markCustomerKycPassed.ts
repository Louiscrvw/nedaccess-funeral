/**
 * Local/test helper: mark customer@nedaccess.local as KYC PASSED
 * so product application steps can be practised without AWS KYC.
 */
import { AppDataSource } from '../config/typeorm.ops';
import { getKycValidityDays } from '../services/featureFlags';

const CUSTOMER_EMAIL = 'customer@nedaccess.local';

async function main(): Promise<void> {
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  const users = await AppDataSource.query(
    'SELECT TOP 1 id, email, kyc_status FROM users WHERE email=@0 AND deleted_at IS NULL',
    [CUSTOMER_EMAIL]
  );
  if (!users.length) {
    throw new Error(`User not found: ${CUSTOMER_EMAIL}. Run seedLocalTestUsers first.`);
  }

  const userId = Number(users[0].id);
  const sessionKey = `local-seed-${userId}-${Date.now()}`;
  const validityDays = await getKycValidityDays();
  const validUntil = new Date(Date.now() + validityDays * 24 * 60 * 60 * 1000);

  const sessions = await AppDataSource.query(
    `INSERT INTO kyc_sessions (user_id, session_id, kind, status, document_type, expires_at)
     OUTPUT INSERTED.id
     VALUES (@0, @1, 'KYC', 'PASSED', 'NATIONAL_ID', @2)`,
    [userId, sessionKey, validUntil]
  );
  const sessionId = Number(sessions[0].id);

  const existingIdentity = await AppDataSource.query(
    'SELECT TOP 1 id FROM identities WHERE user_id=@0',
    [userId]
  );

  if (existingIdentity.length) {
    await AppDataSource.query(
      `UPDATE identities
       SET kyc_session_id=@0,
           title=@1,
           first_name=@2,
           last_name=@3,
           date_of_birth=@4,
           sex=@5,
           nationality=@6,
           id_type=@7,
           id_number=@8,
           verification_source=@9,
           verified_at=GETUTCDATE(),
           updated_at=GETUTCDATE()
       WHERE user_id=@10`,
      [
        sessionId,
        'MR',
        'Test',
        'Customer',
        '1990-01-15',
        'M',
        'Namibian',
        'NATIONAL_ID',
        '90011500123',
        'AWS',
        userId,
      ]
    );
  } else {
    await AppDataSource.query(
      `INSERT INTO identities (
         user_id, kyc_session_id, title, first_name, last_name,
         date_of_birth, sex, nationality, id_type, id_number,
         verification_source, verified_at, created_at, updated_at
       ) VALUES (
         @0, @1, @2, @3, @4, @5, @6, @7, @8, @9, @10, GETUTCDATE(), GETUTCDATE(), GETUTCDATE()
       )`,
      [
        userId,
        sessionId,
        'MR',
        'Test',
        'Customer',
        '1990-01-15',
        'M',
        'Namibian',
        'NATIONAL_ID',
        '90011500123',
        'AWS',
      ]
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

  console.log(`KYC PASSED for ${CUSTOMER_EMAIL} (userId=${userId}, sessionId=${sessionId})`);
  console.log(`valid_until=${validUntil.toISOString()}`);

  await AppDataSource.destroy();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
