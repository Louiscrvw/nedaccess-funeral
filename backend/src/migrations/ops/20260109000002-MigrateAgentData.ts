import { MigrationInterface, QueryRunner } from 'typeorm';

export class MigrateAgentData20260109000002 implements MigrationInterface {
  name = 'MigrateAgentData20260109000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log('[MIGRATION 2/3] Migrating agent data to unified tables...');
    console.log('==============================================================');

    // PRE-FLIGHT CHECK: Verify Step 1 completed
    const prep = await queryRunner.query(`
      SELECT COUNT(*) as count 
      FROM INFORMATION_SCHEMA.TABLES 
      WHERE TABLE_NAME = '_migration_agent_app_id_mapping';
    `);
    
    if (prep[0].count === 0) {
      throw new Error('[MIGRATION ERROR] Migration 1 not completed! Run 20260109000001 first.');
    }

    // STEP 1: Migrate agent_applications → applications
    console.log('\n[STEP 1] Migrating agent_applications to applications table...');
    
    // Handle orphaned client_id=99 by mapping to agent_id
    // Direct mapping: client_id → user_id (no agent_clients join needed)
    const insertedRows = await queryRunner.query(`
      INSERT INTO applications (
        user_id, 
        product_id, 
        status, 
        computed_snapshot, 
        api_metadata,
        created_by_agent_id, 
        application_type,
        created_at, 
        updated_at, 
        submitted_at,
        form_definition_id
      )
      OUTPUT 
        INSERTED.id AS new_id
      SELECT 
        CASE 
          WHEN aa.client_id IN (SELECT id FROM users) THEN aa.client_id
          ELSE aa.agent_id  -- Orphan fix: agent becomes client if client doesn't exist
        END AS user_id,
        aa.product_id,
        aa.status,
        aa.computed_snapshot,
        aa.api_metadata,
        aa.agent_id AS created_by_agent_id,
        'AGENT' AS application_type,
        aa.created_at,
        aa.updated_at,
        aa.submitted_at,
        aa.form_definition_id
      FROM agent_applications aa
      ORDER BY aa.id;
    `);

    console.log(`  ✅ Inserted ${insertedRows.length} applications`);

    // Populate mapping table
    console.log('\n[STEP 2] Populating ID mapping table...');
    
    await queryRunner.query(`
      INSERT INTO _migration_agent_app_id_mapping (
        old_agent_app_id,
        new_unified_app_id,
        old_client_id,
        agent_id,
        client_exists
      )
      SELECT 
        aa.id AS old_agent_app_id,
        a.id AS new_unified_app_id,
        aa.client_id AS old_client_id,
        aa.agent_id,
        CASE WHEN u.id IS NOT NULL THEN 1 ELSE 0 END AS client_exists
      FROM agent_applications aa
      INNER JOIN applications a ON (
        a.application_type = 'AGENT'
        AND a.created_by_agent_id = aa.agent_id
        AND a.product_id = aa.product_id
        AND a.created_at = aa.created_at
      )
      LEFT JOIN users u ON u.id = aa.client_id;
    `);

    const [mappedCount] = await queryRunner.query(`
      SELECT COUNT(*) as count FROM _migration_agent_app_id_mapping;
    `);
    console.log(`  ✅ Mapped ${mappedCount.count} application IDs`);

    // Verify all applications mapped
    const [agentAppsCount] = await queryRunner.query(`
      SELECT COUNT(*) as count FROM agent_applications;
    `);

    if (mappedCount.count !== agentAppsCount.count) {
      throw new Error(`[MIGRATION ERROR] Mapping incomplete! Expected ${agentAppsCount.count}, got ${mappedCount.count}`);
    }

    // Log orphan handling
    const [orphanCount] = await queryRunner.query(`
      SELECT COUNT(*) as count 
      FROM _migration_agent_app_id_mapping 
      WHERE client_exists = 0;
    `);
    
    if (orphanCount.count > 0) {
      console.log(`  ⚠️  Fixed ${orphanCount.count} orphaned applications (mapped to agent's user_id)`);
    }

    // STEP 3: Migrate agent_application_answers
    console.log('\n[STEP 3] Migrating application answers...');
    
