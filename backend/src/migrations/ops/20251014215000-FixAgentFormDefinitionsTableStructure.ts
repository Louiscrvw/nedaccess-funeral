import { MigrationInterface, QueryRunner } from 'typeorm';

export class FixAgentFormDefinitionsTableStructure20251014215000 implements MigrationInterface {
  name = 'FixAgentFormDefinitionsTableStructure20251014215000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // First, let's check if there are any foreign key constraints referencing agent_form_definitions
    const constraints = await queryRunner.query(`
      SELECT fk.name AS constraint_name, tp.name AS parent_table
      FROM sys.foreign_keys fk 
      INNER JOIN sys.tables tp ON fk.parent_object_id = tp.object_id 
      INNER JOIN sys.tables tr ON fk.referenced_object_id = tr.object_id 
      WHERE tr.name = 'agent_form_definitions'
    `);

    console.log('Found foreign key constraints:', constraints);

    // Drop all foreign key constraints that reference agent_form_definitions
    for (const constraint of constraints) {
      await queryRunner.query(`
        ALTER TABLE ${constraint.parent_table} DROP CONSTRAINT ${constraint.constraint_name}
      `);
      console.log(`Dropped constraint ${constraint.constraint_name} from ${constraint.parent_table}`);
    }

    // Now drop the agent_form_definitions table
    await queryRunner.query(`
      IF OBJECT_ID('agent_form_definitions','U') IS NOT NULL
      BEGIN
        DROP TABLE agent_form_definitions;
      END
    `);

    // Create agent_form_definitions table with the correct structure from old database
    await queryRunner.query(`
      CREATE TABLE agent_form_definitions (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        product_id BIGINT NOT NULL,
        version INT NOT NULL DEFAULT 1,
        json_schema NVARCHAR(MAX) NOT NULL,
        is_active BIT NOT NULL DEFAULT 1,
        title NVARCHAR(400) NULL,
        description NVARCHAR(2000) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )
    `);

    // Create indexes
    await queryRunner.query(`CREATE INDEX idx_agent_form_definitions_product_id ON agent_form_definitions (product_id)`);
    await queryRunner.query(`CREATE INDEX idx_agent_form_definitions_version ON agent_form_definitions (version)`);

    console.log('✅ Recreated agent_form_definitions table with correct structure');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop the table
    await queryRunner.query(`
      IF OBJECT_ID('agent_form_definitions','U') IS NOT NULL
      BEGIN
        DROP TABLE agent_form_definitions;
      END
    `);

    // Recreate with the old structure (from CreateCoreDataTables)
    await queryRunner.query(`
      CREATE TABLE agent_form_definitions (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        product_id BIGINT NOT NULL,
        version INT NOT NULL DEFAULT 1,
        json_schema NVARCHAR(MAX) NOT NULL,
        is_active BIT NOT NULL DEFAULT 1,
        title NVARCHAR(255) NULL,
        description NVARCHAR(1000) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_agent_form_definitions_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`CREATE INDEX idx_agent_form_definitions_product_id ON agent_form_definitions (product_id)`);

    console.log('✅ Reverted agent_form_definitions table to old structure');
  }
}
