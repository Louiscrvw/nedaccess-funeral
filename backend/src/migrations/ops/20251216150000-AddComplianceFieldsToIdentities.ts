import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddComplianceFieldsToIdentities20251216150000 implements MigrationInterface {
  name = 'AddComplianceFieldsToIdentities20251216150000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log('[MIGRATION] Adding compliance fields to identities table...');

    // Add has_multiple_citizenships column
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM sys.columns
        WHERE object_id = OBJECT_ID('identities') AND name = 'has_multiple_citizenships'
      )
      ALTER TABLE identities ADD has_multiple_citizenships BIT NULL
    `);

    // Add is_us_citizen column
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM sys.columns
        WHERE object_id = OBJECT_ID('identities') AND name = 'is_us_citizen'
      )
      ALTER TABLE identities ADD is_us_citizen BIT NULL
    `);

    // Add has_foreign_tax_obligations column
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM sys.columns
        WHERE object_id = OBJECT_ID('identities') AND name = 'has_foreign_tax_obligations'
      )
      ALTER TABLE identities ADD has_foreign_tax_obligations BIT NULL
    `);

    // Add compliance_details column
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM sys.columns
        WHERE object_id = OBJECT_ID('identities') AND name = 'compliance_details'
      )
      ALTER TABLE identities ADD compliance_details NVARCHAR(1000) NULL
    `);

    console.log('[MIGRATION] ✅ Added compliance fields to identities table');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    console.log('[MIGRATION] Removing compliance fields from identities table...');

    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM sys.columns
        WHERE object_id = OBJECT_ID('identities') AND name = 'compliance_details'
      )
      ALTER TABLE identities DROP COLUMN compliance_details
    `);

    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM sys.columns
        WHERE object_id = OBJECT_ID('identities') AND name = 'has_foreign_tax_obligations'
      )
      ALTER TABLE identities DROP COLUMN has_foreign_tax_obligations
    `);

    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM sys.columns
        WHERE object_id = OBJECT_ID('identities') AND name = 'is_us_citizen'
      )
      ALTER TABLE identities DROP COLUMN is_us_citizen
    `);

    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM sys.columns
        WHERE object_id = OBJECT_ID('identities') AND name = 'has_multiple_citizenships'
      )
      ALTER TABLE identities DROP COLUMN has_multiple_citizenships
    `);

    console.log('[MIGRATION] ✅ Removed compliance fields from identities table');
  }
}

