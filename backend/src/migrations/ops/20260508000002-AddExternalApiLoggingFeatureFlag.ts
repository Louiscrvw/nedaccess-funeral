import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddExternalApiLoggingFeatureFlag20260508000002 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'external_api_logging_enabled')
      BEGIN
        INSERT INTO system_settings (setting_key, setting_value, value_type, category, description, is_sensitive)
        VALUES (
          'external_api_logging_enabled',
          'false',
          'boolean',
          'feature_flags',
          'Enable logging of outbound external API calls (Nedbank Funeral only) to the logs database',
          0
        )
      END
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM system_settings WHERE setting_key = 'external_api_logging_enabled'`);
  }
}

