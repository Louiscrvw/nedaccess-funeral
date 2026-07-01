import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPrimeRateSystemSetting20260629000001 implements MigrationInterface {
  name = 'AddPrimeRateSystemSetting20260629000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      INSERT INTO system_settings (
        setting_key,
        setting_value,
        value_type,
        category,
        description,
        is_sensitive
      )
      VALUES (
        'prime_rate',
        '11.25',
        'number',
        'financial_settings',
        'Bank of Namibia prime lending rate (%). Used to calculate vehicle finance interest rate options.',
        0
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM system_settings WHERE setting_key = 'prime_rate'
    `);
  }
}
