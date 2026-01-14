import { MigrationInterface, QueryRunner } from 'typeorm';

export class CleanupAgentTables20260109000003 implements MigrationInterface {
  name = 'CleanupAgentTables20260109000003';

  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log('[MIGRATION 3/3] Cleaning up agent tables...');
    console.log('==============================================================');
    console.log('⚠️  WARNING: This step archives agent tables (30-day retention)');
    console.log('⚠️  Ensure Migration 2 has been thoroughly tested before proceeding!');
    console.log('==============================================================');

    // SAFETY CHECK: Verify Migration 2 completed successfully
    const [agentApps] = await queryRunner.query(`
      SELECT COUNT(*) as count FROM agent_applications;
    `);
    const [migratedApps] = await queryRunner.query(`
      SELECT COUNT(*) as count FROM applications WHERE application_type = 'AGENT';
    `);

    console.log(`\n[SAFETY CHECK] Original: ${agentApps.count}, Migrated: ${migratedApps.count}`);

    if (agentApps.count !== migratedApps.count) {
      throw new Error(`[MIGRATION ERROR] Count mismatch! Agent: ${agentApps.count}, Migrated: ${migratedApps.count}. Aborting cleanup.`);
    }

    // STEP 1: Drop agent-specific FK constraints
    console.log('\n[STEP 1] Dropping FK constraints...');
    
