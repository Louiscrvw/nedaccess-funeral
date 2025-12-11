import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateIncomeVerificationTable1733140800000 implements MigrationInterface {
  name = 'CreateIncomeVerificationTable1733140800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Create income_verifications table
    await queryRunner.query(`
      CREATE TABLE income_verifications (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        application_id BIGINT NOT NULL,
        document_ocr_id BIGINT NULL,
        income_type NVARCHAR(20) NULL,
        declared_income DECIMAL(18,2) NULL,
        extracted_average DECIMAL(18,2) NULL,
        variance_percent DECIMAL(5,2) NULL,
        monthly_credits NVARCHAR(MAX) NULL,
        detected_bank NVARCHAR(50) NULL,
        name_match_status NVARCHAR(20) NULL,
        declared_name NVARCHAR(200) NULL,
        extracted_name NVARCHAR(200) NULL,
        status NVARCHAR(20) DEFAULT 'PENDING',
        flags NVARCHAR(MAX) NULL,
        review_notes NVARCHAR(MAX) NULL,
        reviewed_by BIGINT NULL,
        reviewed_at DATETIME2 NULL,
        created_at DATETIME2 DEFAULT GETUTCDATE(),
        updated_at DATETIME2 DEFAULT GETUTCDATE(),
        CONSTRAINT FK_income_verifications_application FOREIGN KEY (application_id) REFERENCES applications(id),
        CONSTRAINT FK_income_verifications_document_ocr FOREIGN KEY (document_ocr_id) REFERENCES document_ocr(id),
        CONSTRAINT FK_income_verifications_reviewed_by FOREIGN KEY (reviewed_by) REFERENCES users(id)
      )
    `);

    // Create index on application_id for faster lookups
    await queryRunner.query(`
      CREATE INDEX IX_income_verifications_application_id ON income_verifications(application_id)
    `);

    // Create index on status for filtering
    await queryRunner.query(`
      CREATE INDEX IX_income_verifications_status ON income_verifications(status)
    `);

    // Add income_type dropdown values
    await queryRunner.query(`
      INSERT INTO dropdown_values (category, value, label, is_active, sort_order)
      VALUES 
        ('income_type', 'salary', 'Fixed Salary (3-month statement required)', 1, 1),
        ('income_type', 'commission', 'Commission/Variable Income (6-month statement required)', 1, 2)
    `);

    console.log('[Migration] Created income_verifications table and indexes');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Remove dropdown values
    await queryRunner.query(`
      DELETE FROM dropdown_values WHERE category = 'income_type'
    `);

    // Drop indexes
    await queryRunner.query(`DROP INDEX IF EXISTS IX_income_verifications_status ON income_verifications`);
    await queryRunner.query(`DROP INDEX IF EXISTS IX_income_verifications_application_id ON income_verifications`);

    // Drop table
    await queryRunner.query(`DROP TABLE IF EXISTS income_verifications`);

    console.log('[Migration] Dropped income_verifications table');
  }
}

