import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddApiMetadataToApplications20251112000001 implements MigrationInterface {
  name = 'AddApiMetadataToApplications20251112000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add api_metadata column to applications table
    await queryRunner.query(`
      ALTER TABLE applications 
      ADD api_metadata NVARCHAR(MAX) NULL
    `);

    // Add api_metadata column to agent_applications table
    await queryRunner.query(`
      ALTER TABLE agent_applications 
      ADD api_metadata NVARCHAR(MAX) NULL
    `);

    // Add index for applications with api_metadata (for faster queries filtering by existence)
    await queryRunner.query(`
      CREATE INDEX idx_applications_has_api_metadata 
      ON applications (id) 
      WHERE api_metadata IS NOT NULL
    `);

    // Add index for agent_applications with api_metadata
    await queryRunner.query(`
      CREATE INDEX idx_agent_applications_has_api_metadata 
      ON agent_applications (id) 
      WHERE api_metadata IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop indexes
    await queryRunner.query(`
      DROP INDEX IF EXISTS idx_applications_has_api_metadata ON applications
    `);
    
    await queryRunner.query(`
      DROP INDEX IF EXISTS idx_agent_applications_has_api_metadata ON agent_applications
    `);
    
    // Drop columns
    await queryRunner.query(`
      ALTER TABLE applications DROP COLUMN IF EXISTS api_metadata
    `);
    
    await queryRunner.query(`
      ALTER TABLE agent_applications DROP COLUMN IF EXISTS api_metadata
    `);
  }
}

