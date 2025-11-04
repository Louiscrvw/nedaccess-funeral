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
    
    console.log('Checking if table exists...');
    const check = await pool.request().query('SELECT * FROM sys.tables WHERE name = \'temporary_uploads\'');
    
    if (check.recordset.length === 0) {
      console.log('Creating temporary_uploads table...');
      await pool.request().query(`
        CREATE TABLE temporary_uploads (
          id INT PRIMARY KEY IDENTITY(1,1),
          user_id INT NOT NULL,
          file_content VARBINARY(MAX) NOT NULL,
          mime_type VARCHAR(100) NOT NULL,
          size_bytes INT NOT NULL,
          original_name VARCHAR(500),
          created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
          expires_at DATETIME2 NOT NULL
        )
      `);
      
      console.log('Creating indexes...');
      await pool.request().query('CREATE INDEX IDX_temporary_uploads_expires ON temporary_uploads(expires_at)');
      await pool.request().query('CREATE INDEX IDX_temporary_uploads_user ON temporary_uploads(user_id)');
      
      console.log('✅ Created temporary_uploads table successfully!');
    } else {
      console.log('✅ Table temporary_uploads already exists');
    }
    
    await pool.close();
    process.exit(0);
  } catch(e) {
    console.error('❌ Error:', e.message);
    console.error(e);
    process.exit(1);
  }
})();
