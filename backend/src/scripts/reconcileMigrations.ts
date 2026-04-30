/**
 * Reconcile the typeorm `migrations` history table against the migration files
 * shipped in this release.
 *
 * Use case: a migration's schema changes already exist in the database (e.g. a
 * table was created manually, or a previous migration run crashed before the
 * row was written to the migrations table) but typeorm thinks the migration
 * is still pending and refuses to start because re-running the CREATE TABLE
 * fails with "already exists".
 *
 * Modes:
 *   --dry-run            (default) just print what would happen
 *   --mark <Name>        mark one specific migration as applied
 *   --mark-if-applied    auto-detect: for each missing migration, run a
 *                        lightweight probe to see if its primary table already
 *                        exists; if it does, insert a row into migrations
 *                        without running its up()
 *   --apply              actually perform the inserts (used with --mark or
 *                        --mark-if-applied)
 *
 * Examples:
 *   node dist/scripts/reconcileMigrations.js
 *   node dist/scripts/reconcileMigrations.js --mark CreateApiConfigurationsTables20260406000001 --apply
 *   node dist/scripts/reconcileMigrations.js --mark-if-applied
 *   node dist/scripts/reconcileMigrations.js --mark-if-applied --apply
 *
 * After reconciling, re-run:
 *   node dist/scripts/runMigrations.js
 */

import { AppDataSource } from '../config/typeorm.ops';
import path from 'path';
import fs from 'fs';

interface MigrationFile {
  name: string;
  timestamp: number;
  filePath: string;
}

interface ProbeResult {
  name: string;
  primaryObjectName: string | null;
  alreadyApplied: boolean;
}

function parseArgs() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const markIfApplied = args.includes('--mark-if-applied');
  const markIdx = args.indexOf('--mark');
  const markName = markIdx >= 0 ? args[markIdx + 1] : null;
  return { apply, markIfApplied, markName };
}

function discoverMigrationFiles(): MigrationFile[] {
  const dir = path.join(process.cwd(), 'dist', 'migrations', 'ops');
  if (!fs.existsSync(dir)) {
    throw new Error(`Migrations dir not found: ${dir}`);
  }
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js'));

  const out: MigrationFile[] = [];
  for (const file of files) {
    const full = path.join(dir, file);
    let mod: Record<string, unknown>;
    try {
      mod = require(full);
    } catch (err) {
      console.warn(`  WARN failed to require ${file}: ${(err as Error).message}`);
      continue;
    }

    // A typeorm Migration class is a constructor whose prototype has both
    // `up` and `down` methods. The class name does NOT have to contain
    // the substring "Migration" (e.g. CreateApiConfigurationsTables...).
    const candidate = Object.values(mod).find((v) => {
      if (typeof v !== 'function') return false;
      const proto = (v as { prototype?: Record<string, unknown> }).prototype;
      return !!proto && typeof proto.up === 'function' && typeof proto.down === 'function';
    }) as (new () => { name?: string }) | undefined;

    if (!candidate) {
      console.warn(`  WARN no Migration class found in ${file}`);
      continue;
    }

    const instance = new candidate();
    const name = instance.name || (candidate as unknown as { name: string }).name;

    const tsMatch = name.match(/(\d{12,})$/);
    const timestamp = tsMatch ? Number(tsMatch[1]) : 0;
    out.push({ name, timestamp, filePath: full });
  }
  return out.sort((a, b) => a.timestamp - b.timestamp);
}

/**
 * Best-effort probe: read the migration's source file and try to identify the
 * first CREATE TABLE statement, then check if that object exists in MS SQL.
 * If we can't extract a table name, returns null so we skip auto-marking it.
 */
async function probeAlreadyApplied(file: MigrationFile): Promise<ProbeResult> {
  const src = fs.readFileSync(file.filePath, 'utf-8');
  const m = src.match(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:\[?dbo\]?\.)?\[?([a-zA-Z_][a-zA-Z0-9_]*)\]?/i);
  if (!m) {
    return { name: file.name, primaryObjectName: null, alreadyApplied: false };
  }
  const tableName = m[1] ?? null;
  if (!tableName) {
    return { name: file.name, primaryObjectName: null, alreadyApplied: false };
  }
  const exists = await AppDataSource.query(
    `SELECT 1 AS x FROM sysobjects WHERE name = @0 AND xtype = 'U'`,
    [tableName]
  );
  return {
    name: file.name,
    primaryObjectName: tableName,
    alreadyApplied: Array.isArray(exists) && exists.length > 0,
  };
}

