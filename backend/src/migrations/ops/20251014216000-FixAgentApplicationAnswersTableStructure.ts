import { MigrationInterface, QueryRunner } from 'typeorm';

export class FixAgentApplicationAnswersTableStructure20251014216000 implements MigrationInterface {
  name = 'FixAgentApplicationAnswersTableStructure20251014216000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Drop the existing agent_application_answers table and recreate it with the correct structure
    await queryRunner.query(`
      IF OBJECT_ID('agent_application_answers','U') IS NOT NULL
      BEGIN
        DROP TABLE agent_application_answers;
      END
    `);

    // Create agent_application_answers table with the correct structure from old database
    await queryRunner.query(`
      CREATE TABLE agent_application_answers (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        application_id BIGINT NOT NULL,
        field_key NVARCHAR(200) NOT NULL,
        field_value NVARCHAR(MAX) NOT NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )
    `);

    // Create indexes
    await queryRunner.query(`CREATE INDEX idx_agent_application_answers_application_id ON agent_application_answers (application_id)`);
    await queryRunner.query(`CREATE INDEX idx_agent_application_answers_field_key ON agent_application_answers (field_key)`);

    console.log('✅ Recreated agent_application_answers table with correct structure');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop the table
    await queryRunner.query(`
      IF OBJECT_ID('agent_application_answers','U') IS NOT NULL
      BEGIN
        DROP TABLE agent_application_answers;
      END
    `);

    // Recreate with the old structure (from CreateCoreDataTables)
    await queryRunner.query(`
      CREATE TABLE agent_application_answers (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        application_id BIGINT NOT NULL,
        field_key NVARCHAR(100) NOT NULL,
        field_value NVARCHAR(MAX) NOT NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_agent_application_answers_application FOREIGN KEY (application_id) REFERENCES agent_applications(id) ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`CREATE INDEX idx_agent_application_answers_application_id ON agent_application_answers (application_id)`);

    console.log('✅ Reverted agent_application_answers table to old structure');
  }
}
