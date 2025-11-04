import { AppDataSource } from '../config/typeorm.ops';
import path from 'path';
import fs from 'fs';

async function main() {
  const filePath = path.join(process.cwd(), 'src', 'jsonproducts.json');
  const raw = fs.readFileSync(filePath, 'utf8');
  const json = JSON.parse(raw);
  const productKey: string = String(json.productKey || '').trim();
  const name: string = String(json.title || productKey).trim();
  const version: number = Number(json.version || 1);
  if (!productKey || !version) {
    console.error('Invalid jsonproducts.json: missing productKey or version');
    process.exit(1);
  }
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  // Upsert product
  let prod = await AppDataSource.query('SELECT TOP 1 id FROM products WHERE key_slug=@0', [productKey]);
  if (!prod.length) {
    await AppDataSource.query(
      'INSERT INTO products (key_slug, name, is_active, show_in_listing, short_description) VALUES (?,?,?,?,?)',
      [productKey, name, 1, 1, null]
    );
    prod = await AppDataSource.query('SELECT TOP 1 id FROM products WHERE key_slug=@0', [productKey]);
  } else {
    await AppDataSource.query('UPDATE products SET name=@0 WHERE id=@1', [name, prod[0].id]);
  }
  const productId = Number(prod[0].id);

  // Upsert form version
  const existing = await AppDataSource.query('SELECT TOP 1 id FROM form_definitions WHERE product_id=@0 AND version=@1', [productId, version]);
  if (!existing.length) {
    await AppDataSource.query(
      'INSERT INTO form_definitions (product_id, version, json_schema, is_active) VALUES (?,?,?,0)',
      [productId, version, JSON.stringify(json)]
    );
  } else {
    await AppDataSource.query('UPDATE form_definitions SET json_schema=@0 WHERE id=@1', [JSON.stringify(json), existing[0].id]);
  }

  // Activate this version and deactivate others
  await AppDataSource.query('UPDATE form_definitions SET is_active=0 WHERE product_id=@0', [productId]);
  await AppDataSource.query('UPDATE form_definitions SET is_active=1 WHERE product_id=@0 AND version=@1', [productId, version]);

  console.log(`Loaded product ${productKey}, activated form version ${version}`);
}

main().then(() => process.exit(0)).catch((err) => {
  console.error(err);
  process.exit(1);
});


