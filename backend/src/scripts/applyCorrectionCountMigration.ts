/**
 * One-off / targeted script to apply ONLY the corrections-counter migration
 * (20260422000001-AddApplicationCorrectionCount) on environments whose
 * `migrations` history table is out of sync with the actual schema.
 *
 * The full TypeORM `runMigrations()` pass is not safe to use here because
 * many older migrations have been applied to the schema directly without
 * being recorded in the migrations table, so they fail with
 * "object already exists" before this new migration can run.
 *
 * This script:
 *   1) idempotently adds applications.correction_count
 *   2) idempotently seeds system_settings.max_correction_cycles
 *   3) records the migration name in the `migrations` table (if missing)
 *
 * Usage on the server (after a deploy):
 *   cd /var/www/backend-staging/current
 *   node dist/scripts/applyCorrectionCountMigration.js
 */
import { AppDataSource } from '../config/typeorm.ops';
import { AddApplicationCorrectionCount20260422000001 } from '../migrations/ops/20260422000001-AddApplicationCorrectionCount';

async function main() {
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  const qr = AppDataSource.createQueryRunner();
  await qr.connect();

  try {
    const migration = new AddApplicationCorrectionCount20260422000001();
    const migrationName = (migration as any).name || 'AddApplicationCorrectionCount20260422000001';

    console.log(`[CORRECTIONS_MIGRATION] Running ${migrationName} idempotently`);
    await qr.startTransaction();
    try {
      await migration.up(qr);

      const existing = await qr.query(
        `SELECT TOP 1 1 AS hit FROM migrations WHERE name = @0`,
        [migrationName]
      );
      if (!existing || existing.length === 0) {
        const ts = Number((migrationName.match(/\d{12,}/) || [])[0]) || Date.now();
        await qr.query(
          `INSERT INTO migrations (timestamp, name) VALUES (@0, @1)`,
          [ts, migrationName]
        );
        console.log(`[CORRECTIONS_MIGRATION] Recorded ${migrationName} in migrations table (timestamp ${ts})`);
      } else {
        console.log(`[CORRECTIONS_MIGRATION] ${migrationName} already recorded in migrations table - skipping insert`);
      }

      await qr.commitTransaction();
      console.log('[CORRECTIONS_MIGRATION] Done');
    } catch (err) {
      await qr.rollbackTransaction();
      throw err;
    }
  } finally {
    await qr.release();
    await AppDataSource.destroy();
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[CORRECTIONS_MIGRATION] Failed:', err);
    process.exit(1);
  });
