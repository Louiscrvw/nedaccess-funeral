import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddInvoiceVerificationsTable1740700800000 implements MigrationInterface {
  name = 'AddInvoiceVerificationsTable1740700800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE invoice_verifications (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        application_id BIGINT NOT NULL,
        document_ocr_id BIGINT NULL,
        declared_make NVARCHAR(255) NULL,
        declared_model NVARCHAR(255) NULL,
        declared_year INT NULL,
        declared_price DECIMAL(18,2) NULL,
        declared_supplier NVARCHAR(255) NULL,
        extracted_make NVARCHAR(255) NULL,
        extracted_model NVARCHAR(255) NULL,
        extracted_year INT NULL,
        extracted_price DECIMAL(18,2) NULL,
        extracted_supplier NVARCHAR(255) NULL,
        extracted_invoice_number NVARCHAR(255) NULL,
        extracted_invoice_date NVARCHAR(100) NULL,
        extracted_vin NVARCHAR(255) NULL,
        price_variance_percent DECIMAL(10,4) NULL,
        make_match_status NVARCHAR(20) NULL,
        model_match_status NVARCHAR(20) NULL,
        year_match_status NVARCHAR(20) NULL,
        supplier_match_status NVARCHAR(20) NULL,
        flags NVARCHAR(MAX) NULL,
        status NVARCHAR(20) DEFAULT 'PENDING',
        raw_ocr_results NVARCHAR(MAX) NULL,
        review_notes NVARCHAR(MAX) NULL,
        reviewed_by BIGINT NULL,
        reviewed_at DATETIME2 NULL,
        created_at DATETIME2 DEFAULT GETUTCDATE(),
        updated_at DATETIME2 DEFAULT GETUTCDATE(),
        CONSTRAINT FK_invoice_verifications_application FOREIGN KEY (application_id) REFERENCES applications(id),
        CONSTRAINT FK_invoice_verifications_document_ocr FOREIGN KEY (document_ocr_id) REFERENCES document_ocr(id),
        CONSTRAINT FK_invoice_verifications_reviewed_by FOREIGN KEY (reviewed_by) REFERENCES users(id)
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IX_invoice_verifications_application_id ON invoice_verifications(application_id)
    `);

    await queryRunner.query(`
      CREATE INDEX IX_invoice_verifications_status ON invoice_verifications(status)
    `);

    console.log('[Migration] Created invoice_verifications table and indexes');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS IX_invoice_verifications_status ON invoice_verifications`);
    await queryRunner.query(`DROP INDEX IF EXISTS IX_invoice_verifications_application_id ON invoice_verifications`);
    await queryRunner.query(`DROP TABLE IF EXISTS invoice_verifications`);

    console.log('[Migration] Dropped invoice_verifications table');
  }
}
