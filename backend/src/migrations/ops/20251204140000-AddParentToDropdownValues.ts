import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddParentToDropdownValues1733320800000 implements MigrationInterface {
  name = 'AddParentToDropdownValues1733320800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add parent_category column to support hierarchical/dependent dropdowns
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM sys.columns 
        WHERE object_id = OBJECT_ID('dropdown_values') AND name = 'parent_category'
      )
      ALTER TABLE dropdown_values ADD parent_category NVARCHAR(120) NULL
    `);

    // Add parent_value column to link child options to parent values
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM sys.columns 
        WHERE object_id = OBJECT_ID('dropdown_values') AND name = 'parent_value'
      )
      ALTER TABLE dropdown_values ADD parent_value NVARCHAR(120) NULL
    `);

    // Create index for efficient parent-based lookups
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_dropdown_parent')
      CREATE INDEX idx_dropdown_parent ON dropdown_values (parent_category, parent_value)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop index first
    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_dropdown_parent')
      DROP INDEX idx_dropdown_parent ON dropdown_values
    `);

    // Drop parent_value column
    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM sys.columns 
        WHERE object_id = OBJECT_ID('dropdown_values') AND name = 'parent_value'
      )
      ALTER TABLE dropdown_values DROP COLUMN parent_value
    `);

    // Drop parent_category column
    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM sys.columns 
        WHERE object_id = OBJECT_ID('dropdown_values') AND name = 'parent_category'
      )
      ALTER TABLE dropdown_values DROP COLUMN parent_category
    `);
  }
}

