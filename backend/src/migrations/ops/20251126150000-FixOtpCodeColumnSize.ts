import { MigrationInterface, QueryRunner } from 'typeorm';

export class FixOtpCodeColumnSize20251126150000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // Increase otp_code column size to accommodate bcrypt hashes
    await queryRunner.query(`
      ALTER TABLE users ALTER COLUMN otp_code NVARCHAR(100)
    `);
    console.log('[MIGRATION] Updated otp_code column to NVARCHAR(100)');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE users ALTER COLUMN otp_code NVARCHAR(10)
    `);
  }
}

