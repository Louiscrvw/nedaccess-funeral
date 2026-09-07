import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Repairs common local-dev schema gaps:
 * - temporary_uploads table (legacy migration lived outside migrations/ops)
 * - kyc_documents.capture_metadata column
 */
export class FixLocalDevSchemaGaps20260714000001 implements MigrationInterface {
  name = 'FixLocalDevSchemaGaps20260714000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const tempTable = await queryRunner.query(`
      SELECT 1 AS x FROM sys.tables WHERE name = 'temporary_uploads'
    `);
    if (!tempTable.length) {
      await queryRunner.query(`
        CREATE TABLE temporary_uploads (
          id BIGINT PRIMARY KEY IDENTITY(1,1),
          user_id BIGINT NOT NULL,
          file_content VARBINARY(MAX) NOT NULL,
          mime_type VARCHAR(100) NOT NULL,
          size_bytes INT NOT NULL,
          original_name VARCHAR(500),
          created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
          expires_at DATETIME2 NOT NULL,
          CONSTRAINT FK_temporary_uploads_user FOREIGN KEY (user_id) REFERENCES users(id)
        );
      `);
      await queryRunner.query(`CREATE INDEX IDX_temporary_uploads_expires ON temporary_uploads(expires_at);`);
      await queryRunner.query(`CREATE INDEX IDX_temporary_uploads_user ON temporary_uploads(user_id);`);
    }

    await queryRunner.query(`
      IF COL_LENGTH('kyc_documents', 'capture_metadata') IS NULL
      BEGIN
        ALTER TABLE kyc_documents ADD capture_metadata NVARCHAR(MAX) NULL;
      END
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF COL_LENGTH('kyc_documents', 'capture_metadata') IS NOT NULL
      BEGIN
        ALTER TABLE kyc_documents DROP COLUMN capture_metadata;
      END
    `);
  }
}
