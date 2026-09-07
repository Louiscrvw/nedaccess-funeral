import { AppDataSource } from '../config/typeorm.ops';
import path from 'path';
import fs from 'fs';

interface ProductData {
  productKey: string;
  title: string;
  version: number;
  shortDescription?: string;
  showInListing?: boolean;
}

interface DropdownValue {
  category: string;
  value: string;
  label: string;
  is_active: number;
  sort_order: number;
  parent_category?: string | null;
  parent_value?: string | null;
}

async function loadProduct(productFile: string): Promise<void> {
  console.log(`Loading product from: ${productFile}`);
  
  const filePath = path.join(process.cwd(), 'src', productFile);
  if (!fs.existsSync(filePath)) {
    console.error(`File not found: ${filePath}`);
    return;
  }

  const raw = fs.readFileSync(filePath, 'utf8');
  const json = JSON.parse(raw);
  
  const productKey: string = String(json.productKey || '').trim();
  const name: string = String(json.title || productKey).trim();
  const version: number = Number(json.version || 1);
  const shortDescription: string = String(json.shortDescription || '').trim();
  const description: string = String(json.description || '').trim();
  const showInListing: boolean = json.showInListing !== false; // default to true
  
  // Extract form-level metadata
  const formTitle: string = String(json.title || name).trim();
  const formDescription: string = String(json.description || shortDescription || `Application form for ${name}`).trim();

  if (!productKey || !version) {
    console.error(`Invalid product file ${productFile}: missing productKey or version`);
    return;
  }

  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  // Determine target_audience from form JSON
  const targetAudience = json.userside === false ? 'agent' : 'both';

  // Upsert product
  let prod = await AppDataSource.query('SELECT TOP 1 id FROM products WHERE key_slug=@0', [productKey]);
  if (!prod.length) {
    await AppDataSource.query(
      'INSERT INTO products (key_slug, name, description, is_active, show_in_listing, short_description, target_audience) VALUES (@0,@1,@2,@3,@4,@5,@6)',
      [productKey, name, description || null, 1, showInListing ? 1 : 0, shortDescription || null, targetAudience]
    );
    prod = await AppDataSource.query('SELECT TOP 1 id FROM products WHERE key_slug=@0', [productKey]);
    console.log(`Created product: ${productKey} (target_audience: ${targetAudience})`);
  } else {
    await AppDataSource.query(
      'UPDATE products SET name=@0, description=@1, show_in_listing=@2, short_description=@3, target_audience=@4, updated_at=GETUTCDATE() WHERE id=@5',
      [name, description || null, showInListing ? 1 : 0, shortDescription || null, targetAudience, prod[0].id]
    );
    console.log(`Updated product: ${productKey} (target_audience: ${targetAudience})`);
  }
  const productId = Number(prod[0].id);

  // Upsert form version
  const existing = await AppDataSource.query('SELECT TOP 1 id FROM form_definitions WHERE product_id=@0 AND version=@1', [productId, version]);
  if (!existing.length) {
    await AppDataSource.query(
      'INSERT INTO form_definitions (product_id, version, title, description, json_schema, is_active) VALUES (@0,@1,@2,@3,@4,@5)',
      [productId, version, formTitle, formDescription, JSON.stringify(json), 0]
    );
    console.log(`Created form version ${version} for product ${productKey}`);
  } else {
    await AppDataSource.query(
      'UPDATE form_definitions SET title=@0, description=@1, json_schema=@2, updated_at=GETUTCDATE() WHERE id=@3', 
      [formTitle, formDescription, JSON.stringify(json), existing[0].id]
    );
    console.log(`Updated form version ${version} for product ${productKey}`);
  }

  // Activate this version and deactivate others
  await AppDataSource.query('UPDATE form_definitions SET is_active=0 WHERE product_id=@0', [productId]);
  await AppDataSource.query('UPDATE form_definitions SET is_active=1 WHERE product_id=@0 AND version=@1', [productId, version]);
  console.log(`Activated form version ${version} for product ${productKey}`);
}

async function loadDropdownValues(dropdownFile: string): Promise<void> {
  console.log(`Loading dropdown values from: ${dropdownFile}`);
  
  const filePath = path.join(process.cwd(), 'src', dropdownFile);
  if (!fs.existsSync(filePath)) {
    console.error(`File not found: ${filePath}`);
    return;
  }

  const raw = fs.readFileSync(filePath, 'utf8');
  const dropdownValues: DropdownValue[] = JSON.parse(raw);

  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  let inserted = 0;
  let updated = 0;

  for (const item of dropdownValues) {
    try {
      // Check if the dropdown value already exists
      const existing = await AppDataSource.query(
        'SELECT TOP 1 id FROM dropdown_values WHERE category=@0 AND value=@1',
        [item.category, item.value]
      );

      if (existing.length === 0) {
        // Insert new dropdown value
        await AppDataSource.query(
          'INSERT INTO dropdown_values (category, value, label, is_active, sort_order, parent_category, parent_value) VALUES (@0, @1, @2, @3, @4, @5, @6)',
          [item.category, item.value, item.label, item.is_active, item.sort_order, item.parent_category ?? null, item.parent_value ?? null]
        );
        inserted++;
      } else {
        // Update existing dropdown value
        await AppDataSource.query(
          'UPDATE dropdown_values SET label=@0, is_active=@1, sort_order=@2, parent_category=@3, parent_value=@4 WHERE id=@5',
          [item.label, item.is_active, item.sort_order, item.parent_category ?? null, item.parent_value ?? null, existing[0].id]
        );
        updated++;
      }
    } catch (error) {
      console.error(`Error processing dropdown value ${item.category}:${item.value}:`, error);
    }
  }

  console.log(`Dropdown values processed: ${inserted} inserted, ${updated} updated`);
}

