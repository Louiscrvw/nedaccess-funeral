import { AppDataSource } from '../config/typeorm.ops';
import fs from 'fs';
import path from 'path';

/**
 * DEV/LOCAL ONLY. Since the Dropdown Values Maintenance admin UI shipped
 * (see docs/implementation/dropdown-audit.md), the admin console + database are the
 * production source of truth for dropdown reference data. Running this against
 * production/staging can silently clobber admin-made edits.
 */

// Extract dropdown values from form's optionsCategories
function extractDropdownValues(formJson: any): Array<{ category: string; value: string; label: string; sortOrder: number }> {
  const optionsCategories = formJson.optionsCategories || {};
  const results: Array<{ category: string; value: string; label: string; sortOrder: number }> = [];
  
  for (const [category, options] of Object.entries(optionsCategories)) {
    if (Array.isArray(options)) {
      options.forEach((option: any, index: number) => {
        results.push({
          category,
          value: option.value,
          label: option.label,
          sortOrder: index + 1
        });
      });
    }
  }
  
  return results;
}

function humanizeCategoryKey(key: string): string {
  return key
    .replace(/[_-]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

// dropdown_values.category is FK-constrained to dropdown_categories.category_key, so a
// form introducing a brand-new category needs the category row before any of its values.
async function ensureCategories(categories: string[]): Promise<number> {
  let created = 0;

  for (const category of categories) {
    try {
      const existing = await AppDataSource.query(
        'SELECT TOP 1 category_key FROM dropdown_categories WHERE category_key=@0',
        [category]
      );

      if (existing.length === 0) {
        await AppDataSource.query(
          `INSERT INTO dropdown_categories (category_key, label, created_by, updated_by)
           VALUES (@0, @1, @2, @2)`,
          [category, humanizeCategoryKey(category), 'syncFormDropdowns']
        );
        created++;
      }
    } catch (error) {
      console.error(`Error ensuring dropdown category ${category}:`, error);
    }
  }

  return created;
}

// Sync dropdown values to database
async function syncDropdownValues(dropdownValues: Array<{ category: string; value: string; label: string; sortOrder: number }>): Promise<{ inserted: number; updated: number }> {
  let inserted = 0;
  let updated = 0;

  const created = await ensureCategories([...new Set(dropdownValues.map((d) => d.category))]);
  if (created > 0) {
    console.log(`   Created ${created} new dropdown categories`);
  }

  for (const item of dropdownValues) {
    try {
      const existing = await AppDataSource.query(
        'SELECT TOP 1 id FROM dropdown_values WHERE category=@0 AND value=@1',
        [item.category, item.value]
      );

      if (existing.length === 0) {
        await AppDataSource.query(
          'INSERT INTO dropdown_values (category, value, label, is_active, sort_order) VALUES (@0, @1, @2, @3, @4)',
          [item.category, item.value, item.label, 1, item.sortOrder]
        );
        inserted++;
      } else {
        await AppDataSource.query(
          'UPDATE dropdown_values SET label=@0, sort_order=@1, is_active=1 WHERE id=@2',
          [item.label, item.sortOrder, existing[0].id]
        );
        updated++;
      }
    } catch (error) {
      console.error(`Error syncing dropdown ${item.category}:${item.value}:`, error);
    }
  }

  return { inserted, updated };
}

// Export function for use in other scripts
export async function syncFormDropdownsFromFiles(formFiles: string[]): Promise<{ totalInserted: number; totalUpdated: number }> {
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  let totalInserted = 0;
  let totalUpdated = 0;

  for (const formFile of formFiles) {
    const filePath = path.join(process.cwd(), 'src', formFile);
    
    if (!fs.existsSync(filePath)) {
      console.log(`⚠️  File not found: ${formFile}, skipping...`);
      continue;
    }

    console.log(`\n📄 Processing: ${formFile}`);
    const raw = fs.readFileSync(filePath, 'utf8');
    const formJson = JSON.parse(raw);

    const dropdownValues = extractDropdownValues(formJson);
    
    if (dropdownValues.length === 0) {
      console.log(`   No optionsCategories found`);
      continue;
    }

    console.log(`   Found ${dropdownValues.length} dropdown options across ${new Set(dropdownValues.map(d => d.category)).size} categories`);
    
    const { inserted, updated } = await syncDropdownValues(dropdownValues);
    totalInserted += inserted;
    totalUpdated += updated;
    
    console.log(`   ✅ Synced: ${inserted} inserted, ${updated} updated`);
  }

  return { totalInserted, totalUpdated };
}

async function main(): Promise<void> {
  console.log('Starting form dropdown sync...');

  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  try {
    const formFiles = [
      'Funeral Cover.json',
      'Funeral Cover_TCS.json',
      'MyCover.json',
      'PersonalLoan.json',
      'Overdraft.json',
      'CASAACCOUNT.json',
      'OutgoingPaymentOrder.json'
    ];

    const { totalInserted, totalUpdated } = await syncFormDropdownsFromFiles(formFiles);

    console.log(`\n=== Summary ===`);
    console.log(`Total inserted: ${totalInserted}`);
    console.log(`Total updated: ${totalUpdated}`);

    // Show categories
    const categories = await AppDataSource.query('SELECT DISTINCT category FROM dropdown_values ORDER BY category');
    console.log(`\nTotal categories in database: ${categories.length}`);

  } catch (error) {
    console.error('Error syncing form dropdowns:', error);
    throw error;
  } finally {
    await AppDataSource.destroy();
  }
}

// Run as standalone script
if (require.main === module) {
  main().then(() => {
    console.log('\n🎉 Form dropdown sync completed successfully!');
    process.exit(0);
  }).catch((error) => {
    console.error('\n❌ Form dropdown sync failed:', error);
    process.exit(1);
  });
}

