/**
 * KYC Data Transformation Utilities
 * 
 * Handles mapping between:
 * - Old flat structure (JSON blob in user_profiles.kyc_data)
 * - New normalized structure (identities, addresses, contact_details, employment_details tables)
 */

import type { Identity, ContactDetails, Address, Employment, IdentityUpdate, ContactUpdate, AddressUpdate, EmploymentUpdate, CompleteProfileResponse } from './api';

// ===========================
// Type Definitions
// ===========================

// Use API types directly for consistency
export type NormalizedIdentity = Partial<Identity>;
export type NormalizedContact = Partial<ContactDetails>;
export type NormalizedAddress = Partial<Address>;
export type NormalizedEmployment = Partial<Employment>;

// Update types for API calls
export type { IdentityUpdate, ContactUpdate, AddressUpdate, EmploymentUpdate };

export interface NormalizedProfileData {
  user?: {
    id: number | string;
    email: string;
    cellPhone?: string | null;
  };
  identity?: NormalizedIdentity;
  contact?: NormalizedContact;
  addresses?: NormalizedAddress[];
  employment?: NormalizedEmployment;
}

export type FlatKycData = Record<string, any>;

// ===========================
// Helper Functions
// ===========================

/**
 * Extract country code from phone number
 * E.g., "+27821234567" → "+27"
 */
export function extractCountryCode(phoneNumber: string | null | undefined): string {
  if (!phoneNumber) return '+27'; // Default to South Africa
  const match = phoneNumber.match(/^(\+\d{1,4})/);
  return match ? match[1] : '+27';
}

/**
 * Extract phone number without country code
 * E.g., "+27821234567" → "821234567"
 */
export function extractPhoneNumber(phoneNumber: string | null | undefined): string {
  if (!phoneNumber) return '';
  const withoutCode = phoneNumber.replace(/^\+\d{1,4}/, '');
  return withoutCode;
}

/**
 * Combine country code and phone number
 * E.g., "+27", "821234567" → "+27821234567"
 */
export function combinePhoneNumber(countryCode: string, phoneNumber: string): string {
  return `${countryCode}${phoneNumber}`;
}

/**
 * Parse numeric value from string (handles currency, commas, etc.)
 * E.g., "R 50,000.00" → 50000.00
 */
export function parseNumericValue(value: any): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return value;
  const cleaned = String(value).replace(/[^0-9.]/g, '');
  const parsed = parseFloat(cleaned);
  return isNaN(parsed) ? null : parsed;
}

// ===========================
// Transformation Functions
// ===========================

/**
 * Convert old flat KYC structure to new normalized structure
 */