async function readAppliedNames(): Promise<Set<string>> {
  const rows = (await AppDataSource.query(
    `SELECT name FROM migrations`
  )) as Array<{ name: string }>;
  return new Set(rows.map((r) => r.name));
}

async function insertMigrationRow(name: string, timestamp: number, apply: boolean) {
  if (!apply) {
    console.log(`  WOULD INSERT migrations row name="${name}" timestamp=${timestamp}`);
    return;
  }
  await AppDataSource.query(
    `INSERT INTO migrations (timestamp, name) VALUES (@0, @1)`,
    [timestamp, name]
  );
  console.log(`  INSERTED migrations row name="${name}" timestamp=${timestamp}`);
}

async function main() {
  const { apply, markIfApplied, markName } = parseArgs();
  const banner = apply ? '=== reconcileMigrations (APPLY) ===' : '=== reconcileMigrations (DRY RUN) ===';
  console.log(banner);

  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  // Sanity: the migrations table itself must exist (typeorm creates it on first run)
  const mtExists = await AppDataSource.query(
    `SELECT 1 AS x FROM sysobjects WHERE name = 'migrations' AND xtype = 'U'`
  );
  if (!Array.isArray(mtExists) || mtExists.length === 0) {
    console.error(
      'ERROR: migrations table does not exist yet. Run `node dist/scripts/runMigrations.js` once (it will fail on the first conflicting migration but will create the migrations table) and then re-run this script.'
    );
    process.exit(2);
  }

  const files = discoverMigrationFiles();
  const applied = await readAppliedNames();

  const missing = files.filter((f) => !applied.has(f.name));
  console.log(`Discovered ${files.length} migration files; ${applied.size} already recorded; ${missing.length} missing from history.`);

  if (markName) {
    const target = files.find((f) => f.name === markName);
    if (!target) {
      console.error(`Migration name not found in dist: ${markName}`);
      process.exit(1);
    }
    if (applied.has(markName)) {
      console.log(`Already recorded - nothing to do.`);
    } else {
      await insertMigrationRow(target.name, target.timestamp, apply);
    }
  } else if (markIfApplied) {
    let candidates = 0;
    for (const f of missing) {
      const probe = await probeAlreadyApplied(f);
      if (!probe.primaryObjectName) {
        console.log(`SKIP   ${f.name} - could not detect a primary CREATE TABLE`);
        continue;
      }
      if (probe.alreadyApplied) {
        candidates++;
        console.log(`MATCH  ${f.name} - object "${probe.primaryObjectName}" exists in DB`);
        await insertMigrationRow(f.name, f.timestamp, apply);
      } else {
        console.log(`PEND   ${f.name} - object "${probe.primaryObjectName}" not found, will be applied normally by runMigrations.js`);
      }
    }
    console.log(`\n${candidates} migration(s) ${apply ? 'reconciled' : 'would be reconciled'}.`);
  } else {
    console.log('\nMissing from history:');
    for (const f of missing) {
      console.log(`  - ${f.name}`);
    }
    console.log('\nNext steps:');
    console.log('  - To mark every missing migration whose primary table already exists in the DB:');
    console.log('      node dist/scripts/reconcileMigrations.js --mark-if-applied        # dry-run');
    console.log('      node dist/scripts/reconcileMigrations.js --mark-if-applied --apply');
    console.log('  - To mark a single specific migration as applied (without running it):');
    console.log('      node dist/scripts/reconcileMigrations.js --mark <Name> --apply');
    console.log('  - Then re-run:');
    console.log('      node dist/scripts/runMigrations.js');
  }

  await AppDataSource.destroy();
  process.exit(0);
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('reconcileMigrations failed:', err);
  process.exit(1);
});
