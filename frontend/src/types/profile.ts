/**
 * Profile TypeScript types based on normalized database entities
 * These map directly to the database schema (identities, contact_details, addresses, employment_details)
 */

export interface User {
  id: string;
  email: string;
  cellPhone: string | null;
  roles: string[];
  kycStatus: 'NONE' | 'PENDING' | 'PASSED' | 'FAILED';
  kycPassedAt: string | null;
  kycValidUntil: string | null;
  emailVerifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Identity {
  id: string;
  title?: string | null;
  first_name: string;
  middle_name?: string | null;
  last_name: string;
  date_of_birth: string; // ISO date string
  sex: 'M' | 'F' | 'Other';
  marital_status?: string | null; // 'SINGLE' | 'MARRIED' | 'DIVORCED' | 'WIDOWED' | 'SEPARATED'
  qualification_level?: string | null; // 'Graduate' | 'Other' | 'Postgraduate degree (Other)' | 'Postgraduate degree in a specialised field'
  nationality: string;
  place_of_birth?: string | null;
  country_of_birth?: string | null;
  residence_status?: string | null;
  id_type: string; // 'NATIONAL_ID' | 'PASSPORT' | 'DRIVERS_LICENSE'
  id_number: string;
  // Passport fields
  passport_issue_date?: string | null;
  passport_expiry_date?: string | null;
  passport_issue_place?: string | null;
  passport_issue_country?: string | null;
  // Compliance fields
  has_multiple_citizenships?: boolean | null;
  is_us_citizen?: boolean | null;
  has_foreign_tax_obligations?: boolean | null;
  compliance_details?: string | null;
  // Verification metadata
  verification_source: 'AWS' | 'AGENT';
  verified_at: string;
  confidence_score?: number | null;
  created_at: string;
  updated_at: string;
}

export interface ContactDetail {
  id: string;
  mobile_country_code?: string | null;
  mobile_number?: string | null;
  email?: string | null;
  allow_email: boolean;
  allow_sms: boolean;
  allow_phone: boolean;
  allow_direct_mail: boolean;
  created_at: string;
  updated_at: string;
}

export interface Address {
  id: string;
  address_type: 'POSTAL' | 'RESIDENTIAL';
  unit_number?: string | null;
  building_name?: string | null;
  street_number?: string | null;
  street_name?: string | null;
  address_line1?: string | null;
  address_line2?: string | null;
  suburb?: string | null;
  city: string;
  region: string;
  postal_code?: string | null;
  country: string;
  is_primary: boolean;
  created_at: string;
  updated_at: string;
}

export interface EmploymentDetail {
  id: string;
  income_sources?: string | null; // comma-separated keys e.g. "PERMANENT_EMPLOYEE,COMMISSION_EARNER"
  employment_status?: string | null; // auto-derived; 'EMPLOYED' | 'SELF_EMPLOYED' | 'UNEMPLOYED' | 'RETIRED' | 'STUDENT'
  occupation?: string | null;
  designation?: string | null;
  employer_name?: string | null;
  income_frequency?: string | null; // 'MONTHLY' | 'WEEKLY' | 'ANNUALLY'
  total_monthly_income?: number | null;
  married_in_community_of_property: boolean;
  srcfunds_salary: boolean;
  srcfunds_business: boolean;
  srcfunds_investment: boolean;
  srcfunds_pension: boolean;
  srcfunds_other: boolean;
  srcfunds_other_description?: string | null;
  created_at: string;
  updated_at: string;
}

export interface CompleteProfile {
  user: User;
  identity: Identity | null;
  contact: ContactDetail | null;
  addresses: Address[];
  employment: EmploymentDetail | null;
}

// Form data types (for submission - exclude system fields)
export type IdentityFormData = Omit<Identity, 'id' | 'created_at' | 'updated_at' | 'verification_source' | 'verified_at' | 'confidence_score'>;
export type ContactFormData = Omit<ContactDetail, 'id' | 'created_at' | 'updated_at'>;
export type AddressFormData = Omit<Address, 'id' | 'created_at' | 'updated_at'>;
export type EmploymentFormData = Omit<EmploymentDetail, 'id' | 'created_at' | 'updated_at'>;

