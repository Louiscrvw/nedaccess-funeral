import { createObjectCsvStringifier } from 'csv-writer';
import { logger } from '../utils/logger';
import {
  calculateIndividualPremium,
  calculateFamilyPremium,
  calculateExtendedMemberPremium,
  calculateAgeFromDOB,
} from './funeralPremiumService';

/**
 * Funeral Cover CSV Export Transformer
 * 
 * Transforms funeral cover application data into CSV format.
 * Supports two formats:
 * 1. Standard (Individual/Family/Parent plans)
 * 2. Extended (Extended family plan)
 * 
 * Key feature: ONE ROW PER POLICY (not per application)
 */

// ========================================
// TYPE DEFINITIONS
// ========================================

interface ApplicationData {
  application_id: number;
  user_id: number | string;
  product_key: string;
  status: string;
  submitted_at: string | null;
  created_at: string;
  answers: Record<string, any>;
  documents: Array<{
    doc_key: string;
    file_path: string | null;
    mime_type: string;
    size_bytes: number;
  }>;
  applicant: {
    identity: any;
    contact: any;
    address: any;
    employment: any;
  };
}

interface StandardFuneralCoverRow {
  // Applicant data (20 fields) - no prefix
  title: string;
  language: string;
  surname: string;
  gender: string;
  firstname: string;
  initials: string;
  id_number: string;
  dob: string;
  tel_w: string;
  cell: string;
  tel_h: string;
  email: string;
  postal_address1: string;
  postal_address2: string;
  suburb: string;
  town: string;
  code: string;
  employer: string;
  occupation: string;
  
  // Plan & Cover (4 fields)
  plan: string;
  cover_amount_a: number | string;
  cover_amount_b: number | string;
  cover_amount_c: number | string;
  
  // Spouse (4 fields)
  spouse_surname: string;
  spouse_firstname: string;
  spouse_id: string;
  spouse_dob: string;
  
  // Children 1-9 (36 fields)
  child_surname: string;
  child_firstname: string;
  child_id: string;
  child_dob: string;
  child_2_surname: string;
  child_2_firstname: string;
  child_2_id: string;
  child_2_dob: string;
  child_3_surname: string;
  child_3_firstname: string;
  child_3_id: string;
  child_3_dob: string;
  child_4_surname: string;
  child_4_firstname: string;
  child_4_id: string;
  child_4_dob: string;
  child_5_surname: string;
  child_5_firstname: string;
  child_5_id: string;
  child_5_dob: string;
  child_6_surname: string;
  child_6_firstname: string;
  child_6_id: string;
  child_6_dob: string;
  child_7_surname: string;
  child_7_firstname: string;
  child_7_id: string;
  child_7_dob: string;
  child_8_surname: string;
  child_8_firstname: string;
  child_8_id: string;
  child_8_dob: string;
  child_9_surname: string;
  child_9_firstname: string;
  child_9_id: string;
  child_9_dob: string;
  
  // Parents (16 fields)
  father_surname: string;
  father_firstname: string;
  father_id: string;
  father_dob: string;
  mother_surname: string;
  mother_firstname: string;
  mother_id: string;
  mother_dob: string;
  father_inlaw_surname: string;
  father_inlaw_firstname: string;
  father_inlaw_id: string;
  father_inlaw_dob: string;
  mother_inlaw_surname: string;
  mother_inlaw_firstname: string;
  mother_inlaw_id: string;
  mother_inlaw_dob: string;
  
  // Beneficiary (5 fields)
  beneficiary_relation: string;
  beneficiary_surname: string;
  beneficiary_firstname: string;
  beneficiary_id: string;
  beneficiary_dob: string;
  
  // Banking (6 fields)
  bank: string;
  branch: string;
  branch_code: string;
  account_number: string;
  type_of_account: string;
  debit_date: string;
  
  // Consultant (3 fields)
  consultant_surname: string;
  consultant_firstname: string;
  staff_number: string;
  
  // Premium and payer (4 fields)
  premium: number;
  ppayer_surname: string;
  ppayer_firstname: string;
  ppayer_id: string;
  
  // Policy number (1 field)
  policy_number: string;
}

interface ExtendedFuneralCoverRow {
  // Applicant data (19 fields) - using KYC data
  title: string;
  language: string;
  surname: string;
  gender: string;
  firstname: string;
  initials: string;
  id_number: string;
  dob: string;
  tel_w: string;
  cell: string;
  tel_h: string;
  email: string;
  postal_address1: string;
  postal_address2: string;
  suburb: string;
  town: string;
  code: string;
  employer: string;
  occupation: string;
  
  // Single cover amount (1 field)
  cover_amount: number;
  
  // Member 1-4 (20 fields: 5 × 4)
  member_1_relation: string;
  member_1_surname: string;
  member_1_first: string;
  member_1_id: string;
  member_1_dob: string;
  
  member_2_relation: string;
  member_2_surname: string;
  member_2_first: string;
  member_2_id: string;
  member_2_dob: string;
  
  member_3_relation: string;
  member_3_surname: string;
  member_3_first: string;
  member_3_id: string;
  member_3_dob: string;
  
  member_4_relation: string;
  member_4_surname: string;
  member_4_first: string;
  member_4_id: string;
  member_4_dob: string;
  
  // Banking (6 fields)
  bank: string;
  branch: string;
  branch_code: string;
  account_number: string;
  type_of_account: string;
  debit_date: string;
  
  // Consultant (3 fields)
  consultant_surname: string;
  consultant_name: string;
  staff_number: string;
  
  // Premium and payer (4 fields)
  premium: number;
  ppayer_surname: string;
  ppayer_name: string;
  ppayer_id: string;
  
  // Date and policy (2 fields)
  date_captured: string;
  unique_code: string;
}

// ========================================
// HELPER FUNCTIONS
// ========================================

/**
 * Convert value to uppercase string
 * Used for capitalizing all text values in the export
 */
function toUpperCase(value: any): string {
  if (!value) return '';
  return String(value).toUpperCase();
}

/**
 * Derive initials from first name(s)
 * Takes one or more names separated by spaces and returns uppercase initials
 */
function deriveInitials(firstName: string): string {
  if (!firstName) return '';
  return firstName
    .split(/\s+/)
    .map(name => name.charAt(0).toUpperCase())
    .join('');
}

/**
 * Normalize PO Box format to "P O Box" (with spaces)
 */
function normalizePOBox(address: string): string {
  if (!address) return '';
  // Replace "PO Box", "POBox", "P.O. Box", etc. with "P O BOX"
  return address.replace(/\bP\.?O\.?\s*BOX\b/gi, 'P O BOX');
}

/**
 * Extract date of birth from Namibian ID number
 * Format: YYMMDDXXXXX (first 6 digits are date)
 * Years 00-26 assumed to be 2000s, 27-99 assumed to be 1900s
 */
