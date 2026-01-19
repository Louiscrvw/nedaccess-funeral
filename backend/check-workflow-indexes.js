const { AppDataSource } = require('./dist/config/typeorm.ops');

async function checkIndexes() {
  try {
    await AppDataSource.initialize();
    
    const indexes = await AppDataSource.query(`
      SELECT 
        i.name AS index_name, 
        i.is_unique,
        c.name AS column_name
      FROM sys.indexes i
      JOIN sys.index_columns ic ON i.object_id = ic.object_id AND i.index_id = ic.index_id
      JOIN sys.columns c ON ic.object_id = c.object_id AND ic.column_id = c.column_id
      WHERE i.object_id = OBJECT_ID('workflow_instances')
      ORDER BY i.name, ic.index_column_id
    `);
    
    console.log('workflow_instances indexes:');
    console.log(JSON.stringify(indexes, null, 2));
    
    await AppDataSource.destroy();
  } catch (error) {
    console.error('Error:', error.message);
    process.exit(1);
  }
}

checkIndexes();
