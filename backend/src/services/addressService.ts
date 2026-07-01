import { QueryRunner } from 'typeorm';
import { addresses as QAddresses, type addresses } from '../queries';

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
  const existing = await QAddresses.checkAddressExists(userId, addressData.addressType, queryRunner);

  if (existing && existing.length > 0) {
    await QAddresses.updateAddress(userId, addressData, queryRunner);
    return Number(existing[0].id);
  } else {
    return QAddresses.insertAddress(userId, addressData, queryRunner);
  }
}

/**
 * Get all addresses for a user
 */
export async function getAddressesByUserId(userId: string): Promise<any[]> {
  return QAddresses.getAddressesByUserId(Number(userId));
}

/**
 * Get specific address by type
 */
export async function getAddressByType(userId: string, addressType: 'POSTAL' | 'RESIDENTIAL'): Promise<any | null> {
  return QAddresses.getAddressByType(Number(userId), addressType);
}

/**
 * Set address as primary for its type
 */
export async function setPrimaryAddress(
  userId: string,
  addressId: string,
  queryRunner?: QueryRunner
): Promise<void> {
  const address = await QAddresses.getAddressTypeById(addressId, userId, queryRunner);

  if (!address || !address.length) {
    throw new Error('Address not found');
  }

  const addressType = address[0].address_type;

  await QAddresses.unsetPrimaryAddressByType(userId, addressType, queryRunner);
  await QAddresses.setPrimaryAddressById(addressId, queryRunner);
}
