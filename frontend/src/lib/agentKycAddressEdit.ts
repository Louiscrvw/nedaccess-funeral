import type { AddressData as ResidentialAddressFormData } from '../components/kyc/AddressEntryStep';
import type { PostalAddressData } from '../components/kyc/PostalAddressEntryStep';

export interface KycAddressApiRow {
  unitNumber?: string;
  buildingName?: string;
  streetNumber?: string;
  streetName?: string;
  addressLine1?: string;
  addressLine2?: string;
  suburb?: string;
  city?: string;
  region?: string;
  postalCode?: string;
  country?: string;
}

export interface LegacyPostalFlat {
  addressLine1: string;
  addressLine2: string;
  suburb: string;
  city: string;
  region: string;
  postalCode: string;
  country: string;
}

export function toResidentialFormState(row: KycAddressApiRow | null): ResidentialAddressFormData {
  return {
    unitNumber: row?.unitNumber ?? '',
    buildingName: row?.buildingName ?? '',
    streetNumber: row?.streetNumber ?? '',
    streetName: row?.streetName ?? '',
    addressLine1: row?.addressLine1 ?? '',
    addressLine2: row?.addressLine2 ?? '',
    suburb: row?.suburb ?? '',
    city: row?.city ?? '',
    region: row?.region ?? '',
    country: row?.country ?? '',
    postalCode: row?.postalCode ?? '',
  };
}

export function parsePostalLine1(line1?: string | null): {
  postalType: 'PO_BOX' | 'PRIVATE_BAG';
  postalIdentifier: string;
  addressLine1: string;
} | null {
  if (!line1?.trim()) return null;
  const t = line1.trim();
  const m = /^(PO Box|Private Bag)\s+(\S+)/i.exec(t);
  if (!m || !m[2]) return null;
  const isPrivate = /^private/i.test(m[1]);
  return {
    postalType: isPrivate ? 'PRIVATE_BAG' : 'PO_BOX',
    postalIdentifier: m[2].trim(),
    addressLine1: t,
  };
}

export function toPostalStructuredInitial(
  postal: KycAddressApiRow | null,
  parsed: NonNullable<ReturnType<typeof parsePostalLine1>>,
): PostalAddressData {
  return {
    postalType: parsed.postalType,
    postalIdentifier: parsed.postalIdentifier,
    addressLine1: parsed.addressLine1,
    addressLine2: postal?.addressLine2 ?? '',
    city: postal?.city ?? '',
    region: postal?.region ?? '',
    country: postal?.country ?? '',
    postalCode: postal?.postalCode ?? '',
  };
}

export function toPostalLegacyState(postal: KycAddressApiRow | null): LegacyPostalFlat {
  return {
    addressLine1: postal?.addressLine1 ?? '',
    addressLine2: postal?.addressLine2 ?? '',
    suburb: postal?.suburb ?? '',
    city: postal?.city ?? '',
    region: postal?.region ?? '',
    postalCode: postal?.postalCode ?? '',
    country: postal?.country ?? '',
  };
}
