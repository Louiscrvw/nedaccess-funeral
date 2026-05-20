import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddKycValidityDaysSetting20260518000002 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'kyc_validity_days')
      BEGIN
        INSERT INTO system_settings (setting_key, setting_value, value_type, category, description, is_sensitive)
        VALUES (
          'kyc_validity_days',
          '90',
          'number',
          'kyc_settings',
          'Number of days a passed KYC verification remains valid before the user must re-verify',
          0
        )
      END
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM system_settings WHERE setting_key = 'kyc_validity_days'`);
  }
}
