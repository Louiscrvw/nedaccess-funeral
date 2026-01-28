import { QueryRunner } from 'typeorm';
import { runQuery, SqlParams } from './base';

/**
 * Row type for user_product_access queries
 */
export interface UserProductAccessRow {
  id: string;
  user_id: string;
  product_id: string;
  granted_by: string | null;
  granted_at: Date;
}

/**
 * Row type for product details
 */
export interface ProductRow {
  id: string;
  key_slug: string;
  name: string;
  description?: string;
  short_description?: string;
  show_in_listing: boolean;
  target_audience: string;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
}

/**
 * Row type for user details
 */
export interface UserRow {
  id: string;
  email: string;
  username?: string;
  roles: string;
  created_at: Date;
}

/**
 * Get authorized product IDs for a user
 * Returns array of product IDs (as strings)
 */
export async function getAuthorizedProductIds(userId: string | number): Promise<string[]> {
  const rows = await runQuery<Array<{ product_id: string }>>(
    'SELECT product_id FROM user_product_access WHERE user_id = @0',
    [userId]
  );
  return rows.map((row) => row.product_id);
}

/**
 * Check if user has access to specific product
 * Returns true if user has access, false otherwise
 */
export async function hasProductAccess(
  userId: string | number,
  productId: string | number
): Promise<boolean> {
  const rows = await runQuery<Array<{ count: number }>>(
    'SELECT COUNT(*) as count FROM user_product_access WHERE user_id = @0 AND product_id = @1',
    [userId, productId]
  );
  return rows.length > 0 && (rows[0]?.count ?? 0) > 0;
}

/**
 * Grant product access to a user
 * Creates a new entry in user_product_access table
 */
export async function grantProductAccess(
  userId: string | number,
  productId: string | number,
  grantedBy: string | number
): Promise<void> {
  // Check if access already exists
  const exists = await hasProductAccess(userId, productId);
  if (exists) {
    return; // Already has access, idempotent operation
  }

  // Insert new access record
  await runQuery(
    `INSERT INTO user_product_access (user_id, product_id, granted_by, granted_at)
     VALUES (@0, @1, @2, GETDATE())`,
    [userId, productId, grantedBy]
  );
}

/**
 * Revoke product access from a user
 * Deletes the entry from user_product_access table
 */
export async function revokeProductAccess(
  userId: string | number,
  productId: string | number
): Promise<void> {
  await runQuery(
    'DELETE FROM user_product_access WHERE user_id = @0 AND product_id = @1',
    [userId, productId]
  );
}

/**
 * Get all users with access to a product
 * Returns user details including roles
 */
export async function getUsersWithProductAccess(
  productId: string | number
): Promise<UserRow[]> {
  return runQuery<UserRow[]>(
    `SELECT 
       u.id, 
       u.email, 
       u.username, 
       u.roles, 
       u.created_at
     FROM user_product_access upa
     INNER JOIN users u ON u.id = upa.user_id
     WHERE upa.product_id = @0
     ORDER BY u.email`,
    [productId]
  );
}

/**
 * Get all products a user can access (with product details)
 * Returns product details for authorized products
 */
export async function getAuthorizedProducts(
  userId: string | number
): Promise<ProductRow[]> {
  return runQuery<ProductRow[]>(
    `SELECT 
       p.id, 
       p.key_slug, 
       p.name, 
       p.description, 
       p.short_description, 
       p.show_in_listing, 
       p.target_audience, 
       p.is_active, 
       p.created_at, 
       p.updated_at
     FROM user_product_access upa
     INNER JOIN products p ON p.id = upa.product_id
     WHERE upa.user_id = @0
     ORDER BY p.name`,
    [userId]
  );
}

/**
 * Get all product access entries for a user (with full details)
 * Returns the junction table entries with granted_by info
 */
export async function getUserProductAccessDetails(
  userId: string | number
): Promise<Array<UserProductAccessRow & { product_name: string; granted_by_email?: string }>> {
  return runQuery(
    `SELECT 
       upa.id, 
       upa.user_id, 
       upa.product_id, 
       upa.granted_by, 
       upa.granted_at,
       p.name as product_name,
       u.email as granted_by_email
     FROM user_product_access upa
     INNER JOIN products p ON p.id = upa.product_id
     LEFT JOIN users u ON u.id = upa.granted_by
     WHERE upa.user_id = @0
     ORDER BY upa.granted_at DESC`,
    [userId]
  );
}

/**
 * Revoke all product access for a user
 * Used when disabling an OPS user or changing their role
 */
export async function revokeAllProductAccess(userId: string | number): Promise<void> {
  await runQuery('DELETE FROM user_product_access WHERE user_id = @0', [userId]);
}

/**
 * Grant access to multiple products at once
 * Useful for bulk operations
 */
export async function grantMultipleProductAccess(
  userId: string | number,
  productIds: Array<string | number>,
  grantedBy: string | number
): Promise<void> {
  if (productIds.length === 0) return;

  // Build VALUES clause for bulk insert
  const valueClauses = productIds.map((_, idx) => {
    const userIdParam = `@${idx * 2}`;
    const productIdParam = `@${idx * 2 + 1}`;
    return `(${userIdParam}, ${productIdParam}, @grantedBy, GETDATE())`;
  });

  const params: SqlParams = [];
  productIds.forEach((productId) => {
    params.push(userId, productId);
  });
  params.push(grantedBy);

  await runQuery(
    `INSERT INTO user_product_access (user_id, product_id, granted_by, granted_at)
     VALUES ${valueClauses.join(', ')}`,
    params
  );
}

/**
 * Get count of users with access to a product
 * Useful for analytics/reporting
 */
export async function getProductAccessCount(productId: string | number): Promise<number> {
  const rows = await runQuery<Array<{ count: number }>>(
    'SELECT COUNT(*) as count FROM user_product_access WHERE product_id = @0',
    [productId]
  );
  return rows.length > 0 ? (rows[0]?.count ?? 0) : 0;
}

/**
 * Get count of products a user has access to
 * Useful for user management UI
 */
export async function getUserAccessCount(userId: string | number): Promise<number> {
  const rows = await runQuery<Array<{ count: number }>>(
    'SELECT COUNT(*) as count FROM user_product_access WHERE user_id = @0',
    [userId]
  );
  return rows.length > 0 ? (rows[0]?.count ?? 0) : 0;
}
