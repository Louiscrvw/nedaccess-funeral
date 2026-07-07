import { MigrationInterface, QueryRunner } from 'typeorm';

export class SeedAccreditationCheckSetting20260707000001 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'accreditation_check_enabled')
      BEGIN
        INSERT INTO system_settings (setting_key, setting_value, value_type, category, description, is_sensitive)
        VALUES (
          'accreditation_check_enabled',
          'false',
          'boolean',
          'feature_flags',
          'Enable Nedbank broker accreditation check before showing funeral products (funeral_cover_tcs, funeral_fixed). Set to true once the Nedbank production API is ready.',
          0
        )
      END
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM system_settings WHERE setting_key = 'accreditation_check_enabled'`);
  }
}
