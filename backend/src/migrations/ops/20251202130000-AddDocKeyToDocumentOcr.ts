import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDocKeyToDocumentOcr1733144400000 implements MigrationInterface {
  name = 'AddDocKeyToDocumentOcr1733144400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add doc_key column to document_ocr table
    await queryRunner.query(`
      ALTER TABLE document_ocr 
      ADD doc_key NVARCHAR(50) NULL
    `);

    // Add application_id column to document_ocr table
    await queryRunner.query(`
      ALTER TABLE document_ocr 
      ADD application_id BIGINT NULL
    `);

    // Backfill doc_key and application_id from application_documents
    await queryRunner.query(`
      UPDATE ocr
      SET 
        ocr.doc_key = ad.doc_key,
        ocr.application_id = ad.application_id
      FROM document_ocr ocr
      JOIN application_documents ad ON ad.id = ocr.application_document_id
    `);

    // Create index on doc_key for faster filtering
    await queryRunner.query(`
      CREATE INDEX IX_document_ocr_doc_key ON document_ocr(doc_key)
    `);

    // Create index on application_id
    await queryRunner.query(`
      CREATE INDEX IX_document_ocr_application_id ON document_ocr(application_id)
    `);

    console.log('[Migration] Added doc_key and application_id columns to document_ocr');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop indexes
    await queryRunner.query(`DROP INDEX IF EXISTS IX_document_ocr_application_id ON document_ocr`);
    await queryRunner.query(`DROP INDEX IF EXISTS IX_document_ocr_doc_key ON document_ocr`);

    // Drop columns
    await queryRunner.query(`ALTER TABLE document_ocr DROP COLUMN application_id`);
    await queryRunner.query(`ALTER TABLE document_ocr DROP COLUMN doc_key`);

    console.log('[Migration] Removed doc_key and application_id columns from document_ocr');
  }
}

