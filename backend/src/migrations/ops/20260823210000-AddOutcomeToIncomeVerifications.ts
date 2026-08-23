import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the bounce/continue routing outcome to income_verifications and
 * seeds the configurable bounce-variance threshold used to classify it.
 *
 * outcome values: CLEAR | CONTINUE_FLAGGED | BOUNCE | ERROR (see
 * incomeVerificationRouting.ts). NULL on pre-existing rows — no backfill.
 */
export class AddOutcomeToIncomeVerifications20260823210000 implements MigrationInterface {

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('income_verifications') AND name = 'outcome'
      )
      ALTER TABLE income_verifications
      ADD outcome NVARCHAR(20) NULL
    `);

    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT 1 FROM sys.indexes WHERE name = 'IX_income_verifications_application_outcome' AND object_id = OBJECT_ID('income_verifications')
      )
      CREATE INDEX IX_income_verifications_application_outcome ON income_verifications(application_id, outcome)
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'income_verification_bounce_variance_percent')
      BEGIN
        INSERT INTO system_settings (setting_key, setting_value, value_type, category, description, is_sensitive)
        VALUES (
          'income_verification_bounce_variance_percent',
          '200',
          'number',
          'income_verification',
          'Income variance percent above which a verification is bounce-class (goes to Pending Corrections) rather than continue-class (flagged, keeps flowing to RPA/credit)',
          0
        )
      END
    `);

    console.log('[Migration] Added income_verifications.outcome column + index, seeded income_verification_bounce_variance_percent (200)');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM system_settings WHERE setting_key = 'income_verification_bounce_variance_percent'
    `);

    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM sys.indexes WHERE name = 'IX_income_verifications_application_outcome' AND object_id = OBJECT_ID('income_verifications')
      )
      DROP INDEX IX_income_verifications_application_outcome ON income_verifications
    `);

    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('income_verifications') AND name = 'outcome'
      )
      ALTER TABLE income_verifications
      DROP COLUMN outcome
    `);
  }
}
