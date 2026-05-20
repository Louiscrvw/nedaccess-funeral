import { MigrationInterface, QueryRunner } from 'typeorm';

export class SeedNedbankApiEnvironmentSetting20260518000001 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'nedbank_api_environment')
      BEGIN
        INSERT INTO system_settings (setting_key, setting_value, value_type, category, description, is_sensitive)
        VALUES (
          'nedbank_api_environment',
          'QA',
          'string',
          'feature_flags',
          'Active Nedbank API environment for the Funeral Insurance service (QA or PRODUCTION)',
          0
        )
      END
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM system_settings WHERE setting_key = 'nedbank_api_environment'`);
  }
}
