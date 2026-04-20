import { readFileSync } from 'node:fs';
import { formJsonSchema } from '../validation/formSchema';
import { AppDataSource } from '../config/typeorm.ops';

async function main(file: string, productKeyArg?: string, versionArg?: number): Promise<void> {
  const raw = readFileSync(file, 'utf8');
  const json = JSON.parse(raw);
  const form = formJsonSchema.parse(json);
  
  // Use productKey and version from the JSON file if not provided as arguments
  const productKey = productKeyArg || form.productKey;
  const version = versionArg || form.version;
  
  // Validate that no dropdown fields use embedded options (should use optionsCategory instead)
  const embeddedOptionsWarnings: string[] = [];
  for (const section of form.sections || []) {
    if (!('fields' in section)) continue; // Skip sections without fields (e.g., T&Cs)
    for (const field of section.fields) {
      if (field.type === 'dropdown' || field.type === 'radio') {
        if ('options' in field && Array.isArray(field.options) && field.options.length > 0) {
          embeddedOptionsWarnings.push(
            `${section.key}.${field.key} has embedded options (deprecated). Should use "optionsCategory" instead.`
          );
        }
        if (!('optionsCategory' in field) || !field.optionsCategory) {
          embeddedOptionsWarnings.push(
            `${section.key}.${field.key} is missing "optionsCategory" property (required for dropdown/radio).`
          );
        }
      }
    }
  }
  
  if (embeddedOptionsWarnings.length > 0) {
    console.warn('\n⚠️  DROPDOWN VALIDATION WARNINGS:');
    console.warn('='.repeat(60));
    for (const warning of embeddedOptionsWarnings) {
      console.warn(`  - ${warning}`);
    }
    console.warn('='.repeat(60));
    console.warn('\n⚠️  Form contains embedded options. These are deprecated but will be allowed for now.');
    console.warn('Please update all dropdown fields to use "optionsCategory" in the future.\n');
    // Temporarily allowing embedded options for migration
    // throw new Error('Form validation failed: Embedded options found. All dropdowns must use optionsCategory.');
  }

  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }
  const qr = AppDataSource.createQueryRunner();
  await qr.connect();
  await qr.startTransaction();
  try {
    const products = await qr.query('SELECT TOP 1 id FROM products WHERE key_slug=@0', [productKey]);
    let productId: number;
    if (products.length) {
      productId = Number(products[0].id);
      await qr.query(
        'UPDATE products SET name=@0, description=@1, short_description=@2, is_active=1 WHERE id=@3', 
        [form.title, form.description || null, form.shortDescription || null, productId]
      );
    } else {
      const result = await qr.query(
        'INSERT INTO products (key_slug, name, description, short_description, is_active) OUTPUT INSERTED.id VALUES (@0,@1,@2,@3,1)',
        [productKey, form.title, form.description || null, form.shortDescription || null]
      );
      productId = Number(result[0]?.id);
    }

    await qr.query('UPDATE form_definitions SET is_active=0 WHERE product_id=@0', [productId]);
    
    // Check if this version already exists
    const existingVersion = await qr.query(
      'SELECT TOP 1 id FROM form_definitions WHERE product_id=@0 AND version=@1',
      [productId, version]
    );
    
    if (existingVersion.length > 0) {
      // Update existing version
      await qr.query(
        'UPDATE form_definitions SET title=@0, description=@1, json_schema=@2, is_active=1, updated_at=GETUTCDATE() WHERE product_id=@3 AND version=@4',
        [form.title, form.description || null, JSON.stringify(form), productId, version]
      );
    } else {
      // Insert new version
      await qr.query(
        'INSERT INTO form_definitions (product_id, version, title, description, json_schema, is_active) VALUES (@0,@1,@2,@3,@4,1)',
        [productId, version, form.title, form.description || null, JSON.stringify(form)]
      );
    }

    await qr.commitTransaction();
    // eslint-disable-next-line no-console
    console.log('Saved form:', { productKey, version });
  } catch (e) {
    await qr.rollbackTransaction();
    throw e;
  } finally {
    await qr.release();
    await AppDataSource.destroy();
  }
}

const [file, productKey, ver] = process.argv.slice(2);
if (!file) {
  // eslint-disable-next-line no-console
  console.error('Usage: ts-node src/scripts/saveForm.ts <file> [productKey] [version]');
  process.exit(1);
}

main(file, productKey, ver ? Number(ver) : undefined).catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});


