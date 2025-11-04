import { MigrationInterface, QueryRunner } from 'typeorm';

export class EnhanceDocumentOcr20251015100000 implements MigrationInterface {
  name = 'EnhanceDocumentOcr20251015100000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF OBJECT_ID('document_ocr','U') IS NOT NULL
      BEGIN
        -- Add status column if missing
        IF COL_LENGTH('document_ocr','status') IS NULL
        BEGIN
          ALTER TABLE document_ocr ADD status NVARCHAR(20) NOT NULL DEFAULT 'PENDING'
            CHECK (status IN ('PENDING','PROCESSING','COMPLETED','FAILED'));
        END

        -- Add job_id column if missing
        IF COL_LENGTH('document_ocr','job_id') IS NULL
        BEGIN
          ALTER TABLE document_ocr ADD job_id NVARCHAR(100) NULL;
        END

        -- Add queries column if missing
        IF COL_LENGTH('document_ocr','queries') IS NULL
        BEGIN
          ALTER TABLE document_ocr ADD queries NVARCHAR(MAX) NULL;
        END

        -- Add query_results column if missing
        IF COL_LENGTH('document_ocr','query_results') IS NULL
        BEGIN
          ALTER TABLE document_ocr ADD query_results NVARCHAR(MAX) NULL;
        END

        -- Add error_message column if missing
        IF COL_LENGTH('document_ocr','error_message') IS NULL
        BEGIN
          ALTER TABLE document_ocr ADD error_message NVARCHAR(MAX) NULL;
        END

        -- Add processed_at column if missing
        IF COL_LENGTH('document_ocr','processed_at') IS NULL
        BEGIN
          ALTER TABLE document_ocr ADD processed_at DATETIME2 NULL;
        END

        -- Add created_at column if missing
        IF COL_LENGTH('document_ocr','created_at') IS NULL
        BEGIN
          ALTER TABLE document_ocr ADD created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE();
        END

        -- Add updated_at column if missing
        IF COL_LENGTH('document_ocr','updated_at') IS NULL
        BEGIN
          ALTER TABLE document_ocr ADD updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE();
        END

        -- Create index on status if it doesn't exist
        IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'idx_document_ocr_status' AND object_id = OBJECT_ID('document_ocr'))
        BEGIN
          CREATE INDEX idx_document_ocr_status ON document_ocr (status);
        END

        -- Create index on application_document_id if it doesn't exist
        IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'idx_document_ocr_app_doc_id' AND object_id = OBJECT_ID('document_ocr'))
        BEGIN
          CREATE INDEX idx_document_ocr_app_doc_id ON document_ocr (application_document_id);
        END
      END
    `);

    console.log('✅ Enhanced document_ocr table with status tracking and query support');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF OBJECT_ID('document_ocr','U') IS NOT NULL
      BEGIN
        -- Drop indexes
        IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'idx_document_ocr_status' AND object_id = OBJECT_ID('document_ocr'))
          DROP INDEX idx_document_ocr_status ON document_ocr;
        
        IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'idx_document_ocr_app_doc_id' AND object_id = OBJECT_ID('document_ocr'))
          DROP INDEX idx_document_ocr_app_doc_id ON document_ocr;

        -- Drop columns
        IF COL_LENGTH('document_ocr','status') IS NOT NULL
          ALTER TABLE document_ocr DROP COLUMN status;
        IF COL_LENGTH('document_ocr','job_id') IS NOT NULL
          ALTER TABLE document_ocr DROP COLUMN job_id;
        IF COL_LENGTH('document_ocr','queries') IS NOT NULL
          ALTER TABLE document_ocr DROP COLUMN queries;
        IF COL_LENGTH('document_ocr','query_results') IS NOT NULL
          ALTER TABLE document_ocr DROP COLUMN query_results;
        IF COL_LENGTH('document_ocr','error_message') IS NOT NULL
          ALTER TABLE document_ocr DROP COLUMN error_message;
        IF COL_LENGTH('document_ocr','processed_at') IS NOT NULL
          ALTER TABLE document_ocr DROP COLUMN processed_at;
        IF COL_LENGTH('document_ocr','created_at') IS NOT NULL
          ALTER TABLE document_ocr DROP COLUMN created_at;
        IF COL_LENGTH('document_ocr','updated_at') IS NOT NULL
          ALTER TABLE document_ocr DROP COLUMN updated_at;
      END
    `);

    console.log('✅ Reverted document_ocr table enhancements');
  }
}