    await queryRunner.query(`
      INSERT INTO application_answers (
        application_id, 
        field_key, 
        field_value, 
        created_at, 
        updated_at
      )
      SELECT 
        m.new_unified_app_id AS application_id,
        aaa.field_key,
        aaa.field_value,
        aaa.created_at,
        aaa.updated_at
      FROM agent_application_answers aaa
      INNER JOIN _migration_agent_app_id_mapping m ON aaa.application_id = m.old_agent_app_id;
    `);

    // Verify count
    const [agentAnswers] = await queryRunner.query(`
      SELECT COUNT(*) as count FROM agent_application_answers;
    `);
    const [migratedAnswers] = await queryRunner.query(`
      SELECT COUNT(*) as count 
      FROM application_answers aa
      INNER JOIN applications a ON aa.application_id = a.id
      WHERE a.application_type = 'AGENT';
    `);
    
    console.log(`  ✅ Migrated ${migratedAnswers.count} answers (expected: ${agentAnswers.count})`);
    
    if (agentAnswers.count !== migratedAnswers.count) {
      throw new Error(`[MIGRATION ERROR] Answer count mismatch! Expected ${agentAnswers.count}, got ${migratedAnswers.count}`);
    }

    // STEP 4: Migrate agent_application_documents
    console.log('\n[STEP 4] Migrating application documents...');
    
    const insertedDocs = await queryRunner.query(`
      INSERT INTO application_documents (
        application_id, 
        doc_key, 
        file_path, 
        mime_type, 
        size_bytes,
        created_at,
        file_content
      )
      OUTPUT 
        INSERTED.id AS new_doc_id,
        INSERTED.application_id AS new_app_id,
        INSERTED.doc_key
      SELECT 
        m.new_unified_app_id AS application_id,
        aad.doc_key,
        aad.file_path,
        aad.mime_type,
        aad.size_bytes,
        aad.created_at,
        aad.file_content
      FROM agent_application_documents aad
      INNER JOIN _migration_agent_app_id_mapping m ON aad.application_id = m.old_agent_app_id;
    `);

    console.log(`  ✅ Inserted ${insertedDocs.length} documents`);

    // Populate document mapping
    await queryRunner.query(`
      INSERT INTO _migration_agent_doc_id_mapping (
        old_agent_doc_id,
        new_unified_doc_id,
        old_application_id,
        new_application_id,
        doc_key
      )
      SELECT 
        aad.id AS old_agent_doc_id,
        ad.id AS new_unified_doc_id,
        aad.application_id AS old_application_id,
        m.new_unified_app_id AS new_application_id,
        aad.doc_key
      FROM agent_application_documents aad
      INNER JOIN _migration_agent_app_id_mapping m ON aad.application_id = m.old_agent_app_id
      INNER JOIN application_documents ad ON (
        ad.application_id = m.new_unified_app_id
        AND ad.doc_key = aad.doc_key
      );
    `);

    const [docMappingCount] = await queryRunner.query(`
      SELECT COUNT(*) as count FROM _migration_agent_doc_id_mapping;
    `);
    console.log(`  ✅ Mapped ${docMappingCount.count} document IDs`);

    // Verify document count
    const [agentDocs] = await queryRunner.query(`
      SELECT COUNT(*) as count FROM agent_application_documents;
    `);
    const [migratedDocs] = await queryRunner.query(`
      SELECT COUNT(*) as count 
      FROM application_documents ad
      INNER JOIN applications a ON ad.application_id = a.id
      WHERE a.application_type = 'AGENT';
    `);
    
    if (agentDocs.count !== migratedDocs.count) {
      throw new Error(`[MIGRATION ERROR] Document count mismatch! Expected ${agentDocs.count}, got ${migratedDocs.count}`);
    }

    // STEP 5: Migrate agent_application_section_answers
    console.log('\n[STEP 5] Migrating section answers...');
    
    await queryRunner.query(`
      INSERT INTO application_section_answers (
        application_id, 
        section_key, 
        section_data, 
        created_at, 
        updated_at
      )
      SELECT 
        m.new_unified_app_id AS application_id,
        aasa.section_key,
        aasa.section_data,
        aasa.created_at,
        aasa.updated_at
      FROM agent_application_section_answers aasa
      INNER JOIN _migration_agent_app_id_mapping m ON aasa.application_id = m.old_agent_app_id;
    `);

