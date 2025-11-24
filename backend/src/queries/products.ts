import { runQuery, SqlParams } from './base';

/**
 * List products with optional filters
 * @param filters - Optional filters for active status and listing visibility
 * @returns Array of product rows
 */
export async function listProducts(filters?: {
  active?: boolean;
  listed?: boolean;
}) {
  const active = filters?.active ?? true;
  const listed = filters?.listed ?? true;
  
  let sql = 'SELECT id, key_slug as product_key, name, short_description, is_active, show_in_listing FROM products';
  const where: string[] = [];
  
  if (active) where.push('is_active=1');
  if (listed) where.push('show_in_listing=1');
  
  if (where.length) sql += ' WHERE ' + where.join(' AND ');
  sql += ' ORDER BY name';
  
  return runQuery<any>(sql, []);
}

/**
 * Get product ID by key slug
 * @param productKey - Product key slug
 * @returns Product row with id
 */
export async function getProductIdByKey(productKey: string) {
	return runQuery<any>(
		'SELECT TOP 1 id FROM products WHERE key_slug=@0',
		[productKey]
	);
}

/**
 * Get product key by ID
 * @param productId - Product ID
 * @returns Product row with key_slug
 */
export async function getProductKeyById(productId: number | string) {
	return runQuery<any>(
		'SELECT TOP 1 key_slug FROM products WHERE id=@0',
		[productId]
	);
}

