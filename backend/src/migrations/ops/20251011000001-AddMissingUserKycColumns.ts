import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMissingUserKycColumns20251011000001 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add kyc_status column if it doesn't exist
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_NAME = 'users' AND COLUMN_NAME = 'kyc_status'
      )
      BEGIN
        ALTER TABLE users ADD kyc_status NVARCHAR(20) NOT NULL DEFAULT 'NONE';
      END
    `);

    // Add created_by_agent column if it doesn't exist
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_NAME = 'users' AND COLUMN_NAME = 'created_by_agent'
      )
      BEGIN
        ALTER TABLE users ADD created_by_agent BIT NOT NULL DEFAULT 0;
      END
    `);

    console.log('✅ Added missing KYC columns to users table');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_NAME = 'users' AND COLUMN_NAME = 'kyc_status'
      )
      BEGIN
        ALTER TABLE users DROP COLUMN kyc_status;
      END
    `);

    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_NAME = 'users' AND COLUMN_NAME = 'created_by_agent'
      )
      BEGIN
        ALTER TABLE users DROP COLUMN created_by_agent;
      END
    `);

    console.log('✅ Removed KYC columns from users table');
  }
}

