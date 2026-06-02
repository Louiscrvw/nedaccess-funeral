import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds cover_escalation_options dropdown values used by the funeral quote
 * builder to populate the annual cover escalation field for the main member
 * and each dependant row.
 */
export class AddCoverEscalationOptions20260601000001 implements MigrationInterface {
  name = 'AddCoverEscalationOptions20260601000001';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT 1 FROM dropdown_values
        WHERE category = 'cover_escalation_options' AND value = '0'
      )
      INSERT INTO dropdown_values (category, value, label, is_active, sort_order)
      VALUES
        ('cover_escalation_options', '0',  'No escalation (0%)', 1, 1),
        ('cover_escalation_options', '5',  '5% per year',        1, 2),
        ('cover_escalation_options', '10', '10% per year',       1, 3)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM dropdown_values WHERE category = 'cover_escalation_options'
    `);
  }
}
