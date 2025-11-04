const mssql = require('mssql');

const config = {
  server: 'w2.today-ww.net',
  port: 1433,
  database: 'nedaccess',
  user: 'NedAccess_user',
  password: 'pR7^mZ2@Vq9#Tb8!Nx4%Hd6?Lc3',
  options: {
    encrypt: true,
    trustServerCertificate: true
  }
};

(async () => {
  try {
    console.log('Connecting to database...');
    const pool = await mssql.connect(config);
    
    console.log('Dropping foreign key constraint fk_application_documents_app...');
    await pool.request().query(`
      ALTER TABLE application_documents 
      DROP CONSTRAINT fk_application_documents_app
    `);
    
    console.log('✅ Foreign key constraint removed successfully!');
    console.log('   application_documents.application_id can now reference both:');
    console.log('   - applications.id (regular applications)');
    console.log('   - agent_applications.id (agent applications)');
    
    await pool.close();
    process.exit(0);
  } catch(e) {
    console.error('❌ Error:', e.message);
    if (e.message.includes('does not exist')) {
      console.log('   (Constraint might already be removed)');
      process.exit(0);
    }
    process.exit(1);
  }
})();

