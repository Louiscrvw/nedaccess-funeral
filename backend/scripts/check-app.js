const sql = require('mssql');
require('dotenv').config();
async function check() {
  const config = {
    user: process.env.OPS_DB_USER,
    password: process.env.OPS_DB_PASS,
    server: process.env.OPS_DB_HOST,
    database: process.env.OPS_DB_NAME,
    options: { encrypt: true, trustServerCertificate: true }
  };
  await sql.connect(config);
  const result = await sql.query`SELECT id, status, submitted_at FROM applications WHERE id = 4`;
  console.log('Application ID 4:', JSON.stringify(result.recordset, null, 2));
  await sql.close();
}
check();