    const [agentSections] = await queryRunner.query(`
      SELECT COUNT(*) as count FROM agent_application_section_answers;
    `);
    const [migratedSections] = await queryRunner.query(`
      SELECT COUNT(*) as count 
      FROM application_section_answers asa
      INNER JOIN applications a ON asa.application_id = a.id
      WHERE a.application_type = 'AGENT';
    `);
    
    console.log(`  ✅ Migrated ${migratedSections.count} section answers (expected: ${agentSections.count})`);
    
    if (agentSections.count !== migratedSections.count) {
      throw new Error(`[MIGRATION ERROR] Section count mismatch! Expected ${agentSections.count}, got ${migratedSections.count}`);
    }

    // STEP 6: Update workflow_instances
    console.log('\n[STEP 6] Updating workflow_instances...');
    
    const [workflowUpdates] = await queryRunner.query(`
      UPDATE wi
      SET wi.application_id = m.new_unified_app_id
      FROM workflow_instances wi
      INNER JOIN _migration_agent_app_id_mapping m ON (
        wi.is_agent_application = 1
        AND wi.application_id = m.old_agent_app_id
      );
      
      SELECT @@ROWCOUNT as updated_count;
    `);
    console.log(`  ✅ Updated ${workflowUpdates.updated_count || 0} workflow instances`);
    console.log('  ℹ️  is_agent_application column will be dropped in Migration 3');

    // STEP 7: Update income_verifications
    console.log('\n[STEP 7] Updating income_verifications...');
    
    // Add temporary unified column
    await queryRunner.query(`
      ALTER TABLE income_verifications 
      ADD unified_application_id BIGINT NULL;
    `);

    // Unify both application_id columns
    const [ivUpdates] = await queryRunner.query(`
      UPDATE iv
      SET iv.unified_application_id = COALESCE(
        iv.application_id,
        m.new_unified_app_id
      )
      FROM income_verifications iv
      LEFT JOIN _migration_agent_app_id_mapping m ON iv.agent_application_id = m.old_agent_app_id;
      
      SELECT @@ROWCOUNT as updated_count;
    `);
    console.log(`  ✅ Updated ${ivUpdates.updated_count || 0} income verifications`);

    // Verify no NULLs
    const [nullIV] = await queryRunner.query(`
      SELECT COUNT(*) as count 
      FROM income_verifications 
      WHERE unified_application_id IS NULL;
    `);
    
    if (nullIV.count > 0) {
      throw new Error(`[MIGRATION ERROR] ${nullIV.count} income_verifications have NULL unified_application_id!`);
    }

    // STEP 8: Update document_ocr
    console.log('\n[STEP 8] Updating document_ocr...');
    
    // First, drop the CHECK constraint that requires exactly one FK
    await queryRunner.query(`
      ALTER TABLE document_ocr 
      DROP CONSTRAINT IF EXISTS chk_document_ocr_one_fk;
    `);
    console.log('  ✅ Dropped chk_document_ocr_one_fk constraint');
    
    const [ocrUpdates] = await queryRunner.query(`
      UPDATE do
      SET do.application_document_id = m.new_unified_doc_id
      FROM document_ocr do
      INNER JOIN _migration_agent_doc_id_mapping m ON do.agent_application_document_id = m.old_agent_doc_id
      WHERE do.agent_application_document_id IS NOT NULL;
      
      SELECT @@ROWCOUNT as updated_count;
    `);
    console.log(`  ✅ Updated ${ocrUpdates.updated_count || 0} document_ocr records`);

    // STEP 9: Add FK constraint to applications
    console.log('\n[STEP 9] Adding FK constraint...');
    
    await queryRunner.query(`
      ALTER TABLE applications
      ADD CONSTRAINT FK_applications_created_by_agent
      FOREIGN KEY (created_by_agent_id) REFERENCES users(id);
    `);
    console.log('  ✅ Added FK_applications_created_by_agent constraint');

    // STEP 10: Final verification
    console.log('\n[STEP 10] Final verification...');
    