function extractDOBFromID(idNumber: string): string {
  if (!idNumber || idNumber.length < 6) return '';
  
  const year = idNumber.substring(0, 2);
  const month = idNumber.substring(2, 4);
  const day = idNumber.substring(4, 6);
  
  // Determine century
  const yearNum = parseInt(year);
  const fullYear = yearNum <= 26 ? `20${year}` : `19${year}`;
  
  return `${fullYear}-${month}-${day}`;
}

/**
 * Extract branch name from dropdown label format
 * Input: "Katima Mulilo (482273)" or just "482273"
 * Output: "Katima Mulilo" (name only, without code in parentheses)
 */
function extractBranchName(branchLabel: string): string {
  if (!branchLabel) return '';
  
  // Check if format is "Name (Code)" - extract just the name
  const match = branchLabel.match(/^(.+?)\s*\(\d+\)$/);
  if (match && match[1]) {
    return match[1].trim();
  }
  
  // If no match, return as-is (might be just the code or already just the name)
  return branchLabel;
}

/**
 * Get branch name from code using lookup map
 * If branchCode is a code (e.g., "482273"), looks it up in the map
 * If map has it, extracts name from label format "Katima Mulilo (482273)" -> "Katima Mulilo"
 * @param branchCode - Branch code from application data
 * @param branchLookup - Map of branch code -> label
 * @returns Branch name only
 */
function getBranchName(branchCode: string, branchLookup?: Map<string, string>): string {
  if (!branchCode) return '';
  
  // If we have a lookup map, try to get the label
  if (branchLookup) {
    const label = branchLookup.get(branchCode);
    if (label) {
      // Label format: "Katima Mulilo (482273)"
      // Extract just the name part
      return extractBranchName(label);
    }
  }
  
  // Fallback: try to extract from the value itself (if it's already a label)
  return extractBranchName(branchCode);
}

/**
 * Determine plan type based on answers
 */
function determinePlanType(answers: Record<string, any>): 'extended' | 'standard' {
  const planSelection = answers.plan_selection || {};
  return planSelection.extended_plan === true ? 'extended' : 'standard';
}

/**
 * Extract generated policies from answers
 */
function extractPolicies(answers: Record<string, any>): Array<{
  policy_number: string;
  cover_amount: number;
  plan_type: string;
  policy_status: string;
  member_index?: number | null;
}> {
  const policies = answers.generated_policies || [];
  if (!Array.isArray(policies)) {
    return [];
  }
  return policies;
}

/**
 * Monthly premium for this policy row only (not the application total).
 * Extended: extended_members[policy.member_index] age + row cover_amount.
 * Parents: allocate premium_summary.parents_premium across Parents rows by cover share.
 */
function computePolicyMonthlyPremium(
  policy: { cover_amount: number; plan_type: string; member_index?: number | null },
  answers: Record<string, any>,
  allPolicies: Array<{ cover_amount: number; plan_type: string }>
): number {
  const planLower = (policy.plan_type || '').toLowerCase();
  const cover = Number(policy.cover_amount) || 0;

  try {
    if (planLower === 'individual') {
      return calculateIndividualPremium(cover);
    }
    if (planLower === 'family') {
      return calculateFamilyPremium(cover);
    }
    if (planLower === 'extended') {
      const members = answers.extended_members;
      const idx = policy.member_index;
      if (Array.isArray(members) && idx != null && members[idx]) {
        const m = members[idx] as Record<string, unknown>;
        const dob = m.date_of_birth as string | undefined;
        if (dob) {
          const age = calculateAgeFromDOB(dob);
          return calculateExtendedMemberPremium(age, cover);
        }
      }
      return 0;
    }
    if (planLower === 'parents') {
      const parentsPolicies = allPolicies.filter((p) => (p.plan_type || '').toLowerCase() === 'parents');
      const sumCover = parentsPolicies.reduce((s, p) => s + (Number(p.cover_amount) || 0), 0);
      const premiumSummary = answers.premium_summary || {};
      const parentsTotal = Number(premiumSummary.parents_premium) || 0;
      if (sumCover > 0 && parentsTotal > 0) {
        return (parentsTotal * cover) / sumCover;
      }
      return parentsTotal;
    }
  } catch (err) {
    logger.warn('funeralCoverExport: premium calculation failed for policy row', {
      planType: policy.plan_type,
      cover,
      memberIndex: policy.member_index,
      err,
    });
  }
  return 0;
}

/**
 * Map dependants to Members 1-4 columns
 */
type MembersData = {
  member_1_relation: string;
  member_1_surname: string;
  member_1_first: string;
  member_1_id: string;
  member_1_dob: string;
  member_2_relation: string;
  member_2_surname: string;
  member_2_first: string;
  member_2_id: string;
  member_2_dob: string;
  member_3_relation: string;
  member_3_surname: string;
  member_3_first: string;
  member_3_id: string;
  member_3_dob: string;
  member_4_relation: string;
  member_4_surname: string;
  member_4_first: string;
  member_4_id: string;
  member_4_dob: string;
};

function mapDependantsToMembers(dependants: any[]): MembersData {
  const members: Record<string, string> = {};
  
  for (let i = 0; i < 4; i++) {
    const idx = i + 1;
    const dep = dependants[i];
    
    if (dep) {
      members[`member_${idx}_relation`] = toUpperCase(dep.relationship || '');
      members[`member_${idx}_surname`] = toUpperCase(dep.surname || '');
      members[`member_${idx}_first`] = toUpperCase(dep.first_name || '');
      members[`member_${idx}_id`] = toUpperCase(dep.id_number || '');
      members[`member_${idx}_dob`] = toUpperCase(dep.date_of_birth || '');
    } else {
      members[`member_${idx}_relation`] = '';
      members[`member_${idx}_surname`] = '';
      members[`member_${idx}_first`] = '';
      members[`member_${idx}_id`] = '';
      members[`member_${idx}_dob`] = '';
    }
  }
  
  return members as MembersData;
}

/**
 * Parse children details from family_members.children_details
 * Expected format: "Name, ID, DOB; Name, ID, DOB; ..."
 */
function parseChildrenDetails(childrenDetails: string | null | undefined): Array<{
  surname: string;
  first_name: string;
  id: string;
  dob: string;
}> {
  if (!childrenDetails || typeof childrenDetails !== 'string') {
    return [];
  }
  
  const children: Array<{ surname: string; first_name: string; id: string; dob: string }> = [];
  const entries = childrenDetails.split(';').map(e => e.trim()).filter(Boolean);
  
  for (const entry of entries) {
    const parts = entry.split(',').map(p => p.trim());
    if (parts.length >= 3) {
      const fullName = parts[0] || '';
      const nameParts = fullName.split(' ');
      const firstName = nameParts[0] || '';
      const surname = nameParts.slice(1).join(' ') || '';
      
      children.push({
        surname,
        first_name: firstName,
        id: parts[1] || '',
        dob: parts[2] || ''
      });
    }
  }
  
  return children;
}

