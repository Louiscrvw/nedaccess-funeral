import { AppDataSource } from '../config/typeorm.ops';

async function main() {
  console.log('🧪 Testing Updated Query Directly...\n');
  
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  try {
    // Test the new query with LEFT JOINs
    const query = `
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
        COALESCE(afd.json_schema, fd.json_schema) as json_schema
      FROM agent_applications aa
      JOIN users u ON u.id = aa.client_id
      JOIN products p ON p.id = aa.product_id
      LEFT JOIN agent_form_definitions afd ON afd.id = aa.form_definition_id
      LEFT JOIN form_definitions fd ON fd.product_id = aa.product_id AND fd.is_active = 1
      WHERE 1=1
      ORDER BY aa.created_at DESC
    `;
    
    const results = await AppDataSource.query(query);
    
    console.log(`✅ Query SUCCESS!`);
    console.log(`  Applications found: ${results.length}`);
    
    if (results.length > 0) {
      console.log('\n=== Applications ===');
      results.forEach((r: any) => {
        const hasSchema = r.json_schema ? 'YES' : 'NO';
        console.log(`  App ID ${r.id}: ${r.product_key} - ${r.status} - Schema: ${hasSchema}`);
      });
    }
    
    console.log('\n🎉 Fix is working!');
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

