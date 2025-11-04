/**
 * Profile Completeness Service
 * 
 * Checks if a user has completed all required profile sections:
 * - Extended Identity (title, marital status, etc.)
 * - Contact Details (mobile number, communication preferences)
 * - Residential Address
 * - Employment Details (occupation, income, source of funds)
 */

import { AppDataSource } from '../config/typeorm.ops.minimal';

export enum ProfileStep {
  IDENTITY_EXTENDED = 'identity_extended',
  CONTACT_DETAILS = 'contact_details',
  RESIDENTIAL_ADDRESS = 'residential_address',
  EMPLOYMENT_DETAILS = 'employment_details'
}

export interface ProfileCompletenessCheck {
  isComplete: boolean;
  completionPercentage: number;
  missingFields: {
    identity?: string[];
    contact?: string[];
    address?: string[];
    employment?: string[];
  };
  requiredSteps: ProfileStep[];
  completedSteps: ProfileStep[];
}

interface IdentityCheck {
  hasBasicIdentity: boolean;
  hasExtendedIdentity: boolean;
  missingFields: string[];
}

interface ContactCheck {
  hasContact: boolean;
  missingFields: string[];
}

interface AddressCheck {
  hasResidentialAddress: boolean;
  missingFields: string[];
}

interface EmploymentCheck {
  hasEmployment: boolean;
  missingFields: string[];
}

/**
 * Check if user has extended identity details
 */
async function checkIdentityCompleteness(userId: string): Promise<IdentityCheck> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  const [identity] = await AppDataSource.query(
    `SELECT 
      id, first_name, last_name, middle_name, 
      date_of_birth, sex, nationality, id_number
     FROM identities 
     WHERE user_id = @0`,
    [userId]
  );

  if (!identity) {
    return {
      hasBasicIdentity: false,
      hasExtendedIdentity: false,
      missingFields: ['all_identity_fields']
    };
  }

  const missingFields: string[] = [];
  
  // Basic fields (should exist from KYC)
  if (!identity.first_name) missingFields.push('first_name');
  if (!identity.last_name) missingFields.push('last_name');
  if (!identity.date_of_birth) missingFields.push('date_of_birth');
  if (!identity.sex) missingFields.push('sex');
  if (!identity.nationality) missingFields.push('nationality');
  if (!identity.id_number) missingFields.push('id_number');

  const hasBasicIdentity = missingFields.length === 0;

  // For now, consider extended identity complete if basic identity exists
  // Extended fields (title, marital_status, etc.) will be added in future migration
  const hasExtendedIdentity = hasBasicIdentity;

  return {
    hasBasicIdentity,
    hasExtendedIdentity,
    missingFields
  };
}

/**
 * Check if user has contact details
 */
async function checkContactCompleteness(userId: string): Promise<ContactCheck> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  const [contact] = await AppDataSource.query(
    `SELECT 
      id, mobile_country_code, mobile_number, email,
      allow_email, allow_sms, allow_phone, allow_direct_mail
     FROM contact_details 
     WHERE user_id = @0`,
    [userId]
  );

  if (!contact) {
    return {
      hasContact: false,
      missingFields: ['mobile_number', 'mobile_country_code']
    };
  }

  const missingFields: string[] = [];
  
  if (!contact.mobile_number) missingFields.push('mobile_number');
  if (!contact.mobile_country_code) missingFields.push('mobile_country_code');

  return {
    hasContact: missingFields.length === 0,
    missingFields
  };
}

/**
 * Check if user has residential address
 */
async function checkAddressCompleteness(userId: string): Promise<AddressCheck> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  const [address] = await AppDataSource.query(
    `SELECT 
      id, address_type, address_line_1, street_number, street_name,
      suburb, city, region, postal_code, country
     FROM addresses 
     WHERE user_id = @0 AND address_type = 'RESIDENTIAL'`,
    [userId]
  );

  if (!address) {
    return {
      hasResidentialAddress: false,
      missingFields: ['residential_address']
    };
  }

  const missingFields: string[] = [];
  
  // Must have at least address_line_1 OR (street_number + street_name)
  const hasStreetAddress = address.address_line_1 || (address.street_number && address.street_name);
  if (!hasStreetAddress) missingFields.push('street_address');
  
  if (!address.city) missingFields.push('city');
  if (!address.postal_code) missingFields.push('postal_code');
  if (!address.country) missingFields.push('country');

  return {
    hasResidentialAddress: missingFields.length === 0,
    missingFields
  };
}

