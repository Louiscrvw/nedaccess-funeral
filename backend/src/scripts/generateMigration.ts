import { AppDataSource } from '../config/typeorm.ops.entity-driven';

async function generateMigration() {
  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    console.log('Generating migration from entities...');
    
    // Generate migration based on entity changes
    const migrations = await AppDataSource.driver.createSchemaBuilder().log();
    
    if (migrations.upQueries.length === 0) {
      console.log('No changes detected in entities.');
      return;
    }

    console.log('Changes detected:');
    migrations.upQueries.forEach((query, index) => {
      console.log(`${index + 1}. ${query.query}`);
    });

    console.log('\nTo generate a migration file, run:');
    console.log('npm run typeorm migration:generate -- src/migrations/ops/MigrationName');
    
  } catch (error) {
    console.error('Error generating migration:', error);
  } finally {
    await AppDataSource.destroy();
  }
}

generateMigration();
