import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddApplicationCorrectionCount20260422000001 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT 1 FROM sys.columns
        WHERE object_id = OBJECT_ID('applications') AND name = 'correction_count'
      )
        ALTER TABLE applications
        ADD correction_count INT NOT NULL CONSTRAINT DF_applications_correction_count DEFAULT 0
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'max_correction_cycles')
        INSERT INTO system_settings (setting_key, setting_value, value_type, description, category)
        VALUES (
          'max_correction_cycles',
          '3',
          'number',
          'Maximum number of times an application may be sent back for corrections (PENDING_CORRECTION). Once the limit is reached, the user/agent cannot resubmit until an admin cancels the application or overrides the limit. Counter increments on every transition into PENDING_CORRECTION.',
          'application_settings'
        )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM system_settings WHERE setting_key = 'max_correction_cycles'
    `);

    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM sys.columns
        WHERE object_id = OBJECT_ID('applications') AND name = 'correction_count'
      )
      BEGIN
        IF EXISTS (
          SELECT 1 FROM sys.default_constraints WHERE name = 'DF_applications_correction_count'
        )
          ALTER TABLE applications DROP CONSTRAINT DF_applications_correction_count;
        ALTER TABLE applications DROP COLUMN correction_count;
      END
    `);
  }
}
