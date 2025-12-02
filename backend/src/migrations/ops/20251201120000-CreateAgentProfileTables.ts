import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAgentProfileTables20251201120000 implements MigrationInterface {
  name = 'CreateAgentProfileTables20251201120000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Create agent_profile_field_definitions table
    await queryRunner.query(`
      CREATE TABLE agent_profile_field_definitions (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        field_key NVARCHAR(100) NOT NULL,
        field_label NVARCHAR(255) NOT NULL,
        field_type NVARCHAR(50) NOT NULL DEFAULT 'text',
        options_category NVARCHAR(100) NULL,
        required BIT NOT NULL DEFAULT 0,
        helper_text NVARCHAR(500) NULL,
        display_order INT NOT NULL DEFAULT 0,
        active BIT NOT NULL DEFAULT 1,
        created_at DATETIME2 DEFAULT GETUTCDATE(),
        updated_at DATETIME2 DEFAULT GETUTCDATE(),
        CONSTRAINT uq_agent_profile_field_key UNIQUE (field_key)
      );
    `);
    console.log('✅ Created agent_profile_field_definitions table');

    // Create agent_profile_values table
    await queryRunner.query(`
      CREATE TABLE agent_profile_values (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        user_id BIGINT NOT NULL,
        field_key NVARCHAR(100) NOT NULL,
        field_value NVARCHAR(MAX) NULL,
        created_at DATETIME2 DEFAULT GETUTCDATE(),
        updated_at DATETIME2 DEFAULT GETUTCDATE(),
        CONSTRAINT fk_agent_profile_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT uq_agent_profile_user_field UNIQUE (user_id, field_key)
      );
    `);
    console.log('✅ Created agent_profile_values table');

    // Create index on user_id for faster lookups
    await queryRunner.query(`
      CREATE INDEX idx_agent_profile_values_user_id ON agent_profile_values (user_id);
    `);
    console.log('✅ Created index on agent_profile_values.user_id');

    // Seed initial field definitions for consultant section
    await queryRunner.query(`
      INSERT INTO agent_profile_field_definitions (field_key, field_label, field_type, options_category, required, helper_text, display_order, active)
      VALUES 
        ('consultant_name', 'Consultant Name', 'text', NULL, 1, 'Your full name as registered consultant', 1, 1),
        ('consultant_phone', 'Consultant Phone', 'text', NULL, 1, 'Contact phone number', 2, 1),
        ('consultant_email', 'Consultant Email', 'text', NULL, 1, 'Professional email address', 3, 1),
        ('namfisa_registered', 'NAMFISA Registered?', 'dropdown', 'yes_no', 1, 'Are you registered with NAMFISA?', 4, 1),
        ('namfisa_license', 'NAMFISA License Number', 'text', NULL, 0, 'Your NAMFISA license number (if registered)', 5, 1);
    `);
    console.log('✅ Seeded initial agent profile field definitions');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS idx_agent_profile_values_user_id ON agent_profile_values;');
    await queryRunner.query('DROP TABLE IF EXISTS agent_profile_values;');
    await queryRunner.query('DROP TABLE IF EXISTS agent_profile_field_definitions;');
    console.log('✅ Dropped agent profile tables');
  }
}