    const verification = await queryRunner.query(`
      SELECT 
        (SELECT COUNT(*) FROM agent_applications) as original_apps,
        (SELECT COUNT(*) FROM applications WHERE application_type = 'AGENT') as migrated_apps,
        (SELECT COUNT(*) FROM agent_application_answers) as original_answers,
        (SELECT COUNT(*) FROM application_answers WHERE application_id IN (SELECT id FROM applications WHERE application_type = 'AGENT')) as migrated_answers,
        (SELECT COUNT(*) FROM agent_application_documents) as original_docs,
        (SELECT COUNT(*) FROM application_documents WHERE application_id IN (SELECT id FROM applications WHERE application_type = 'AGENT')) as migrated_docs,
        (SELECT COUNT(*) FROM agent_application_section_answers) as original_sections,
        (SELECT COUNT(*) FROM application_section_answers WHERE application_id IN (SELECT id FROM applications WHERE application_type = 'AGENT')) as migrated_sections;
    `);

    const v = verification[0];
    console.log('\n  Verification Results:');
    console.log(`    Applications: ${v.original_apps} → ${v.migrated_apps} ${v.original_apps === v.migrated_apps ? '✅' : '❌'}`);
    console.log(`    Answers:      ${v.original_answers} → ${v.migrated_answers} ${v.original_answers === v.migrated_answers ? '✅' : '❌'}`);
    console.log(`    Documents:    ${v.original_docs} → ${v.migrated_docs} ${v.original_docs === v.migrated_docs ? '✅' : '❌'}`);
    console.log(`    Sections:     ${v.original_sections} → ${v.migrated_sections} ${v.original_sections === v.migrated_sections ? '✅' : '❌'}`);

    if (v.original_apps !== v.migrated_apps ||
        v.original_answers !== v.migrated_answers ||
        v.original_docs !== v.migrated_docs ||
        v.original_sections !== v.migrated_sections) {
      throw new Error('[MIGRATION ERROR] Count mismatch detected! Rolling back...');
    }

    console.log('\n==============================================================');
    console.log('[MIGRATION 2/3] COMPLETE ✅');
    console.log('==============================================================');
    console.log('✅ All data migrated successfully');
    console.log('✅ All verification checks passed');
    console.log('⚠️  Original agent tables still exist (will be archived in Migration 3)');
    console.log('📌 Test thoroughly before running Migration 3 (cleanup)');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    console.log('[ROLLBACK 2/3] Reverting data migration...');

    // Drop FK constraint
    await queryRunner.query(`
      ALTER TABLE applications 
      DROP CONSTRAINT IF EXISTS FK_applications_created_by_agent;
    `);
    console.log('  ✅ Dropped FK constraint');

    // Revert income_verifications
    await queryRunner.query(`
      ALTER TABLE income_verifications 
      DROP COLUMN IF EXISTS unified_application_id;
    `);
    console.log('  ✅ Reverted income_verifications');

    // Revert workflow_instances
    await queryRunner.query(`
      UPDATE wi
      SET 
        wi.application_id = m.old_agent_app_id,
        wi.is_agent_application = 1
      FROM workflow_instances wi
      INNER JOIN _migration_agent_app_id_mapping m ON wi.application_id = m.new_unified_app_id
      WHERE EXISTS (
        SELECT 1 FROM applications WHERE id = m.new_unified_app_id AND application_type = 'AGENT'
      );
    `);
    console.log('  ✅ Reverted workflow_instances');

    // Delete migrated data (in reverse FK dependency order)
    await queryRunner.query(`
      DELETE FROM application_section_answers
      WHERE application_id IN (
        SELECT id FROM applications WHERE application_type = 'AGENT'
      );
    `);
    console.log('  ✅ Deleted migrated section answers');

    await queryRunner.query(`
      DELETE FROM application_documents
      WHERE application_id IN (
        SELECT id FROM applications WHERE application_type = 'AGENT'
      );
    `);
    console.log('  ✅ Deleted migrated documents');

    await queryRunner.query(`
      DELETE FROM application_answers
      WHERE application_id IN (
        SELECT id FROM applications WHERE application_type = 'AGENT'
      );
    `);
    console.log('  ✅ Deleted migrated answers');

    await queryRunner.query(`
      DELETE FROM applications WHERE application_type = 'AGENT';
    `);
    console.log('  ✅ Deleted migrated applications');

    console.log('[ROLLBACK 2/3] Complete - original agent tables still intact ✅');
  }
}
