import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddBranchToAgentProfileFields20260301000001 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add branch field to agent_profile_field_definitions if it doesn't exist
    const existing = await queryRunner.query(
      `SELECT TOP 1 id FROM agent_profile_field_definitions WHERE field_key = 'branch'`
    );

    if (existing.length === 0) {
      await queryRunner.query(`
        INSERT INTO agent_profile_field_definitions (field_key, field_label, field_type, options_category, required, helper_text, display_order, active)
        VALUES ('branch', 'Branch', 'dropdown', 'branch', 0, 'Your branch location', 7, 1)
      `);
      console.log('✅ Added branch field to agent_profile_field_definitions');
    } else {
      console.log('ℹ️  branch field already exists in agent_profile_field_definitions');
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM agent_profile_field_definitions WHERE field_key = 'branch'`
    );
    console.log('✅ Removed branch field from agent_profile_field_definitions');
  }
}