/**
 * Map children to Children 1-9 columns
 */
type ChildrenData = {
  child_surname: string;
  child_firstname: string;
  child_id: string;
  child_dob: string;
  child_2_surname: string;
  child_2_firstname: string;
  child_2_id: string;
  child_2_dob: string;
  child_3_surname: string;
  child_3_firstname: string;
  child_3_id: string;
  child_3_dob: string;
  child_4_surname: string;
  child_4_firstname: string;
  child_4_id: string;
  child_4_dob: string;
  child_5_surname: string;
  child_5_firstname: string;
  child_5_id: string;
  child_5_dob: string;
  child_6_surname: string;
  child_6_firstname: string;
  child_6_id: string;
  child_6_dob: string;
  child_7_surname: string;
  child_7_firstname: string;
  child_7_id: string;
  child_7_dob: string;
  child_8_surname: string;
  child_8_firstname: string;
  child_8_id: string;
  child_8_dob: string;
  child_9_surname: string;
  child_9_firstname: string;
  child_9_id: string;
  child_9_dob: string;
};

function mapChildrenToColumns(children: Array<{
  surname: string;
  first_name: string;
  id: string;
  dob: string;
}>): ChildrenData {
  const cols: Record<string, string> = {};
  
  for (let i = 0; i < 9; i++) {
    const idx = i === 0 ? '' : `_${i + 1}`;
    const child = children[i];
    
    if (child) {
      cols[`child${idx}_surname`] = toUpperCase(child.surname);
      cols[`child${idx}_firstname`] = toUpperCase(child.first_name);
      cols[`child${idx}_id`] = toUpperCase(child.id);
      cols[`child${idx}_dob`] = toUpperCase(child.dob);
    } else {
      cols[`child${idx}_surname`] = '';
      cols[`child${idx}_firstname`] = '';
      cols[`child${idx}_id`] = '';
      cols[`child${idx}_dob`] = '';
    }
  }
  
  return cols as ChildrenData;
}

/**
 * Parse parent details from text field
 * Expected format: "Name, ID, Age Band, Cover Amount"
 */
function parseParentDetails(details: string | null | undefined): {
  surname: string;
  first_name: string;
  id: string;
  dob: string;
} {
  if (!details || typeof details !== 'string') {
    return { surname: '', first_name: '', id: '', dob: '' };
  }
  
  const parts = details.split(',').map(p => p.trim());
  const fullName = parts[0] || '';
  const nameParts = fullName.split(' ');
  const firstName = nameParts[0] || '';
  const surname = nameParts.slice(1).join(' ') || '';
  const id = parts[1] || '';
  // DOB not provided in parent details, leave empty
  
  return { surname, first_name: firstName, id, dob: '' };
}

/**
 * Extract document URLs from documents array
 */
function getDocumentUrls(documents: ApplicationData['documents']): {
  bank_confirmation: string;
  id_document: string;
} {
  const bankDoc = documents.find(d => d.doc_key === 'banking_details');
  const idDoc = documents.find(d => d.doc_key === 'id_document');
  
  return {
    bank_confirmation: bankDoc?.file_path || '',
    id_document: idDoc?.file_path || ''
  };
}

/**
 * Format date as YYYY-MM-DD
 */
function formatDate(date: Date | string | null | undefined): string {
  if (!date) return '';
  try {
    const d = new Date(date);
    const parts = d.toISOString().split('T');
    return parts[0] || '';
  } catch {
    return '';
  }
}

/**
 * Map sex/gender code to full word required by NNLA export spec.
 * F / FEMALE → FEMALE, M / MALE → MALE; anything else passed through uppercase.
 */
function formatGender(sex: string): string {
  const v = (sex || '').trim().toUpperCase();
  if (v === 'F' || v === 'FEMALE') return 'FEMALE';
  if (v === 'M' || v === 'MALE') return 'MALE';
  return v;
}

/**
 * Format any date value as compact YYYYMMDD (no separators).
 * Handles incoming formats:
 *   - DD/MM/YYYY  (e.g. "30/04/1995")
 *   - YYYY-MM-DD  (ISO date, e.g. "1995-04-30")
 *   - ISO datetime (e.g. "1995-04-30T00:00:00.000Z")
 * Returns '' on invalid/missing input.
 */