/**
 * Check if user has employment details
 */
async function checkEmploymentCompleteness(userId: string): Promise<EmploymentCheck> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  const [employment] = await AppDataSource.query(
    `SELECT 
      id, employment_status, occupation, employer_name,
      income_frequency, total_monthly_income, married_in_community_of_property,
      srcfunds_salary, srcfunds_business, srcfunds_investment, 
      srcfunds_pension, srcfunds_other, srcfunds_other_description
     FROM employment_details 
     WHERE user_id = @0`,
    [userId]
  );

  if (!employment) {
    return {
      hasEmployment: false,
      missingFields: ['employment_status', 'total_monthly_income', 'source_of_funds']
    };
  }

  const missingFields: string[] = [];
  
  if (!employment.employment_status) missingFields.push('employment_status');
  if (employment.total_monthly_income === null || employment.total_monthly_income === undefined) {
    missingFields.push('total_monthly_income');
  }
  if (employment.married_in_community_of_property === null || employment.married_in_community_of_property === undefined) {
    missingFields.push('married_in_community_of_property');
  }

  // Require at least one source of funds to be checked
  const hasSrcFunds = employment.srcfunds_salary || 
                      employment.srcfunds_business || 
                      employment.srcfunds_investment || 
                      employment.srcfunds_pension || 
                      employment.srcfunds_other;
  if (!hasSrcFunds) missingFields.push('source_of_funds');

  // If employed, require occupation
  if (employment.employment_status === 'EMPLOYED' || employment.employment_status === 'SELF_EMPLOYED') {
    if (!employment.occupation) missingFields.push('occupation');
    if (employment.employment_status === 'EMPLOYED' && !employment.employer_name) {
      missingFields.push('employer_name');
    }
  }

  return {
    hasEmployment: missingFields.length === 0,
    missingFields
  };
}

/**
 * Check overall profile completeness for a user
 */
export async function checkProfileCompleteness(userId: string): Promise<ProfileCompletenessCheck> {
  const [identityCheck, contactCheck, addressCheck, employmentCheck] = await Promise.all([
    checkIdentityCompleteness(userId),
    checkContactCompleteness(userId),
    checkAddressCompleteness(userId),
    checkEmploymentCompleteness(userId)
  ]);

  const completedSteps: ProfileStep[] = [];
  const requiredSteps: ProfileStep[] = [];
  const missingFields: ProfileCompletenessCheck['missingFields'] = {};

  // Check identity
  if (identityCheck.hasExtendedIdentity) {
    completedSteps.push(ProfileStep.IDENTITY_EXTENDED);
  } else {
    requiredSteps.push(ProfileStep.IDENTITY_EXTENDED);
    if (identityCheck.missingFields.length > 0) {
      missingFields.identity = identityCheck.missingFields;
    }
  }

  // Check contact
  if (contactCheck.hasContact) {
    completedSteps.push(ProfileStep.CONTACT_DETAILS);
  } else {
    requiredSteps.push(ProfileStep.CONTACT_DETAILS);
    if (contactCheck.missingFields.length > 0) {
      missingFields.contact = contactCheck.missingFields;
    }
  }

  // Check address
  if (addressCheck.hasResidentialAddress) {
    completedSteps.push(ProfileStep.RESIDENTIAL_ADDRESS);
  } else {
    requiredSteps.push(ProfileStep.RESIDENTIAL_ADDRESS);
    if (addressCheck.missingFields.length > 0) {
      missingFields.address = addressCheck.missingFields;
    }
  }

  // Check employment
  if (employmentCheck.hasEmployment) {
    completedSteps.push(ProfileStep.EMPLOYMENT_DETAILS);
  } else {
    requiredSteps.push(ProfileStep.EMPLOYMENT_DETAILS);
    if (employmentCheck.missingFields.length > 0) {
      missingFields.employment = employmentCheck.missingFields;
    }
  }

  const totalSteps = 4; // identity, contact, address, employment
  const completionPercentage = Math.round((completedSteps.length / totalSteps) * 100);
  const isComplete = requiredSteps.length === 0;

  return {
    isComplete,
    completionPercentage,
    missingFields,
    requiredSteps,
    completedSteps
  };
}

/**
 * Check if profile is complete (simplified boolean check)
 */
export async function isProfileComplete(userId: string): Promise<boolean> {
  const check = await checkProfileCompleteness(userId);
  return check.isComplete;
}

