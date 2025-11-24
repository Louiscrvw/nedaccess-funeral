import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAgentApplicationSectionAnswersTable20251123000001 implements MigrationInterface {
  name = 'CreateAgentApplicationSectionAnswersTable20251123000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Create agent_application_section_answers table (mirrors application_section_answers for agent apps)
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='agent_application_section_answers' AND xtype='U')
      CREATE TABLE agent_application_section_answers (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        application_id BIGINT NOT NULL,
        section_key NVARCHAR(120) NOT NULL,
        section_data NVARCHAR(MAX) NOT NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_agent_section_answers_app FOREIGN KEY (application_id) REFERENCES agent_applications(id) ON DELETE CASCADE
      )
    `);

    // Create index for lookups
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_agent_section_app')
      CREATE INDEX idx_agent_section_app ON agent_application_section_answers (application_id)
    `);

    // Create unique index for application_id + section_key combination
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'uq_agent_section_app_key')
      CREATE UNIQUE INDEX uq_agent_section_app_key ON agent_application_section_answers (application_id, section_key)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop table
    await queryRunner.query(`DROP TABLE IF EXISTS agent_application_section_answers`);
  }
}

