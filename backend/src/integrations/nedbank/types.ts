/**
 * Nedbank API Type Definitions
 * 
 * Type definitions for Nedbank Insurance API endpoints
 */

// Common types
export interface NedankAccount {
  accountId: string;
  accountType: string;
  accountNumber: string;
  bankName: string;
  branchCode?: string;
  balance?: number;
  currency?: string;
}

export interface NedbankDependant {
  idNumber?: string;
  firstName: string;
  surname: string;
  category: 'spouse' | 'parent' | 'grandparent' | 'domestic_worker' | 'child' | 'sibling' | 'extended' | 'other';
  relationship: string;
  age?: number;
  gender?: 'Male' | 'Female';
  coverAmount: number;
}

// Accounts endpoint
export interface GetAccountsResponse {
  accounts: NedankAccount[];
  quotes?: any[];
  applications?: any[];
}

// Maximum dependents endpoint
export interface GetMaxDependentsRequest {
  ismmcovered?: boolean;
}

export interface GetMaxDependentsResponse {
  maxDependants: number;
}

// Dependent lists endpoint
export interface GetDependentListsRequest {
  dependentage?: number;
  gender?: 'Male' | 'Female';
  productid: number;
  ismmcovered?: boolean;
  channelid?: string;
}

export interface DependentCategory {
  category: string;
  label: string;
  allowedRelationships: string[];
}

export interface GetDependentListsResponse {
  categories: DependentCategory[];
}

// Demographics enquiry
export interface DemographicsEnquiryRequest {
  idNumber?: string;
  passportNumber?: string;
}

export interface DemographicsEnquiryResponse {
  parsed?: {
    surname?: string;
    firstNames?: string;
    idNumber?: string;
    dob?: string;
    country?: string;
    gender?: 'Male' | 'Female';
  };
}

// Cover amount ranges
export interface CoverAmountRangesRequest {
  productId: number;
  includeMainMember: boolean;
  dependants?: Array<{
    idNumber?: string;
    category: string;
    age?: number;
    gender?: 'Male' | 'Female';
  }>;
}

export interface CoverAmountRangesResponse {
  minCover: number;
  maxCover: number;
  step?: number;
}

// Cover amount details (validation)
export interface CoverAmountDetailsRequest {
  productId: number;
  lives: Array<{
    role: 'MainMember' | 'Dependant';
    idNumber?: string;
    category?: string;
    coverAmount: number;
  }>;
}

export interface CoverAmountDetailsResponse {
  valid: boolean;
  existingCover?: number;
  allowedCover?: number;
  errors?: Array<{
    life: string;
    message: string;
  }>;
}

// Life insurance quote
export interface LifeInsuranceQuoteRequest {
  productId: number;
  channelId: string;
  includeMainMember: boolean;
  lives: Array<{
    role: 'MainMember' | 'Dependant';
    idNumber?: string;
    category?: string;
    relationship?: string;
    cover: number;
  }>;
  pricingOptions?: {
    nedbankAccount?: boolean;
    otherBank?: boolean;
  };
}

export interface PremiumOption {
  type: 'nedbank' | 'otherBank';
  premium: number;
  discount?: number;
  discountDescription?: string;
}

export interface LifeInsuranceQuoteResponse {
  quoteId: string;
  productId: number;
  premiums: {
    nedbank: number;
    nonNedbank: number;
  };
  items: Array<{
    role: string;
    category?: string;
    cover: number;
    premium: number;
  }>;
  validUntil?: string;
}

// Update quote (accept)
export interface UpdateQuoteRequest {
  quoteId: string;
  status: 'Accepted' | 'Rejected';
  selectedOption?: 'nedbankAccount' | 'otherBank';
}

export interface UpdateQuoteResponse {
  quoteId: string;
  status: string;
  acceptedAt?: string;
}

// Policy administration
export interface IssuePolicyRequest {
  quoteId: string;
  debitOrder: {
    accountId: string;
    paymentDate: string; // YYYY-MM-DD
  };
  beneficiary?: {
    idNumber?: string;
    firstName?: string;
    surname?: string;
  };
}

export interface IssuePolicyResponse {
  policyId: string;
  policyNumber?: string;
  status: 'Issued' | 'Pending' | 'Failed';
  issuedAt?: string;
  message?: string;
}

// Error response
export interface NedbankApiError {
  error: string;
  message: string;
  code?: string;
  details?: any;
}

