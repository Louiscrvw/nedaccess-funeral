import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * CreateIncomeVerificationTable20251202120000 (i.e.
 * CreateIncomeVerificationTable1733140800000) was written with a raw
 * epoch-ms class-name suffix instead of this codebase's usual
 * YYYYMMDDHHMMSS-as-number convention. TypeORM sorts/schedules migrations by
 * the numeric value of the last 13 characters of the class name, so that
 * migration's effective timestamp (1733140800000) is far larger than every
 * other migration's - meaning on a database migrated from scratch, TypeORM
 * runs it dead last instead of in its intended chronological slot, well
 * after migrations that assume income_verifications already exists (e.g.
 * AddTransactionDataToIncomeVerifications20251211070000).
 *
 * We can't just rename that migration to fix its ordering, because
 * staging/production already recorded it as executed under its exact
 * current name - renaming it would make TypeORM treat it as a brand new,
 * never-run migration next deploy and re-attempt CREATE TABLE there,
 * failing because the table already exists.
 *
 * So instead: this migration creates income_verifications (idempotently) at
 * the chronologically-correct spot for fresh databases, and
 * CreateIncomeVerificationTable1733140800000 itself was made idempotent so
 * it safely no-ops whenever it actually runs.
 */
export class EnsureIncomeVerificationsTableExists20251211060000 implements MigrationInterface {
  name = 'EnsureIncomeVerificationsTableExists20251211060000';

  public async up(queryRunner: QueryRunner): Promise<void> {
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

    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_income_verifications_application_id' AND object_id = OBJECT_ID('income_verifications'))
      CREATE INDEX IX_income_verifications_application_id ON income_verifications(application_id)
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_income_verifications_status' AND object_id = OBJECT_ID('income_verifications'))
      CREATE INDEX IX_income_verifications_status ON income_verifications(status)
    `);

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

    console.log('[Migration] Ensured income_verifications table exists (idempotent bootstrap)');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Intentionally a no-op: this migration only fills a gap for fresh
    // databases. Reverting income_verifications entirely is owned by
    // CreateIncomeVerificationTable1733140800000's down().
  }
}
