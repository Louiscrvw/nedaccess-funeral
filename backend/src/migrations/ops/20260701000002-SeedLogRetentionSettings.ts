import { MigrationInterface, QueryRunner } from 'typeorm';

export class SeedLogRetentionSettings20260701000002 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'log_retention_days_operational')
      BEGIN
        INSERT INTO system_settings (setting_key, setting_value, value_type, category, description, is_sensitive)
        VALUES (
          'log_retention_days_operational',
          '30',
          'number',
          'log_retention',
          'Number of days to retain operational API logs (external_api_call_logs, api_key_request_logs). Default: 30.',
          0
        )
      END
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'log_retention_days_audit')
      BEGIN
        INSERT INTO system_settings (setting_key, setting_value, value_type, category, description, is_sensitive)
        VALUES (
          'log_retention_days_audit',
          '90',
          'number',
          'log_retention',
          'Number of days to retain security/audit logs (audit_log). Default: 90.',
          0
        )
      END
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM system_settings WHERE setting_key IN ('log_retention_days_operational', 'log_retention_days_audit')`);
  }
}
