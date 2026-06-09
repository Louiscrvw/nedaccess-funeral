import * as fs from 'fs';
import * as path from 'path';
import { AppDataSource } from '../config/typeorm.ops';

/**
 * Script to update title dropdown values:
 *
 * RENAMES (value + label change):
 *   CORPORAL   → CPL       / Cpl
 *   ESTATELATE → ESTATE    / Estate
 *   GENERAL    → GENRL     / Genrl
 *   GENL-MAJ   → GENRL-MAJ / Genrl-maj
 *   LT GEN     → LT-GEN    / Lt-Gen   (pre-existing LT-GEN duplicate removed)
 *
 * SOFT-DELETES (is_active = 0):
 *   AG, AMBASSADOR, ATTY, BRIG GENL, CARDINAL, CHAPLIN,
 *   KING, MAYOR, PRESIDENT, PRINCE, PRINCESS, QUEEN
 *
 * DATA BACKFILL:
 *   identities.title and application_answers.field_value (where field_key = 'title')
 *   are updated to use the new value codes.
 *
 * Usage:
 *   yarn titles:update           ← dry-run (default, no DB changes)
 *   yarn titles:update --commit  ← apply all changes
 */

// ── Configuration ────────────────────────────────────────────────────────────

interface TitleRename {
  oldValue: string;
  newValue: string;
  newLabel: string;
  sortOrder: number;
}

const RENAMES: TitleRename[] = [
  { oldValue: 'CORPORAL',   newValue: 'CPL',       newLabel: 'Cpl',       sortOrder: 31 },
  { oldValue: 'ESTATELATE', newValue: 'ESTATE',    newLabel: 'Estate',    sortOrder: 33 },
  { oldValue: 'GENERAL',    newValue: 'GENRL',     newLabel: 'Genrl',     sortOrder: 42 },
  { oldValue: 'GENL-MAJ',   newValue: 'GENRL-MAJ', newLabel: 'Genrl-maj', sortOrder: 17 },
  { oldValue: 'LT GEN',     newValue: 'LT-GEN',    newLabel: 'Lt-Gen',    sortOrder: 37 },
];

// Pre-existing standalone entries whose values collide with a rename target.
// These must be deleted BEFORE the rename step to avoid unique-key violations.
// LT-GEN exists as a standalone entry that would collide with 'LT GEN' → 'LT-GEN'.
// GENRL-MAJ and MAJ-GEN are not expected to pre-exist, but listed defensively.
const DUPLICATE_VALUES_TO_DELETE = ['LT-GEN', 'GENRL-MAJ'];

const SOFT_DELETE_VALUES = [
  'AG', 'AMBASSADOR', 'ATTY', 'BRIG GENL', 'CARDINAL', 'CHAPLIN',
  'KING', 'MAYOR', 'PRESIDENT', 'PRINCE', 'PRINCESS', 'QUEEN',
];

// ── Helpers ──────────────────────────────────────────────────────────────────

function divider(char = '─', width = 70): string {
  return char.repeat(width);
}

function log(msg: string): void {
  // eslint-disable-next-line no-console
  console.log(msg);
}

