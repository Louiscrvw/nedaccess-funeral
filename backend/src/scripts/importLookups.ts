import { AppDataSource } from '../config/typeorm.ops';
import * as fs from 'fs';
import * as path from 'path';

/**
 * Bulk Import Lookups Script
 * 
 * Reads dropdown_values.json and imports all entries into the database.
 * Uses UPSERT logic: updates if exists, inserts if new.
 *
 * DEV/LOCAL ONLY. Since the Dropdown Values Maintenance admin UI shipped
 * (see docs/implementation/dropdown-audit.md), the admin console + database are the
 * production source of truth for dropdown reference data. Running this against
 * production/staging can silently clobber admin-made edits.
 */

interface LookupEntry {
  id: null | number;
  category: string;
  value: string;
  label: string;
  is_active: number;
  sort_order: number;
  parent_category?: string | null;
  parent_value?: string | null;
}

async function main() {
  console.log('='.repeat(60));
  console.log('DROPDOWN VALUES IMPORT SCRIPT');
  console.log('='.repeat(60));
  console.log();
  
  // Read JSON file
  const filePath = path.join(__dirname, '..', 'dropdown_values.json');
  console.log(`📁 Reading from: ${filePath}`);
  
  if (!fs.existsSync(filePath)) {
    console.error(`❌ File not found: ${filePath}`);
    process.exit(1);
  }
  
  const rawData = fs.readFileSync(filePath, 'utf-8');
  const lookupsData: LookupEntry[] = JSON.parse(rawData);
  
  console.log(`📊 Loaded ${lookupsData.length} lookup entries from JSON`);
  console.log();
  
  // Initialize database connection
  if (!AppDataSource.isInitialized) {
    console.log('🔌 Initializing database connection...');
    await AppDataSource.initialize();
    console.log('✅ Database connected');
    console.log();
  }
  
  // Group entries by category for reporting
  const categoryCounts: Record<string, number> = {};
  for (const entry of lookupsData) {
    categoryCounts[entry.category] = (categoryCounts[entry.category] || 0) + 1;
  }
  
  console.log(`📋 Categories to import: ${Object.keys(categoryCounts).length}`);
  console.log();
  
  // Import entries
  let insertCount = 0;
  let updateCount = 0;
  let errorCount = 0;
  
  console.log('⏳ Importing lookup entries...');
  console.log();
  
  for (const lookup of lookupsData) {
    try {
      // Check if entry already exists
      const exists = await AppDataSource.query(
        'SELECT id FROM dropdown_values WHERE category = @0 AND value = @1',
        [lookup.category, lookup.value]
      );
      
      if (exists.length > 0) {
        // Update existing entry
        await AppDataSource.query(
          'UPDATE dropdown_values SET label = @0, sort_order = @1, is_active = @2, parent_category = @3, parent_value = @4 WHERE id = @5',
          [lookup.label, lookup.sort_order, lookup.is_active, lookup.parent_category ?? null, lookup.parent_value ?? null, exists[0].id]
        );
        updateCount++;
      } else {
        // Insert new entry
        await AppDataSource.query(
          'INSERT INTO dropdown_values (category, value, label, sort_order, is_active, parent_category, parent_value) VALUES (@0, @1, @2, @3, @4, @5, @6)',
          [lookup.category, lookup.value, lookup.label, lookup.sort_order, lookup.is_active, lookup.parent_category ?? null, lookup.parent_value ?? null]
        );
        insertCount++;
      }
    } catch (err: any) {
      console.error(`❌ Error importing ${lookup.category}.${lookup.value}: ${err.message}`);
      errorCount++;
    }
  }
  
  console.log();
  console.log('='.repeat(60));
  console.log('IMPORT SUMMARY');
  console.log('='.repeat(60));
  console.log(`✅ Inserted: ${insertCount} new entries`);
  console.log(`🔄 Updated: ${updateCount} existing entries`);
  
  if (errorCount > 0) {
    console.log(`❌ Errors: ${errorCount} entries failed`);
  }
  
  console.log();
  console.log('📊 Category Breakdown:');
  console.log('-'.repeat(60));
  
  // Sort categories alphabetically for display
  const sortedCategories = Object.keys(categoryCounts).sort();
  for (const category of sortedCategories) {
    const count = categoryCounts[category] || 0;
    console.log(`   ${category.padEnd(35)} ${count.toString().padStart(4)} entries`);
  }
  
  console.log('='.repeat(60));
  console.log();
  
  // Verify import
  console.log('🔍 Verifying import...');
  const totalInDb = await AppDataSource.query(
    'SELECT COUNT(*) as count FROM dropdown_values'
  );
  console.log(`   Database total: ${totalInDb[0].count} entries`);
  
  const activeInDb = await AppDataSource.query(
    'SELECT COUNT(*) as count FROM dropdown_values WHERE is_active = 1'
  );
  console.log(`   Active entries: ${activeInDb[0].count}`);
  
  const categoriesInDb = await AppDataSource.query(
    'SELECT COUNT(DISTINCT category) as count FROM dropdown_values'
  );
  console.log(`   Categories: ${categoriesInDb[0].count}`);
  
  console.log();
  
  if (errorCount > 0) {
    console.log('⚠️  Import completed with errors');
    process.exit(1);
  } else {
    console.log('✅ Import completed successfully!');
    console.log();
  }
  
  await AppDataSource.destroy();
}

main().catch((err) => {
  console.error('Fatal error during import:', err);
  process.exit(1);
});

