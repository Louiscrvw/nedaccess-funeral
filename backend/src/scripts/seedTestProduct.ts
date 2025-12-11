/**
 * Seed Test Income Verification Product
 * 
 * Inserts or updates the test_income_verification product in the database.
 * This is a minimal test form for testing income verification services.
 * 
 * Usage: yarn seed:test-product
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { formJsonSchema } from '../validation/formSchema';
import { AppDataSource } from '../config/typeorm.ops';

async function seedTestProduct(): Promise<void> {
  const formPath = resolve(__dirname, '../TestIncomeVerification.json');
  
  console.log('Reading form definition from:', formPath);
  
  const raw = readFileSync(formPath, 'utf8');
  const json = JSON.parse(raw);
  
  // Validate form schema
  const form = formJsonSchema.parse(json);
  
  console.log('Form validated successfully:', {
    productKey: form.productKey,
    version: form.version,
    title: form.title,
  });

  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }
  
  const qr = AppDataSource.createQueryRunner();
  await qr.connect();
  await qr.startTransaction();
  
  try {
    // Check if product exists
    const products = await qr.query(
      'SELECT TOP 1 id FROM products WHERE key_slug=@0', 
      [form.productKey]
    );
    
    let productId: number;
    
    if (products.length) {
      productId = Number(products[0].id);
      console.log('Updating existing product:', productId);
      
      await qr.query(
        'UPDATE products SET name=@0, description=@1, short_description=@2, is_active=1 WHERE id=@3', 
        [form.title, form.description || null, form.shortDescription || null, productId]
      );
    } else {
      console.log('Creating new product...');
      
      const result = await qr.query(
        'INSERT INTO products (key_slug, name, description, short_description, is_active, show_in_listing) OUTPUT INSERTED.id VALUES (@0,@1,@2,@3,1,1)',
        [form.productKey, form.title, form.description || null, form.shortDescription || null]
      );
      productId = Number(result[0]?.id);
      console.log('Created product:', productId);
    }

    // Deactivate existing form versions
    await qr.query('UPDATE form_definitions SET is_active=0 WHERE product_id=@0', [productId]);
    
    // Check if this version already exists
    const existingVersion = await qr.query(
      'SELECT TOP 1 id FROM form_definitions WHERE product_id=@0 AND version=@1',
      [productId, form.version]
    );
    
    if (existingVersion.length > 0) {
      console.log('Updating existing form version:', form.version);
      
      await qr.query(
        'UPDATE form_definitions SET title=@0, description=@1, json_schema=@2, is_active=1, updated_at=GETUTCDATE() WHERE product_id=@3 AND version=@4',
        [form.title, form.description || null, JSON.stringify(form), productId, form.version]
      );
    } else {
      console.log('Creating new form version:', form.version);
      
      await qr.query(
        'INSERT INTO form_definitions (product_id, version, title, description, json_schema, is_active) VALUES (@0,@1,@2,@3,@4,1)',
        [productId, form.version, form.title, form.description || null, JSON.stringify(form)]
      );
    }

    await qr.commitTransaction();
    
    console.log('\n✅ Test product seeded successfully!');
    console.log('   Product Key:', form.productKey);
    console.log('   Product ID:', productId);
    console.log('   Version:', form.version);
    console.log('\nYou can now create applications with this test product.');
    
  } catch (e) {
    await qr.rollbackTransaction();
    throw e;
  } finally {
    await qr.release();
    await AppDataSource.destroy();
  }
}

// Run if called directly
seedTestProduct().catch((err) => {
  console.error('❌ Failed to seed test product:', err);
  process.exit(1);
});