async function main(): Promise<void> {
  console.log('Starting to load products and dropdown values...');

  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  try {
    // Load products
    console.log('\n=== Loading Products ===');
    await loadProduct('PersonalLoan.json');
    await loadProduct('Overdraft.json');
    await loadProduct('VehicleFinance.json');
    await loadProduct('Funeral Cover.json');
    await loadProduct('Funeral Cover_TCS.json');
    await loadProduct('MyCover.json');
    await loadProduct('CASAACCOUNT.json');
    await loadProduct('FuneralFixed.json');

    // Insurance category for MyCover (migration only backfilled existing funeral products)
    const categoryCol = await AppDataSource.query(`
      SELECT 1 AS ok
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_NAME = 'products' AND COLUMN_NAME = 'category'
    `);
    if (categoryCol.length) {
      await AppDataSource.query(
        `UPDATE products SET category = 'insurance', updated_at = GETUTCDATE() WHERE key_slug = @0 AND (category IS NULL OR category <> 'insurance')`,
        ['life_cover']
      );
      await AppDataSource.query(
        `UPDATE products SET category = 'credit', updated_at = GETUTCDATE() WHERE key_slug = @0 AND (category IS NULL OR category <> 'credit')`,
        ['overdraft']
      );
    } else {
      console.log('Skipping category update — products.category column not present in this DB');
    }

    // Grant Internal Staff agents access to any newly loaded active products
    const internalGroup = await AppDataSource.query(
      `SELECT TOP 1 id FROM agent_groups WHERE name = @0 AND is_active = 1`,
      ['Internal Staff']
    );
    if (internalGroup.length) {
      const groupId = internalGroup[0].id;
      const activeProducts = await AppDataSource.query(`SELECT id FROM products WHERE is_active = 1`);
      let linked = 0;
      for (const product of activeProducts) {
        const already = await AppDataSource.query(
          `SELECT TOP 1 id FROM agent_group_products WHERE group_id = @0 AND product_id = @1`,
          [groupId, product.id]
        );
        if (!already.length) {
          await AppDataSource.query(
            `INSERT INTO agent_group_products (group_id, product_id) VALUES (@0, @1)`,
            [groupId, product.id]
          );
          linked++;
        }
      }
      if (linked > 0) {
        console.log(`Linked ${linked} product(s) to Internal Staff agent group`);
      }
    }

    // Load dropdown values
    console.log('\n=== Loading Dropdown Values ===');
    await loadDropdownValues('dropdown_values.json');

    // Bank branches need parent_value linkage — seed from CSV when Nedbank branches are missing
    console.log('\n=== Loading Bank Branches ===');
    const nedbankBranchCount = await AppDataSource.query(
      `SELECT COUNT(*) as cnt FROM dropdown_values WHERE category = 'bank_branch' AND parent_value = 'Nedbank'`
    );
    if ((nedbankBranchCount[0]?.cnt || 0) === 0) {
      console.log('Nedbank branches not found — seeding from CSV...');
      const { seedBankBranchesFromCsv } = await import('./loadBankBranches');
      const result = await seedBankBranchesFromCsv();
      console.log(`Bank branches seeded: ${result.branchesInserted} inserted, ${result.branchesUpdated} updated`);
    } else {
      console.log(`Nedbank branches already present (${nedbankBranchCount[0].cnt})`);
    }

    // Sync form-embedded dropdown options
    console.log('\n=== Syncing Form Dropdowns ===');
    const { syncFormDropdownsFromFiles } = await import('./syncFormDropdowns');
    const { totalInserted, totalUpdated } = await syncFormDropdownsFromFiles([
      'Funeral Cover.json',
      'Funeral Cover_TCS.json',
      'MyCover.json',
      'PersonalLoan.json',
      'Overdraft.json',
      'VehicleFinance.json',
      'CASAACCOUNT.json',
      'FuneralFixed.json'
    ]);
    console.log(`Form dropdowns synced: ${totalInserted} inserted, ${totalUpdated} updated`);

    console.log('\n=== Summary ===');
    console.log('✅ All products and dropdown values loaded successfully!');
    
    // Show summary of what was loaded
    const products = await AppDataSource.query('SELECT key_slug, name, is_active, show_in_listing FROM products ORDER BY key_slug');
    console.log('\nProducts in database:');
    products.forEach((p: any) => {
      console.log(`  - ${p.key_slug}: ${p.name} (active: ${p.is_active}, listed: ${p.show_in_listing})`);
    });

    const categories = await AppDataSource.query('SELECT DISTINCT category FROM dropdown_values ORDER BY category');
    console.log('\nDropdown categories in database:');
    categories.forEach((c: any) => {
      console.log(`  - ${c.category}`);
    });

  } catch (error) {
    console.error('Error loading data:', error);
    throw error;
  } finally {
    await AppDataSource.destroy();
  }
}

// Run the script
main().then(() => {
  console.log('\n🎉 Script completed successfully!');
  process.exit(0);
}).catch((error) => {
  console.error('\n❌ Script failed:', error);
  process.exit(1);
});
