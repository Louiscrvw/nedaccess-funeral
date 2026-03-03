import { MigrationInterface, QueryRunner } from 'typeorm';

export class NormalizeResidenceStatusValues20260227000001 implements MigrationInterface {
  name = 'NormalizeResidenceStatusValues20260227000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Remove CM (Common Monetary Area) and AP (Affected Persons) from dropdown_values
    await queryRunner.query(`
      DELETE FROM dropdown_values
      WHERE category = 'residence_status' AND value IN ('CM', 'AP')
    `);
    console.log('[MIGRATION] Removed CM and AP from residence_status dropdown_values');

    // 2. Add WP (Work Permit) if not already present
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM dropdown_values WHERE category = 'residence_status' AND value = 'WP')
        INSERT INTO dropdown_values (category, value, label, is_active, sort_order)
        VALUES ('residence_status', 'WP', 'Work Permit', 1, 5)
    `);
    console.log('[MIGRATION] Added WP (Work Permit) to residence_status dropdown_values');

    // 3. Migrate existing verbose values in identities.residence_status to short codes
    await queryRunner.query(`UPDATE identities SET residence_status = 'C'  WHERE residence_status = 'CITIZEN'`);
    await queryRunner.query(`UPDATE identities SET residence_status = 'PR' WHERE residence_status = 'PERMANENT_RESIDENT'`);
    await queryRunner.query(`UPDATE identities SET residence_status = 'TR' WHERE residence_status = 'TEMPORARY_RESIDENT'`);
    await queryRunner.query(`UPDATE identities SET residence_status = 'WP' WHERE residence_status = 'WORK_PERMIT'`);
    await queryRunner.query(`UPDATE identities SET residence_status = 'TR' WHERE residence_status = 'VISITOR'`);
    console.log('[MIGRATION] Migrated identities.residence_status verbose codes to short codes');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Reverse: map short codes back to verbose codes in identities
    await queryRunner.query(`UPDATE identities SET residence_status = 'CITIZEN'             WHERE residence_status = 'C'`);
    await queryRunner.query(`UPDATE identities SET residence_status = 'PERMANENT_RESIDENT'  WHERE residence_status = 'PR'`);
    await queryRunner.query(`UPDATE identities SET residence_status = 'TEMPORARY_RESIDENT'  WHERE residence_status = 'TR'`);
    await queryRunner.query(`UPDATE identities SET residence_status = 'WORK_PERMIT'         WHERE residence_status = 'WP'`);
    console.log('[MIGRATION] Reverted identities.residence_status short codes to verbose codes');

    // Remove WP
    await queryRunner.query(`
      DELETE FROM dropdown_values WHERE category = 'residence_status' AND value = 'WP'
    `);

    // Re-insert CM and AP
    await queryRunner.query(`
      INSERT INTO dropdown_values (category, value, label, is_active, sort_order) VALUES
      ('residence_status', 'CM', 'Common Monetary Area', 1, 5),
      ('residence_status', 'AP', 'Affected Persons', 1, 6)
    `);
    console.log('[MIGRATION] Restored CM and AP to residence_status dropdown_values');
  }
}
