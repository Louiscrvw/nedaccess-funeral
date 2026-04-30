/**
 * One-off script to encrypt plain-text secret values in api_configurations.
 *
 * Scans every row where is_secret = 1. For each non-null config_value,
 * attempts to decrypt it via openSecret(). If that succeeds the value is
 * already encrypted and the row is skipped. If it fails, the value is
 * treated as plaintext and re-saved with sealSecret().
 *
 * Idempotent: re-running reports SKIP for every row that has already been
 * processed.
 *
 * Usage:
 *   yarn script:encrypt-api-config-secrets              # apply changes
 *   yarn script:encrypt-api-config-secrets -- --dry-run # report only, no writes
 */

import 'dotenv/config';
import { AppDataSource } from '../config/typeorm.ops';
import { sealSecret, openSecret } from '../services/secrets';

interface ApiConfigRow {
  id: number;
  service_key: string;
  environment: string;
  config_key: string;
  config_value: string | null;
}

const DRY_RUN = process.argv.includes('--dry-run');

function isAlreadyEncrypted(value: string): boolean {
  try {
    openSecret(value);
    return true;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  console.log(`\n=== api_configurations secrets backfill${DRY_RUN ? ' (DRY RUN)' : ''} ===\n`);

  const rows = await AppDataSource.query<ApiConfigRow[]>(
    `SELECT id, service_key, environment, config_key, config_value
       FROM api_configurations
      WHERE is_secret = 1`
  );

  if (rows.length === 0) {
    console.log('No secret rows found in api_configurations.');
    await AppDataSource.destroy();
    return;
  }

  let updated = 0;
  let skipped = 0;
  let errored = 0;

  for (const row of rows) {
    const tag = `[id=${row.id} ${row.service_key}/${row.environment}/${row.config_key}]`;

    if (!row.config_value || row.config_value.length === 0) {
      console.log(`  SKIP   ${tag} empty value`);
      skipped++;
      continue;
    }

    if (isAlreadyEncrypted(row.config_value)) {
      console.log(`  SKIP   ${tag} already encrypted`);
      skipped++;
      continue;
    }

    let sealed: string;
    try {
      sealed = sealSecret(row.config_value);
    } catch (err: any) {
      console.log(`  ERROR  ${tag} sealSecret failed: ${err?.message || 'unknown'}`);
      errored++;
      continue;
    }

    if (DRY_RUN) {
      console.log(`  WOULD  ${tag} encrypt`);
      updated++;
      continue;
    }

    await AppDataSource.query(
      `UPDATE api_configurations
          SET config_value = @0, updated_at = GETUTCDATE()
        WHERE id = @1`,
      [sealed, row.id]
    );
    console.log(`  DONE   ${tag} encrypted`);
    updated++;
  }

  console.log(`\nFinished: ${updated} ${DRY_RUN ? 'would-update' : 'updated'}, ${skipped} skipped, ${errored} errored.\n`);
  await AppDataSource.destroy();
}

main().catch((err) => {
  console.error('Script failed:', err);
  process.exit(1);
});
