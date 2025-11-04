import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAgentNumberToUsers20251029000001 implements MigrationInterface {
  name = 'AddAgentNumberToUsers20251029000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log('🔄 Adding agent_number column to users table...');

    // Add agent_number column
    await queryRunner.query(`
      IF OBJECT_ID('users','U') IS NOT NULL
        AND COL_LENGTH('users','agent_number') IS NULL
      BEGIN
        ALTER TABLE users ADD agent_number NVARCHAR(50) NULL;
      END
    `);
    console.log('  ✅ Added agent_number column');

    // Add unique constraint on agent_number
    await queryRunner.query(`
      IF OBJECT_ID('users','U') IS NOT NULL
        AND COL_LENGTH('users','agent_number') IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'idx_users_agent_number' AND object_id = OBJECT_ID('users'))
      BEGIN
        CREATE UNIQUE NONCLUSTERED INDEX idx_users_agent_number 
        ON users(agent_number) 
        WHERE agent_number IS NOT NULL;
      END
    `);
    console.log('  ✅ Added unique index on agent_number');

    console.log('✅ Agent number column migration completed');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    console.log('↩️ Reverting AddAgentNumberToUsers migration...');

    // Drop unique index
    await queryRunner.query(`
      IF OBJECT_ID('users','U') IS NOT NULL
        AND EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'idx_users_agent_number' AND object_id = OBJECT_ID('users'))
      BEGIN
        DROP INDEX idx_users_agent_number ON users;
      END
    `);
    console.log('  ✅ Dropped unique index on agent_number');

    // Drop agent_number column
    await queryRunner.query(`
      IF OBJECT_ID('users','U') IS NOT NULL
        AND COL_LENGTH('users','agent_number') IS NOT NULL
      BEGIN
        ALTER TABLE users DROP COLUMN agent_number;
      END
    `);
    console.log('  ✅ Dropped agent_number column');

    console.log('✅ Successfully reverted agent number column migration');
  }
}

