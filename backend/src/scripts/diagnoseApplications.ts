import { AppDataSource } from '../config/typeorm.ops';

async function main() {
  console.log('🔍 Diagnosing Applications Export Issue...\n');
  
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  try {
    // 1. Check total applications in both tables
    console.log('=== Total Applications ===');
    const [agentTotal] = await AppDataSource.query('SELECT COUNT(*) as cnt FROM agent_applications');
    const [userTotal] = await AppDataSource.query('SELECT COUNT(*) as cnt FROM applications');
    console.log(`Agent Applications: ${agentTotal.cnt}`);
    console.log(`User Applications: ${userTotal.cnt}`);

    // 2. Check applications by status
    console.log('\n=== Applications by Status ===');
    const agentByStatus = await AppDataSource.query(`
      SELECT status, COUNT(*) as cnt 
      FROM agent_applications 
      GROUP BY status
    `);
    const userByStatus = await AppDataSource.query(`
      SELECT status, COUNT(*) as cnt 
      FROM applications 
      GROUP BY status
    `);
    console.log('Agent Applications:');
    agentByStatus.forEach((r: any) => console.log(`  ${r.status}: ${r.cnt}`));
    console.log('User Applications:');
    userByStatus.forEach((r: any) => console.log(`  ${r.status}: ${r.cnt}`));

    // 3. Check form_definitions
    console.log('\n=== Form Definitions ===');
    const formDefs = await AppDataSource.query(`
      SELECT 
        fd.id,
        fd.version,
        fd.is_active,
        p.key_slug,
        p.name
      FROM form_definitions fd
      JOIN products p ON p.id = fd.product_id
      ORDER BY p.key_slug, fd.version DESC
    `);
    console.log('Form Definitions:');
    formDefs.forEach((r: any) => {
      console.log(`  ${r.key_slug} (v${r.version}): ${r.name} - Active: ${r.is_active}`);
    });

    // 4. Check if applications can join to form_definitions
    console.log('\n=== Applications That CAN Join to Active Form Definitions ===');
    const joinableApps = await AppDataSource.query(`
      SELECT COUNT(*) as cnt
      FROM applications a
      JOIN products p ON p.id = a.product_id
      JOIN form_definitions fd ON fd.product_id = a.product_id AND fd.is_active = 1
    `);
    console.log(`User applications that can join: ${joinableApps[0].cnt}`);

    // 5. Check applications that CANNOT join
    console.log('\n=== Applications That CANNOT Join (Problem Cases) ===');
    const nonjoinableApps = await AppDataSource.query(`
      SELECT 
        a.id,
        a.status,
        a.submitted_at,
        p.key_slug,
        p.name,
        (SELECT COUNT(*) FROM form_definitions WHERE product_id = a.product_id AND is_active = 1) as active_form_count
      FROM applications a
      JOIN products p ON p.id = a.product_id
      WHERE NOT EXISTS (
        SELECT 1 FROM form_definitions fd 
        WHERE fd.product_id = a.product_id AND fd.is_active = 1
      )
      ORDER BY a.created_at DESC
    `);
    console.log(`User applications without active form def: ${nonjoinableApps.length}`);
    if (nonjoinableApps.length > 0) {
      console.log('\nDetails:');
      nonjoinableApps.slice(0, 5).forEach((r: any) => {
        console.log(`  App ID ${r.id}: ${r.key_slug} (${r.status}) - Active forms: ${r.active_form_count}`);
      });
    }

    // 6. Check specific product
    console.log('\n=== Funeral Cover Specific Check ===');
    const funeralCoverCheck = await AppDataSource.query(`
      SELECT 
        p.id as product_id,
        p.key_slug,
        p.name,
        (SELECT COUNT(*) FROM applications WHERE product_id = p.id) as user_app_count,
        (SELECT COUNT(*) FROM agent_applications WHERE product_id = p.id) as agent_app_count,
        (SELECT COUNT(*) FROM form_definitions WHERE product_id = p.id) as form_def_count,
        (SELECT COUNT(*) FROM form_definitions WHERE product_id = p.id AND is_active = 1) as active_form_count
      FROM products p
      WHERE p.key_slug = 'funeral_cover'
    `);
    if (funeralCoverCheck.length > 0) {
      const fc = funeralCoverCheck[0];
      console.log(`Product: ${fc.name} (${fc.key_slug})`);
      console.log(`  User Applications: ${fc.user_app_count}`);
      console.log(`  Agent Applications: ${fc.agent_app_count}`);
      console.log(`  Total Form Definitions: ${fc.form_def_count}`);
      console.log(`  Active Form Definitions: ${fc.active_form_count}`);
    } else {
      console.log('funeral_cover product not found!');
    }

    console.log('\n✅ Diagnosis complete!');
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

export { main as diagnoseApplications };

