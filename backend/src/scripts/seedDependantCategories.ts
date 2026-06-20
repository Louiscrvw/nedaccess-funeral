import { AppDataSource } from '../config/typeorm.ops';

const FULL_ENTRIES: Array<{ value: string; label: string; sort: number }> = [
  { value: 'spouse',          label: 'Spouse',          sort: 1 },
  { value: 'child',           label: 'Child',           sort: 2 },
  { value: 'parent',          label: 'Parent',          sort: 3 },
  { value: 'grandparent',     label: 'Grandparent',     sort: 4 },
  { value: 'relatives',       label: 'Relatives',       sort: 5 },
  { value: 'sibling',         label: 'Sibling',         sort: 6 },
  { value: 'cousin',          label: 'Cousin',          sort: 7 },
  { value: 'domestic_worker', label: 'Domestic Worker', sort: 8 },
];

// Only the types allowed under a "Dependants Only" cover plan
const RESTRICTED_ENTRIES: Array<{ value: string; label: string; sort: number }> = [
  { value: 'spouse',          label: 'Spouse',          sort: 1 },
  { value: 'parent',          label: 'Parent',          sort: 2 },
  { value: 'grandparent',     label: 'Grandparent',     sort: 3 },
  { value: 'domestic_worker', label: 'Domestic Worker', sort: 4 },
];

const FULL_DEACTIVATE = ['extended', 'other'];
const RESTRICTED_DEACTIVATE = ['child', 'relatives', 'sibling', 'cousin', 'extended', 'other'];

const CATEGORY_CONFIG: Array<{
  category: string;
  entries: typeof FULL_ENTRIES;
  deactivate: string[];
}> = [
  { category: 'dependant_category_full',       entries: FULL_ENTRIES,       deactivate: FULL_DEACTIVATE },
  { category: 'dependant_category_restricted', entries: RESTRICTED_ENTRIES, deactivate: RESTRICTED_DEACTIVATE },
];

async function main() {
  console.log('Connecting to OPS database...');
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  for (const { category, entries, deactivate } of CATEGORY_CONFIG) {
    console.log(`\nProcessing category: ${category}`);

    for (const entry of entries) {
      const existing = await AppDataSource.query(
        `SELECT id FROM dropdown_values WHERE category = @0 AND value = @1`,
        [category, entry.value]
      );

      if (existing.length > 0) {
        await AppDataSource.query(
          `UPDATE dropdown_values SET label = @0, sort_order = @1, is_active = 1 WHERE category = @2 AND value = @3`,
          [entry.label, entry.sort, category, entry.value]
        );
        console.log(`  Updated: ${entry.value}`);
      } else {
        await AppDataSource.query(
          `INSERT INTO dropdown_values (category, value, label, is_active, sort_order) VALUES (@0, @1, @2, 1, @3)`,
          [category, entry.value, entry.label, entry.sort]
        );
        console.log(`  Inserted: ${entry.value}`);
      }
    }

    for (const value of deactivate) {
      await AppDataSource.query(
        `UPDATE dropdown_values SET is_active = 0 WHERE category = @0 AND value = @1`,
        [category, value]
      );
      console.log(`  Deactivated: ${value}`);
    }
  }

  console.log('\nDependant categories seeded successfully.');
  await AppDataSource.destroy();
  process.exit(0);
}

main().catch((err) => {
  console.error('Seed script failed:', err);
  process.exit(1);
});
