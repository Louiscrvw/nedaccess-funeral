import { MigrationInterface, QueryRunner } from 'typeorm';

export class MigrateKycProfilesToUsers20251011000002 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log('🔄 Migrating KYC profiles data to users table...');

    // Only run if legacy table exists (fresh DBs won't have it)
    await queryRunner.query(`
      IF OBJECT_ID('kyc_profiles','U') IS NOT NULL
      BEGIN
        UPDATE u
        SET 
          u.kyc_status = kp.kyc_status,
          u.kyc_passed_at = kp.verified_at,
          u.kyc_valid_until = kp.expires_at
        FROM users u
        INNER JOIN kyc_profiles kp ON u.id = kp.user_id
        WHERE kp.verified_at IS NOT NULL;

        UPDATE u
        SET u.kyc_status = kp.kyc_status
        FROM users u
        INNER JOIN kyc_profiles kp ON u.id = kp.user_id
        WHERE kp.verified_at IS NULL AND kp.kyc_status != 'NONE';

        DECLARE @migratedCount INT;
        SELECT @migratedCount = COUNT(*) FROM kyc_profiles;
        PRINT(CONCAT('✅ Migrated ', @migratedCount, ' KYC profiles to users table'));

        DROP TABLE kyc_profiles;
        PRINT('✅ Dropped kyc_profiles table');
      END
      ELSE
      BEGIN
        PRINT('ℹ️ kyc_profiles not found; skipping legacy KYC migration');
      END
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Recreate kyc_profiles table
    await queryRunner.query(`
      CREATE TABLE kyc_profiles (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        user_id NVARCHAR(64) NOT NULL,
        kyc_status NVARCHAR(20) NOT NULL DEFAULT 'PENDING',
        verified_at DATETIME2 NULL,
        expires_at DATETIME2 NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )
    `);

    await queryRunner.query(`
      CREATE INDEX idx_kyc_profile_user ON kyc_profiles(user_id)
    `);

    // Migrate data back from users to kyc_profiles
    await queryRunner.query(`
      INSERT INTO kyc_profiles (user_id, kyc_status, verified_at, expires_at)
      SELECT 
        id,
        kyc_status,
        kyc_passed_at,
        kyc_valid_until
      FROM users
      WHERE kyc_status != 'NONE'
    `);

    console.log('✅ Restored kyc_profiles table from users data');
  }
}

