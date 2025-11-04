import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddOnboardedByAgentId20250112000003 implements MigrationInterface {
  name = 'AddOnboardedByAgentId20250112000003';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add onboarded_by_agent_id column to users table
    await queryRunner.query(`
      ALTER TABLE users 
      ADD onboarded_by_agent_id BIGINT NULL
    `);

    // Add foreign key constraint
    await queryRunner.query(`
      ALTER TABLE users 
      ADD CONSTRAINT fk_user_onboarded_by_agent 
      FOREIGN KEY (onboarded_by_agent_id) REFERENCES users(id) ON DELETE NO ACTION
    `);

    // Add index for performance
    await queryRunner.query(`
      CREATE INDEX idx_users_onboarded_by_agent ON users (onboarded_by_agent_id)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop index
    await queryRunner.query(`DROP INDEX IF EXISTS idx_users_onboarded_by_agent ON users`);
    
    // Drop foreign key constraint
    await queryRunner.query(`ALTER TABLE users DROP CONSTRAINT IF EXISTS fk_user_onboarded_by_agent`);
    
    // Drop column
    await queryRunner.query(`ALTER TABLE users DROP COLUMN IF EXISTS onboarded_by_agent_id`);
  }
}
