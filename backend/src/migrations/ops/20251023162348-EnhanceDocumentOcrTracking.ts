import { MigrationInterface, QueryRunner } from 'typeorm';

export class EnhanceDocumentOcrTracking20251023162348 implements MigrationInterface {
  name = 'EnhanceDocumentOcrTracking20251023162348'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add columns for async job tracking if they don't exist
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('document_ocr') AND name = 'retry_count')
      BEGIN
        ALTER TABLE document_ocr ADD retry_count INT DEFAULT 0;
      END
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('document_ocr') AND name = 'last_error')
      BEGIN
        ALTER TABLE document_ocr ADD last_error NVARCHAR(MAX) NULL;
      END
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('document_ocr') AND name = 's3_bucket')
      BEGIN
        ALTER TABLE document_ocr ADD s3_bucket NVARCHAR(255) NULL;
      END
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('document_ocr') AND name = 's3_key')
      BEGIN
        ALTER TABLE document_ocr ADD s3_key NVARCHAR(500) NULL;
      END
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('document_ocr') AND name = 'cleanup_completed')
      BEGIN
        ALTER TABLE document_ocr ADD cleanup_completed BIT DEFAULT 0;
      END
    `);

    // Add index for background worker if it doesn't exist
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_document_ocr_pending' AND object_id = OBJECT_ID('document_ocr'))
      BEGIN
        CREATE INDEX idx_document_ocr_pending ON document_ocr(status) WHERE status IN ('PENDING', 'PROCESSING');
      END
    `);

    console.log('✅ Enhanced document_ocr table with async tracking columns');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop index
    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_document_ocr_pending' AND object_id = OBJECT_ID('document_ocr'))
      BEGIN
        DROP INDEX idx_document_ocr_pending ON document_ocr;
      END
    `);

    // Drop columns
    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('document_ocr') AND name = 'cleanup_completed')
      BEGIN
        ALTER TABLE document_ocr DROP COLUMN cleanup_completed;
      END
    `);

    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('document_ocr') AND name = 's3_key')
      BEGIN
        ALTER TABLE document_ocr DROP COLUMN s3_key;
      END
    `);

    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('document_ocr') AND name = 's3_bucket')
      BEGIN
        ALTER TABLE document_ocr DROP COLUMN s3_bucket;
      END
    `);

    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('document_ocr') AND name = 'last_error')
      BEGIN
        ALTER TABLE document_ocr DROP COLUMN last_error;
      END
    `);

    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('document_ocr') AND name = 'retry_count')
      BEGIN
        ALTER TABLE document_ocr DROP COLUMN retry_count;
      END
    `);

    console.log('✅ Removed async tracking columns from document_ocr');
  }
}