// ── Main ─────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const isDryRun = !process.argv.includes('--commit');

  log(divider('='));
  log('  TITLE DROPDOWN UPDATE SCRIPT');
  log(divider('='));
  log(`  Mode: ${isDryRun ? '🔍 DRY-RUN (no changes committed)' : '✅ COMMIT'}`);
  log(divider('='));
  log('');

  if (!AppDataSource.isInitialized) {
    log('🔌 Connecting to database...');
    await AppDataSource.initialize();
    log('✅ Connected\n');
  }

  const runner = AppDataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();

  try {
    // ── Step 1: Remove pre-existing entries that would collide with renames ──
    // Must run BEFORE the renames to avoid hitting the unique constraint.
    log(divider());
    log('STEP 1 — Remove pre-existing entries that conflict with renames');
    log(divider());

    for (const dupValue of DUPLICATE_VALUES_TO_DELETE) {
      const existing = await runner.query(
        `SELECT id, value, label, sort_order FROM dropdown_values
         WHERE category = 'title' AND value = @0`,
        [dupValue]
      ) as Array<{ id: number; value: string; label: string; sort_order: number }>;

      if (existing.length === 0) {
        log(`  ℹ️  No pre-existing entry for ${dupValue} — nothing to remove`);
        continue;
      }

      for (const d of existing) {
        log(`  DELETE pre-existing: ${d.value} id=${d.id} sort_order=${d.sort_order}`);
        if (!isDryRun) {
          await runner.query(`DELETE FROM dropdown_values WHERE id = @0`, [d.id]);
        }
      }
    }

    // ── Step 2: Rename titles ───────────────────────────────────────────────
    log('');
    log(divider());
    log('STEP 2 — Rename title values');
    log(divider());

    for (const rename of RENAMES) {
      const existing = await runner.query(
        `SELECT id, value, label, sort_order FROM dropdown_values
         WHERE category = 'title' AND value = @0`,
        [rename.oldValue]
      ) as Array<{ id: number; value: string; label: string; sort_order: number }>;

      if (existing.length === 0) {
        log(`  ⚠️  NOT FOUND: ${rename.oldValue} — skipping`);
        continue;
      }

      const row = existing[0];
      if (!row) continue;
      log(`  ${rename.oldValue} → ${rename.newValue} / "${rename.newLabel}" (id: ${row.id})`);

      if (!isDryRun) {
        await runner.query(
          `UPDATE dropdown_values
           SET value = @0, label = @1, sort_order = @2
           WHERE id = @3`,
          [rename.newValue, rename.newLabel, rename.sortOrder, row.id]
        );
      }
    }

    // ── Step 3: Soft-delete titles ──────────────────────────────────────────
    log('');
    log(divider());
    log('STEP 3 — Soft-delete removed titles (is_active = 0)');
    log(divider());

    for (const val of SOFT_DELETE_VALUES) {
      const rows = await runner.query(
        `SELECT id, label, is_active FROM dropdown_values
         WHERE category = 'title' AND value = @0`,
        [val]
      ) as Array<{ id: number; label: string; is_active: number }>;

      if (rows.length === 0) {
        log(`  ⚠️  NOT FOUND: ${val} — skipping`);
        continue;
      }

      const row = rows[0];
      if (!row) continue;
      if (row.is_active === 0) {
        log(`  ℹ️  Already inactive: ${val}`);
        continue;
      }

      log(`  Deactivate: ${val} / "${row.label}" (id: ${row.id})`);
      if (!isDryRun) {
        await runner.query(
          `UPDATE dropdown_values SET is_active = 0 WHERE id = @0`,
          [row.id]
        );
      }
    }

    // ── Step 4: Backfill identities.title ───────────────────────────────────
    log('');
    log(divider());
    log('STEP 4 — Backfill identities.title');
    log(divider());

    for (const rename of RENAMES) {
      const affectedRows = await runner.query(
        `SELECT COUNT(*) AS cnt FROM identities WHERE title = @0`,
        [rename.oldValue]
      ) as Array<{ cnt: number }>;

      const count = affectedRows[0]?.cnt ?? 0;
      log(`  identities: "${rename.oldValue}" → "${rename.newValue}" — ${count} row(s)`);

      if (count > 0 && !isDryRun) {
        await runner.query(
          `UPDATE identities SET title = @0 WHERE title = @1`,
          [rename.newValue, rename.oldValue]
        );
      }
    }

    // ── Step 5: Backfill application_answers ────────────────────────────────
    log('');
    log(divider());
    log('STEP 5 — Backfill application_answers (field_key = \'title\')');
    log(divider());

    for (const rename of RENAMES) {
      const affectedRows = await runner.query(
        `SELECT COUNT(*) AS cnt FROM application_answers
         WHERE field_key = 'title' AND field_value = @0`,
        [rename.oldValue]
      ) as Array<{ cnt: number }>;

      const count = affectedRows[0]?.cnt ?? 0;
      log(`  application_answers: "${rename.oldValue}" → "${rename.newValue}" — ${count} row(s)`);

      if (count > 0 && !isDryRun) {
        await runner.query(
          `UPDATE application_answers SET field_value = @0
           WHERE field_key = 'title' AND field_value = @1`,
          [rename.newValue, rename.oldValue]
        );
      }
    }

    // ── Commit or rollback ──────────────────────────────────────────────────
    if (isDryRun) {
      await runner.rollbackTransaction();
      log('');
      log(divider('='));
      log('  DRY-RUN COMPLETE — no changes were written.');
      log('  Re-run with --commit to apply.');
      log(divider('='));
    } else {
      await runner.commitTransaction();
      log('');
      log(divider('='));
      log('  ✅ ALL CHANGES COMMITTED SUCCESSFULLY');
      log(divider('='));

      // ── Step 6: Patch dropdown_values.json ─────────────────────────────
      log('');
      log(divider());
      log('STEP 6 — Updating dropdown_values.json');
      log(divider());
      patchDropdownValuesJson();
    }

  } catch (err: unknown) {
    await runner.rollbackTransaction();
    const message = err instanceof Error ? err.message : String(err);
    log(`\n❌ ERROR — transaction rolled back: ${message}`);
    throw err;
  } finally {
    await runner.release();
    await AppDataSource.destroy();
  }
}

