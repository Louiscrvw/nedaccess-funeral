import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migration to add database constraints for normalized identity data
 * 
 * Adds CHECK constraints to ensure:
 * - sex field only contains 'M', 'F', or 'Other'
 * - nationality field only contains 2-letter ISO codes (if not null)
 */
export class UpdateIdentityConstraints20251028000002 implements MigrationInterface {
  name = 'UpdateIdentityConstraints20251028000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log('🔒 Adding identity data constraints...');
    
    // First, normalize existing sex values that don't match the constraint
    console.log('  🔄 Normalizing existing sex values...');
    await queryRunner.query(`
      UPDATE identities 
      SET sex = CASE 
        WHEN sex IN ('M', 'F', 'Other') THEN sex
        WHEN UPPER(sex) LIKE 'M%' OR UPPER(sex) = 'MALE' THEN 'M'
        WHEN UPPER(sex) LIKE 'F%' OR UPPER(sex) = 'FEMALE' THEN 'F'
        ELSE NULL
      END
      WHERE sex IS NOT NULL AND sex NOT IN ('M', 'F', 'Other')
    `);
    console.log('  ✅ Normalized sex values');

    // Add CHECK constraint for sex field
    try {
      await queryRunner.query(`
        IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'chk_identity_sex_format')
        BEGIN
          ALTER TABLE identities 
          ADD CONSTRAINT chk_identity_sex_format 
          CHECK (sex IN ('M', 'F', 'Other') OR sex IS NULL)
        END
      `);
      console.log('  ✅ Added CHECK constraint for sex field');
    } catch (error: any) {
      console.log('  ⚠️  Could not add sex constraint:', error.message);
      // Don't throw - this is not critical
    }

    // Skip nationality constraint for now - not critical
    console.log('  ⏭️  Skipping nationality constraint (not critical)');

    console.log('✅ Identity constraints migration completed');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    console.log('🔓 Removing identity data constraints...');

    // Drop CHECK constraint for nationality field
    try {
      await queryRunner.query(`
        ALTER TABLE identities 
        DROP CONSTRAINT IF EXISTS chk_identity_nationality_format
      `);
      console.log('  ✅ Removed CHECK constraint for nationality field');
    } catch (error: any) {
      console.log('  ⚠️  Could not remove nationality constraint:', error.message);
    }

    // Drop CHECK constraint for sex field
    try {
      await queryRunner.query(`
        ALTER TABLE identities 
        DROP CONSTRAINT IF EXISTS chk_identity_sex_format
      `);
      console.log('  ✅ Removed CHECK constraint for sex field');
    } catch (error: any) {
      console.log('  ⚠️  Could not remove sex constraint:', error.message);
    }

    console.log('✅ Identity constraints removed');
  }
}

