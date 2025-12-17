import { MigrationInterface, QueryRunner } from 'typeorm';

export class UpdateQualificationLevelValues20251216120200 implements MigrationInterface {
  name = 'UpdateQualificationLevelValues20251216120200';

  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log('[MIGRATION] Updating qualification_level check constraint...');

    // Drop old check constraint
    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM sys.check_constraints 
        WHERE name = 'chk_identity_qualification_level'
      )
      ALTER TABLE identities DROP CONSTRAINT chk_identity_qualification_level
    `);

    // Clear any existing incompatible values (set to NULL)
    await queryRunner.query(`
      UPDATE identities 
      SET qualification_level = NULL 
      WHERE qualification_level IS NOT NULL
    `);
    console.log('[MIGRATION] Cleared existing qualification_level values');

    // Add new check constraint with updated values
    await queryRunner.query(`
      ALTER TABLE identities 
      ADD CONSTRAINT chk_identity_qualification_level 
      CHECK (qualification_level IN ('Graduate', 'Other', 'Postgraduate degree (Other)', 'Postgraduate degree in a specialised field') OR qualification_level IS NULL)
    `);

    console.log('[MIGRATION] ✅ Updated qualification_level check constraint with new values');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    console.log('[MIGRATION] Reverting qualification_level check constraint...');

    // Drop new check constraint
    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM sys.check_constraints 
        WHERE name = 'chk_identity_qualification_level'
      )
      ALTER TABLE identities DROP CONSTRAINT chk_identity_qualification_level
    `);

    // Restore old check constraint
    await queryRunner.query(`
      ALTER TABLE identities 
      ADD CONSTRAINT chk_identity_qualification_level 
      CHECK (qualification_level IN ('QUALIFIED', 'SEMI_QUALIFIED', 'UNQUALIFIED', 'PENDING_ASSESSMENT') OR qualification_level IS NULL)
    `);

    console.log('[MIGRATION] ✅ Reverted qualification_level check constraint');
  }
}

