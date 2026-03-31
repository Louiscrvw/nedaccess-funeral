import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddKycDefaultEmailSetting20260319000001 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'kyc_default_email_base')
        INSERT INTO system_settings (setting_key, setting_value, value_type, description, category)
        VALUES (
          'kyc_default_email_base',
          'info@nedbank.com.na',
          'string',
          'Base email used to generate alias emails for clients without an email address during agent KYC onboarding (e.g. info+203@nedbank.com.na)',
          'kyc'
        )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM system_settings WHERE setting_key = 'kyc_default_email_base'
    `);
  }
}
