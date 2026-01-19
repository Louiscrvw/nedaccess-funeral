const { AppDataSource } = require('./dist/config/typeorm.ops');

async function dropConstraint() {
  try {
    await AppDataSource.initialize();
    console.log('✅ Database connected\n');
    
    // Check if constraint exists
    console.log('Checking for UQ_workflow_user constraint...');
    const constraintExists = await AppDataSource.query(`
      SELECT 1 
      FROM sys.indexes 
      WHERE name = 'UQ_workflow_user' 
      AND object_id = OBJECT_ID('workflow_instances')
    `);
    
    if (constraintExists && constraintExists.length > 0) {
      console.log('✅ Constraint found, dropping...');
      await AppDataSource.query(`DROP INDEX UQ_workflow_user ON workflow_instances`);
      console.log('✅ UQ_workflow_user constraint dropped successfully!');
    } else {
      console.log('⚠️  Constraint does not exist (already dropped?)');
    }
    
    // Verify the correct constraint still exists
    console.log('\nVerifying UQ_workflow_app constraint...');
    const correctConstraint = await AppDataSource.query(`
      SELECT 1 
      FROM sys.indexes 
      WHERE name = 'UQ_workflow_app' 
      AND object_id = OBJECT_ID('workflow_instances')
    `);
    
    if (correctConstraint && correctConstraint.length > 0) {
      console.log('✅ UQ_workflow_app constraint exists (good!)');
    } else {
      console.error('❌ ERROR: UQ_workflow_app constraint is missing!');
    }
    
    // List remaining constraints
    console.log('\n=== REMAINING WORKFLOW CONSTRAINTS ===');
    const allConstraints = await AppDataSource.query(`
      SELECT 
        i.name AS constraint_name, 
        i.is_unique,
        STRING_AGG(c.name, ', ') AS columns
      FROM sys.indexes i
      JOIN sys.index_columns ic ON i.object_id = ic.object_id AND i.index_id = ic.index_id
      JOIN sys.columns c ON ic.object_id = c.object_id AND ic.column_id = c.column_id
      WHERE i.object_id = OBJECT_ID('workflow_instances')
      AND i.is_unique = 1
      GROUP BY i.name, i.is_unique
      ORDER BY i.name
    `);
    console.log(JSON.stringify(allConstraints, null, 2));
    
    await AppDataSource.destroy();
    console.log('\n✅ Done!');
  } catch (error) {
    console.error('❌ Error:', error.message);
    console.error(error.stack);
    process.exit(1);
  }
}

dropConstraint();
