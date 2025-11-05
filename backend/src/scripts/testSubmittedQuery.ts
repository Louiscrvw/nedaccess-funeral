import { AppDataSource } from '../config/typeorm.ops';

async function main() {
  console.log('🧪 Testing Submitted Applications Query Fix...\n');
  
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  try {
    // Test the fixed query
    const params: any[] = [];
    const statusIdx = params.length; params.push('SUBMITTED');
    const whereSql = `WHERE a.status = @${statusIdx}`;
    const offset = 0;
    const size = 25;
    const offsetIdx = params.length; params.push(offset);
    const sizeIdx = params.length; params.push(size);
    
    const userAppsQuery = `
      SELECT a.id, a.user_id, a.product_id, a.status, a.created_at, a.updated_at,
             u.email AS user_email,
             p.key_slug AS product_key, p.name AS product_name,
             'user' as source
      FROM applications a
      JOIN users u ON u.id = a.user_id
      JOIN products p ON p.id = a.product_id
      ${whereSql}
    `;
    
    const agentAppsQuery = `
      SELECT aa.id, aa.client_id as user_id, aa.product_id, aa.status, aa.created_at, aa.updated_at,
             u.email AS user_email,
             p.key_slug AS product_key, p.name AS product_name,
             'agent' as source
      FROM agent_applications aa
      JOIN users u ON u.id = aa.client_id
      JOIN products p ON p.id = aa.product_id
      ${whereSql.replace(/a\.status/g, 'aa.status')}
    `;
    
    const combinedQuery = `
      SELECT * FROM (
        ${userAppsQuery}
        UNION ALL
        ${agentAppsQuery}
      ) combined
      ORDER BY updated_at DESC
      OFFSET @${offsetIdx} ROWS FETCH NEXT @${sizeIdx} ROWS ONLY
    `;
    
    const countQuery = `
      SELECT COUNT(*) AS cnt FROM (
        SELECT a.id FROM applications a
        JOIN users u ON u.id = a.user_id
        JOIN products p ON p.id = a.product_id
        ${whereSql}
        UNION ALL
        SELECT aa.id FROM agent_applications aa
        JOIN users u ON u.id = aa.client_id
        JOIN products p ON p.id = aa.product_id
        ${whereSql.replace(/a\.status/g, 'aa.status')}
      ) combined
    `;

    const [items, totalRows] = await Promise.all([
      AppDataSource.query(combinedQuery, params),
      AppDataSource.query(countQuery, params.slice(0, 1)),
    ]);
    
    const total = Number(totalRows[0]?.cnt || 0);
    
    console.log('✅ Query SUCCESS!');
    console.log(`  Total SUBMITTED applications: ${total}`);
    console.log(`  Items returned: ${items.length}`);
    
    if (items.length > 0) {
      console.log('\n=== SUBMITTED Applications ===');
      items.forEach((item: any) => {
        console.log(`  App ID ${item.id}: ${item.product_key} - ${item.user_email} (${item.source})`);
      });
    } else {
      console.log('\n⚠️  No SUBMITTED applications found!');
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

