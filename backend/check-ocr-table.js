const { AppDataSource } = require('./dist/config/typeorm.ops');

async function checkOcrTable() {
  try {
    await AppDataSource.initialize();
    
    const cols = await AppDataSource.query(`
      SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE 
      FROM INFORMATION_SCHEMA.COLUMNS 
      WHERE TABLE_NAME='document_ocr' 
      ORDER BY ORDINAL_POSITION
    `);
    
    console.log('document_ocr table columns:');
    console.log(JSON.stringify(cols, null, 2));
    
    await AppDataSource.destroy();
  } catch (error) {
    console.error('Error:', error.message);
    process.exit(1);
  }
}

checkOcrTable();
