/**
 * One-off script to encrypt plain-text sensitive values in aws_config.
 *
 * Finds all rows with is_sensitive = 1 whose config_value is NOT already
 * encrypted (i.e. openSecret fails), encrypts them with sealSecret(),
 * and updates the row.
 *
 * Usage:  yarn ts-node src/scripts/encryptAwsConfigSecrets.ts
 */

import 'dotenv/config';
import { AppDataSource } from '../config/typeorm.ops';
import { sealSecret, openSecret } from '../services/secrets';

async function main() {
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  const rows = await AppDataSource.query(
    `SELECT id, config_key, config_value FROM aws_config WHERE is_sensitive = 1`
  );

  if (rows.length === 0) {
    console.log('No sensitive rows found in aws_config.');
    return;
  }

  let encrypted = 0;
  let skipped = 0;

  for (const row of rows) {
    if (!row.config_value || row.config_value.length === 0) {
      console.log(`  SKIP  ${row.config_key} — empty value`);
      skipped++;
      continue;
    }

    // Check if already encrypted by trying to decrypt
    try {
      openSecret(row.config_value);
      console.log(`  SKIP  ${row.config_key} — already encrypted`);
      skipped++;
      continue;
    } catch {
      // Not encrypted yet — proceed
    }

    const sealed = sealSecret(row.config_value);
    await AppDataSource.query(
      `UPDATE aws_config SET config_value = @0, updated_at = GETUTCDATE() WHERE id = @1`,
      [sealed, row.id]
    );
    console.log(`  DONE  ${row.config_key} — encrypted`);
    encrypted++;
  }

  console.log(`\nFinished: ${encrypted} encrypted, ${skipped} skipped.`);
  await AppDataSource.destroy();
}

main().catch((err) => {
  console.error('Script failed:', err);
  process.exit(1);
});
