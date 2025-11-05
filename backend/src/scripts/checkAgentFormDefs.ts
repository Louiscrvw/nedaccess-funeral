import { AppDataSource } from '../config/typeorm.ops';

async function main() {
  console.log('🔍 Checking Agent Form Definitions...\n');
  
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  try {
    // 1. Check agent_form_definitions table
    console.log('=== Agent Form Definitions Table ===');
    const agentFormDefs = await AppDataSource.query(`
      SELECT 
        afd.id,
        afd.version,
        afd.is_active,
        p.key_slug,
        p.name
      FROM agent_form_definitions afd
      JOIN products p ON p.id = afd.product_id
      ORDER BY p.key_slug, afd.version DESC
    `);
    console.log(`Total agent form definitions: ${agentFormDefs.length}`);
    if (agentFormDefs.length > 0) {
      agentFormDefs.forEach((r: any) => {
        console.log(`  ID ${r.id}: ${r.key_slug} (v${r.version}) - Active: ${r.is_active}`);
      });
    } else {
      console.log('  ⚠️  No agent form definitions found!');
    }

    // 2. Check agent_applications with their form_definition_id
    console.log('\n=== Agent Applications Form Definition IDs ===');
    const agentApps = await AppDataSource.query(`
      SELECT 
        aa.id,
        aa.status,
        aa.form_definition_id,
        p.key_slug,
        p.name
      FROM agent_applications aa
      JOIN products p ON p.id = aa.product_id
      ORDER BY aa.created_at DESC
    `);
    console.log(`Total agent applications: ${agentApps.length}`);
    agentApps.forEach((r: any) => {
      console.log(`  App ID ${r.id}: ${r.key_slug} (${r.status}) - form_def_id: ${r.form_definition_id || 'NULL'}`);
    });

    // 3. Check if form_definition_ids exist in agent_form_definitions
    console.log('\n=== Checking Foreign Key Integrity ===');
    const orphanedApps = await AppDataSource.query(`
      SELECT 
        aa.id,
        aa.status,
        aa.form_definition_id,
        p.key_slug
      FROM agent_applications aa
      JOIN products p ON p.id = aa.product_id
      WHERE aa.form_definition_id IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM agent_form_definitions afd 
          WHERE afd.id = aa.form_definition_id
        )
    `);
    console.log(`Orphaned applications (form_def_id doesn't exist): ${orphanedApps.length}`);
    if (orphanedApps.length > 0) {
      orphanedApps.forEach((r: any) => {
        console.log(`  ⚠️  App ID ${r.id}: ${r.key_slug} - Missing form_def_id: ${r.form_definition_id}`);
      });
    }

    // 4. Check applications with NULL form_definition_id
    const nullFormDefApps = await AppDataSource.query(`
      SELECT COUNT(*) as cnt FROM agent_applications WHERE form_definition_id IS NULL
    `);
    console.log(`\nApplications with NULL form_definition_id: ${nullFormDefApps[0].cnt}`);

    // 5. Try the actual export query
    console.log('\n=== Testing Export Query ===');
    const exportQuery = `
      SELECT 
        aa.id,
        aa.status,
        aa.submitted_at,
        aa.created_at,
        aa.updated_at,
        u.email as client_email,
        u.cell_phone as client_phone,
        p.name as product_name,
        p.key_slug as product_key,
        afd.json_schema
      FROM agent_applications aa
      JOIN users u ON u.id = aa.client_id
      JOIN products p ON p.id = aa.product_id
      JOIN agent_form_definitions afd ON afd.id = aa.form_definition_id
      WHERE 1=1
      ORDER BY aa.created_at DESC
    `;
    const exportResults = await AppDataSource.query(exportQuery);
    console.log(`Export query found: ${exportResults.length} applications`);
    if (exportResults.length > 0) {
      exportResults.forEach((r: any) => {
        console.log(`  ✅ App ID ${r.id}: ${r.product_key} (${r.status})`);
      });
    } else {
      console.log('  ❌ No applications returned by export query!');
    }

    console.log('\n✅ Check complete!');
  } catch (error) {
    console.error('❌ Error:', error);
    throw error;
  } finally {
    if (AppDataSource.isInitialized) {
      await AppDataSource.destroy();
    }
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error('Unhandled error:', error);
    process.exit(1);
  });
}

export { main as checkAgentFormDefs };

