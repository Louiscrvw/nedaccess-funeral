const sql = require('mssql');
require('dotenv').config();

async function skipLogsMigration() {
  try {
    const pool = await sql.connect({
      server: process.env.LOGS_DB_HOST,
      database: process.env.LOGS_DB_NAME,
      user: process.env.LOGS_DB_USER,
      password: process.env.LOGS_DB_PASS,
      options: {
        encrypt: true,
        trustServerCertificate: true
      }
    });

    console.log('Connected to logs database');

    // Skip the duplicate migration
    const migrationName = 'CreateApiKeyRequestLogs20250111000001';
    const timestamp = 1736611200001; // Approximate timestamp
    
    await pool.request().query(`
      IF NOT EXISTS (SELECT 1 FROM migrations WHERE name = '${migrationName}')
      BEGIN
        INSERT INTO migrations (timestamp, name) VALUES (${timestamp}, '${migrationName}')
        PRINT 'Migration ${migrationName} marked as completed (skipped - table already exists)'
      END
    `);

    console.log(`✅ Skipped migration: ${migrationName}`);
    
    pool.close();
  } catch (e) {
    console.error('Error:', e.message);
  }
}

skipLogsMigration();

