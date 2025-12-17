const { AppDataSource } = require('./dist/config/typeorm.ops');
async function run() {
  await AppDataSource.initialize();
  
  const identities = await AppDataSource.query(
    'SELECT id, user_id, first_name, last_name, id_number, verification_source, verified_by_agent_id FROM identities ORDER BY id DESC'
  );
  console.log('All identities:');
  console.log(JSON.stringify(identities, null, 2));
  
  // Check for duplicate id_numbers
  const duplicates = await AppDataSource.query(`
    SELECT id_number, COUNT(*) as count 
    FROM identities 
    GROUP BY id_number 
    HAVING COUNT(*) > 1
  `);
  if (duplicates.length > 0) {
    console.log('\nDuplicate ID numbers found:', JSON.stringify(duplicates, null, 2));
  }
  
  process.exit(0);
}
run().catch(e => { console.error(e); process.exit(1); });
