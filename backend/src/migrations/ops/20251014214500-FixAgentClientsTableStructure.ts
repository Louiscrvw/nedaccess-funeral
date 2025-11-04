import { MigrationInterface, QueryRunner } from 'typeorm';

export class FixAgentClientsTableStructure20251014214500 implements MigrationInterface {
  name = 'FixAgentClientsTableStructure20251014214500'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // First, let's check if there are any foreign key constraints referencing agent_clients
    const constraints = await queryRunner.query(`
      SELECT fk.name AS constraint_name, tp.name AS parent_table
      FROM sys.foreign_keys fk 
      INNER JOIN sys.tables tp ON fk.parent_object_id = tp.object_id 
      INNER JOIN sys.tables tr ON fk.referenced_object_id = tr.object_id 
      WHERE tr.name = 'agent_clients'
    `);

    console.log('Found foreign key constraints:', constraints);

    // Drop all foreign key constraints that reference agent_clients
    for (const constraint of constraints) {
      await queryRunner.query(`
        ALTER TABLE ${constraint.parent_table} DROP CONSTRAINT ${constraint.constraint_name}
      `);
      console.log(`Dropped constraint ${constraint.constraint_name} from ${constraint.parent_table}`);
    }

    // Now drop the agent_clients table
    await queryRunner.query(`
      IF OBJECT_ID('agent_clients','U') IS NOT NULL
      BEGIN
        DROP TABLE agent_clients;
      END
    `);

    // Create agent_clients table with the correct structure from old database
    await queryRunner.query(`
      CREATE TABLE agent_clients (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        agent_id BIGINT NOT NULL,
        client_name NVARCHAR(400) NOT NULL,
        client_email NVARCHAR(510) NOT NULL,
        client_phone NVARCHAR(40) NULL,
        client_id_number NVARCHAR(200) NULL,
        notes NVARCHAR(1000) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )
    `);

    // Create indexes
    await queryRunner.query(`CREATE INDEX idx_agent_clients_agent_id ON agent_clients (agent_id)`);
    await queryRunner.query(`CREATE INDEX idx_agent_clients_client_email ON agent_clients (client_email)`);

    console.log('✅ Recreated agent_clients table with correct structure');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop the table
    await queryRunner.query(`
      IF OBJECT_ID('agent_clients','U') IS NOT NULL
      BEGIN
        DROP TABLE agent_clients;
      END
    `);

    // Recreate with the old structure (from CreateCoreDataTables)
    await queryRunner.query(`
      CREATE TABLE agent_clients (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        agent_id BIGINT NOT NULL,
        client_name NVARCHAR(255) NOT NULL,
        client_email NVARCHAR(255) NOT NULL,
        client_phone NVARCHAR(20) NULL,
        client_id_number NVARCHAR(50) NULL,
        notes NVARCHAR(500) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_agent_clients_agent FOREIGN KEY (agent_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`CREATE INDEX idx_agent_clients_agent_id ON agent_clients (agent_id)`);

    console.log('✅ Reverted agent_clients table to old structure');
  }
}
