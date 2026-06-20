import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAgentGroupsAndCapabilities20260617000000 implements MigrationInterface {
  name = 'AddAgentGroupsAndCapabilities20260617000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Create agent_groups table
    await queryRunner.query(`
      CREATE TABLE agent_groups (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        name NVARCHAR(160) NOT NULL,
        description NVARCHAR(1000) NULL,
        is_active BIT NOT NULL DEFAULT 1,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT uq_agent_groups_name UNIQUE (name)
      )
    `);
    console.log('✅ Created agent_groups table');

    // Create agent_group_products junction table
    await queryRunner.query(`
      CREATE TABLE agent_group_products (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        group_id BIGINT NOT NULL,
        product_id BIGINT NOT NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_agp_group FOREIGN KEY (group_id) REFERENCES agent_groups(id) ON DELETE CASCADE,
        CONSTRAINT fk_agp_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
        CONSTRAINT uq_agent_group_product UNIQUE (group_id, product_id)
      )
    `);
    await queryRunner.query(`CREATE INDEX idx_agp_group_id ON agent_group_products (group_id)`);
    console.log('✅ Created agent_group_products table');

    // Create user_admin_capabilities table
    await queryRunner.query(`
      CREATE TABLE user_admin_capabilities (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        user_id BIGINT NOT NULL,
        capability_slug NVARCHAR(80) NOT NULL,
        granted_by BIGINT NULL,
        granted_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_uac_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_uac_granted_by FOREIGN KEY (granted_by) REFERENCES users(id) ON DELETE NO ACTION,
        CONSTRAINT uq_user_capability UNIQUE (user_id, capability_slug)
      )
    `);
    await queryRunner.query(`CREATE INDEX idx_uac_user_id ON user_admin_capabilities (user_id)`);
    console.log('✅ Created user_admin_capabilities table');

    // Add group_id FK to users table
    await queryRunner.query(`
      ALTER TABLE users ADD group_id BIGINT NULL
    `);
    await queryRunner.query(`
      ALTER TABLE users ADD CONSTRAINT fk_users_group
        FOREIGN KEY (group_id) REFERENCES agent_groups(id) ON DELETE SET NULL
    `);
    await queryRunner.query(`CREATE INDEX idx_users_group_id ON users (group_id)`);
    console.log('✅ Added group_id to users table');

    // Add group_id snapshot column to applications table
    await queryRunner.query(`
      ALTER TABLE applications ADD group_id BIGINT NULL
    `);
    await queryRunner.query(`
      ALTER TABLE applications ADD CONSTRAINT fk_applications_group
        FOREIGN KEY (group_id) REFERENCES agent_groups(id) ON DELETE NO ACTION
    `);
    await queryRunner.query(`CREATE INDEX idx_applications_group_id ON applications (group_id)`);
    console.log('✅ Added group_id to applications table');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Remove applications FK and column
    await queryRunner.query(`DROP INDEX IF EXISTS idx_applications_group_id ON applications`);
    await queryRunner.query(`ALTER TABLE applications DROP CONSTRAINT IF EXISTS fk_applications_group`);
    await queryRunner.query(`ALTER TABLE applications DROP COLUMN IF EXISTS group_id`);

    // Remove users FK and column
    await queryRunner.query(`DROP INDEX IF EXISTS idx_users_group_id ON users`);
    await queryRunner.query(`ALTER TABLE users DROP CONSTRAINT IF EXISTS fk_users_group`);
    await queryRunner.query(`ALTER TABLE users DROP COLUMN IF EXISTS group_id`);

    // Drop tables
    await queryRunner.query(`DROP INDEX IF EXISTS idx_uac_user_id ON user_admin_capabilities`);
    await queryRunner.query(`DROP TABLE IF EXISTS user_admin_capabilities`);

    await queryRunner.query(`DROP INDEX IF EXISTS idx_agp_group_id ON agent_group_products`);
    await queryRunner.query(`DROP TABLE IF EXISTS agent_group_products`);

    await queryRunner.query(`DROP TABLE IF EXISTS agent_groups`);

    console.log('✅ Rolled back agent groups and capabilities migration');
  }
}