function formatDateCompact(date: Date | string | null | undefined): string {
  if (!date) return '';
  try {
    let d: Date;
    if (typeof date === 'string') {
      // DD/MM/YYYY detection
      const ddmmyyyy = date.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
      if (ddmmyyyy) {
        d = new Date(
          Number(ddmmyyyy[3]),
          Number(ddmmyyyy[2]) - 1,
          Number(ddmmyyyy[1])
        );
      } else {
        d = new Date(date);
      }
    } else {
      d = date;
    }
    if (isNaN(d.getTime())) return '';
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}${mm}${dd}`;
  } catch {
    return '';
  }
}

/**
 * Map plan type to NNLA export plan code.
 * INDIVIDUAL → A, FAMILY → B, PARENTS → C; others pass through uppercase.
 */
function formatPlanCode(planType: string): string {
  const v = (planType || '').trim().toUpperCase();
  if (v === 'INDIVIDUAL') return 'A';
  if (v === 'FAMILY') return 'B';
  if (v === 'PARENTS') return 'C';
  return v;
}

/**
 * Map account type value to NNLA export numeric code.
 * current → 1, savings → 2; others pass through uppercase.
 */
function formatAccountType(type: string): string {
  const v = (type || '').trim().toLowerCase();
  if (v === 'current') return '1';
  if (v === 'savings') return '2';
  return (type || '').toUpperCase();
}

/**
 * Compute the next calendar occurrence of a given debit day and return as YYYYMMDD.
 * dayStr: '1', '7', '15', '20', '26', or 'last' (last day of month).
 * If today's date is >= the candidate day, advance to next month.
 */
function formatDebitDate(dayStr: string): string {
  if (!dayStr) return '';
  const now = new Date();
  let year = now.getFullYear();
  let month = now.getMonth(); // 0-based

  let day: number;
  if ((dayStr || '').trim().toLowerCase() === 'last') {
    // Last day of current month
    const candidate = new Date(year, month + 1, 0); // day 0 of next month = last of current
    if (candidate <= now) {
      // Advance to next month's last day
      const next = new Date(year, month + 2, 0);
      const y = next.getFullYear();
      const m = String(next.getMonth() + 1).padStart(2, '0');
      const d = String(next.getDate()).padStart(2, '0');
      return `${y}${m}${d}`;
    }
    const y = candidate.getFullYear();
    const m = String(candidate.getMonth() + 1).padStart(2, '0');
    const d = String(candidate.getDate()).padStart(2, '0');
    return `${y}${m}${d}`;
  }

  day = parseInt(dayStr, 10);
  if (isNaN(day) || day < 1 || day > 31) return dayStr;

  let candidate = new Date(year, month, day);
  // If day doesn't exist in this month (e.g. day 31 in April), Date rolls over — clamp to end of month
  if (candidate.getMonth() !== month) {
    candidate = new Date(year, month + 1, 0);
  }
  // Advance by a month if we've already passed this day
  if (candidate <= now) {
    candidate = new Date(year, month + 1, day);
    if (candidate.getMonth() !== month + 1) {
      // Clamp to end of next month
      candidate = new Date(year, month + 2, 0);
    }
  }

  const y = candidate.getFullYear();
  const m = String(candidate.getMonth() + 1).padStart(2, '0');
  const d = String(candidate.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

/**
 * Normalise bank name for NNLA export.
 * Any value containing 'nedbank' (case-insensitive) → 'NEDBANK NAMIBIA'.
 * Others pass through toUpperCase.
 */
function formatBankName(bank: string): string {
  if (!bank) return '';
  if ((bank).toLowerCase().includes('nedbank')) return 'NEDBANK NAMIBIA';
  return bank.toUpperCase();
}

// ========================================
// TRANSFORMER FUNCTIONS
// ========================================

/**
 * Transform for Individual/Family/Parent plans (Standard format)
 */
function transformForIndividualFamilyParent(
  appData: ApplicationData,
  policies: Array<{ policy_number: string; cover_amount: number; plan_type: string; policy_status: string }>,
  branchLookup?: Map<string, string>
): StandardFuneralCoverRow[] {
  const { answers } = appData;
  const payment = answers.payment || {};
  const consultant = answers.consultant || {};
  const familyMembers = answers.family_members || {};
  const children = answers.children || [];
  const parentsDetails = answers.parents_details || {};
  const beneficiary = answers.beneficiary || {};
  
  // Get applicant's cell/mobile for tel_w and tel_h
  const applicantCell = toUpperCase(appData.applicant?.contact?.mobile_number || appData.applicant?.contact?.user_cell_phone || '');
  
  // Get applicant's first name for deriving initials
  const applicantFirstName = appData.applicant?.identity?.first_name || '';
  
  // Split consultant name into surname and firstname
  const consultantName = consultant.consultant_name || '';
  const consultantNameParts = consultantName.split(' ');
  const consultantFirstname = consultantNameParts.length > 1 ? consultantNameParts.slice(0, -1).join(' ') : consultantNameParts[0] || '';
  const consultantSurname = consultantNameParts.length > 1 ? consultantNameParts[consultantNameParts.length - 1] : '';
  
  // Get postal address (type='POSTAL') for postal fields
  // Get residential address for residential fields only
  const postalAddress = appData.applicant?.address?.find((addr: any) => addr.address_type === 'POSTAL');
  const residentialAddress = appData.applicant?.address?.find((addr: any) => addr.address_type === 'RESIDENTIAL');
  
  // Normalize PO Box format (add spaces) and use as address line 1
  const postalLine1 = normalizePOBox(postalAddress?.address_line_1 || '');
  // Postal address line 2
  const postalLine2 = postalAddress?.address_line_2 || '';
  
  // Pre-compute children columns for family plan rows
  const childrenCols = mapChildrenToColumns(
    Array.isArray(children) ? children.map((child: any) => ({
      surname: child.surname || '',
      first_name: child.first_name || '',
      id: child.id_number || '',
      dob: formatDateCompact(child.date_of_birth)
    })) : []
  );
  
  // Determine premium payer
  const payerDifferent = payment.payer_different === 'yes';
  const ppayerSurname = payerDifferent ? String(payment.payer_surname || '') : String(payment.account_holder || '').split(' ').pop() || '';
  const ppayerFirstname = payerDifferent ? String(payment.payer_first_name || '') : String(payment.account_holder || '').split(' ')[0] || '';
  const ppayerId = payerDifferent ? String(payment.payer_id || '') : String(appData.applicant?.identity?.id_number || '');
  
  // Create one row per policy
  const rows: StandardFuneralCoverRow[] = [];
  
  for (const policy of policies) {
    const planTypeLower = (policy.plan_type || '').toLowerCase();
    const isFamily = planTypeLower === 'family';
    const isParents = planTypeLower === 'parents';

    // Spouse fields only on family plan rows
    const rowSpouseSurname = isFamily ? toUpperCase(familyMembers.spouse_surname || '') : '';
    const rowSpouseFirstname = isFamily ? toUpperCase(familyMembers.spouse_first_name || '') : '';
    const rowSpouseId = isFamily ? toUpperCase(familyMembers.spouse_id_passport || '') : '';
    const rowSpouseDob = isFamily ? formatDateCompact(familyMembers.spouse_date_of_birth) : '';

    // Children fields only on family plan rows
    const rowChildrenCols = isFamily ? childrenCols : mapChildrenToColumns([]);

    // Parent fields only on parents plan rows
    const rowFatherSurname = isParents ? toUpperCase(parentsDetails.father_surname || '') : '';
    const rowFatherFirstname = isParents ? toUpperCase(parentsDetails.father_first_name || '') : '';
    const rowFatherId = isParents ? toUpperCase(parentsDetails.father_id_number || '') : '';
    const rowFatherDob = isParents ? formatDateCompact(parentsDetails.father_date_of_birth) : '';
    const rowMotherSurname = isParents ? toUpperCase(parentsDetails.mother_surname || '') : '';
    const rowMotherFirstname = isParents ? toUpperCase(parentsDetails.mother_first_name || '') : '';
    const rowMotherId = isParents ? toUpperCase(parentsDetails.mother_id_number || '') : '';
    const rowMotherDob = isParents ? formatDateCompact(parentsDetails.mother_date_of_birth) : '';
    const rowFatherInlawSurname = isParents ? toUpperCase(parentsDetails.father_in_law_surname || '') : '';
    const rowFatherInlawFirstname = isParents ? toUpperCase(parentsDetails.father_in_law_first_name || '') : '';
    const rowFatherInlawId = isParents ? toUpperCase(parentsDetails.father_in_law_id_number || '') : '';
    const rowFatherInlawDob = isParents ? formatDateCompact(parentsDetails.father_in_law_date_of_birth) : '';
    const rowMotherInlawSurname = isParents ? toUpperCase(parentsDetails.mother_in_law_surname || '') : '';
    const rowMotherInlawFirstname = isParents ? toUpperCase(parentsDetails.mother_in_law_first_name || '') : '';
    const rowMotherInlawId = isParents ? toUpperCase(parentsDetails.mother_in_law_id_number || '') : '';
    const rowMotherInlawDob = isParents ? formatDateCompact(parentsDetails.mother_in_law_date_of_birth) : '';

    const row: StandardFuneralCoverRow = {
      // Applicant data (20 fields) - using KYC data exclusively
      title: toUpperCase(appData.applicant?.identity?.title || ''),
      language: 'EN',
      surname: toUpperCase(appData.applicant?.identity?.last_name || ''),
      gender: formatGender(appData.applicant?.identity?.sex || ''),
      firstname: toUpperCase(applicantFirstName),
      initials: toUpperCase(deriveInitials(applicantFirstName)),
      id_number: toUpperCase(appData.applicant?.identity?.id_number || ''),
      dob: formatDateCompact(appData.applicant?.identity?.date_of_birth),
      tel_w: applicantCell,
      cell: applicantCell,
      tel_h: applicantCell,
      email: toUpperCase(appData.applicant?.contact?.email || appData.applicant?.contact?.user_email || ''),
      postal_address1: toUpperCase(postalLine1),
      postal_address2: toUpperCase(postalLine2),
      suburb: toUpperCase(postalAddress?.suburb || ''),
      town: toUpperCase(postalAddress?.city || ''),
      code: toUpperCase(postalAddress?.postal_code || ''),
      employer: toUpperCase(appData.applicant?.employment?.employer_name || ''),
      occupation: toUpperCase(appData.applicant?.employment?.occupation || ''),
      
      // Plan & Cover (4 fields)
      // Individual → cover_amount_a (plan A), Family → cover_amount_b (plan B), Parents → cover_amount_c (plan C)
      plan: formatPlanCode(policy.plan_type || ''),
      cover_amount_a: planTypeLower === 'individual' ? Number(policy.cover_amount) || 0 : '',
      cover_amount_b: isFamily ? Number(policy.cover_amount) || 0 : '',
      cover_amount_c: isParents ? Number(policy.cover_amount) || 0 : '',
      
      // Spouse (4 fields) — populated only for family plan rows
      spouse_surname: rowSpouseSurname,
      spouse_firstname: rowSpouseFirstname,
      spouse_id: rowSpouseId,
      spouse_dob: rowSpouseDob,
      
      // Children 1-9 (36 fields) — populated only for family plan rows
      ...rowChildrenCols,
      
      // Parents (16 fields) — populated only for parents plan rows
      father_surname: rowFatherSurname,
      father_firstname: rowFatherFirstname,
      father_id: rowFatherId,
      father_dob: rowFatherDob,
      mother_surname: rowMotherSurname,
      mother_firstname: rowMotherFirstname,
      mother_id: rowMotherId,
      mother_dob: rowMotherDob,
      father_inlaw_surname: rowFatherInlawSurname,
      father_inlaw_firstname: rowFatherInlawFirstname,
      father_inlaw_id: rowFatherInlawId,
      father_inlaw_dob: rowFatherInlawDob,
      mother_inlaw_surname: rowMotherInlawSurname,
      mother_inlaw_firstname: rowMotherInlawFirstname,
      mother_inlaw_id: rowMotherInlawId,
      mother_inlaw_dob: rowMotherInlawDob,
      
      // Beneficiary (5 fields)
      beneficiary_relation: toUpperCase(beneficiary.relationship || ''),
      beneficiary_surname: toUpperCase(beneficiary.surname || ''),
      beneficiary_firstname: toUpperCase(beneficiary.first_name || ''),
      beneficiary_id: toUpperCase(beneficiary.id_number || ''),
      beneficiary_dob: formatDateCompact(extractDOBFromID(beneficiary.id_number || '')),
      
      // Banking (6 fields)
      bank: formatBankName(payment.bank || ''),
      branch: toUpperCase(getBranchName(payment.branch || '', branchLookup)),
      branch_code: toUpperCase(payment.branch_code || payment.branch || ''),
      account_number: toUpperCase(payment.account_number || ''),
      type_of_account: formatAccountType(payment.account_type || ''),
      debit_date: formatDebitDate(payment.deduction_date || ''),
      
      // Consultant (3 fields)
      consultant_surname: toUpperCase(consultantSurname),
      consultant_firstname: toUpperCase(consultantFirstname),
      staff_number: toUpperCase(consultant.staff_code || ''),
      
      // Premium and payer (4 fields) — per policy row, not total application premium
      premium: computePolicyMonthlyPremium(policy, answers, policies),
      ppayer_surname: toUpperCase(ppayerSurname),
      ppayer_firstname: toUpperCase(ppayerFirstname),
      ppayer_id: toUpperCase(ppayerId),
      
      // Policy number (1 field)
      policy_number: toUpperCase(policy.policy_number || '')
    };
    
    rows.push(row);
  }
  
  return rows;
}

/**
 * Build an ordered slots array of up to 4 extended members for a policy row.
 * The member at primaryIndex becomes slot 0 (member_1), remaining fill slots 1-3.
 * Falls back to sequential order when primaryIndex is null/undefined (backward compat).
 */
function buildExtendedMemberSlots(members: any[], primaryIndex: number | null | undefined): any[] {
  if (primaryIndex == null || !Array.isArray(members) || members.length === 0) {
    return [0, 1, 2, 3].map(i => members[i] ?? {});
  }
  const primary = members[primaryIndex] ?? {};
  const rest = members.filter((_: any, i: number) => i !== primaryIndex);
  const slots = [primary, ...rest.slice(0, 3)];
  while (slots.length < 4) slots.push({});
  return slots;
}

/**
 * Insured extended member only in slot 1; empty slots 2–4. Legacy: buildExtendedMemberSlots.
 */
function extendedMemberSlotsForPolicy(
  extendedMembers: any[],
  memberIndex: number | null | undefined
): any[] {
  if (
    memberIndex != null &&
    Array.isArray(extendedMembers) &&
    extendedMembers[memberIndex]
  ) {
    const insured = extendedMembers[memberIndex];
    return [insured, {}, {}, {}];
  }
  return buildExtendedMemberSlots(extendedMembers, memberIndex);
}

/**
 * Transform for Extended plans
 */
function transformForExtended(
  appData: ApplicationData,
  policies: Array<{ policy_number: string; cover_amount: number; plan_type: string; policy_status: string; member_index?: number | null }>,
  branchLookup?: Map<string, string>
): ExtendedFuneralCoverRow[] {
  const { answers, created_at } = appData;
  const payment = answers.payment || {};
  const consultant = answers.consultant || {};
  const extendedMembers = answers.extended_members || [];
  
  // Get applicant's cell/mobile for tel_w and tel_h
  const applicantCell = toUpperCase(appData.applicant?.contact?.mobile_number || appData.applicant?.contact?.user_cell_phone || '');
  
  // Get applicant's first name for deriving initials
  const applicantFirstName = appData.applicant?.identity?.first_name || '';
  
  // Split consultant name into surname and firstname (same as Standard format)
  const consultantFullName = consultant.consultant_name || '';
  const consultantNameParts = consultantFullName.split(' ');
  const consultantFirstname = consultantNameParts.length > 1 ? consultantNameParts.slice(0, -1).join(' ') : consultantNameParts[0] || '';
  const consultantSurname = consultantNameParts.length > 1 ? consultantNameParts[consultantNameParts.length - 1] : '';
  
  // Determine premium payer
  const payerDifferent = payment.payer_different === 'yes';
  const accountHolder = payment.account_holder || '';
  const accountHolderParts = accountHolder.split(' ');
  const ppayerSurname = payerDifferent ? String(payment.payer_surname || '') : accountHolderParts.slice(1).join(' ') || accountHolder;
  const ppayerFirstname = payerDifferent ? String(payment.payer_first_name || '') : accountHolderParts[0] || '';
  const ppayerId = payerDifferent ? String(payment.payer_id || '') : String(appData.applicant?.identity?.id_number || '');
  
  // Handle postal addresses (same logic as Standard format)
  const postalAddress = appData.applicant?.address?.find((addr: any) => addr.address_type === 'POSTAL');
  const residentialAddress = appData.applicant?.address?.find((addr: any) => addr.address_type === 'RESIDENTIAL');
  const postalLine1 = normalizePOBox(postalAddress?.address_line_1 || '');
  const postalLine2 = postalAddress?.address_line_2 || '';
  
  // Create one row per policy
  const rows: ExtendedFuneralCoverRow[] = [];
  
  for (const policy of policies) {
    // Insured only in member_1 when member_index is set; legacy uses rotated slots
    const memberSlots = extendedMemberSlotsForPolicy(extendedMembers, policy.member_index);

    const row: ExtendedFuneralCoverRow = {
      // Applicant data (19 fields) - using KYC data
      title: toUpperCase(appData.applicant?.identity?.title || ''),
      language: 'EN',
      surname: toUpperCase(appData.applicant?.identity?.last_name || ''),
      gender: formatGender(appData.applicant?.identity?.sex || ''),
      firstname: toUpperCase(applicantFirstName),
      initials: deriveInitials(applicantFirstName),
      id_number: toUpperCase(appData.applicant?.identity?.id_number || ''),
      dob: formatDateCompact(appData.applicant?.identity?.date_of_birth),
      tel_w: applicantCell,
      cell: applicantCell,
      tel_h: applicantCell,
      email: toUpperCase(appData.applicant?.contact?.email || ''),
      postal_address1: toUpperCase(postalLine1),
      postal_address2: toUpperCase(postalLine2),
      suburb: toUpperCase(postalAddress?.suburb || ''),
      town: toUpperCase(postalAddress?.city || ''),
      code: toUpperCase(postalAddress?.postal_code || ''),
      employer: toUpperCase(appData.applicant?.employment?.employer_name || ''),
      occupation: toUpperCase(appData.applicant?.employment?.occupation || ''),
      
      // Single cover amount (1 field)
      cover_amount: Number(policy.cover_amount) || 0,
      
      // Member 1-4 (20 fields) - primary member for this policy first, then remaining members
      member_1_relation: toUpperCase(memberSlots[0]?.relationship || ''),
      member_1_surname: toUpperCase(memberSlots[0]?.surname || ''),
      member_1_first: toUpperCase(memberSlots[0]?.first_name || ''),
      member_1_id: toUpperCase(memberSlots[0]?.id_number || ''),
      member_1_dob: formatDateCompact(memberSlots[0]?.date_of_birth),
      
      member_2_relation: toUpperCase(memberSlots[1]?.relationship || ''),
      member_2_surname: toUpperCase(memberSlots[1]?.surname || ''),
      member_2_first: toUpperCase(memberSlots[1]?.first_name || ''),
      member_2_id: toUpperCase(memberSlots[1]?.id_number || ''),
      member_2_dob: formatDateCompact(memberSlots[1]?.date_of_birth),
      
      member_3_relation: toUpperCase(memberSlots[2]?.relationship || ''),
      member_3_surname: toUpperCase(memberSlots[2]?.surname || ''),
      member_3_first: toUpperCase(memberSlots[2]?.first_name || ''),
      member_3_id: toUpperCase(memberSlots[2]?.id_number || ''),
      member_3_dob: formatDateCompact(memberSlots[2]?.date_of_birth),
      
      member_4_relation: toUpperCase(memberSlots[3]?.relationship || ''),
      member_4_surname: toUpperCase(memberSlots[3]?.surname || ''),
      member_4_first: toUpperCase(memberSlots[3]?.first_name || ''),
      member_4_id: toUpperCase(memberSlots[3]?.id_number || ''),
      member_4_dob: formatDateCompact(memberSlots[3]?.date_of_birth),
      
      // Banking (6 fields)
      bank: formatBankName(payment.bank || ''),
      branch: toUpperCase(getBranchName(payment.branch || '', branchLookup)),
      branch_code: toUpperCase(payment.branch_code || payment.branch || ''),
      account_number: toUpperCase(payment.account_number || ''),
      type_of_account: formatAccountType(payment.account_type || ''),
      debit_date: formatDebitDate(payment.deduction_date || ''),
      
      // Consultant (3 fields)
      consultant_surname: toUpperCase(consultantSurname),
      consultant_name: toUpperCase(consultantFirstname),
      staff_number: toUpperCase(consultant.staff_code || ''),
      
      // Premium and payer (4 fields) — per policy row, not total application premium
      premium: computePolicyMonthlyPremium(policy, answers, policies),
      ppayer_surname: toUpperCase(ppayerSurname),
      ppayer_name: toUpperCase(ppayerFirstname),
      ppayer_id: toUpperCase(ppayerId),
      
      // Date and policy (2 fields)
      date_captured: formatDate(created_at),
      unique_code: toUpperCase(policy.policy_number || '')
    };
    
    rows.push(row);
  }
  
  return rows;
}

// ========================================
// MAIN EXPORT FUNCTION
// ========================================

/**
 * Transform funeral cover application to rows array (for bulk export)
 * Returns rows and headers without stringifying to CSV
 * 
 * @param appData - Application data with answers and documents
 * @param branchLookup - Optional branch code to name map
 * @param requestedPlanType - 'standard' | 'extended' | undefined (auto-detect)
 *   When provided, only policies matching that plan type are included.
 *   'standard' → Individual/Family/Parents policies via standard format
 *   'extended' → Extended policies only via extended format
 *   undefined  → auto-detect from extended_plan flag (legacy behaviour)
 * @returns Object containing rows array and headers array
 */
export async function transformFuneralCoverToRows(
  appData: ApplicationData,
  branchLookup?: Map<string, string>,
  requestedPlanType?: 'standard' | 'extended' | string
): Promise<{
  rows: any[];
  headers: any[];
  planType: string;
}> {
  const allPolicies = extractPolicies(appData.answers);

  // Determine effective plan type and filter policies accordingly
  let resolvedPlanType: 'extended' | 'standard';
  let policies: typeof allPolicies;

  if (requestedPlanType === 'standard') {
    resolvedPlanType = 'standard';
    policies = allPolicies.filter(p => p.plan_type !== 'Extended');
  } else if (requestedPlanType === 'extended') {
    resolvedPlanType = 'extended';
    policies = allPolicies.filter(p => p.plan_type === 'Extended');
  } else {
    // Auto-detect: if extended_plan flag set, use extended format for all
    resolvedPlanType = determinePlanType(appData.answers);
    policies = allPolicies;
  }

  const planType = resolvedPlanType;

  if (policies.length === 0) {
    throw new Error(`No generated policies found in application. This may be an old application that needs to be edited to regenerate policies. Plan type: ${planType}`);
  }
  
  let rows: any[];
  let headers: any[];
  
  if (planType === 'extended') {
    rows = transformForExtended(appData, policies, branchLookup);
    headers = [
      // Applicant data (19 fields)
      { id: 'title', title: 'Title' },
      { id: 'language', title: 'Language' },
      { id: 'surname', title: 'Surname' },
      { id: 'gender', title: 'Gender' },
      { id: 'firstname', title: 'Firstname' },
      { id: 'initials', title: 'Initials' },
      { id: 'id_number', title: 'ID Number' },
      { id: 'dob', title: 'Date of Birth' },
      { id: 'tel_w', title: 'Tel W' },
      { id: 'cell', title: 'Cell' },
      { id: 'tel_h', title: 'Tel H' },
      { id: 'email', title: 'Email' },
      { id: 'postal_address1', title: 'Postal Address1' },
      { id: 'postal_address2', title: 'Postal2' },
      { id: 'suburb', title: 'Surburb' }, // Note: typo matches user spec
      { id: 'town', title: 'Town' },
      { id: 'code', title: 'Code' },
      { id: 'employer', title: 'Employer' },
      { id: 'occupation', title: 'Occupation' },
      
      // Single cover amount (1 field)
      { id: 'cover_amount', title: 'Cover Amount' },
      
      // Member 1-4 (20 fields)
      { id: 'member_1_relation', title: 'Member 1 Relation' },
      { id: 'member_1_surname', title: 'Member 1 Surname' },
      { id: 'member_1_first', title: 'Member 1 First' },
      { id: 'member_1_id', title: 'Member 1 Id' },
      { id: 'member_1_dob', title: 'Member 1 DoB' },
      
      { id: 'member_2_relation', title: 'Member 2 Relation' },
      { id: 'member_2_surname', title: 'Member 2 Surname' },
      { id: 'member_2_first', title: 'Member 2 First' },
      { id: 'member_2_id', title: 'Member 2 Id' },
      { id: 'member_2_dob', title: 'Member 2 DoB' },
      
      { id: 'member_3_relation', title: 'Member 3 Relation' },
      { id: 'member_3_surname', title: 'Member 3 Surname' },
      { id: 'member_3_first', title: 'Member 3 First' },
      { id: 'member_3_id', title: 'Member 3 Id' },
      { id: 'member_3_dob', title: 'Member 3 DoB' },
      
      { id: 'member_4_relation', title: 'Member 4 Relation' },
      { id: 'member_4_surname', title: 'Member 4 Surname' },
      { id: 'member_4_first', title: 'Member 4 First' },
      { id: 'member_4_id', title: 'Member 4 Id' },
      { id: 'member_4_dob', title: 'Member 4 DoB' },
      
      // Banking (6 fields)
      { id: 'bank', title: 'Bank' },
      { id: 'branch', title: 'Branch' },
      { id: 'branch_code', title: 'Branch Code' },
      { id: 'account_number', title: 'Account Number' },
      { id: 'type_of_account', title: 'Type of Account' },
      { id: 'debit_date', title: 'Debit Date' },
      
      // Consultant (3 fields)
      { id: 'consultant_surname', title: 'Consultant Surname' },
      { id: 'consultant_name', title: 'Consultant Name' },
      { id: 'staff_number', title: 'Staff Number' },
      
      // Premium and payer (4 fields)
      { id: 'premium', title: 'Premium' },
      { id: 'ppayer_surname', title: 'Ppayer Surname' },
      { id: 'ppayer_name', title: 'Ppayer Name' },
      { id: 'ppayer_id', title: 'Ppayer Id' },
      
      // Date and policy (2 fields)
      { id: 'date_captured', title: 'Date captured' },
      { id: 'unique_code', title: 'Unique code' }
    ];
  } else {
    rows = transformForIndividualFamilyParent(appData, policies, branchLookup);
    headers = [
      // Applicant data (20 fields)
      { id: 'title', title: 'Title' },
      { id: 'language', title: 'Language' },
      { id: 'surname', title: 'Surname' },
      { id: 'gender', title: 'Gender' },
      { id: 'firstname', title: 'First Name' },
      { id: 'initials', title: 'Initials' },
      { id: 'id_number', title: 'ID Number' },
      { id: 'dob', title: 'DOB' },
      { id: 'tel_w', title: 'Tell W' }, // Note: "Tell" typo per spec
      { id: 'cell', title: 'Cell' },
      { id: 'tel_h', title: 'Tell H' }, // Note: "Tell" typo per spec
      { id: 'email', title: 'Email' },
      { id: 'postal_address1', title: 'Postal Address1' },
      { id: 'postal_address2', title: 'Postal Address2' },
      { id: 'suburb', title: 'Suburb' },
      { id: 'town', title: 'Town' },
      { id: 'code', title: 'Code' },
      { id: 'employer', title: 'Employer' },
      { id: 'occupation', title: 'Occupation' },
      // Plan & Cover (4 fields)
      { id: 'plan', title: 'Plan' },
      { id: 'cover_amount_a', title: 'Cover Amount A' },
      { id: 'cover_amount_b', title: 'Cover Amount B' },
      { id: 'cover_amount_c', title: 'Cover Amount C' },
      // Spouse (4 fields)
      { id: 'spouse_surname', title: 'Spouse Surname' },
      { id: 'spouse_firstname', title: 'Spouse Firstname' },
      { id: 'spouse_id', title: 'Spouse ID' },
      { id: 'spouse_dob', title: 'Spouse DOB' },
      // Children 1-9 (36 fields)
      { id: 'child_surname', title: 'Child Surname' },
      { id: 'child_firstname', title: 'Child Firstname' },
      { id: 'child_id', title: 'Child ID' },
      { id: 'child_dob', title: 'Child DOB' },
      { id: 'child_2_surname', title: 'Child 2 Surname' },
      { id: 'child_2_firstname', title: 'Child 2 Firstname' },
      { id: 'child_2_id', title: 'Child 2 ID' },
      { id: 'child_2_dob', title: 'Child 2 DOB' },
      { id: 'child_3_surname', title: 'Child 3 Surname' },
      { id: 'child_3_firstname', title: 'Child 3 Firstname' },
      { id: 'child_3_id', title: 'Child 3 ID' },
      { id: 'child_3_dob', title: 'Child 3 DOB' },
      { id: 'child_4_surname', title: 'Child 4 Surname' },
      { id: 'child_4_firstname', title: 'Child 4 Firstname' },
      { id: 'child_4_id', title: 'Child 4 ID' },
      { id: 'child_4_dob', title: 'Child 4 DOB' },
      { id: 'child_5_surname', title: 'Child 5 Surname' },
      { id: 'child_5_firstname', title: 'Child 5 Firstname' },
      { id: 'child_5_id', title: 'Child 5 ID' },
      { id: 'child_5_dob', title: 'Child 5 DOB' },
      { id: 'child_6_surname', title: 'Child 6 Surname' },
      { id: 'child_6_firstname', title: 'Child 6 Firstname' },
      { id: 'child_6_id', title: 'Child 6 ID' },
      { id: 'child_6_dob', title: 'Child 6 DOB' },
      { id: 'child_7_surname', title: 'Child 7 Surname' },
      { id: 'child_7_firstname', title: 'Child 7 Firstname' },
      { id: 'child_7_id', title: 'Child 7 ID' },
      { id: 'child_7_dob', title: 'Child 7 DOB' },
      { id: 'child_8_surname', title: 'Child 8 Surname' },
      { id: 'child_8_firstname', title: 'Child 8 Firstname' },
      { id: 'child_8_id', title: 'Child 8 ID' },
      { id: 'child_8_dob', title: 'Child 8 DOB' },
      { id: 'child_9_surname', title: 'Child 9 Surname' },
      { id: 'child_9_firstname', title: 'Child 9 Firstname' },
      { id: 'child_9_id', title: 'Child 9 ID' },
      { id: 'child_9_dob', title: 'Child 9 DOB' },
      // Parents (16 fields)
      { id: 'father_surname', title: 'Father Surname' },
      { id: 'father_firstname', title: 'Father Firstname' },
      { id: 'father_id', title: 'Father ID' },
      { id: 'father_dob', title: 'Father DOB' },
      { id: 'mother_surname', title: 'Mother Surname' },
      { id: 'mother_firstname', title: 'Mother Firstname' },
      { id: 'mother_id', title: 'Mother ID' },
      { id: 'mother_dob', title: 'Mother DOB' },
      { id: 'father_inlaw_surname', title: 'Father inlaw Surname' },
      { id: 'father_inlaw_firstname', title: 'Father Inlaw Firstname' },
      { id: 'father_inlaw_id', title: 'Father Inlaw ID' },
      { id: 'father_inlaw_dob', title: 'Father Inlaw DOB' },
      { id: 'mother_inlaw_surname', title: 'Mother Inlaw Surname' },
      { id: 'mother_inlaw_firstname', title: 'Mother Inlaw Firstname' },
      { id: 'mother_inlaw_id', title: 'Mother Inlaw ID' },
      { id: 'mother_inlaw_dob', title: 'Mother Inlaw DOB' },
      // Beneficiary (5 fields)
      { id: 'beneficiary_relation', title: 'Beneficiary Relation' },
      { id: 'beneficiary_surname', title: 'Beneficiary Surname' },
      { id: 'beneficiary_firstname', title: 'Beneficiary Firstname' },
      { id: 'beneficiary_id', title: 'Beneficiary ID' },
      { id: 'beneficiary_dob', title: 'Beneficiary DOB' },
      // Banking (6 fields)
      { id: 'bank', title: 'Bank' },
      { id: 'branch', title: 'Branch' },
      { id: 'branch_code', title: 'Branch code' },
      { id: 'account_number', title: 'Account Number' },
      { id: 'type_of_account', title: 'Type of Account' },
      { id: 'debit_date', title: 'Debit Oder Date' }, // Note: "Oder" typo per spec
      // Consultant (3 fields)
      { id: 'consultant_surname', title: 'Consultant Surname' },
      { id: 'consultant_firstname', title: 'Consultant Firstname' },
      { id: 'staff_number', title: 'Staff Number' },
      // Premium/Payer (4 fields)
      { id: 'premium', title: 'Premium' },
      { id: 'ppayer_surname', title: 'Ppayer Surname' },
      { id: 'ppayer_firstname', title: 'Ppayer Firstname' },
      { id: 'ppayer_id', title: 'Ppayer ID' },
      { id: 'policy_number', title: 'Policy Number' }
    ];
  }
  
  return { rows, headers, planType };
}

/**
 * Transform funeral cover application to CSV
 * 
 * @param appData - Application data with answers and documents
 * @param branchLookup - Optional branch code to name map
 * @param requestedPlanType - 'standard' | 'extended' | undefined (auto-detect)
 * @returns CSV content and suggested filename
 */
export async function transformFuneralCoverToCSV(
  appData: ApplicationData,
  branchLookup?: Map<string, string>,
  requestedPlanType?: 'standard' | 'extended' | string
): Promise<{
  csvContent: string;
  filename: string;
}> {
  logger.info('Transforming funeral cover application to CSV', {
    module: 'EXPORT',
    applicationId: appData.application_id,
    requestedPlanType
  });
  
  // Use the rows function to get transformed data
  const { rows, headers, planType } = await transformFuneralCoverToRows(appData, branchLookup, requestedPlanType);
  
  logger.info(`Detected plan type: ${planType}, policies: ${rows.length}`, {
    module: 'EXPORT'
  });
  
  // Create CSV stringifier
  const csvStringifier = createObjectCsvStringifier({
    header: headers
  });
  
  // Generate CSV content
  const csvContent = '\uFEFF' + // UTF-8 BOM for Excel compatibility
    csvStringifier.getHeaderString() +
    csvStringifier.stringifyRecords(rows);
  
  // Format plan type for filename: "Extended" or "Standard"
  const planTypeSuffix = planType === 'extended' ? 'Extended' : 'Standard';
  const filename = `funeral_cover_${appData.application_id}_${planTypeSuffix}_${new Date().toISOString().split('T')[0]}.csv`;
  
  logger.info('CSV generation complete', {
    module: 'EXPORT',
    applicationId: appData.application_id,
    planType,
    rows: rows.length,
    filename
  });
  
  return { csvContent, filename };
}

