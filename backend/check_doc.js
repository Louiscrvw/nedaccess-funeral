const mssql = require('mssql');

const config = {
  server: process.env.OPS_DB_HOST || 'localhost',
  port: process.env.OPS_DB_PORT ? Number(process.env.OPS_DB_PORT) : 1433,
  database: process.env.OPS_DB_NAME || 'nedaccess',
  user: process.env.OPS_DB_USER || 'SA',
  password: process.env.OPS_DB_PASS || 'YourStrong@Passw0rd',
  options: {
    encrypt: true,
    trustServerCertificate: true
  }
};

(async () => {
  try {
    const pool = await mssql.connect(config);
    
    console.log('=== Document 14 ===');
    const doc = await pool.request().query('SELECT id, application_id, doc_key, created_at FROM application_documents WHERE id=14');
    console.log(doc.recordset[0] || 'Not found');
    
    console.log('\n=== Application 39 (agent app) ===');
    const app39 = await pool.request().query('SELECT id, status, agent_id, client_id FROM agent_applications WHERE id=39');
    console.log(app39.recordset[0] || 'Not found');
    
    console.log('\n=== Application 47 ===');
    const app47 = await pool.request().query('SELECT id, status FROM applications WHERE id=47');
    console.log(app47.recordset[0] || 'Not found');
    
    console.log('\n=== Latest 5 agent applications ===');
    const latest = await pool.request().query('SELECT TOP 5 id, status, agent_id, client_id, created_at FROM agent_applications ORDER BY id DESC');
    console.log(latest.recordset);
    
    await pool.close();
  } catch (e) {
    console.error('Error:', e.message);
    process.exit(1);
  }
})();

