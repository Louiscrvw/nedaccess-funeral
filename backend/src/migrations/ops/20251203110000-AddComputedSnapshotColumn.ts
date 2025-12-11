import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddComputedSnapshotColumn1733223600000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add computed_snapshot column to applications table
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_NAME = 'applications' AND COLUMN_NAME = 'computed_snapshot'
      )
      BEGIN
        ALTER TABLE applications ADD computed_snapshot NVARCHAR(MAX) NULL;
      END
    `);

    // Add computed_snapshot column to agent_applications table
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_NAME = 'agent_applications' AND COLUMN_NAME = 'computed_snapshot'
      )
      BEGIN
        ALTER TABLE agent_applications ADD computed_snapshot NVARCHAR(MAX) NULL;
      END
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Remove computed_snapshot column from applications table
    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_NAME = 'applications' AND COLUMN_NAME = 'computed_snapshot'
      )
      BEGIN
        ALTER TABLE applications DROP COLUMN computed_snapshot;
      END
    `);

    // Remove computed_snapshot column from agent_applications table
    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_NAME = 'agent_applications' AND COLUMN_NAME = 'computed_snapshot'
      )
      BEGIN
        ALTER TABLE agent_applications DROP COLUMN computed_snapshot;
      END
    `);
  }
}

