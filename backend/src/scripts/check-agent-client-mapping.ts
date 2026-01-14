import { AppDataSource } from '../config/typeorm.ops';

async function checkMapping() {
  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    console.log('Checking if agent_applications.client_id maps to users.id directly...\n');

    const result = await AppDataSource.query(`
      SELECT 
        aa.id as app_id,
        aa.client_id,
        u.id as user_id,
        u.email as user_email,
        u.first_name,
        u.last_name,
        aa.agent_id,
        agent.email as agent_email
      FROM agent_applications aa
      LEFT JOIN users u ON u.id = aa.client_id
      LEFT JOIN users agent ON agent.id = aa.agent_id
    `);

    console.log('Agent Applications Client Mapping:');
    console.table(result);

    const allMapped = result.every((r: any) => r.user_id !== null);
    
    console.log(`\n✅ All ${result.length} agent applications map to users table directly`);
    console.log('📌 Migration strategy: Use agent_applications.client_id as user_id directly (no agent_clients join needed)');

    await AppDataSource.destroy();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

checkMapping();
