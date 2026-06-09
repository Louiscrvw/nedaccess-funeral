import { AppDataSource } from '../config/typeorm.ops';

/**
 * One-off corrective script: fixes two title values that were set incorrectly
 * by an earlier migration run.
 *
 *   GEN     / Gen     → GENRL     / Genrl
 *   MAJ-GEN / Maj-Gen → GENRL-MAJ / Genrl-maj
 *
 * Usage:
 *   yarn titles:correct           ← dry-run
 *   yarn titles:correct --commit  ← apply
 */

const CORRECTIONS = [
  { currentValue: 'GEN',     newValue: 'GENRL',     newLabel: 'Genrl' },
  { currentValue: 'MAJ-GEN', newValue: 'GENRL-MAJ', newLabel: 'Genrl-maj' },
];

async function main(): Promise<void> {
  const isDryRun = !process.argv.includes('--commit');

  // eslint-disable-next-line no-console
  const log = (msg: string) => console.log(msg);

  log('='.repeat(60));
  log('  TITLE CORRECTION SCRIPT');
  log(`  Mode: ${isDryRun ? '🔍 DRY-RUN' : '✅ COMMIT'}`);
  log('='.repeat(60));

  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
    log('✅ Connected\n');
  }

  const runner = AppDataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();

  try {
    for (const c of CORRECTIONS) {
      const rows = await runner.query(
        `SELECT id, value, label FROM dropdown_values
         WHERE category = 'title' AND value = @0`,
        [c.currentValue]
      ) as Array<{ id: number; value: string; label: string }>;

      if (rows.length === 0) {
        log(`  ⚠️  NOT FOUND: ${c.currentValue} — already corrected or missing`);
        continue;
      }

      const row = rows[0];
      if (!row) continue;
      log(`  ${c.currentValue} → ${c.newValue} / "${c.newLabel}" (id: ${row.id})`);

      if (!isDryRun) {
        await runner.query(
          `UPDATE dropdown_values SET value = @0, label = @1 WHERE id = @2`,
          [c.newValue, c.newLabel, row.id]
        );

        // Backfill identities
        const idRows = await runner.query(
          `SELECT COUNT(*) AS cnt FROM identities WHERE title = @0`,
          [c.currentValue]
        ) as Array<{ cnt: number }>;
        const idCount = idRows[0]?.cnt ?? 0;
        if (idCount > 0) {
          await runner.query(
            `UPDATE identities SET title = @0 WHERE title = @1`,
            [c.newValue, c.currentValue]
          );
          log(`    identities backfill: ${idCount} row(s)`);
        }

        // Backfill application_answers
        const aaRows = await runner.query(
          `SELECT COUNT(*) AS cnt FROM application_answers
           WHERE field_key = 'title' AND field_value = @0`,
          [c.currentValue]
        ) as Array<{ cnt: number }>;
        const aaCount = aaRows[0]?.cnt ?? 0;
        if (aaCount > 0) {
          await runner.query(
            `UPDATE application_answers SET field_value = @0
             WHERE field_key = 'title' AND field_value = @1`,
            [c.newValue, c.currentValue]
          );
          log(`    application_answers backfill: ${aaCount} row(s)`);
        }
      }
    }

    if (isDryRun) {
      await runner.rollbackTransaction();
      log('\n🔍 DRY-RUN complete — no changes written. Re-run with --commit to apply.');
    } else {
      await runner.commitTransaction();
      log('\n✅ Corrections committed.');
    }
  } catch (err: unknown) {
    await runner.rollbackTransaction();
    const message = err instanceof Error ? err.message : String(err);
    log(`\n❌ ERROR — rolled back: ${message}`);
    throw err;
  } finally {
    await runner.release();
    await AppDataSource.destroy();
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  // eslint-disable-next-line no-console
  console.error('Fatal:', message);
  process.exit(1);
});
