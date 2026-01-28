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
  let sql = 'SELECT id, key_slug as product_key, name, COALESCE(short_description, description) as short_description, is_active, show_in_listing, target_audience FROM products';
  const where: string[] = [];

  // Only apply filters if explicitly set to true
  if (filters?.active === true) where.push('is_active=1');
  if (filters?.listed === true) where.push('show_in_listing=1');

  if (where.length) sql += ' WHERE ' + where.join(' AND ');
  sql += ' ORDER BY name';

  return runQuery<any>(sql, []);
}

/**
 * List all products (admin view - no filters)
 */
export async function listAllProducts(): Promise<any[]> {
	const sql = 'SELECT id, key_slug, name, is_active, show_in_listing, target_audience, short_description, description FROM products ORDER BY created_at DESC';
	return runQuery<any[]>(sql);
}

/**
 * Get product by ID
 * @param productId - Product ID
 * @returns Array with product row or empty array if not found
 */
export async function getProductById(productId: number | string): Promise<any[]> {
	const sql = 'SELECT TOP 1 id, key_slug, name, description, short_description, is_active, show_in_listing, target_audience, created_at, updated_at FROM products WHERE id=@0';
	return runQuery<any[]>(sql, [productId]);
}

/**
 * Check if product exists by key slug
 */
export async function checkProductExists(keySlug: string): Promise<any[]> {
	const sql = 'SELECT TOP 1 id FROM products WHERE key_slug=@0';
	return runQuery<any[]>(sql, [keySlug]);
}

/**
 * Create a new product
 */
export async function createProduct(params: {
	keySlug: string;
	name: string;
	isListed: number;
}): Promise<{ id: number }[]> {
	const sql = 'INSERT INTO products (key_slug, name, is_listed) OUTPUT INSERTED.id VALUES (@0,@1,@2)';
	const queryParams: SqlParams = [params.keySlug, params.name, params.isListed];
	return runQuery<{ id: number }[]>(sql, queryParams);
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
 * Get product by key slug (with all fields)
 * @param productKey - Product key slug
 * @returns Product row with all fields
 */
export async function getProductByKey(productKey: string): Promise<any[]> {
	return runQuery<any>(
		'SELECT TOP 1 * FROM products WHERE key_slug=@0',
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

/**
 * Get products that have submitted applications (for export list)
 * @returns Array of product rows with id, name, key_slug, and application_count
 */
export async function getProductsWithSubmittedApplications() {
	return runQuery<any>(
		`SELECT p.id, p.name, p.key_slug,
		 (
			 SELECT COUNT(*) FROM applications a WHERE a.product_id = p.id AND a.status='SUBMITTED'
		 ) +
		 (
			 SELECT COUNT(*) FROM agent_applications aa WHERE aa.product_id = p.id AND aa.status='SUBMITTED'
		 ) AS application_count
		 FROM products p
		 ORDER BY p.name`,
		[]
	);
}

/**
 * Get products with applications for CSV ZIP export
 * @returns Array of product rows with id, key_slug, name
 */
export async function getProductsWithApplicationsForExport() {
	return runQuery<any>(
		`SELECT DISTINCT p.id, p.key_slug, p.name
		 FROM products p
		 WHERE EXISTS (
			 SELECT 1 FROM applications a WHERE a.product_id = p.id
		 ) OR EXISTS (
			 SELECT 1 FROM agent_applications aa WHERE aa.product_id = p.id
		 )
		 ORDER BY p.name`,
		[]
	);
}

/**
 * Get product form definition
 * @param productId - Product ID
 * @returns Product row with form_definition
 */
export async function getProductFormDefinition(productId: number) {
	return runQuery<any>('SELECT TOP 1 form_definition FROM products WHERE id=@0', [productId]);
}
