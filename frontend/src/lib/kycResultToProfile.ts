import type { KycStatusResponse } from './api';

/**
 * Map KYC verification result to profile form data
 * This transforms the identity data from AWS KYC verification
 * into the format expected by the KYC profile form
 */
export function mapKycResultToProfile(
  result: KycStatusResponse['result']
): Record<string, any> {
  if (!result?.identity) return {};
  
  const { identity } = result;
  
  return {
    // Map AWS field names to profile form field names
    first_name: identity.first_name,
    first_names: identity.first_name, // Alias
    middle_name: identity.middle_name || undefined,
    middle_names: identity.middle_name || undefined, // Alias
    last_name: identity.last_name,
    surname: identity.last_name, // Alias
    date_of_birth: identity.date_of_birth,
    dob: identity.date_of_birth, // Alias
    sex: identity.sex,
    gender: identity.sex, // Alias
    id_number: identity.id_number,
    idNumber: identity.id_number, // Alias
    nationality: identity.nationality || 'ZA',
    verification_source: 'AWS' as const,
    verified_at: new Date().toISOString(),
  };
}

