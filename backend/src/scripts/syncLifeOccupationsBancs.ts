/**
 * Sync BaNCS/Gateway/MDM occupation list into dropdown_values (category: life_occupation).
 * Source: UID10924 annex embedded in the MCL digital-changes doc →
 * backend/src/data/life_occupation_bancs.json
 *
 * DEV/LOCAL: run against a DB you control. Admin UI is production SoT for other categories;
 * this list is curated from BaNCS and should be re-synced when the annex changes.
 *
 * Usage: yarn ts-node src/scripts/syncLifeOccupationsBancs.ts
 */
import fs from 'fs';
import path from 'path';
import { AppDataSource } from '../config/typeorm.ops';

type Occ = { value: string; label: string; sort_order: number };

const LEGACY_GENERIC = new Set([
  'professional',
  'clerical',
  'skilled',
  'semi_skilled',
  'unskilled',
  'self_employed',
  'other',
]);

async function main() {
  const filePath = path.join(__dirname, '..', 'data', 'life_occupation_bancs.json');
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing occupation data file: ${filePath}`);
  }
  const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  const items = JSON.parse(raw) as Occ[];
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('life_occupation_bancs.json is empty');
  }

  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  const cat = await AppDataSource.query(
    'SELECT TOP 1 category_key FROM dropdown_categories WHERE category_key=@0',
    ['life_occupation']
  );
  if (!cat.length) {
    await AppDataSource.query(
      `INSERT INTO dropdown_categories (category_key, label, created_by, updated_by)
       VALUES (@0, @1, @2, @2)`,
      ['life_occupation', 'Life Occupation (BaNCS)', 'syncLifeOccupationsBancs']
    );
    console.log('Created dropdown_categories.life_occupation');
  }

  let inserted = 0;
  let updated = 0;
  for (const item of items) {
    const existing = await AppDataSource.query(
      'SELECT TOP 1 id FROM dropdown_values WHERE category=@0 AND value=@1',
      ['life_occupation', item.value]
    );
    if (existing.length) {
      await AppDataSource.query(
        'UPDATE dropdown_values SET label=@0, sort_order=@1, is_active=1 WHERE id=@2',
        [item.label, item.sort_order, existing[0].id]
      );
      updated++;
    } else {
      await AppDataSource.query(
        'INSERT INTO dropdown_values (category, value, label, is_active, sort_order) VALUES (@0, @1, @2, 1, @3)',
        ['life_occupation', item.value, item.label, item.sort_order]
      );
      inserted++;
    }
  }

  // Deactivate legacy generic categories and any codes not in the annex
  const keepValues = new Set(items.map((i) => i.value));
  const allRows = await AppDataSource.query(
    'SELECT id, value FROM dropdown_values WHERE category=@0',
    ['life_occupation']
  );
  let deactivated = 0;
  for (const row of allRows) {
    if (!keepValues.has(row.value) || LEGACY_GENERIC.has(row.value)) {
      if (!keepValues.has(row.value)) {
        await AppDataSource.query('UPDATE dropdown_values SET is_active=0 WHERE id=@0', [row.id]);
        deactivated++;
      }
    }
  }

  console.log(
    JSON.stringify(
      { category: 'life_occupation', totalAnnex: items.length, inserted, updated, deactivated },
      null,
      2
    )
  );

  await AppDataSource.destroy();
}

main().catch(async (err) => {
  console.error(err);
  if (AppDataSource.isInitialized) await AppDataSource.destroy();
  process.exit(1);
});
