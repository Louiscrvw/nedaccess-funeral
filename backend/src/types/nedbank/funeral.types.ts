// ────────────────────────────────────────────────────────────
// Nedbank MyCover Funeral Insurance — Shared Types & Constants
// ────────────────────────────────────────────────────────────

// ── Header interface ──

export interface NedbankRequestHeaders {
  'accept-language': string;
  'x-ned-transaction-id': string;
  'x-ned-tenant-code': string;
  'x-ibm-client-id': string;
  'x-ibm-client-secret': string;
  'Content-Type': 'application/json';
}

// ── Standard result type (error envelope) ──

export interface NedbankResultType {
  resultCode: string;
  resultDescription: string;
  resultSeverity?: string;
  resultSet?: {
    code: string;
    description: string;
    severity: string;
  }[];
}

// ── Product & Category constants ──

export const FUNERAL_PRODUCT_CODES = {
  BYO: '1390',
  INDIVIDUAL_R30K: '4232',
  FAMILY_COVER_R30K: '4229',
  INDIVIDUAL_R10K: '4227',
} as const;

export type FuneralProductCode = typeof FUNERAL_PRODUCT_CODES[keyof typeof FUNERAL_PRODUCT_CODES];

export const PRODUCT_CATEGORY_ID = {
  FUNERAL: 'FUN',
} as const;

export const CATEGORY_TYPES = [
  'Spouse', 'Child', 'Parent', 'Grandparent',
  'Relatives', 'Sibling', 'Cousin', 'DomesticWorker', 'FamilyPackage',
] as const;

export type CategoryType = typeof CATEGORY_TYPES[number];

export const FEATURE_TYPE = {
  APPLICATION: '1',
} as const;

// ── 5.1  Maximum Dependents ──

export interface MaximumDependentsRequest {
  productId: string;
  isMMCovered: boolean;
}

export interface MaximumDependentsResponse {
  maximumDependents: number;
}

// ── 5.2  Cover Amount Ranges ──

export interface CoverAmountRangesRequest {
  CategoryType: CategoryType[];
  mainMemberCoverAmount: number;
  dependentAge: number;
  dependentsCount: number;
}

export interface CoverAmountRangeItem {
  dependentType: string;
  maxCoverAmount: number;
  minCoverAmount: number;
}

export interface CoverAmountRangesResponse {
  coverAmountRanges: CoverAmountRangeItem[];
}

// ── 5.3  Cover Amount Details ──

export type CoverAmountDetailsRequest = string[];

export interface AllowedCoverAmountDetails {
  existingcoveramount: number;
  allowedcoveramount: number;
  maxallowedcoveramount: number;
  minallowedcoveramount: number;
}

export interface CoverAmountDetailItem {
  identification: string;
  allowedcoveramountdetails: AllowedCoverAmountDetails;
}

export interface CoverAmountDetailsResponse {
  data: CoverAmountDetailItem[];
  resultSet: { resultCode: string; resultDescription: string };
}

// ── 5.4  Policy Section Count ──

export interface PolicySectionCountRequest {
  id: string;
}

export interface PolicySectionItem {
  section: string;
  sectionId: string;
  existingCount: number;
  maximumCount: number;
}

export interface PolicySectionAccountData {
  accountType: string;
  policyType: PolicySectionItem[];
}

export interface PolicySectionCountResponse {
  resultSet: { resultCode: string; resultDescription: string };
  data: PolicySectionAccountData[];
}

/** Normalised eligibility result returned by POST /funeral/fixed-section-check */
export interface FixedSectionEligibility {
  individual30k: { existingCount: number; maximumCount: number; allowed: boolean };
  familyCover:   { existingCount: number; maximumCount: number; allowed: boolean };
}

// ── 5.5  Dependent List ──

export interface DependentListRequest {
  age: number;
  gender: '1' | '2' | '3' | '4';
  category: string;
  productId: string;
  isMainMemberCovered: boolean;
  featureType?: string;
}

export interface DependentRelationType {
  code: string;
  description: string;
}

export interface DependentListItem {
  relationCategory: string;
  maxCountsAllowed: number;
  ageRangeMin: number;
  ageRangeMax: number;
  relationTypes: DependentRelationType[];
}

export interface DependentListResponse {
  data: DependentListItem[];
  resultSet: { resultCode: string; resultDescription: string };
}

// ── 5.6  Generate Quote ──

export interface QuoteMainMember {
  idNumber: string;
  dateOfBirth: string;
  age: number;
  gender: string;
  coverAmount: number;
  title?: string;
  firstName?: string;
  lastName?: string;
}

export interface QuoteDependent {
  idNumber?: string;
  dateOfBirth: string;
  age: number;
  gender: string;
  relationshipType: string;
  coverAmount: number;
  title?: string;
  initials?: string;
  firstName?: string;
  lastName?: string;
}

