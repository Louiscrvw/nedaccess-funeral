import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddKycSessionIdToKycDocuments20260714000002 implements MigrationInterface {
  name = 'AddKycSessionIdToKycDocuments20260714000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF COL_LENGTH('kyc_documents', 'kyc_session_id') IS NULL
      BEGIN
        ALTER TABLE kyc_documents ADD kyc_session_id BIGINT NULL;
      END
    `);

    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE name = 'idx_kyc_documents_session_id' AND object_id = OBJECT_ID('kyc_documents')
      )
      BEGIN
        CREATE INDEX idx_kyc_documents_session_id ON kyc_documents (kyc_session_id);
      END
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE name = 'idx_kyc_documents_session_id' AND object_id = OBJECT_ID('kyc_documents')
      )
      BEGIN
        DROP INDEX idx_kyc_documents_session_id ON kyc_documents;
      END
    `);
    await queryRunner.query(`
      IF COL_LENGTH('kyc_documents', 'kyc_session_id') IS NOT NULL
      BEGIN
        ALTER TABLE kyc_documents DROP COLUMN kyc_session_id;
      END
    `);
  }
}
