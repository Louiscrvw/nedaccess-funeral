const sql = require('mssql');
require('dotenv').config();

async function skipMigration() {
  try {
    const pool = await sql.connect({
      server: process.env.OPS_DB_HOST,
      database: process.env.OPS_DB_NAME,
      user: process.env.OPS_DB_USER,
      password: process.env.OPS_DB_PASS,
      options: {
        encrypt: true,
        trustServerCertificate: true
      }
    });

    console.log('Connected to database');

    // Check existing migrations
    const existing = await pool.request().query('SELECT name FROM migrations ORDER BY timestamp');
    console.log('\n✅ Completed migrations:', existing.recordset.length);
    
    // Insert problematic migrations to skip them
    const migrationsToSkip = [
      { name: 'AddKycDataToUserProfiles20250111000004', timestamp: 1736611200000 },
      { name: 'RecreateKycCoreTables20250124000002', timestamp: 1737734400000 },
      { name: 'CreateOcrReviewsTable20251025000003', timestamp: 1745107200000 },
      { name: 'RemoveKycDataColumn20251027073128', timestamp: 1748294400000 },
      { name: 'RemoveKycDataColumn20251104000001', timestamp: 1748899200000 }
    ];
    
    for (const migration of migrationsToSkip) {
      await pool.request().query(`
        IF NOT EXISTS (SELECT 1 FROM migrations WHERE name = '${migration.name}')
        BEGIN
          INSERT INTO migrations (timestamp, name) VALUES (${migration.timestamp}, '${migration.name}')
          PRINT 'Migration ${migration.name} marked as completed (skipped)'
        END
      `);
      console.log(`✅ Skipped migration: ${migration.name}`);
    }
    
    pool.close();
  } catch (e) {
    console.error('Error:', e.message);
  }
}

skipMigration();

