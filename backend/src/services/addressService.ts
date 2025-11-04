import { AppDataSource } from '../config/typeorm.ops';
import { QueryRunner } from 'typeorm';

export interface AddressData {
  addressType: 'POSTAL' | 'RESIDENTIAL';
  unitNumber?: string;
  buildingName?: string;
  streetNumber?: string;
  streetName?: string;
  addressLine1?: string;
  addressLine2?: string;
  suburb?: string;
  city: string;
  region: string;
  postalCode?: string;
  country: string;
  isPrimary?: boolean;
}

/**
 * Create or update address for a user
 */
export async function upsertAddress(
  userId: string,
  addressData: AddressData,
  queryRunner?: QueryRunner
): Promise<number> {
  const qr = queryRunner || AppDataSource.createQueryRunner();
  const shouldRelease = !queryRunner;

  try {
    if (!queryRunner) {
      await qr.connect();
    }

    const now = new Date();

    // Check if address exists for this user and type
    const existing = await qr.query(
      'SELECT TOP 1 id FROM addresses WHERE user_id=@0 AND address_type=@1',
      [userId, addressData.addressType]
    );

    if (existing && existing.length > 0) {
      // Update existing address
      await qr.query(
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
          userId,
          addressData.addressType,
          addressData.unitNumber || null,
          addressData.buildingName || null,
          addressData.streetNumber || null,
          addressData.streetName || null,
          addressData.addressLine1 || null,
          addressData.addressLine2 || null,
          addressData.suburb || null,
          addressData.city,
          addressData.region,
          addressData.postalCode || null,
          addressData.country,
          addressData.isPrimary ? 1 : 0,
          now
        ]
      );
      return Number(existing[0].id);
    } else {
      // Insert new address
      const result = await qr.query(
        `INSERT INTO addresses (
          user_id, address_type, unit_number, building_name, street_number, street_name,
          address_line_1, address_line_2, suburb, city, region, postal_code, country,
          is_primary, created_at, updated_at
        ) OUTPUT INSERTED.id VALUES (
          @0, @1, @2, @3, @4, @5, @6, @7, @8, @9, @10, @11, @12, @13, @14, @15
        )`,
        [
          userId,
          addressData.addressType,
          addressData.unitNumber || null,
          addressData.buildingName || null,
          addressData.streetNumber || null,
          addressData.streetName || null,
          addressData.addressLine1 || null,
          addressData.addressLine2 || null,
          addressData.suburb || null,
          addressData.city,
          addressData.region,
          addressData.postalCode || null,
          addressData.country,
          addressData.isPrimary ? 1 : 0,
          now,
          now
        ]
      );
      return Number(result[0].id);
    }
  } finally {
    if (shouldRelease) {
      await qr.release();
    }
  }
}

/**
 * Get all addresses for a user
 */
export async function getAddressesByUserId(userId: string): Promise<any[]> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  
  const result = await AppDataSource.query(
    'SELECT * FROM addresses WHERE user_id=@0 ORDER BY is_primary DESC, address_type',
    [userId]
  );

  return result || [];
}

/**
 * Get specific address by type
 */
export async function getAddressByType(userId: string, addressType: 'POSTAL' | 'RESIDENTIAL'): Promise<any | null> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  
  const result = await AppDataSource.query(
    'SELECT TOP 1 * FROM addresses WHERE user_id=@0 AND address_type=@1',
    [userId, addressType]
  );

  return result && result.length > 0 ? result[0] : null;
}

/**
 * Set address as primary for its type
 */
export async function setPrimaryAddress(
  userId: string,
  addressId: string,
  queryRunner?: QueryRunner
): Promise<void> {
  const qr = queryRunner || AppDataSource.createQueryRunner();
  const shouldRelease = !queryRunner;

  try {
    if (!queryRunner) {
      await qr.connect();
    }

    // Get the address type
    const address = await qr.query(
      'SELECT TOP 1 address_type FROM addresses WHERE id=@0 AND user_id=@1',
      [addressId, userId]
    );

    if (!address || !address.length) {
      throw new Error('Address not found');
    }

    const addressType = address[0].address_type;

    // Unset all primary flags for this type
    await qr.query(
      'UPDATE addresses SET is_primary=0 WHERE user_id=@0 AND address_type=@1',
      [userId, addressType]
    );

    // Set this address as primary
    await qr.query(
      'UPDATE addresses SET is_primary=1 WHERE id=@0',
      [addressId]
    );
  } finally {
    if (shouldRelease) {
      await qr.release();
    }
  }
}

