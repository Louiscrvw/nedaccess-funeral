const sql = require('mssql');
require('dotenv').config();

async function test() {
  try {
    const pool = await sql.connect({
      server: process.env.OPS_DB_HOST,
      database: process.env.OPS_DB_NAME,
      user: process.env.OPS_DB_USER,
      password: process.env.OPS_DB_PASSWORD,
      options: {
        encrypt: true,
        trustServerCertificate: true
      }
    });

    console.log('Connected to database:', process.env.OPS_DB_NAME);
    console.log('As user:', process.env.OPS_DB_USER);
    
    // Test CREATE TABLE
    try {
      await pool.request().query('CREATE TABLE test_permissions_check (id int)');
      console.log('✅ CREATE TABLE succeeded');
      await pool.request().query('DROP TABLE test_permissions_check');
      console.log('✅ DROP TABLE succeeded');
    } catch (e) {
      console.log('❌ CREATE/DROP TABLE failed:', e.message);
    }

    // Check actual permissions
    const perms = await pool.request().query(`
      SELECT 
        USER_NAME() as current_user,
        HAS_PERMS_BY_NAME(DB_NAME(), 'DATABASE', 'CREATE TABLE') as can_create_table,
        IS_MEMBER('db_owner') as is_db_owner,
        IS_MEMBER('db_ddladmin') as is_ddladmin
    `);
    console.log('\nPermissions check:', perms.recordset[0]);

    pool.close();
  } catch (e) {
    console.error('Connection error:', e.message);
  }
}

test();

