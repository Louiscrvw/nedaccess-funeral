import { MigrationInterface, QueryRunner } from 'typeorm';

export class FixWorkflowInstancesForAgentApps1733227200000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // Step 1: Drop the existing foreign key constraint that only references applications table
    // This constraint prevents workflow instances from being created for agent_applications
    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM sys.foreign_keys 
        WHERE name = 'FK_workflow_application' 
          AND parent_object_id = OBJECT_ID('workflow_instances')
      )
      BEGIN
        ALTER TABLE workflow_instances DROP CONSTRAINT FK_workflow_application;
      END
    `);

    // Step 2: Add is_agent_application column to track which table the application is from
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_NAME = 'workflow_instances' AND COLUMN_NAME = 'is_agent_application'
      )
      BEGIN
        ALTER TABLE workflow_instances ADD is_agent_application BIT NOT NULL DEFAULT 0;
      END
    `);

    // Step 3: Create index for faster lookups
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT 1 FROM sys.indexes 
        WHERE name = 'IX_workflow_instances_app_type' 
          AND object_id = OBJECT_ID('workflow_instances')
      )
      BEGIN
        CREATE INDEX IX_workflow_instances_app_type 
        ON workflow_instances (application_id, is_agent_application);
      END
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Remove the index
    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM sys.indexes 
        WHERE name = 'IX_workflow_instances_app_type' 
          AND object_id = OBJECT_ID('workflow_instances')
      )
      BEGIN
        DROP INDEX IX_workflow_instances_app_type ON workflow_instances;
      END
    `);

    // Remove the column
    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_NAME = 'workflow_instances' AND COLUMN_NAME = 'is_agent_application'
      )
      BEGIN
        ALTER TABLE workflow_instances DROP COLUMN is_agent_application;
      END
    `);

    // Note: Not restoring the FK constraint as it would break agent application workflows
  }
}

