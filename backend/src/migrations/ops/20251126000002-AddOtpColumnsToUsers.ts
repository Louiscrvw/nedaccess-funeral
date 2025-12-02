import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds OTP columns to users table for inactive user verification.
 * When a user hasn't logged in for 30+ days, they must verify via OTP.
 */
export class AddOtpColumnsToUsers20251126000002 implements MigrationInterface {
  name = 'AddOtpColumnsToUsers20251126000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add last_login_at column if not exists
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('users') AND name = 'last_login_at')
      BEGIN
        ALTER TABLE users ADD last_login_at DATETIME2 NULL
      END
    `);

    // Add otp_code column (100 chars to support bcrypt hashes)
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('users') AND name = 'otp_code')
      BEGIN
        ALTER TABLE users ADD otp_code NVARCHAR(100) NULL
      END
    `);

    // Add otp_expires_at column
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('users') AND name = 'otp_expires_at')
      BEGIN
        ALTER TABLE users ADD otp_expires_at DATETIME2 NULL
      END
    `);

    // Add otp_attempts column to track failed OTP attempts
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('users') AND name = 'otp_attempts')
      BEGIN
        ALTER TABLE users ADD otp_attempts INT NOT NULL DEFAULT 0
      END
    `);

    // Initialize last_login_at for existing users (set to created_at or now)
    await queryRunner.query(`
      UPDATE users 
      SET last_login_at = COALESCE(created_at, GETUTCDATE())
      WHERE last_login_at IS NULL
    `);

    console.log('[MIGRATION] Added OTP columns to users table');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop columns in reverse order
    await queryRunner.query(`
      IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('users') AND name = 'otp_attempts')
      BEGIN
        ALTER TABLE users DROP COLUMN otp_attempts
      END
    `);

    await queryRunner.query(`
      IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('users') AND name = 'otp_expires_at')
      BEGIN
        ALTER TABLE users DROP COLUMN otp_expires_at
      END
    `);

    await queryRunner.query(`
      IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('users') AND name = 'otp_code')
      BEGIN
        ALTER TABLE users DROP COLUMN otp_code
      END
    `);

    // Note: We don't drop last_login_at as it's a useful column to keep

    console.log('[MIGRATION] Removed OTP columns from users table');
  }
}

