import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateIncomeVerificationTable1733140800000 implements MigrationInterface {
  name = 'CreateIncomeVerificationTable1733140800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // NOTE: this migration's class name ends in a raw epoch-ms suffix
    // (1733140800000, ~13 digits) instead of this codebase's usual
    // YYYYMMDDHHMMSS-as-number convention. TypeORM derives each migration's
    // sortable "timestamp" from the LAST 13 CHARACTERS of the class name
    // (see MigrationExecutor - substr(-13)), so this migration's effective
    // timestamp (1733140800000) is far LARGER than every other migration's
    // (which top out around ~2.6e11 once similarly truncated). On a database
    // migrated from scratch, TypeORM therefore schedules this to run dead
    // LAST, after all 150+ later migrations - including several that assume
    // income_verifications already exists. We can't rename this migration to
    // fix its ordering because staging/production already recorded it as
    // executed under this exact name; instead EnsureIncomeVerificationsTable
    // (20251211060000) creates the table at the chronologically-correct spot
    // for fresh databases, and this migration is made fully idempotent so it
    // safely no-ops whenever/wherever it actually runs.
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='income_verifications' AND xtype='U')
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
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_income_verifications_application_id' AND object_id = OBJECT_ID('income_verifications'))
      CREATE INDEX IX_income_verifications_application_id ON income_verifications(application_id)
    `);

    // Create index on status for filtering
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_income_verifications_status' AND object_id = OBJECT_ID('income_verifications'))
      CREATE INDEX IX_income_verifications_status ON income_verifications(status)
    `);

    // Add income_type dropdown values (uq_dropdown_category_value would reject re-inserts)
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM dropdown_values WHERE category = 'income_type' AND value = 'salary')
      INSERT INTO dropdown_values (category, value, label, is_active, sort_order)
      VALUES ('income_type', 'salary', 'Fixed Salary (3-month statement required)', 1, 1)
    `);
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM dropdown_values WHERE category = 'income_type' AND value = 'commission')
      INSERT INTO dropdown_values (category, value, label, is_active, sort_order)
      VALUES ('income_type', 'commission', 'Commission/Variable Income (6-month statement required)', 1, 2)
    `);

    console.log('[Migration] Created income_verifications table and indexes (idempotent)');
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