export function flatToNormalized(flatKycData: FlatKycData, userEmail?: string): NormalizedProfileData {
  // Extract phone number components
  const fullPhone = flatKycData.mobile || flatKycData.cellphone_number || flatKycData.cell_phone;
  const countryCode = extractCountryCode(fullPhone);
  const phoneNumber = extractPhoneNumber(fullPhone);

  // Build normalized structure
  const normalized: NormalizedProfileData = {};

  // Identity
  if (flatKycData.first_name || flatKycData.first_names || flatKycData.last_name || flatKycData.surname) {
    // Map verification source (MANUAL -> AGENT for API compatibility)
    let verificationSource: 'AWS' | 'AGENT' | undefined;
    if (flatKycData.verification_source) {
      verificationSource = flatKycData.verification_source === 'MANUAL' ? 'AGENT' : flatKycData.verification_source as 'AWS' | 'AGENT';
    }
    
    normalized.identity = {
      title: flatKycData.title,
      first_name: flatKycData.first_name || flatKycData.first_names || '',
      middle_name: flatKycData.middle_name || flatKycData.middle_names || undefined,
      last_name: flatKycData.last_name || flatKycData.surname || '',
      date_of_birth: flatKycData.date_of_birth || flatKycData.dob || '',
      sex: (flatKycData.sex || flatKycData.gender || 'M') as 'M' | 'F' | 'Other',
      nationality: flatKycData.nationality || 'ZA',
      id_type: (flatKycData.id_type || 'ID_CARD') as 'ID_CARD' | 'DRIVER_LICENCE' | 'PASSPORT',
      id_number: flatKycData.id_number || flatKycData.idNumber || '',
      verification_source: verificationSource,
      verified_at: flatKycData.verified_at || undefined,
      confidence_score: flatKycData.confidence_score !== null && flatKycData.confidence_score !== undefined ? flatKycData.confidence_score : undefined
    };
  }

  // Contact
  if (phoneNumber || userEmail || flatKycData.email) {
    normalized.contact = {
      mobile_country_code: countryCode,
      mobile_number: phoneNumber,
      email: flatKycData.email || userEmail || null,
      allow_email: flatKycData.allow_email ?? false,
      allow_sms: flatKycData.allow_sms ?? false,
      allow_phone: flatKycData.allow_phone ?? false,
      allow_direct_mail: flatKycData.allow_direct_mail ?? false
    };
  }

  // Addresses
  const addresses: NormalizedAddress[] = [];

  // Postal address (if exists)
  if (flatKycData.postal_address_line_1 || flatKycData.address_line_1 || flatKycData.postal_city || flatKycData.city) {
    addresses.push({
      address_type: 'POSTAL',
      address_line_1: flatKycData.postal_address_line_1 || flatKycData.address_line_1 || '',
      address_line_2: flatKycData.postal_address_line_2 || flatKycData.address_line_2 || null,
      city: flatKycData.postal_city || flatKycData.city || '',
      postal_code: flatKycData.postal_code || flatKycData.postal_postal_code || '',
      country: flatKycData.postal_country || flatKycData.country || 'ZA',
      is_primary: true
    });
  }

  // Residential address (if different from postal)
  if (flatKycData.residential_street_name || flatKycData.residential_city) {
    addresses.push({
      address_type: 'RESIDENTIAL',
      unit_number: flatKycData.residential_unit_number || null,
      building_name: flatKycData.residential_building_name || null,
      street_number: flatKycData.residential_street_number || null,
      street_name: flatKycData.residential_street_name || '',
      suburb: flatKycData.residential_suburb || null,
      city: flatKycData.residential_city || '',
      region: flatKycData.residential_region || flatKycData.residential_province || null,
      postal_code: flatKycData.residential_postal_code || '',
      country: flatKycData.residential_country || 'ZA',
      is_primary: true
    });
  }

  if (addresses.length > 0) {
    normalized.addresses = addresses;
  }

  // Employment
  if (flatKycData.employment_status) {
    const monthlyIncome = parseNumericValue(flatKycData.monthly_income || flatKycData.total_monthly_income);
    
    normalized.employment = {
      employment_status: flatKycData.employment_status,
      occupation: flatKycData.occupation || undefined,
      employer_name: flatKycData.employer_name || undefined,
      income_frequency: flatKycData.income_frequency || 'MONTHLY',
      total_monthly_income: monthlyIncome !== null ? monthlyIncome : undefined,
      married_in_community_of_property: flatKycData.married_in_community_of_property ?? false,
      srcfunds_salary: flatKycData.srcfunds_salary ?? false,
      srcfunds_business: flatKycData.srcfunds_business ?? false,
      srcfunds_investment: flatKycData.srcfunds_investment ?? false,
      srcfunds_pension: flatKycData.srcfunds_pension ?? false,
      srcfunds_other: flatKycData.srcfunds_other ?? false,
      srcfunds_other_description: flatKycData.srcfunds_other_description || undefined
    };
  }

  return normalized;
}

/**
 * Convert new normalized structure back to flat structure (for form compatibility)
 * Accepts both NormalizedProfileData and CompleteProfileResponse
 */
