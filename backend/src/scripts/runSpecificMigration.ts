import { AppDataSource } from '../config/typeorm.ops';
import { CreateUserConsentsTable20260202112325 } from '../migrations/ops/20260202112325-CreateUserConsentsTable';
import { AddDeletedAtToUsers20260202120000 } from '../migrations/ops/20260202120000-AddDeletedAtToUsers';

async function main() {
  const migrationName = process.argv[2];
  
  if (!migrationName) {
    console.error('Usage: yarn ts-node src/scripts/runSpecificMigration.ts <migration-name>');
    console.error('Available migrations:');
    console.error('  - CreateUserConsentsTable20260202112325');
    console.error('  - AddDeletedAtToUsers20260202120000');
    process.exit(1);
  }

  try {
    await AppDataSource.initialize();
    console.log('✅ Connected to database');

    const queryRunner = AppDataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      let migration;
      if (migrationName === 'CreateUserConsentsTable20260202112325') {
        migration = new CreateUserConsentsTable20260202112325();
      } else if (migrationName === 'AddDeletedAtToUsers20260202120000') {
        migration = new AddDeletedAtToUsers20260202120000();
      } else {
        throw new Error(`Unknown migration: ${migrationName}`);
      }

      console.log(`Running migration: ${migration.name}`);
      await migration.up(queryRunner);
      
      // Record migration in migrations table
      await queryRunner.query(`
        INSERT INTO migrations (timestamp, name)
        VALUES (${migration.name.match(/\d+/)?.[0] || Date.now()}, '${migration.name}')
      `);
      
      await queryRunner.commitTransaction();
      console.log(`✅ Migration ${migration.name} completed successfully`);
    } catch (err) {
      await queryRunner.rollbackTransaction();
      throw err;
    } finally {
      await queryRunner.release();
      await AppDataSource.destroy();
    }

    process.exit(0);
  } catch (err: any) {
    console.error('❌ Migration failed:', err.message);
    if (err.stack) {
      console.error(err.stack);
    }
    process.exit(1);
  }
}

main();
