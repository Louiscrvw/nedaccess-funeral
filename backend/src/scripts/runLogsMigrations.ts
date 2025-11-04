import { LogsDataSource } from '../config/typeorm.logs';

async function main() {
  try {
    if (!LogsDataSource.isInitialized) {
      await LogsDataSource.initialize();
    }
    const results = await LogsDataSource.runMigrations();
    // eslint-disable-next-line no-console
    console.log('Logs migrations executed:', results.map((r) => r.name));
    await LogsDataSource.destroy();
    process.exit(0);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('Logs migration failed:', err);
    process.exit(1);
  }
}

main();
