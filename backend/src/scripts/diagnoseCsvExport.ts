import { AppDataSource } from '../config/typeorm.ops';

/**
 * Diagnostic script to check CSV export data availability
 * Helps identify why CSV export might return "no applications found"
 */

async function main() {
  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    console.log('\n=== CSV Export Diagnostics ===\n');

    // Check agent_applications table
    console.log('1. Checking agent_applications table...');
    const agentAppsCount = await AppDataSource.query(
      'SELECT COUNT(*) as cnt FROM agent_applications'
    );
    console.log(`   Total agent applications: ${agentAppsCount[0].cnt}`);

    const agentAppsStatusBreakdown = await AppDataSource.query(
      'SELECT status, COUNT(*) as cnt FROM agent_applications GROUP BY status'
    );
    console.log('   Status breakdown:');
    agentAppsStatusBreakdown.forEach((row: any) => {
      console.log(`     ${row.status}: ${row.cnt}`);
    });

    // Check applications table (user applications)
    console.log('\n2. Checking applications table...');
    const userAppsCount = await AppDataSource.query(
      'SELECT COUNT(*) as cnt FROM applications'
    );
    console.log(`   Total user applications: ${userAppsCount[0].cnt}`);

    const userAppsStatusBreakdown = await AppDataSource.query(
      'SELECT status, COUNT(*) as cnt FROM applications GROUP BY status'
    );
    console.log('   Status breakdown:');
    userAppsStatusBreakdown.forEach((row: any) => {
      console.log(`     ${row.status}: ${row.cnt}`);
    });

    // Check form_definitions table
    console.log('\n3. Checking form_definitions table...');
    const formDefsCount = await AppDataSource.query(
      'SELECT COUNT(*) as cnt FROM form_definitions'
    );
    console.log(`   Total form definitions: ${formDefsCount[0].cnt}`);

    const activeFormDefs = await AppDataSource.query(
      'SELECT COUNT(*) as cnt FROM form_definitions WHERE is_active = 1'
    );
    console.log(`   Active form definitions: ${activeFormDefs[0].cnt}`);

    // Check agent_form_definitions table
    console.log('\n4. Checking agent_form_definitions table...');
    const agentFormDefsCount = await AppDataSource.query(
      'SELECT COUNT(*) as cnt FROM agent_form_definitions'
    );
    console.log(`   Total agent form definitions: ${agentFormDefsCount[0].cnt}`);

    // Check products table
    console.log('\n5. Checking products table...');
    const productsCount = await AppDataSource.query(
      'SELECT COUNT(*) as cnt FROM products'
    );
    console.log(`   Total products: ${productsCount[0].cnt}`);

    const products = await AppDataSource.query(
      'SELECT id, key_slug, name FROM products'
    );
    console.log('   Available products:');
    products.forEach((p: any) => {
      console.log(`     ${p.key_slug} (ID: ${p.id}) - ${p.name}`);
    });

    // Check users table
    console.log('\n6. Checking users table...');
    const usersCount = await AppDataSource.query(
      'SELECT COUNT(*) as cnt FROM users'
    );
    console.log(`   Total users: ${usersCount[0].cnt}`);

    // Test the actual CSV export query for agent applications
    console.log('\n7. Testing agent applications query (first 5)...');
    const agentQuery = `
      SELECT TOP 5
        aa.id,
        aa.status,
        aa.submitted_at,
        aa.created_at,
        aa.updated_at,
        u.email as client_email,
        u.cell_phone as client_phone,
        p.name as product_name,
        p.key_slug as product_key,
        COALESCE(afd.json_schema, fd.json_schema) as json_schema
      FROM agent_applications aa
      JOIN users u ON u.id = aa.client_id
      JOIN products p ON p.id = aa.product_id
      LEFT JOIN agent_form_definitions afd ON afd.id = aa.form_definition_id
      LEFT JOIN form_definitions fd ON fd.product_id = aa.product_id AND fd.is_active = 1
      ORDER BY aa.created_at DESC
    `;
    const agentResults = await AppDataSource.query(agentQuery);
    console.log(`   Query returned ${agentResults.length} rows`);
    if (agentResults.length > 0) {
      console.log('   Sample row:');
      console.log(`     ID: ${agentResults[0].id}`);
      console.log(`     Status: ${agentResults[0].status}`);
      console.log(`     Product: ${agentResults[0].product_name}`);
      console.log(`     Has schema: ${agentResults[0].json_schema ? 'Yes' : 'No'}`);
    }

    // Test the actual CSV export query for user applications
    console.log('\n8. Testing user applications query (first 5)...');
    const userQuery = `
      SELECT TOP 5
        a.id,
        a.status,
        a.submitted_at,
        a.created_at,
        a.updated_at,
        u.email as client_email,
        u.cell_phone as client_phone,
        p.name as product_name,
        p.key_slug as product_key,
        fd.json_schema
      FROM applications a
      JOIN users u ON u.id = a.user_id
      JOIN products p ON p.id = a.product_id
      LEFT JOIN form_definitions fd ON fd.product_id = a.product_id AND fd.is_active = 1
      ORDER BY a.created_at DESC
    `;
    const userResults = await AppDataSource.query(userQuery);
    console.log(`   Query returned ${userResults.length} rows`);
    if (userResults.length > 0) {
      console.log('   Sample row:');
      console.log(`     ID: ${userResults[0].id}`);
      console.log(`     Status: ${userResults[0].status}`);
      console.log(`     Product: ${userResults[0].product_name}`);
      console.log(`     Has schema: ${userResults[0].json_schema ? 'Yes' : 'No'}`);
    }

    // Check if there's a user_id column issue
    console.log('\n9. Checking user_id vs client_id columns...');
    const userIdCheck = await AppDataSource.query(`
      SELECT TOP 1 * FROM applications
    `).catch((err: any) => {
      console.log('   Error querying applications table:', err.message);
      return [];
    });
    
    if (userIdCheck.length > 0) {
      const columns = Object.keys(userIdCheck[0]);
      console.log('   applications table columns:', columns.join(', '));
    }

    const agentIdCheck = await AppDataSource.query(`
      SELECT TOP 1 * FROM agent_applications
    `).catch((err: any) => {
      console.log('   Error querying agent_applications table:', err.message);
      return [];
    });
    
    if (agentIdCheck.length > 0) {
      const columns = Object.keys(agentIdCheck[0]);
      console.log('   agent_applications table columns:', columns.join(', '));
    }

    console.log('\n=== Diagnostics Complete ===\n');

    await AppDataSource.destroy();
    process.exit(0);
  } catch (err) {
    console.error('Diagnostic script failed:', err);
    process.exit(1);
  }
}

main();

