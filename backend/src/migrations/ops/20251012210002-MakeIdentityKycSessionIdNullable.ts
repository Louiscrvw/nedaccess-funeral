import { MigrationInterface, QueryRunner } from 'typeorm';

export class MakeIdentityKycSessionIdNullable20251012210002 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // Make kyc_session_id nullable in identities table (guard if table exists)
    await queryRunner.query(`
      IF OBJECT_ID('identities','U') IS NOT NULL AND COL_LENGTH('identities','kyc_session_id') IS NOT NULL
      BEGIN
        ALTER TABLE identities ALTER COLUMN kyc_session_id BIGINT NULL;
      END
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Revert back to NOT NULL (guard; only if table/column exists)
    await queryRunner.query(`
      IF OBJECT_ID('identities','U') IS NOT NULL AND COL_LENGTH('identities','kyc_session_id') IS NOT NULL
      BEGIN
        ALTER TABLE identities ALTER COLUMN kyc_session_id BIGINT NOT NULL;
      END
    `);
  }
}