export function normalizedToFlat(normalizedData: NormalizedProfileData | CompleteProfileResponse): FlatKycData {
  const flat: FlatKycData = {};

  // Identity fields
  if (normalizedData.identity) {
    const { identity } = normalizedData;
    flat.title = identity.title;
    flat.first_name = identity.first_name;
    flat.first_names = identity.first_name; // Alias
    flat.middle_name = identity.middle_name;
    flat.middle_names = identity.middle_name; // Alias
    flat.last_name = identity.last_name;
    flat.surname = identity.last_name; // Alias
    flat.date_of_birth = identity.date_of_birth;
    flat.dob = identity.date_of_birth; // Alias
    flat.sex = identity.sex;
    flat.gender = identity.sex; // Alias
    flat.nationality = identity.nationality;
    flat.id_type = identity.id_type;
    flat.id_number = identity.id_number;
    flat.idNumber = identity.id_number; // Alias
    flat.verification_source = identity.verification_source;
    flat.verified_at = identity.verified_at;
    flat.confidence_score = identity.confidence_score;
  }

  // Contact fields
  if (normalizedData.contact) {
    const { contact } = normalizedData;
    if (contact.mobile_country_code && contact.mobile_number) {
      flat.mobile = combinePhoneNumber(contact.mobile_country_code, contact.mobile_number);
      flat.cellphone_number = flat.mobile; // Alias
      flat.cell_phone = flat.mobile; // Alias
    }
    flat.email = contact.email;
    flat.allow_email = contact.allow_email;
    flat.allow_sms = contact.allow_sms;
    flat.allow_phone = contact.allow_phone;
    flat.allow_direct_mail = contact.allow_direct_mail;
  }

  // Address fields
  if (normalizedData.addresses) {
    const postalAddress = normalizedData.addresses.find(a => a.address_type === 'POSTAL');
    const residentialAddress = normalizedData.addresses.find(a => a.address_type === 'RESIDENTIAL');

    // Postal address
    if (postalAddress) {
      flat.postal_address_line_1 = postalAddress.address_line_1;
      flat.address_line_1 = postalAddress.address_line_1; // Also set generic field
      flat.postal_address_line_2 = postalAddress.address_line_2;
      flat.address_line_2 = postalAddress.address_line_2; // Also set generic field
      flat.postal_city = postalAddress.city;
      flat.city = postalAddress.city; // Also set generic field
      flat.postal_postal_code = postalAddress.postal_code;
      flat.postal_code = postalAddress.postal_code; // Also set generic field
      flat.postal_country = postalAddress.country;
      flat.country = postalAddress.country; // Also set generic field
    }

    // Residential address
    if (residentialAddress) {
      flat.residential_unit_number = residentialAddress.unit_number;
      flat.residential_building_name = residentialAddress.building_name;
      flat.residential_street_number = residentialAddress.street_number;
      flat.residential_street_name = residentialAddress.street_name;
      flat.residential_suburb = residentialAddress.suburb;
      flat.residential_city = residentialAddress.city;
      flat.residential_region = residentialAddress.region;
      flat.residential_province = residentialAddress.region; // Alias
      flat.residential_postal_code = residentialAddress.postal_code;
      flat.residential_country = residentialAddress.country;
    }
  }

  // Employment fields
  if (normalizedData.employment) {
    const { employment } = normalizedData;
    flat.employment_status = employment.employment_status;
    flat.occupation = employment.occupation;
    flat.employer_name = employment.employer_name;
    flat.income_frequency = employment.income_frequency;
    flat.monthly_income = employment.total_monthly_income;
    flat.total_monthly_income = employment.total_monthly_income; // Alias
    flat.married_in_community_of_property = employment.married_in_community_of_property;
    flat.srcfunds_salary = employment.srcfunds_salary;
    flat.srcfunds_business = employment.srcfunds_business;
    flat.srcfunds_investment = employment.srcfunds_investment;
    flat.srcfunds_pension = employment.srcfunds_pension;
    flat.srcfunds_other = employment.srcfunds_other;
    flat.srcfunds_other_description = employment.srcfunds_other_description;
  }

  return flat;
}

/**
 * Check if two addresses are the same
 */
export function areAddressesSame(addr1?: NormalizedAddress | null, addr2?: NormalizedAddress | null): boolean {
  if (!addr1 || !addr2) return false;

  // For postal addresses, compare simple fields
  if (addr1.address_type === 'POSTAL' && addr2.address_type === 'POSTAL') {
    return (
      addr1.address_line_1 === addr2.address_line_1 &&
      addr1.city === addr2.city &&
      addr1.postal_code === addr2.postal_code
    );
  }

  // For residential addresses, compare detailed fields
  if (addr1.address_type === 'RESIDENTIAL' && addr2.address_type === 'RESIDENTIAL') {
    return (
      addr1.street_number === addr2.street_number &&
      addr1.street_name === addr2.street_name &&
      addr1.suburb === addr2.suburb &&
      addr1.city === addr2.city &&
      addr1.postal_code === addr2.postal_code
    );
  }

  return false;
}

/**
 * Parse KYC data from legacy profile response
 * Handles the case where kyc_data is a JSON string in profile.kyc_data
 */
export function parseKycDataFromLegacy(profileData: any): Record<string, any> {
  // Check if kyc_data is in profile.kyc_data as a JSON string
  if (profileData.profile?.kyc_data && typeof profileData.profile.kyc_data === 'string') {
    try {
      return JSON.parse(profileData.profile.kyc_data);
    } catch (error) {
      console.error('Failed to parse kyc_data JSON:', error);
    }
  }
  
  // Fallback to kyc property if it exists
  return profileData.kyc || {};
}
