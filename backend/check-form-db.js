const { AppDataSource } = require('/var/www/backend-staging/current/dist/data-source');

AppDataSource.initialize().then(async () => {
  const result = await AppDataSource.query(
    `SELECT TOP 1 json_schema FROM form_definitions 
     WHERE product_id = (SELECT id FROM products WHERE key_slug = @0) 
     AND is_active = 1`,
    ['funeral_cover_tcs']
  );
  
  if (result.length > 0) {
    const formJson = JSON.parse(result[0].json_schema);
    console.log('Form has workflow:', !!formJson.workflow);
    console.log('Setup section fields:', formJson.sections[1].fields.map(f => `${f.key} (${f.type})`));
    console.log('\nField 1 (info) details:', JSON.stringify(formJson.sections[1].fields[1], null, 2));
  }
  
  process.exit(0);
}).catch(err => {
  console.error('Error:', err.message);
  process.exit(1);
});