export interface QuotePolicyOwner {
  idNumber: string;
  title?: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  gender: string;
  contactNumber?: string;
  emailAddress?: string;
}

export interface GenerateQuoteRequest {
  mainMember: QuoteMainMember;
  policyOwner?: QuotePolicyOwner;
  dependents?: QuoteDependent[];
  bankDetails?: {
    bankName: string;
    accountNumber: string;
    accountType: string;
    branchCode: string;
  };
  debitOrder?: {
    debitDay: number;
    commencementDate: string;
  };
}

export interface GenerateQuoteResponse {
  quoteReferenceNumber: string;
  premiumAmount: number;
  totalCoverAmount: number;
  mainMemberPremium?: number;
  dependentPremiums?: {
    relationshipType: string;
    coverAmount: number;
    premiumAmount: number;
  }[];
  resultCode?: string;
  resultDescription?: string;
  // Raw Nedbank oLife response — present when the service forwards the full response
  oLife?: any[];
  resultSet?: { resultCode: string; resultDescription: string };
}

/**
 * Parsed and normalised quote data returned to the frontend after
 * the backend extracts key fields from the raw Nedbank oLife response.
 */
export interface ParsedQuoteData {
  netPremium: number;        // paymentAmt — premium incl. admin fee less discounts
  grossPremium: number;      // minPremiumInitialAmt — premium excl. admin and discounts
  discountAmount: number;    // integrator[0].integratorAmt
  discountPercentage: number;// integrator[0].integratorPct
  adminFee: number;          // policyProduct[0].feeAmt
  trackingId: string;        // applicationInfo.trackingID — required for issue policy call
  resultCode: string;
  resultDescription: string;
  // Per-coverage breakdown — one entry per insured member (MAINMEMBER, DEPENDENT1…)
  coverages: Array<{ id: string; currentAmt: number; modalPremAmt: number }>;
  coverageCount: number;
  feeType: string;           // policyProduct[0].feeType.value  e.g. "OLI_FEE_ADMINISTRATION"
}

// ── 5.7  Issue Policy ──

export interface IssuePolicyRequest extends GenerateQuoteRequest {
  quoteReferenceNumber: string;
  consentTracked: boolean;
  channelId?: string;
}

export interface IssuePolicyResponse {
  policyNumber: string;
  quoteReferenceNumber: string;
  status: string;
  rejectionReasonCode?: string;
  rejectionReasonDescription?: string;
  resultCode: string;
  resultDescription: string;
}

// ── 5.8  Rejection Reasons ──

export interface RejectionReason {
  rejectionCode: string;
  rejectionDescription: string;
  rejectionType?: string;
}

export interface RejectionReasonsResponse {
  rejectionReasons: RejectionReason[];
}

// ── 5.9  Get Banks ──

export interface BankItem {
  bankCode: string;
  bankName: string;
  branchCode?: string;
}

export interface GetBanksResponse {
  banks: BankItem[];
}

// ── 5.10  Education Content ──

export interface EducationContentItem {
  educationType: string;
  title: string;
  content: string;
  sortOrder?: number;
}

export interface EducationContentResponse {
  educationContent: EducationContentItem[];
}

// ── 5.11  Track Consent ──

export interface TrackConsentRequest {
  idNumber: string;
  consentGiven: boolean;
  consentDate: string;
  channelId?: string;
}

export interface TrackConsentResponse {
  resultCode: string;
  resultDescription: string;
}

// ── 5.12  Client Details (ICON) ──

export interface ClientDetailsRequest {
  idnumber: string;
}

/** Raw data object returned by Nedbank ICON GetClientDetails when resultCode === 'R00'. */
export interface IconClientData {
  cisNumber: string;
  passportNumber: string;
  firstName: string;
  middleName: string;
  surname: string;
  idType: string;
  citizenId: string;
  dateOfBirth: string;
  clientType: string;
  clientSubType: string;
  occupation: string;
  sourceOfWealth: string;
  sourceOfFunds: string;
  industry: string;
  employmentType: string;
  nedbankClientSegmentCode: string;
  streetAddressLine1: string;
  streetAddressLine2: string;
  streetAddressLine3: string;
  streetCityCode: string;
  streetStateCode: string;
  streetPostalCode: string;
  streetCountryCode: string;
  postalAddressLine1: string;
  postalAddressLine2: string;
  postalAddressLine3: string;
  postalCityCode: string;
  postalStateCode: string;
  postalPostCode: string;
  postalCountryCode: string;
  telephone1: string;
  telephone2: string;
  telephone3: string;
  email: string;
  countryOfBirth: string;
  countryOfResidence: string;
  mdmficaStatus: string;
  ficaEffectiveDate: string;
  oddStatus: string;
  kycrtlLastReviewDate: string;
  mdmfatcaStatus: string;
  mdmfatcaeffdt: string;
  eddStatus: string;
  eddCompDate: string;
  countryOfCitizenship: string;
  nationality: string;
  dcarNumber: string;
  maritalStatus: string;
  staffNumber: string;
  altContNumber: string;
  monthlyIncome: string;
  employmentDate: string;
  highestQualification: string;
  nameOfEmployer: string;
  multipleNationality: string;
  deceasedDate: string;
  title: string;
  gender: string;
  passportCountryOfIssue: string;
}

