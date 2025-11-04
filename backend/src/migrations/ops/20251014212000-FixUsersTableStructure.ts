import { MigrationInterface, QueryRunner } from 'typeorm';

export class FixUsersTableStructure20251014212000 implements MigrationInterface {
  name = 'FixUsersTableStructure20251014212000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add missing columns to users table
    await queryRunner.query(`
      IF OBJECT_ID('users','U') IS NOT NULL
      BEGIN
        -- Add first_name column if missing
        IF COL_LENGTH('users','first_name') IS NULL
        BEGIN
          ALTER TABLE users ADD first_name NVARCHAR(320) NULL;
        END

        -- Add last_name column if missing
        IF COL_LENGTH('users','last_name') IS NULL
        BEGIN
          ALTER TABLE users ADD last_name NVARCHAR(320) NULL;
        END

        -- Add id_number column if missing
        IF COL_LENGTH('users','id_number') IS NULL
        BEGIN
          ALTER TABLE users ADD id_number NVARCHAR(128) NULL;
        END

        -- Add verification_token column if missing
        IF COL_LENGTH('users','verification_token') IS NULL
        BEGIN
          ALTER TABLE users ADD verification_token NVARCHAR(128) NULL;
        END

        -- Add email_verification_token column if missing
        IF COL_LENGTH('users','email_verification_token') IS NULL
        BEGIN
          ALTER TABLE users ADD email_verification_token NVARCHAR(128) NULL;
        END

        -- Add email_verification_expires_at column if missing
        IF COL_LENGTH('users','email_verification_expires_at') IS NULL
        BEGIN
          ALTER TABLE users ADD email_verification_expires_at DATETIME2 NULL;
        END

        -- Add cell_phone column if missing
        IF COL_LENGTH('users','cell_phone') IS NULL
        BEGIN
          ALTER TABLE users ADD cell_phone NVARCHAR(40) NULL;
        END

        -- Add failed_login_attempts column if missing
        IF COL_LENGTH('users','failed_login_attempts') IS NULL
        BEGIN
          ALTER TABLE users ADD failed_login_attempts INT NULL DEFAULT 0;
        END

        -- Add failed_login_window_start column if missing
        IF COL_LENGTH('users','failed_login_window_start') IS NULL
        BEGIN
          ALTER TABLE users ADD failed_login_window_start DATETIME2 NULL;
        END

        -- Add account_locked_until column if missing
        IF COL_LENGTH('users','account_locked_until') IS NULL
        BEGIN
          ALTER TABLE users ADD account_locked_until DATETIME2 NULL;
        END

        -- Add last_failed_login_ip column if missing
        IF COL_LENGTH('users','last_failed_login_ip') IS NULL
        BEGIN
          ALTER TABLE users ADD last_failed_login_ip NVARCHAR(90) NULL;
        END

        -- Add last_failed_login_at column if missing
        IF COL_LENGTH('users','last_failed_login_at') IS NULL
        BEGIN
          ALTER TABLE users ADD last_failed_login_at DATETIME2 NULL;
        END
      END
    `);

    console.log('✅ Added missing columns to users table');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Remove added columns
    await queryRunner.query(`
      IF OBJECT_ID('users','U') IS NOT NULL
      BEGIN
        IF COL_LENGTH('users','first_name') IS NOT NULL
        BEGIN
          ALTER TABLE users DROP COLUMN first_name;
        END
        IF COL_LENGTH('users','last_name') IS NOT NULL
        BEGIN
          ALTER TABLE users DROP COLUMN last_name;
        END
        IF COL_LENGTH('users','id_number') IS NOT NULL
        BEGIN
          ALTER TABLE users DROP COLUMN id_number;
        END
        IF COL_LENGTH('users','verification_token') IS NOT NULL
        BEGIN
          ALTER TABLE users DROP COLUMN verification_token;
        END
        IF COL_LENGTH('users','email_verification_token') IS NOT NULL
        BEGIN
          ALTER TABLE users DROP COLUMN email_verification_token;
        END
        IF COL_LENGTH('users','email_verification_expires_at') IS NOT NULL
        BEGIN
          ALTER TABLE users DROP COLUMN email_verification_expires_at;
        END
        IF COL_LENGTH('users','cell_phone') IS NOT NULL
        BEGIN
          ALTER TABLE users DROP COLUMN cell_phone;
        END
        IF COL_LENGTH('users','failed_login_attempts') IS NOT NULL
        BEGIN
          ALTER TABLE users DROP COLUMN failed_login_attempts;
        END
        IF COL_LENGTH('users','failed_login_window_start') IS NOT NULL
        BEGIN
          ALTER TABLE users DROP COLUMN failed_login_window_start;
        END
        IF COL_LENGTH('users','account_locked_until') IS NOT NULL
        BEGIN
          ALTER TABLE users DROP COLUMN account_locked_until;
        END
        IF COL_LENGTH('users','last_failed_login_ip') IS NOT NULL
        BEGIN
          ALTER TABLE users DROP COLUMN last_failed_login_ip;
        END
        IF COL_LENGTH('users','last_failed_login_at') IS NOT NULL
        BEGIN
          ALTER TABLE users DROP COLUMN last_failed_login_at;
        END
      END
    `);

    console.log('✅ Removed added columns from users table');
  }
}
