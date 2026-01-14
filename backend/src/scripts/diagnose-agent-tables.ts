/**
 * Phase 0: Database Analysis for Agent Application Unification
 * Run diagnostic queries to understand current state before migration
 */

import { AppDataSource } from '../config/typeorm.ops';

async function runDiagnostics() {
  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    console.log('='.repeat(80));
    console.log('PHASE 0: DATABASE ANALYSIS FOR AGENT APPLICATION UNIFICATION');
    console.log('='.repeat(80));
    console.log('');

    // Query 1: Current Agent Table Sizes
    console.log('Query 1: Current Agent Table Sizes');
    console.log('-'.repeat(80));
    const tableSizes = await AppDataSource.query(`
      SELECT 
          'agent_applications' as table_name, 
          COUNT(*) as row_count,
          MIN(created_at) as oldest_record,
          MAX(created_at) as newest_record
      FROM agent_applications
      UNION ALL
      SELECT 'agent_application_answers', COUNT(*), MIN(created_at), MAX(created_at)
      FROM agent_application_answers
      UNION ALL
      SELECT 'agent_application_documents', COUNT(*), MIN(created_at), MAX(created_at)
      FROM agent_application_documents
      UNION ALL
      SELECT 'agent_application_section_answers', COUNT(*), MIN(created_at), MAX(created_at)
      FROM agent_application_section_answers
      UNION ALL
      SELECT 'agent_clients', COUNT(*), MIN(created_at), MAX(created_at)
      FROM agent_clients
    `);
    console.table(tableSizes);
    console.log('');

    // Query 2: Foreign Key Dependencies
    console.log('Query 2: Foreign Key Dependencies');
    console.log('-'.repeat(80));
    const foreignKeys = await AppDataSource.query(`
      SELECT 
          fk.name AS constraint_name,
          OBJECT_NAME(fk.parent_object_id) AS referencing_table,
          COL_NAME(fkc.parent_object_id, fkc.parent_column_id) AS referencing_column,
          OBJECT_NAME(fk.referenced_object_id) AS referenced_table,
          COL_NAME(fkc.referenced_object_id, fkc.referenced_column_id) AS referenced_column,
          fk.delete_referential_action_desc AS on_delete_action
      FROM sys.foreign_keys AS fk
      INNER JOIN sys.foreign_key_columns AS fkc 
          ON fk.object_id = fkc.constraint_object_id
      WHERE OBJECT_NAME(fk.referenced_object_id) LIKE '%agent_%'
         OR OBJECT_NAME(fk.parent_object_id) LIKE '%agent_%'
      ORDER BY referencing_table, constraint_name
    `);
    console.table(foreignKeys);
    console.log('');

    // Query 3: Related Tables with Dual FKs
    console.log('Query 3: Workflow and Related Systems');
    console.log('-'.repeat(80));
    const relatedTables = await AppDataSource.query(`
      SELECT 
          'workflow_instances' as table_name,
          COUNT(*) as total_rows,
          SUM(CASE WHEN is_agent_application = 1 THEN 1 ELSE 0 END) as agent_app_refs,
          SUM(CASE WHEN is_agent_application = 0 THEN 1 ELSE 0 END) as user_app_refs
      FROM workflow_instances
      UNION ALL
      SELECT 
          'income_verifications' as table_name,
          COUNT(*) as total_rows,
          SUM(CASE WHEN agent_application_id IS NOT NULL THEN 1 ELSE 0 END) as agent_app_refs,
          SUM(CASE WHEN application_id IS NOT NULL THEN 1 ELSE 0 END) as user_app_refs
      FROM income_verifications
      UNION ALL
      SELECT 
          'document_ocr' as table_name,
          COUNT(*) as total_rows,
          SUM(CASE WHEN agent_application_document_id IS NOT NULL THEN 1 ELSE 0 END) as agent_doc_refs,
          SUM(CASE WHEN application_document_id IS NOT NULL THEN 1 ELSE 0 END) as user_doc_refs
      FROM document_ocr
    `);
    console.table(relatedTables);
    console.log('');

    // Query 4: Data Quality Checks
    console.log('Query 4: Data Quality Checks (should all be 0)');
    console.log('-'.repeat(80));
    const dataQuality = await AppDataSource.query(`
      SELECT 'Orphaned agent_application_answers' as issue, COUNT(*) as count
      FROM agent_application_answers aa
      LEFT JOIN agent_applications a ON aa.application_id = a.id
      WHERE a.id IS NULL
      
      UNION ALL
      
      SELECT 'Orphaned agent_application_documents', COUNT(*)
      FROM agent_application_documents ad
      LEFT JOIN agent_applications a ON ad.application_id = a.id
      WHERE a.id IS NULL
      
      UNION ALL
      
      SELECT 'Agent apps with invalid client_id', COUNT(*)
      FROM agent_applications aa
      LEFT JOIN agent_clients ac ON aa.client_id = ac.id
      WHERE ac.id IS NULL
      
      UNION ALL
      
      SELECT 'Agent apps with invalid product_id', COUNT(*)
      FROM agent_applications aa
      LEFT JOIN products p ON aa.product_id = p.id
      WHERE p.id IS NULL
    `);
    console.table(dataQuality);
    console.log('');

    // Query 5: Agent Clients Email Mapping Check
    console.log('Query 5: Agent Clients Email Mapping (for client_user_id population)');
    console.log('-'.repeat(80));
    const emailMapping = await AppDataSource.query(`
      SELECT 
          COUNT(*) as total_agent_clients,
          SUM(CASE WHEN u.id IS NOT NULL THEN 1 ELSE 0 END) as has_matching_user,
          SUM(CASE WHEN u.id IS NULL THEN 1 ELSE 0 END) as no_matching_user
      FROM agent_clients ac
      LEFT JOIN users u ON u.email = ac.client_email
    `);
    console.table(emailMapping);
    
    // Show unmapped emails if any
    const unmappedEmails = await AppDataSource.query(`
      SELECT ac.id, ac.client_email, ac.client_name
      FROM agent_clients ac
      LEFT JOIN users u ON u.email = ac.client_email
      WHERE u.id IS NULL
    `);
    
    if (unmappedEmails.length > 0) {
      console.log('');
      console.log('⚠️  WARNING: Agent clients without matching user:');
      console.table(unmappedEmails);
    }
    console.log('');

    // Summary
    console.log('='.repeat(80));
    console.log('ANALYSIS SUMMARY');
    console.log('='.repeat(80));
    console.log(`Total agent applications to migrate: ${tableSizes.find((t: any) => t.table_name === 'agent_applications')?.row_count || 0}`);
    console.log(`Total answers to migrate: ${tableSizes.find((t: any) => t.table_name === 'agent_application_answers')?.row_count || 0}`);
    console.log(`Total documents to migrate: ${tableSizes.find((t: any) => t.table_name === 'agent_application_documents')?.row_count || 0}`);
    console.log(`Total section answers to migrate: ${tableSizes.find((t: any) => t.table_name === 'agent_application_section_answers')?.row_count || 0}`);
    console.log(`Total agent-client relationships: ${tableSizes.find((t: any) => t.table_name === 'agent_clients')?.row_count || 0}`);
    
    const hasIssues = dataQuality.some((row: any) => row.count > 0) || unmappedEmails.length > 0;
    
    if (hasIssues) {
      console.log('');
      console.log('⚠️  DATA QUALITY ISSUES DETECTED - FIX BEFORE MIGRATION!');
    } else {
      console.log('');
      console.log('✅ All data quality checks passed - ready for migration');
    }
    console.log('='.repeat(80));

    await AppDataSource.destroy();
    process.exit(0);
  } catch (error) {
    console.error('Error running diagnostics:', error);
    process.exit(1);
  }
}

runDiagnostics();