    // Drop FK from agent_applications (will be archived)
    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM sys.foreign_keys 
        WHERE name = 'fk_agent_app_form' 
        AND parent_object_id = OBJECT_ID('agent_applications')
      )
      ALTER TABLE agent_applications DROP CONSTRAINT fk_agent_app_form;
    `);
    
    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM sys.foreign_keys 
        WHERE name = 'fk_agent_app_client' 
        AND parent_object_id = OBJECT_ID('agent_applications')
      )
      ALTER TABLE agent_applications DROP CONSTRAINT fk_agent_app_client;
    `);
    console.log('  ✅ Dropped agent_applications FK constraints');

    // STEP 2: Drop FK constraints from related tables before dropping columns
    console.log('\n[STEP 2] Dropping FK constraints from related tables...');
    
    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM sys.foreign_keys 
        WHERE name = 'FK_income_verifications_agent_application'
        AND parent_object_id = OBJECT_ID('income_verifications')
      )
      ALTER TABLE income_verifications DROP CONSTRAINT FK_income_verifications_agent_application;
    `);
    console.log('  ✅ Dropped FK_income_verifications_agent_application');

    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM sys.foreign_keys 
        WHERE name = 'fk_document_ocr_agent_app_doc'
        AND parent_object_id = OBJECT_ID('document_ocr')
      )
      ALTER TABLE document_ocr DROP CONSTRAINT fk_document_ocr_agent_app_doc;
    `);
    console.log('  ✅ Dropped fk_document_ocr_agent_app_doc');

    // STEP 3: Drop dual columns from related tables
    console.log('\n[STEP 3] Dropping dual application_id columns...');
    
    // Drop index first (it depends on is_agent_application column)
    await queryRunner.query(`
      DROP INDEX IF EXISTS IX_workflow_instances_app_type ON workflow_instances;
    `);
    console.log('  ✅ Dropped IX_workflow_instances_app_type index');
    
    // Drop default constraint (DF__workflow___is_ag__*)
    await queryRunner.query(`
      DECLARE @ConstraintName nvarchar(200)
      SELECT @ConstraintName = Name 
      FROM SYS.DEFAULT_CONSTRAINTS
      WHERE PARENT_OBJECT_ID = OBJECT_ID('workflow_instances')
      AND PARENT_COLUMN_ID = (SELECT column_id FROM sys.columns 
                              WHERE NAME = N'is_agent_application'
                              AND object_id = OBJECT_ID(N'workflow_instances'))
      IF @ConstraintName IS NOT NULL
        EXEC('ALTER TABLE workflow_instances DROP CONSTRAINT ' + @ConstraintName)
    `);
    console.log('  ✅ Dropped default constraint on is_agent_application');
    
    // Drop is_agent_application flag from workflow_instances
    await queryRunner.query(`
      ALTER TABLE workflow_instances 
      DROP COLUMN IF EXISTS is_agent_application;
    `);
    console.log('  ✅ Dropped workflow_instances.is_agent_application');

    // Unify income_verifications columns
    // Drop FK constraints first
    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM sys.foreign_keys 
        WHERE name = 'FK_income_verifications_application'
        AND parent_object_id = OBJECT_ID('income_verifications')
      )
      ALTER TABLE income_verifications DROP CONSTRAINT FK_income_verifications_application;
    `);
    console.log('  ✅ Dropped FK_income_verifications_application');
    
    await queryRunner.query(`
      ALTER TABLE income_verifications 
      DROP COLUMN IF EXISTS application_id;
    `);
    await queryRunner.query(`
      ALTER TABLE income_verifications 
      DROP COLUMN IF EXISTS agent_application_id;
    `);
    await queryRunner.query(`
      EXEC sp_rename 'income_verifications.unified_application_id', 'application_id', 'COLUMN';
    `);
    console.log('  ✅ Unified income_verifications.application_id');
    
    // Make application_id NOT NULL and add FK
    await queryRunner.query(`
      ALTER TABLE income_verifications 
      ALTER COLUMN application_id BIGINT NOT NULL;
    `);
    await queryRunner.query(`
      ALTER TABLE income_verifications
      ADD CONSTRAINT FK_income_verifications_application
      FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE;
    `);
    console.log('  ✅ Unified income_verifications.application_id');

    // Drop agent_application_document_id from document_ocr
    await queryRunner.query(`
      ALTER TABLE document_ocr 
      DROP CONSTRAINT IF EXISTS chk_document_ocr_one_fk;
    `);
    await queryRunner.query(`
      DROP INDEX IF EXISTS idx_document_ocr_agent_app_doc ON document_ocr;
    `);
    await queryRunner.query(`
      ALTER TABLE document_ocr 
      DROP COLUMN IF EXISTS agent_application_document_id;
    `);
    console.log('  ✅ Dropped document_ocr.agent_application_document_id');

    // STEP 4: Rename (not drop) agent tables for 30-day retention
    console.log('\n[STEP 4] Archiving agent tables (30-day retention)...');
    
    await queryRunner.query(`
      EXEC sp_rename 'agent_application_section_answers', '_archived_agent_application_section_answers_final';
    `);
    console.log('  ✅ Archived agent_application_section_answers');
    
    await queryRunner.query(`
      EXEC sp_rename 'agent_application_answers', '_archived_agent_application_answers_final';
    `);
    console.log('  ✅ Archived agent_application_answers');
    
    await queryRunner.query(`
      EXEC sp_rename 'agent_application_documents', '_archived_agent_application_documents_final';
    `);
    console.log('  ✅ Archived agent_application_documents');
    
    await queryRunner.query(`
      EXEC sp_rename 'agent_applications', '_archived_agent_applications_final';
    `);
    console.log('  ✅ Archived agent_applications');
    
    await queryRunner.query(`
      EXEC sp_rename 'agent_form_definitions', '_archived_agent_form_definitions_final';
    `);
    console.log('  ✅ Archived agent_form_definitions');

    // STEP 5: Drop mapping tables (no longer needed)
    console.log('\n[STEP 5] Dropping migration mapping tables...');
    
    await queryRunner.query(`DROP TABLE IF EXISTS _migration_agent_doc_id_mapping;`);
    await queryRunner.query(`DROP TABLE IF EXISTS _migration_agent_app_id_mapping;`);
    console.log('  ✅ Dropped mapping tables');

    console.log('\n==============================================================');
    console.log('[MIGRATION 3/3] COMPLETE ✅');
    console.log('==============================================================');
    console.log('✅ Agent tables archived successfully');
    console.log('✅ Dual-reference columns removed');
    console.log('📌 Archived tables retained for 30 days');
    console.log('📌 Schedule cleanup: backend/src/scripts/cleanup-archived-tables.ts');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    console.log('[ROLLBACK 3/3] Cannot automatically rollback cleanup step.');
    console.log('');
    console.log('Manual rollback required:');
    console.log('  1. Restore from _archived_agent_applications_20260109');
    console.log('  2. Restore FK constraints');
    console.log('  3. Re-add dual application_id columns');
    console.log('  4. Delete migrated data from unified tables');
    console.log('  5. Revert Migrations 1-2');
    console.log('');
    
    throw new Error('[ROLLBACK ERROR] Manual rollback required for Migration 3. Contact DBA.');
  }
}
