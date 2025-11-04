import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserKycFields20250112000002 implements MigrationInterface {
  name = 'AddUserKycFields20250112000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add KYC fields to users table
    await queryRunner.query(`
      ALTER TABLE users 
      ADD kyc_status NVARCHAR(20) NOT NULL DEFAULT 'NONE'
    `);

    await queryRunner.query(`
      ALTER TABLE users 
      ADD kyc_passed_at DATETIME2 NULL
    `);

    await queryRunner.query(`
      ALTER TABLE users 
      ADD kyc_valid_until DATETIME2 NULL
    `);

    await queryRunner.query(`
      ALTER TABLE users 
      ADD last_kyc_session_id BIGINT NULL
    `);

    await queryRunner.query(`
      ALTER TABLE users 
      ADD created_by_agent BIT NOT NULL DEFAULT 0
    `);

    // Add indexes for KYC fields
    await queryRunner.query(`
      CREATE INDEX idx_users_kyc_status_valid ON users (kyc_status, kyc_valid_until)
    `);

    await queryRunner.query(`
      CREATE INDEX idx_users_created_by_agent ON users (created_by_agent)
    `);

    // Add constraint for KYC status values
    await queryRunner.query(`
      ALTER TABLE users 
      ADD CONSTRAINT ck_users_kyc_status 
      CHECK (kyc_status IN ('NONE', 'PENDING', 'PASSED', 'FAILED'))
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop constraint
    await queryRunner.query(`ALTER TABLE users DROP CONSTRAINT IF EXISTS ck_users_kyc_status`);
    
    // Drop indexes
    await queryRunner.query(`DROP INDEX IF EXISTS idx_users_kyc_status_valid ON users`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_users_created_by_agent ON users`);
    
    // Drop columns
    await queryRunner.query(`ALTER TABLE users DROP COLUMN IF EXISTS created_by_agent`);
    await queryRunner.query(`ALTER TABLE users DROP COLUMN IF EXISTS last_kyc_session_id`);
    await queryRunner.query(`ALTER TABLE users DROP COLUMN IF EXISTS kyc_valid_until`);
    await queryRunner.query(`ALTER TABLE users DROP COLUMN IF EXISTS kyc_passed_at`);
    await queryRunner.query(`ALTER TABLE users DROP COLUMN IF EXISTS kyc_status`);
  }
}
