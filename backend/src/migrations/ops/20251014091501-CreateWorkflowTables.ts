import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateWorkflowTables20251014091501 implements MigrationInterface {
  name = 'CreateWorkflowTables20251014091501'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF OBJECT_ID('workflow_instances','U') IS NULL
      BEGIN
        CREATE TABLE workflow_instances (
          id INT IDENTITY(1,1) PRIMARY KEY,
          product_key NVARCHAR(100) NOT NULL,
          application_id BIGINT NULL, -- match applications.id (BIGINT)
          user_id NVARCHAR(255) NULL,
          current_state NVARCHAR(50) NOT NULL,
          context_json NVARCHAR(MAX) NULL,
          created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
          updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
          CONSTRAINT FK_workflow_application FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
        );
      END
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='UQ_workflow_app' AND object_id=OBJECT_ID('workflow_instances'))
        CREATE UNIQUE INDEX UQ_workflow_app ON workflow_instances(product_key, application_id) WHERE application_id IS NOT NULL;
    `);
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='UQ_workflow_user' AND object_id=OBJECT_ID('workflow_instances'))
        CREATE UNIQUE INDEX UQ_workflow_user ON workflow_instances(product_key, user_id) WHERE user_id IS NOT NULL;
    `);
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='idx_workflow_product_app' AND object_id=OBJECT_ID('workflow_instances'))
        CREATE INDEX idx_workflow_product_app ON workflow_instances(product_key, application_id);
    `);
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='idx_workflow_product_user' AND object_id=OBJECT_ID('workflow_instances'))
        CREATE INDEX idx_workflow_product_user ON workflow_instances(product_key, user_id);
    `);
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='idx_workflow_state' AND object_id=OBJECT_ID('workflow_instances'))
        CREATE INDEX idx_workflow_state ON workflow_instances(current_state);
    `);

    await queryRunner.query(`
      IF OBJECT_ID('workflow_events','U') IS NULL
      BEGIN
        CREATE TABLE workflow_events (
          id INT IDENTITY(1,1) PRIMARY KEY,
          workflow_instance_id INT NOT NULL,
          from_state NVARCHAR(50) NOT NULL,
          to_state NVARCHAR(50) NOT NULL,
          action NVARCHAR(50) NULL,
          actor_id NVARCHAR(255) NULL,
          actor_roles_json NVARCHAR(MAX) NULL,
          snapshot_json NVARCHAR(MAX) NULL,
          created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
          CONSTRAINT FK_workflow_event_instance FOREIGN KEY (workflow_instance_id) REFERENCES workflow_instances(id) ON DELETE CASCADE
        );
      END
    `);
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='idx_workflow_event_instance' AND object_id=OBJECT_ID('workflow_events'))
        CREATE INDEX idx_workflow_event_instance ON workflow_events(workflow_instance_id);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX idx_workflow_event_instance ON workflow_events;`);
    await queryRunner.query(`DROP TABLE workflow_events;`);
    await queryRunner.query(`DROP INDEX idx_workflow_state ON workflow_instances;`);
    await queryRunner.query(`DROP INDEX idx_workflow_product_user ON workflow_instances;`);
    await queryRunner.query(`DROP INDEX idx_workflow_product_app ON workflow_instances;`);
    await queryRunner.query(`DROP INDEX UQ_workflow_user ON workflow_instances;`);
    await queryRunner.query(`DROP INDEX UQ_workflow_app ON workflow_instances;`);
    await queryRunner.query(`DROP TABLE workflow_instances;`);
  }
}


