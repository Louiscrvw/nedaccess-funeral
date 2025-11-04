import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMissingUserColumns20251014203000 implements MigrationInterface {
  name = 'AddMissingUserColumns20251014203000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add missing columns to users table
    await queryRunner.query(`
      IF OBJECT_ID('users','U') IS NOT NULL
      BEGIN
        -- Add username column if missing
        IF COL_LENGTH('users','username') IS NULL
        BEGIN
          ALTER TABLE users ADD username NVARCHAR(80) NULL;
          CREATE INDEX idx_users_username ON users (username);
        END

        -- Add paytoday_realm column if missing
        IF COL_LENGTH('users','paytoday_realm') IS NULL
        BEGIN
          ALTER TABLE users ADD paytoday_realm NVARCHAR(100) NULL;
        END

        -- Add kyc_status column if missing
        IF COL_LENGTH('users','kyc_status') IS NULL
        BEGIN
          ALTER TABLE users ADD kyc_status NVARCHAR(20) NOT NULL DEFAULT 'NONE';
        END

        -- Add kyc_passed_at column if missing
        IF COL_LENGTH('users','kyc_passed_at') IS NULL
        BEGIN
          ALTER TABLE users ADD kyc_passed_at DATETIME2 NULL;
        END

        -- Add kyc_valid_until column if missing
        IF COL_LENGTH('users','kyc_valid_until') IS NULL
        BEGIN
          ALTER TABLE users ADD kyc_valid_until DATETIME2 NULL;
        END

        -- Add last_kyc_session_id column if missing
        IF COL_LENGTH('users','last_kyc_session_id') IS NULL
        BEGIN
          ALTER TABLE users ADD last_kyc_session_id BIGINT NULL;
        END

        -- Add created_by_agent column if missing
        IF COL_LENGTH('users','created_by_agent') IS NULL
        BEGIN
          ALTER TABLE users ADD created_by_agent BIT NOT NULL DEFAULT 0;
        END

        -- Add onboarded_by_agent_id column if missing
        IF COL_LENGTH('users','onboarded_by_agent_id') IS NULL
        BEGIN
          ALTER TABLE users ADD onboarded_by_agent_id BIGINT NULL;
        END
      END
    `);

    console.log('✅ Added missing columns to users table');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Remove added columns (if they exist)
    await queryRunner.query(`
      IF OBJECT_ID('users','U') IS NOT NULL
      BEGIN
        IF COL_LENGTH('users','onboarded_by_agent_id') IS NOT NULL
          ALTER TABLE users DROP COLUMN onboarded_by_agent_id;
        
        IF COL_LENGTH('users','created_by_agent') IS NOT NULL
          ALTER TABLE users DROP COLUMN created_by_agent;
        
        IF COL_LENGTH('users','last_kyc_session_id') IS NOT NULL
          ALTER TABLE users DROP COLUMN last_kyc_session_id;
        
        IF COL_LENGTH('users','kyc_valid_until') IS NOT NULL
          ALTER TABLE users DROP COLUMN kyc_valid_until;
        
        IF COL_LENGTH('users','kyc_passed_at') IS NOT NULL
          ALTER TABLE users DROP COLUMN kyc_passed_at;
        
        IF COL_LENGTH('users','kyc_status') IS NOT NULL
          ALTER TABLE users DROP COLUMN kyc_status;
        
        IF COL_LENGTH('users','paytoday_realm') IS NOT NULL
          ALTER TABLE users DROP COLUMN paytoday_realm;
        
        IF COL_LENGTH('users','username') IS NOT NULL
        BEGIN
          DROP INDEX IF EXISTS idx_users_username ON users;
          ALTER TABLE users DROP COLUMN username;
        END
      END
    `);
  }
}
