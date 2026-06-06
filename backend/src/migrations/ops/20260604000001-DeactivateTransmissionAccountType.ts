import { MigrationInterface, QueryRunner } from 'typeorm';

export class DeactivateTransmissionAccountType20260604000001 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE dropdown_values
      SET is_active = 0
      WHERE LOWER(value) = 'transmission'
        AND category IN ('account_type', 'account_types')
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE dropdown_values
      SET is_active = 1
      WHERE LOWER(value) = 'transmission'
        AND category IN ('account_type', 'account_types')
    `);
  }
}
