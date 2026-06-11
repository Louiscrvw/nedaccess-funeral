import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddLetshegoBankAndBranch1749600000000 implements MigrationInterface {
  name = 'AddLetshegoBankAndBranch1749600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM dropdown_values WHERE category = 'bank_name' AND value = 'Letshego')
      BEGIN
        INSERT INTO dropdown_values (category, value, label, is_active, sort_order, parent_category, parent_value)
        VALUES ('bank_name', 'Letshego', 'Letshego', 1, 6, NULL, NULL)
      END
    `);

    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT 1 FROM dropdown_values
        WHERE category = 'bank_branch' AND value = '881001' AND parent_value = 'Letshego'
      )
      BEGIN
        INSERT INTO dropdown_values (category, value, label, is_active, sort_order, parent_category, parent_value)
        VALUES ('bank_branch', '881001', 'Letshego Universal (881001)', 1, 1, 'bank_name', 'Letshego')
      END
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM dropdown_values WHERE category = 'bank_branch' AND parent_value = 'Letshego'
    `);
    await queryRunner.query(`
      DELETE FROM dropdown_values WHERE category = 'bank_name' AND value = 'Letshego'
    `);
  }
}
