import { AppDataSource } from '../config/typeorm.ops';

async function main() {
  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }
    const results = await AppDataSource.runMigrations();
    // eslint-disable-next-line no-console
    console.log('Migrations executed:', results.map((r) => r.name));
    await AppDataSource.destroy();
    process.exit(0);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('Migration failed:', err);
    process.exit(1);
  }
}

main();


