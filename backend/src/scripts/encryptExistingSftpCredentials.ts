/**
 * One-off script to encrypt plain-text SFTP credentials in sftp_configurations.
 *
 * Scans every row's `password` and `private_key` columns. For each non-null
 * value, attempts to decrypt it via openSecret(). If that succeeds the value
 * is already encrypted and the row is skipped. If it fails, the value is
 * treated as plaintext and re-saved with sealSecret().
 *
 * Idempotent: re-running reports SKIP for every row that has already been
 * processed.
 *
 * Usage:
 *   yarn script:encrypt-sftp-credentials              # apply changes
 *   yarn script:encrypt-sftp-credentials -- --dry-run # report only, no writes
 */

import 'dotenv/config';
import { AppDataSource } from '../config/typeorm.ops';
import { sealSecret, openSecret } from '../services/secrets';

interface SftpConfigRow {
  id: string;
  name: string;
  password: string | null;
  private_key: string | null;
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

  console.log(`\n=== SFTP credentials backfill${DRY_RUN ? ' (DRY RUN)' : ''} ===\n`);

  const rows = await AppDataSource.query<SftpConfigRow[]>(
    `SELECT id, name, password, private_key FROM sftp_configurations`
  );

  if (rows.length === 0) {
    console.log('No rows in sftp_configurations.');
    await AppDataSource.destroy();
    return;
  }

  let updated = 0;
  let skipped = 0;
  let errored = 0;

  for (const row of rows) {
    const updates: { password?: string; private_key?: string } = {};
    const fieldNotes: string[] = [];

    for (const field of ['password', 'private_key'] as const) {
      const value = row[field];
      if (!value || value.length === 0) {
        fieldNotes.push(`${field}=empty`);
        continue;
      }

      if (isAlreadyEncrypted(value)) {
        fieldNotes.push(`${field}=SKIP(encrypted)`);
        continue;
      }

      try {
        updates[field] = sealSecret(value);
        fieldNotes.push(`${field}=ENCRYPT`);
      } catch (err: any) {
        errored++;
        fieldNotes.push(`${field}=ERROR(${err?.message || 'unknown'})`);
      }
    }

    const tag = `[id=${row.id} name="${row.name}"]`;

    if (Object.keys(updates).length === 0) {
      skipped++;
      console.log(`  SKIP   ${tag} ${fieldNotes.join(' ')}`);
      continue;
    }

    if (DRY_RUN) {
      console.log(`  WOULD  ${tag} ${fieldNotes.join(' ')}`);
      updated++;
      continue;
    }

    const setClauses: string[] = [];
    const params: any[] = [];
    let i = 0;
    if (updates.password !== undefined) {
      setClauses.push(`password = @${i++}`);
      params.push(updates.password);
    }
    if (updates.private_key !== undefined) {
      setClauses.push(`private_key = @${i++}`);
      params.push(updates.private_key);
    }
    setClauses.push(`updated_at = GETUTCDATE()`);
    params.push(row.id);

    await AppDataSource.query(
      `UPDATE sftp_configurations SET ${setClauses.join(', ')} WHERE id = @${i}`,
      params
    );
    updated++;
    console.log(`  DONE   ${tag} ${fieldNotes.join(' ')}`);
  }

  console.log(`\nFinished: ${updated} ${DRY_RUN ? 'would-update' : 'updated'}, ${skipped} skipped, ${errored} errored.\n`);
  await AppDataSource.destroy();
}

main().catch((err) => {
  console.error('Script failed:', err);
  process.exit(1);
});
