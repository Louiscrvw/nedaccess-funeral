const { AppDataSource } = require('./dist/config/typeorm.ops');

async function checkAppTable() {
  try {
    await AppDataSource.initialize();
    
    const appId = 224;
    
    // Check regular applications table
    const regular = await AppDataSource.query('SELECT id, user_id, product_id, status, application_type, created_by_agent_id FROM applications WHERE id=@0', [appId]);
    console.log('In applications table:', regular.length > 0 ? 'YES' : 'NO');
    if (regular.length > 0) {
      console.log('  Data:', JSON.stringify(regular[0], null, 2));
    }
    
    // Check agent_applications table
    const agent = await AppDataSource.query('SELECT id, client_id, product_id, status FROM agent_applications WHERE id=@0', [appId]);
    console.log('In agent_applications table:', agent.length > 0 ? 'YES' : 'NO');
    if (agent.length > 0) {
      console.log('  Data:', JSON.stringify(agent[0], null, 2));
    }
    
    // Check documents
    const regularDocs = await AppDataSource.query('SELECT COUNT(*) as cnt FROM application_documents WHERE application_id=@0', [appId]);
    const agentDocs = await AppDataSource.query('SELECT COUNT(*) as cnt FROM agent_application_documents WHERE application_id=@0', [appId]);
    
    console.log('\nDocument counts:');
    console.log('  application_documents:', regularDocs[0].cnt);
    console.log('  agent_application_documents:', agentDocs[0].cnt);
    
    await AppDataSource.destroy();
  } catch (error) {
    console.error('Error:', error.message);
    process.exit(1);
  }
}

checkAppTable();
