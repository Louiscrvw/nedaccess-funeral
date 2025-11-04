import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAccountSecurityFields20250111000006 implements MigrationInterface {
  name = 'AddAccountSecurityFields20250111000006';

  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log('🔒 Adding account security fields to users table...');
    
    // Add failed login tracking fields
    await queryRunner.query(`
      ALTER TABLE users 
      ADD failed_login_attempts INT NULL DEFAULT 0,
          failed_login_window_start DATETIME2 NULL,
          account_locked_until DATETIME2 NULL,
          last_failed_login_ip NVARCHAR(45) NULL,
          last_failed_login_at DATETIME2 NULL
    `);
    
    // Add indexes for performance
    await queryRunner.query(`
      CREATE INDEX idx_users_account_locked ON users (account_locked_until) 
      WHERE account_locked_until IS NOT NULL
    `);
    
    await queryRunner.query(`
      CREATE INDEX idx_users_failed_login_window ON users (failed_login_window_start) 
      WHERE failed_login_window_start IS NOT NULL
    `);
    
    console.log('✅ Account security fields added successfully');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    console.log('🔄 Reverting account security fields...');
    
    // Drop indexes
    await queryRunner.query(`DROP INDEX IF EXISTS idx_users_failed_login_window ON users`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_users_account_locked ON users`);
    
    // Drop columns
    await queryRunner.query(`
      ALTER TABLE users 
      DROP COLUMN last_failed_login_at,
      DROP COLUMN last_failed_login_ip,
      DROP COLUMN account_locked_until,
      DROP COLUMN failed_login_window_start,
      DROP COLUMN failed_login_attempts
    `);
    
    console.log('✅ Account security fields removed');
  }
}

