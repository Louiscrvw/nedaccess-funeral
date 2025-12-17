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

