import { MigrationInterface, QueryRunner } from 'typeorm';

export class FixAgentApplicationsTableStructure20251014215500 implements MigrationInterface {
  name = 'FixAgentApplicationsTableStructure20251014215500'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // First, let's check if there are any foreign key constraints referencing agent_applications
    const constraints = await queryRunner.query(`
      SELECT fk.name AS constraint_name, tp.name AS parent_table
      FROM sys.foreign_keys fk 
      INNER JOIN sys.tables tp ON fk.parent_object_id = tp.object_id 
      INNER JOIN sys.tables tr ON fk.referenced_object_id = tr.object_id 
      WHERE tr.name = 'agent_applications'
    `);

    console.log('Found foreign key constraints:', constraints);

    // Drop all foreign key constraints that reference agent_applications
    for (const constraint of constraints) {
      await queryRunner.query(`
        ALTER TABLE ${constraint.parent_table} DROP CONSTRAINT ${constraint.constraint_name}
      `);
      console.log(`Dropped constraint ${constraint.constraint_name} from ${constraint.parent_table}`);
    }

    // Now drop the agent_applications table
    await queryRunner.query(`
      IF OBJECT_ID('agent_applications','U') IS NOT NULL
      BEGIN
        DROP TABLE agent_applications;
      END
    `);

    // Create agent_applications table with the correct structure from old database
    await queryRunner.query(`
      CREATE TABLE agent_applications (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        agent_id BIGINT NOT NULL,
        client_id BIGINT NOT NULL,
        product_id BIGINT NOT NULL,
        form_definition_id BIGINT NOT NULL,
        status NVARCHAR(40) NOT NULL DEFAULT 'DRAFT',
        submitted_at DATETIME2 NULL,
        rejection_reason NVARCHAR(2000) NULL,
        notes NVARCHAR(1000) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )
    `);

    // Create indexes
    await queryRunner.query(`CREATE INDEX idx_agent_applications_agent_id ON agent_applications (agent_id)`);
    await queryRunner.query(`CREATE INDEX idx_agent_applications_client_id ON agent_applications (client_id)`);
    await queryRunner.query(`CREATE INDEX idx_agent_applications_product_id ON agent_applications (product_id)`);
    await queryRunner.query(`CREATE INDEX idx_agent_applications_status ON agent_applications (status)`);

    console.log('✅ Recreated agent_applications table with correct structure');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop the table
    await queryRunner.query(`
      IF OBJECT_ID('agent_applications','U') IS NOT NULL
      BEGIN
        DROP TABLE agent_applications;
      END
    `);

    // Recreate with the old structure (from CreateCoreDataTables)
    await queryRunner.query(`
      CREATE TABLE agent_applications (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        agent_id BIGINT NOT NULL,
        client_id BIGINT NOT NULL,
        product_id BIGINT NOT NULL,
        form_definition_id BIGINT NOT NULL,
        status NVARCHAR(20) NOT NULL DEFAULT 'DRAFT',
        submitted_at DATETIME2 NULL,
        rejection_reason NVARCHAR(500) NULL,
        notes NVARCHAR(500) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_agent_applications_agent FOREIGN KEY (agent_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_agent_applications_client FOREIGN KEY (client_id) REFERENCES agent_clients(id) ON DELETE CASCADE,
        CONSTRAINT fk_agent_applications_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
        CONSTRAINT fk_agent_applications_form FOREIGN KEY (form_definition_id) REFERENCES agent_form_definitions(id) ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`CREATE INDEX idx_agent_applications_agent_id ON agent_applications (agent_id)`);

    console.log('✅ Reverted agent_applications table to old structure');
  }
}
