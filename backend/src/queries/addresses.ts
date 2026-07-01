/**
 * Addresses Queries
 * 
 * Database queries for user addresses (residential and postal).
 */

import { runQuery, SqlParams } from './base';
import type { QueryRunner } from 'typeorm';

export interface AddressRow {
  id: number;
  user_id: number;
  address_type: 'POSTAL' | 'RESIDENTIAL';
  unit_number: string | null;
  building_name: string | null;
  street_number: string | null;
  street_name: string | null;
  address_line_1: string | null;
  address_line_2: string | null;
  suburb: string | null;
  city: string;
  region: string;
  postal_code: string | null;
  country: string;
  is_primary: boolean;
  created_at: Date;
  updated_at: Date;
}

/**
 * Get all addresses for a user
 */
export async function getAddressesByUserId(
  userId: number,
  runner?: QueryRunner
): Promise<AddressRow[]> {
  const sql = `
    SELECT * FROM addresses
    WHERE user_id = @0
    ORDER BY is_primary DESC, created_at DESC
  `;
  const params: SqlParams = [userId];
  return runQuery<AddressRow[]>(sql, params, runner);
}

/**
 * Get all addresses for a user for prefill purposes (all address fields)
 */
export async function getAddressesForPrefill(userId: string | number): Promise<AddressRow[]> {
  const sql = `
    SELECT address_type, unit_number, building_name, street_number, street_name,
           address_line_1, address_line_2, suburb, city, region, postal_code, country, is_primary
    FROM addresses WHERE user_id = @0
  `;
  return runQuery<AddressRow[]>(sql, [userId]);
}

/**
 * Get address by type (POSTAL or RESIDENTIAL)
 */
export async function getAddressByType(
  userId: number,
  addressType: 'POSTAL' | 'RESIDENTIAL',
  runner?: QueryRunner
): Promise<AddressRow | null> {
  const sql = `
    SELECT TOP 1 * FROM addresses
    WHERE user_id = @0 AND address_type = @1
    ORDER BY is_primary DESC, created_at DESC
  `;
  const params: SqlParams = [userId, addressType];
  const rows = await runQuery<AddressRow[]>(sql, params, runner);
  return rows[0] || null;
}

/**
 * Partial update of address fields using dynamic SET clause
 */
export async function updateAddressPartialFields(
	userId: string | number,
	addressType: string,
	setClause: string,
	params: any[],
	runner?: QueryRunner
): Promise<void> {
	await runQuery<any>(
		`UPDATE addresses SET ${setClause} WHERE user_id = @0 AND address_type = @1`,
		params,
		runner
	);
}

export interface UpsertAddressData {
  addressType: 'POSTAL' | 'RESIDENTIAL';
  unitNumber?: string | null;
  buildingName?: string | null;
  streetNumber?: string | null;
  streetName?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  suburb?: string | null;
  city: string;
  region: string;
  postalCode?: string | null;
  country: string;
  isPrimary?: boolean;
}

/**
 * Check if address exists for a user and address type
 */
export async function checkAddressExists(
  userId: string | number,
  addressType: string,
  runner?: QueryRunner
): Promise<any[]> {
  return runQuery<any[]>(
    'SELECT TOP 1 id FROM addresses WHERE user_id=@0 AND address_type=@1',
    [userId, addressType],
    runner
  );
}

/**
 * Update an existing address
 */
export async function updateAddress(
  userId: string | number,
  data: UpsertAddressData,
  runner?: QueryRunner
): Promise<void> {
  const now = new Date();
  await runQuery<any>(
    `UPDATE addresses 
     SET unit_number = @2,
         building_name = @3,
         street_number = @4,
         street_name = @5,
         address_line_1 = @6,
         address_line_2 = @7,
         suburb = @8,
         city = @9,
         region = @10,
         postal_code = @11,
         country = @12,
         is_primary = @13,
         updated_at = @14
     WHERE user_id = @0 AND address_type = @1`,
    [
      userId, data.addressType,
      data.unitNumber || null, data.buildingName || null,
      data.streetNumber || null, data.streetName || null,
      data.addressLine1 || null, data.addressLine2 || null,
      data.suburb || null, data.city, data.region,
      data.postalCode || null, data.country,
      data.isPrimary ? 1 : 0, now,
    ],
    runner
  );
}

/**
 * Insert a new address and return its ID
 */
export async function insertAddress(
  userId: string | number,
  data: UpsertAddressData,
  runner?: QueryRunner
): Promise<number> {
  const now = new Date();
  const result = await runQuery<any[]>(
    `INSERT INTO addresses (
       user_id, address_type, unit_number, building_name, street_number, street_name,
       address_line_1, address_line_2, suburb, city, region, postal_code, country,
       is_primary, created_at, updated_at
     ) OUTPUT INSERTED.id VALUES (
       @0, @1, @2, @3, @4, @5, @6, @7, @8, @9, @10, @11, @12, @13, @14, @15
     )`,
    [
      userId, data.addressType,
      data.unitNumber || null, data.buildingName || null,
      data.streetNumber || null, data.streetName || null,
      data.addressLine1 || null, data.addressLine2 || null,
      data.suburb || null, data.city, data.region,
      data.postalCode || null, data.country,
      data.isPrimary ? 1 : 0, now, now,
    ],
    runner
  );
  return Number(result[0].id);
}

/**
 * Get address type by address ID and user ID
 */
export async function getAddressTypeById(
  addressId: string | number,
  userId: string | number,
  runner?: QueryRunner
): Promise<any[]> {
  return runQuery<any[]>(
    'SELECT TOP 1 address_type FROM addresses WHERE id=@0 AND user_id=@1',
    [addressId, userId],
    runner
  );
}

/**
 * Unset all primary addresses for a user and address type
 */
export async function unsetPrimaryAddressByType(
  userId: string | number,
  addressType: string,
  runner?: QueryRunner
): Promise<void> {
  await runQuery<any>(
    'UPDATE addresses SET is_primary=0 WHERE user_id=@0 AND address_type=@1',
    [userId, addressType],
    runner
  );
}

/**
 * Set a specific address as primary
 */
export async function setPrimaryAddressById(
  addressId: string | number,
  runner?: QueryRunner
): Promise<void> {
  await runQuery<any>(
    'UPDATE addresses SET is_primary=1 WHERE id=@0',
    [addressId],
    runner
  );
}

