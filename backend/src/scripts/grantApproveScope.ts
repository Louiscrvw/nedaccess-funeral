/**
 * One-off script: grant the `applications:approve` scope to every active API
 * key that already has `applications:write`, preserving existing partner
 * integration behaviour after the scope was introduced.
 *
 * Usage: ts-node -P tsconfig.json src/scripts/grantApproveScope.ts
 */
import 'dotenv/config';
import { AppDataSource } from '../config/typeorm.ops';
import { runQuery } from '../queries/base';

async function main() {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  console.log('Connected to ops DB.');

  const keys = await runQuery<Array<{ id: number; name: string; scopes: string }>>(
    `SELECT id, name, scopes FROM api_keys WHERE revoked_at IS NULL`,
    [],
  );

  let updated = 0;
  for (const key of keys) {
    let scopes: string[];
    try {
      scopes = JSON.parse(key.scopes);
    } catch {
      console.warn(`  Skipped key #${key.id} (${key.name}): invalid scopes JSON`);
      continue;
    }

    if (!scopes.includes('applications:write')) continue;
    if (scopes.includes('applications:approve')) {
      console.log(`  Key #${key.id} (${key.name}): already has applications:approve — skip`);
      continue;
    }

    scopes.push('applications:approve');
    await runQuery(`UPDATE api_keys SET scopes = @1 WHERE id = @0`, [key.id, JSON.stringify(scopes)]);
    console.log(`  Key #${key.id} (${key.name}): granted applications:approve`);
    updated++;
  }

  console.log(`\nDone. Updated ${updated} key(s).`);
  process.exit(0);
}

main().catch((err) => {
  console.error('Script failed:', err);
  process.exit(1);
});
