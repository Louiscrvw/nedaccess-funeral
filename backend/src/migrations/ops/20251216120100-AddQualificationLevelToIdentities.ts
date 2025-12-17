import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddQualificationLevelToIdentities20251216120100 implements MigrationInterface {
  name = 'AddQualificationLevelToIdentities20251216120100';

  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log('[MIGRATION] Adding qualification_level column to identities table...');

    // Add qualification_level column
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM sys.columns
        WHERE object_id = OBJECT_ID('identities') AND name = 'qualification_level'
      )
      ALTER TABLE identities ADD qualification_level NVARCHAR(50) NULL
    `);

    // Add check constraint for valid values
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM sys.check_constraints 
        WHERE name = 'chk_identity_qualification_level'
      )
      ALTER TABLE identities 
      ADD CONSTRAINT chk_identity_qualification_level 
      CHECK (qualification_level IN ('QUALIFIED', 'SEMI_QUALIFIED', 'UNQUALIFIED', 'PENDING_ASSESSMENT') OR qualification_level IS NULL)
    `);

    console.log('[MIGRATION] ✅ Added qualification_level column with check constraint');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    console.log('[MIGRATION] Removing qualification_level from identities table...');

    // Drop check constraint
    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM sys.check_constraints 
        WHERE name = 'chk_identity_qualification_level'
      )
      ALTER TABLE identities DROP CONSTRAINT chk_identity_qualification_level
    `);

    // Drop column
    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM sys.columns
        WHERE object_id = OBJECT_ID('identities') AND name = 'qualification_level'
      )
      ALTER TABLE identities DROP COLUMN qualification_level
    `);

    console.log('[MIGRATION] ✅ Removed qualification_level column');
  }
}

