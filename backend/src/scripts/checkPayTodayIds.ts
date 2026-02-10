import { AppDataSource } from '../config/typeorm.ops';

async function checkIds() {
  try {
    await AppDataSource.initialize();
    
    // Get all columns
    const columns = await AppDataSource.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS 
       WHERE TABLE_NAME = 'users' 
       ORDER BY ORDINAL_POSITION`
    );
    console.log('\nUsers table columns:');
    columns.forEach((col: any) => console.log(`  - ${col.COLUMN_NAME}`));
    
    // Get old user
    const oldUser = await AppDataSource.query('SELECT * FROM users WHERE id = 92');
    console.log('\n\nOld user (ID 92):');
    console.log(JSON.stringify(oldUser[0], null, 2));
    
    // Get new user
    const newUser = await AppDataSource.query('SELECT * FROM users WHERE id = 238');
    console.log('\n\nNew user (ID 238):');
    console.log(JSON.stringify(newUser[0], null, 2));
    
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

checkIds();
