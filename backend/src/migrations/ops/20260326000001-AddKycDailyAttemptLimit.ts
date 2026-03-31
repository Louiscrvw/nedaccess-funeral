import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddKycDailyAttemptLimit20260326000001 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'kyc_daily_attempt_limit')
        INSERT INTO system_settings (setting_key, setting_value, value_type, description, category)
        VALUES (
          'kyc_daily_attempt_limit',
          '10',
          'number',
          'Maximum number of KYC verification attempts a client may make within any rolling 24-hour window. Only sessions that were actually submitted for processing (PROCESSING, FAILED, PASSED, PENDING_REVIEW) count toward this limit. Abandoned or expired sessions are excluded.',
          'kyc_settings'
        )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM system_settings WHERE setting_key = 'kyc_daily_attempt_limit'
    `);
  }
}
