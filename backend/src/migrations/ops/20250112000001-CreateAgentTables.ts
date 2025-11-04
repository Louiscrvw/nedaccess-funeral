import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAgentTables20250112000001 implements MigrationInterface {
  name = 'CreateAgentTables20250112000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Create agent_clients table
    await queryRunner.query(`
      CREATE TABLE agent_clients (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        agent_id BIGINT NOT NULL,
        client_name NVARCHAR(200) NOT NULL,
        client_email NVARCHAR(255) NOT NULL,
        client_phone NVARCHAR(20) NULL,
        client_id_number NVARCHAR(100) NULL,
        notes NVARCHAR(500) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_agent_client_agent FOREIGN KEY (agent_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);

    // Create unique index for agent-client email combination
    await queryRunner.query(`CREATE UNIQUE INDEX uq_agent_client_email ON agent_clients (agent_id, client_email)`);

    // Create agent_form_definitions table
    await queryRunner.query(`
      CREATE TABLE agent_form_definitions (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        product_id BIGINT NOT NULL,
        version INT NOT NULL DEFAULT 1,
        json_schema NVARCHAR(MAX) NOT NULL,
        is_active BIT NOT NULL DEFAULT 1,
        title NVARCHAR(200) NULL,
        description NVARCHAR(1000) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_agent_form_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
      )
    `);

    // Create unique index for product-version combination
    await queryRunner.query(`CREATE UNIQUE INDEX uq_agent_form_product_version ON agent_form_definitions (product_id, version)`);
    await queryRunner.query(`CREATE INDEX idx_agent_form_active ON agent_form_definitions (is_active)`);

    // Create agent_applications table
    await queryRunner.query(`
      CREATE TABLE agent_applications (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        agent_id BIGINT NOT NULL,
        client_id BIGINT NOT NULL,
        product_id BIGINT NOT NULL,
        form_definition_id BIGINT NOT NULL,
        status NVARCHAR(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','SUBMITTED','APPROVED','REJECTED')),
        submitted_at DATETIME2 NULL,
        rejection_reason NVARCHAR(1000) NULL,
        notes NVARCHAR(500) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_agent_app_agent FOREIGN KEY (agent_id) REFERENCES users(id) ON DELETE CASCADE,
        -- Avoid multiple cascade paths to users via agent_clients → agent_applications
        CONSTRAINT fk_agent_app_client FOREIGN KEY (client_id) REFERENCES agent_clients(id) ON DELETE NO ACTION,
        -- Avoid multiple cascade paths to products via agent_form_definitions(product_id)
        CONSTRAINT fk_agent_app_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE NO ACTION,
        -- Break cascade path via agent_form_definitions(product_id)
        CONSTRAINT fk_agent_app_form FOREIGN KEY (form_definition_id) REFERENCES agent_form_definitions(id) ON DELETE NO ACTION
      )
    `);

    // Create indexes for agent_applications
    await queryRunner.query(`CREATE INDEX idx_agent_app_agent ON agent_applications (agent_id, created_at)`);
    await queryRunner.query(`CREATE INDEX idx_agent_app_client ON agent_applications (client_id, status)`);
    await queryRunner.query(`CREATE INDEX idx_agent_app_status ON agent_applications (status)`);

    // Create agent_application_answers table
    await queryRunner.query(`
      CREATE TABLE agent_application_answers (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        application_id BIGINT NOT NULL,
        field_key NVARCHAR(100) NOT NULL,
        field_value NVARCHAR(MAX) NOT NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_agent_answer_app FOREIGN KEY (application_id) REFERENCES agent_applications(id) ON DELETE CASCADE
      )
    `);

    // Create unique index for application-field combination
    await queryRunner.query(`CREATE UNIQUE INDEX uq_agent_answer_field ON agent_application_answers (application_id, field_key)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop tables in reverse order
    await queryRunner.query(`DROP TABLE IF EXISTS agent_application_answers`);
    await queryRunner.query(`DROP TABLE IF EXISTS agent_applications`);
    await queryRunner.query(`DROP TABLE IF EXISTS agent_form_definitions`);
    await queryRunner.query(`DROP TABLE IF EXISTS agent_clients`);
  }
}
