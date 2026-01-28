const { AppDataSource } = require('./dist/config/typeorm.ops');

AppDataSource.initialize().then(async () => {
  const result = await AppDataSource.query(
    'SELECT json_schema FROM form_definitions WHERE product_id = (SELECT id FROM products WHERE key_slug = @0)',
    ['funeral_cover_tcs']
  );
  
  if (result.length === 0) {
    console.log('ERROR: Form not found in database!');
    process.exit(1);
  }
  
  const schema = JSON.parse(result[0].json_schema);
  const coverPlanField = schema.sections[0].fields.find(f => f.key === 'cover_plan');
  
  console.log('cover_plan field from database:');
  console.log(JSON.stringify(coverPlanField, null, 2));
  
  if (!coverPlanField.options || coverPlanField.options.length === 0) {
    console.log('\nERROR: options array is missing or empty in database!');
  } else {
    console.log(`\nOK: Found ${coverPlanField.options.length} options in database`);
  }
  
  await AppDataSource.destroy();
  process.exit(0);
}).catch(error => {
  console.error('ERROR:', error);
  process.exit(1);
});
