import { MigrationInterface, QueryRunner } from 'typeorm';

export class SeedNedbankApiAlertEmailsSetting20260701000001 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'nedbank_api_alert_emails')
      BEGIN
        INSERT INTO system_settings (setting_key, setting_value, value_type, category, description, is_sensitive)
        VALUES (
          'nedbank_api_alert_emails',
          '[]',
          'json',
          'monitoring',
          'Email addresses that receive alerts when a Nedbank API call returns an infrastructure error (e.g. R02 connection error). JSON array of strings.',
          0
        )
      END
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM system_settings WHERE setting_key = 'nedbank_api_alert_emails'`);
  }
}