/**
 * Actual response shape from Nedbank GetClientDetails.
 * R00 = client found (data present), R01 = not found (data absent).
 */
export interface ClientDetailsResponse {
  resultSet: {
    resultCode: string;
    resultDescription: string;
  };
  data?: IconClientData;
}

// ── Client Lookup (NedAccess-normalized) ──

export interface ClientLookupIdentity {
  cisNumber?: string;
  title?: string;
  firstName?: string;
  middleName?: string;
  lastName?: string;
  idNumber?: string;
  idType?: string;
  dateOfBirth?: string;
  gender?: string;
  nationality?: string;
  countryOfCitizenship?: string;
  countryOfBirth?: string;
  countryOfResidence?: string;
  maritalStatus?: string;
  multipleNationality?: boolean;
}

export interface ClientLookupContact {
  mobileCountryCode?: string;
  mobileNumber?: string;
  email?: string;
}

export interface ClientLookupAddress {
  addressLine1?: string;
  addressLine2?: string;
  addressLine3?: string;
  city?: string;
  region?: string;
  postalCode?: string;
  country?: string;
}

export interface ClientLookupEmployment {
  occupation?: string;
  employerName?: string;
  sourceOfFunds?: string;
  industry?: string;
  monthlyIncome?: string;
}

export interface ClientLookupResult {
  isExistingClient: boolean;
  error?: string;
  identity?: ClientLookupIdentity;
  contact?: ClientLookupContact;
  addresses?: {
    residential?: ClientLookupAddress;
    postal?: ClientLookupAddress;
  };
  employment?: ClientLookupEmployment;
}

// ── 5.7b  IssuePolicy OLifE payload (programmatic builder output) ──

export interface IssuePolicyOLifEParty {
  id: string;
  GovtID: string;
  GovtIDTC: { tc: number; value: string };
  IDReferenceNo: string[];
  IDReferenceType: Array<{ tc: number; value: string }> | [];
  PrefComm?: { tc: number; value: string };
  EMailAddress?: Array<{ EMailType: { tc: number; value: string }; AddrLine: string }>;
  Phone?: Array<{ PhoneTypeCode: { tc: number; value: string }; PhoneValue: string }>;
  Address?: Array<{
    AddressTypeCode: { tc: number; value: string };
    Line1: string;
    Line2: string;
    Line3: string;
    Line4: string;
    AddressState: string;
    Zip: string;
  }>;
  Person: {
    FirstName?: string;
    LastName?: string;
    Initials?: string;
    Title?: string;
    Gender?: { tc: number; value: string };
    BirthDate?: string;
    Age?: number;
    NetIncomeAmt: number;
  };
}

export interface IssuePolicyOLifEPayload {
  OLifE: Array<{
    Holding: Array<{
      Banking: {
        BankBranchName: string;
        BankName: string;
        AccountNumber: string;
        BankAcctType: { tc: number; value: string };
        id: string;
      };
      Arrangement: Array<{ DayOfMonth: number }>;
      Policy: Array<{
        CarrierAdminSystem: string;
        EffDate: string;
        RequirementInfo: Array<{ FulfilledDate: string }>;
        ApplicationInfo: {
          TrackingID: string;
          DistributionChannelCode: string;
          UserCode: string;
        };
      }>;
    }>;
    Party: IssuePolicyOLifEParty[];
    Relation: Array<{
      id: string;
      RelationDescription: { tc: number; value: string };
      RelationRoleCode: { tc: number; value: string };
    }>;
    FormInstance: Array<{
      FormResponse: Array<{
        QuestionNumber: string;
        QuestionText: string;
        ResponseCode: number;
        ResponseData: string;
        ResponseText: string;
      }>;
    }>;
  }>;
}

// ── NedAccess API Error shape ──

export interface NedAccessApiError {
  statusCode: number;
  resultCode: string;
  resultDescription: string;
  transactionId?: string;
  upstream?: unknown;
}

// ── API Test types ──

export type FuneralEndpointName =
  | 'getMaximumDependents'
  | 'getCoverAmountRanges'
  | 'getCoverAmountDetails'
  | 'getPolicySectionCount'
  | 'getDependentList'
  | 'generateQuote'
  | 'issuePolicy'
  | 'getRejectionReasons'
  | 'getBanks'
  | 'getEducationContent'
  | 'trackConsent'
  | 'getClientDetails';