// ── JSON patch ────────────────────────────────────────────────────────────────

interface DropdownJsonEntry {
  id: null | number;
  category: string;
  value: string;
  label: string;
  is_active: number;
  sort_order: number;
}

function patchDropdownValuesJson(): void {
  const filePath = path.join(__dirname, '..', 'dropdown_values.json');
  log(`  Reading: ${filePath}`);

  const entries: DropdownJsonEntry[] = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  const renameMap = new Map(RENAMES.map((r) => [r.oldValue, r]));
  const softDeleteSet = new Set(SOFT_DELETE_VALUES);
  const duplicatesToRemove = new Set(DUPLICATE_VALUES_TO_DELETE);

  // Track how many pre-existing duplicate entries we've already kept per value
  const duplicatesSeen = new Map<string, number>();

  const patched: DropdownJsonEntry[] = [];

  for (const entry of entries) {
    if (entry.category !== 'title') {
      patched.push(entry);
      continue;
    }

    // Handle renames
    const rename = renameMap.get(entry.value);
    if (rename) {
      patched.push({
        ...entry,
        value: rename.newValue,
        label: rename.newLabel,
        sort_order: rename.sortOrder,
      });
      log(`  JSON rename: ${entry.value} → ${rename.newValue}`);
      continue;
    }

    // Remove pre-existing duplicates (keep only first occurrence encountered)
    if (duplicatesToRemove.has(entry.value)) {
      const seen = duplicatesSeen.get(entry.value) ?? 0;
      if (seen === 0) {
        // Skip — this is the old standalone entry; the renamed entry handles it
        duplicatesSeen.set(entry.value, seen + 1);
        log(`  JSON remove duplicate: ${entry.value} sort_order=${entry.sort_order}`);
        continue;
      }
      duplicatesSeen.set(entry.value, seen + 1);
    }

    // Soft-delete
    if (softDeleteSet.has(entry.value)) {
      patched.push({ ...entry, is_active: 0 });
      log(`  JSON deactivate: ${entry.value}`);
      continue;
    }

    patched.push(entry);
  }

  fs.writeFileSync(filePath, JSON.stringify(patched, null, 2), 'utf-8');
  log(`  ✅ JSON written (${entries.length} → ${patched.length} entries)`);
}

// ── Entry point ───────────────────────────────────────────────────────────────

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  // eslint-disable-next-line no-console
  console.error('Fatal error:', message);
  process.exit(1);
});
