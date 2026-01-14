import { MigrationInterface, QueryRunner } from 'typeorm';

export class PrepareApplicationsUnification20260109000001 implements MigrationInterface {
  name = 'PrepareApplicationsUnification20260109000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log('[MIGRATION 1/3] Preparing applications table for unification...');
    console.log('==============================================================');

    // PRE-FLIGHT: Check agent table counts
    const [agentApps] = await queryRunner.query(`SELECT COUNT(*) as count FROM agent_applications`);
    console.log(`[INFO] Found ${agentApps.count} agent applications to migrate`);

    // STEP 1: Add new columns to applications table
    console.log('\n[STEP 1] Adding new columns to applications table...');
    
    await queryRunner.query(`
      ALTER TABLE applications 
      ADD created_by_agent_id BIGINT NULL;
    `);
    console.log('  ✅ Added created_by_agent_id column');

    await queryRunner.query(`
      ALTER TABLE applications 
      ADD application_type VARCHAR(10) NOT NULL DEFAULT 'USER'
      CONSTRAINT CK_application_type CHECK (application_type IN ('USER', 'AGENT'));
    `);
    console.log('  ✅ Added application_type column with CHECK constraint');

    // STEP 2: Create indexes (before FK for performance)
    console.log('\n[STEP 2] Creating indexes...');
    
    await queryRunner.query(`
      CREATE INDEX idx_applications_created_by_agent 
      ON applications(created_by_agent_id);
    `);
    console.log('  ✅ Created idx_applications_created_by_agent');
    
    await queryRunner.query(`
      CREATE INDEX idx_applications_type 
      ON applications(application_type);
    `);
    console.log('  ✅ Created idx_applications_type');
    
    await queryRunner.query(`
      CREATE INDEX idx_applications_user_type 
      ON applications(user_id, application_type);
    `);
    console.log('  ✅ Created idx_applications_user_type');

    // STEP 3: Create ID mapping table for migration tracking
    console.log('\n[STEP 3] Creating ID mapping table...');
    
    await queryRunner.query(`
      CREATE TABLE _migration_agent_app_id_mapping (
        old_agent_app_id BIGINT NOT NULL PRIMARY KEY,
        new_unified_app_id BIGINT NOT NULL,
        old_client_id BIGINT NOT NULL,
        agent_id BIGINT NOT NULL,
        client_exists BIT NOT NULL DEFAULT 0,
        migrated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT UQ_new_unified_app_id UNIQUE (new_unified_app_id)
      );
    `);
    console.log('  ✅ Created _migration_agent_app_id_mapping table');

    // STEP 4: Create document ID mapping table
    console.log('\n[STEP 4] Creating document ID mapping table...');
    
    await queryRunner.query(`
      CREATE TABLE _migration_agent_doc_id_mapping (
        old_agent_doc_id BIGINT NOT NULL PRIMARY KEY,
        new_unified_doc_id BIGINT NOT NULL,
        old_application_id BIGINT NOT NULL,
        new_application_id BIGINT NOT NULL,
        doc_key NVARCHAR(240) NOT NULL,
        migrated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT UQ_new_unified_doc_id UNIQUE (new_unified_doc_id)
      );
    `);
    console.log('  ✅ Created _migration_agent_doc_id_mapping table');

    // STEP 5: Archive agent tables (for rollback safety)
    console.log('\n[STEP 5] Archiving original agent tables...');
    
    await queryRunner.query(`
      SELECT * 
      INTO _archived_agent_applications_20260109 
      FROM agent_applications;
    `);
    console.log('  ✅ Archived agent_applications');
    
    await queryRunner.query(`
      SELECT * 
      INTO _archived_agent_application_documents_20260109 
      FROM agent_application_documents;
    `);
    console.log('  ✅ Archived agent_application_documents');
    
    await queryRunner.query(`
      SELECT * 
      INTO _archived_agent_application_answers_20260109 
      FROM agent_application_answers;
    `);
    console.log('  ✅ Archived agent_application_answers');
    
    await queryRunner.query(`
      SELECT * 
      INTO _archived_agent_application_section_answers_20260109 
      FROM agent_application_section_answers;
    `);
    console.log('  ✅ Archived agent_application_section_answers');

    // STEP 6: Verify archives created successfully
    console.log('\n[STEP 6] Verifying archives...');
    
    const [archivedCount] = await queryRunner.query(`
      SELECT COUNT(*) as count 
      FROM _archived_agent_applications_20260109
    `);
    
    if (archivedCount.count !== agentApps.count) {
      throw new Error(`[MIGRATION ERROR] Archive mismatch! Original: ${agentApps.count}, Archived: ${archivedCount.count}`);
    }
    console.log(`  ✅ Verified ${archivedCount.count} applications archived`);

    console.log('\n==============================================================');
    console.log('[MIGRATION 1/3] COMPLETE ✅');
    console.log('==============================================================');
    console.log('Next: Run Migration 2 to copy data to unified tables');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    console.log('[ROLLBACK 1/3] Reverting schema preparation...');

    // Drop mapping tables
    await queryRunner.query(`DROP TABLE IF EXISTS _migration_agent_doc_id_mapping;`);
    console.log('  ✅ Dropped document ID mapping table');
    
    await queryRunner.query(`DROP TABLE IF EXISTS _migration_agent_app_id_mapping;`);
    console.log('  ✅ Dropped application ID mapping table');

    // Drop archive tables
    await queryRunner.query(`DROP TABLE IF EXISTS _archived_agent_application_section_answers_20260109;`);
    await queryRunner.query(`DROP TABLE IF EXISTS _archived_agent_application_answers_20260109;`);
    await queryRunner.query(`DROP TABLE IF EXISTS _archived_agent_application_documents_20260109;`);
    await queryRunner.query(`DROP TABLE IF EXISTS _archived_agent_applications_20260109;`);
    console.log('  ✅ Dropped archive tables');

    // Drop indexes
    await queryRunner.query(`DROP INDEX IF EXISTS idx_applications_user_type ON applications;`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_applications_type ON applications;`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_applications_created_by_agent ON applications;`);
    console.log('  ✅ Dropped indexes');

    // Drop CHECK constraint
    await queryRunner.query(`
      ALTER TABLE applications 
      DROP CONSTRAINT IF EXISTS CK_application_type;
    `);
    console.log('  ✅ Dropped CHECK constraint');

    // Drop new columns
    await queryRunner.query(`ALTER TABLE applications DROP COLUMN IF EXISTS application_type;`);
    await queryRunner.query(`ALTER TABLE applications DROP COLUMN IF EXISTS created_by_agent_id;`);
    console.log('  ✅ Dropped new columns');

    console.log('[ROLLBACK 1/3] Complete - schema restored to original state');
  }
}
