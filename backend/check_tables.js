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
    const pool = await mssql.connect(config);
    
    console.log('=== Document Tables ===');
    const tables = await pool.request().query(`
      SELECT name FROM sys.tables 
      WHERE name LIKE '%document%' OR name LIKE '%agent%' 
      ORDER BY name
    `);
    console.log(JSON.stringify(tables.recordset, null, 2));
    
    console.log('\n=== application_documents foreign keys ===');
    const fks = await pool.request().query(`
      SELECT 
        fk.name AS constraint_name,
        OBJECT_NAME(fk.parent_object_id) AS table_name,
        COL_NAME(fkc.parent_object_id, fkc.parent_column_id) AS column_name,
        OBJECT_NAME(fk.referenced_object_id) AS referenced_table,
        COL_NAME(fkc.referenced_object_id, fkc.referenced_column_id) AS referenced_column
      FROM sys.foreign_keys fk
      INNER JOIN sys.foreign_key_columns fkc ON fk.object_id = fkc.constraint_object_id
      WHERE OBJECT_NAME(fk.parent_object_id) = 'application_documents'
    `);
    console.log(JSON.stringify(fks.recordset, null, 2));
    
    await pool.close();
    process.exit(0);
  } catch(e) {
    console.error('Error:', e.message);
    process.exit(1);
  }
})();

