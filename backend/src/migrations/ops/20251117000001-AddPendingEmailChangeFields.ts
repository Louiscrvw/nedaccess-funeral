import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPendingEmailChangeFields20251117000001 implements MigrationInterface {
  name = 'AddPendingEmailChangeFields20251117000001'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add fields for pending email changes to users table
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_NAME = 'users' AND COLUMN_NAME = 'pending_email'
      )
      BEGIN
        ALTER TABLE users ADD pending_email NVARCHAR(255) NULL
      END
    `);

    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_NAME = 'users' AND COLUMN_NAME = 'email_change_token'
      )
      BEGIN
        ALTER TABLE users ADD email_change_token NVARCHAR(255) NULL
      END
    `);

    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_NAME = 'users' AND COLUMN_NAME = 'email_change_token_expires_at'
      )
      BEGIN
        ALTER TABLE users ADD email_change_token_expires_at DATETIME2 NULL
      END
    `);

    // Create index on email_change_token for faster lookups
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM sys.indexes 
        WHERE name = 'idx_users_email_change_token' AND object_id = OBJECT_ID('users')
      )
      BEGIN
        CREATE INDEX idx_users_email_change_token ON users (email_change_token) 
        WHERE email_change_token IS NOT NULL
      END
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop index
    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM sys.indexes 
        WHERE name = 'idx_users_email_change_token' AND object_id = OBJECT_ID('users')
      )
      BEGIN
        DROP INDEX idx_users_email_change_token ON users
      END
    `);

    // Remove columns
    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_NAME = 'users' AND COLUMN_NAME = 'email_change_token_expires_at'
      )
      BEGIN
        ALTER TABLE users DROP COLUMN email_change_token_expires_at
      END
    `);

    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_NAME = 'users' AND COLUMN_NAME = 'email_change_token'
      )
      BEGIN
        ALTER TABLE users DROP COLUMN email_change_token
      END
    `);

    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_NAME = 'users' AND COLUMN_NAME = 'pending_email'
      )
      BEGIN
        ALTER TABLE users DROP COLUMN pending_email
      END
    `);
  }
}

