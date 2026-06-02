import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Seeds the family package relationship type options into dropdown_values.
 * These are used by the family_package_members repeater to populate the
 * "Relationship type" dropdown, split by category (spouse/child) and gender (male/female).
 *
 * Category keys:
 *   family_package_spouse_male   → Husband, Common-law Partner
 *   family_package_spouse_female → Wife, Common-law Partner
 *   family_package_child_male    → Son, Step Son, Grandson, Legally Adopted Son, Customary Adopted Son
 *   family_package_child_female  → Daughter, Step Daughter, Grand Daughter, Legally Adopted Daughter, Customary Adopted Daughter
 */
export class AddFamilyPackageRelationOptions20260601000002 implements MigrationInterface {
  name = 'AddFamilyPackageRelationOptions20260601000002';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM dropdown_values WHERE category = 'family_package_spouse_male')
      INSERT INTO dropdown_values (category, value, label, is_active, sort_order) VALUES
        ('family_package_spouse_male', '1',          'Husband',            1, 1),
        ('family_package_spouse_male', '1000000006', 'Common-law Partner', 1, 2)
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM dropdown_values WHERE category = 'family_package_spouse_female')
      INSERT INTO dropdown_values (category, value, label, is_active, sort_order) VALUES
        ('family_package_spouse_female', '2',          'Wife',               1, 1),
        ('family_package_spouse_female', '1000000006', 'Common-law Partner', 1, 2)
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM dropdown_values WHERE category = 'family_package_child_male')
      INSERT INTO dropdown_values (category, value, label, is_active, sort_order) VALUES
        ('family_package_child_male', '5',          'Son',                   1, 1),
        ('family_package_child_male', '13',         'Step Son',              1, 2),
        ('family_package_child_male', '19',         'Grandson',              1, 3),
        ('family_package_child_male', '103',        'Legally Adopted Son',   1, 4),
        ('family_package_child_male', '1000000005', 'Customary Adopted Son', 1, 5)
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM dropdown_values WHERE category = 'family_package_child_female')
      INSERT INTO dropdown_values (category, value, label, is_active, sort_order) VALUES
        ('family_package_child_female', '6',          'Daughter',                   1, 1),
        ('family_package_child_female', '14',         'Step Daughter',              1, 2),
        ('family_package_child_female', '20',         'Grand Daughter',             1, 3),
        ('family_package_child_female', '102',        'Legally Adopted Daughter',   1, 4),
        ('family_package_child_female', '1000000004', 'Customary Adopted Daughter', 1, 5)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM dropdown_values
      WHERE category IN (
        'family_package_spouse_male',
        'family_package_spouse_female',
        'family_package_child_male',
        'family_package_child_female'
      )
    `);
  }
}
