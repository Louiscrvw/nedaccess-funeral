import { createObjectCsvStringifier } from 'csv-writer';
import { logger } from '../utils/logger';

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
  // Applicant KYC data
  applicant_title: string;
  applicant_first_name: string;
  applicant_surname: string;
  applicant_id_number: string;
  applicant_date_of_birth: string;
  applicant_gender: string;
  applicant_cell: string;
  applicant_email: string;
  applicant_postal_address1: string;
  applicant_postal_address2: string;
  applicant_suburb: string;
  applicant_city: string;
  applicant_postal_code: string;
  applicant_employer: string;
  applicant_occupation: string;
  
  // Core fields (Main Insured - if different from applicant)
  language: string;
  surname: string;
  gender: string;
  firstname: string;
  initials: string;
  id_number: string;
  date_of_birth: string;
  tel_w: string;
  cell: string;
  tel_h: string;
  email: string;
  postal_address1: string;
  postal2: string;
  suburb: string;
  town: string;
  code: string;
  employer: string;
  occupation: string;
  cover_amount: number;
  
  // Members 1-4 (from dependants repeater)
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
  
  // Banking
  bank: string;
  branch: string;
  branch_code: string;
  account_number: string;
  type_of_account: string;
  debit_date: string;
  
  // Consultant
  consultant_surname: string;
  consultant_name: string;
  staff_number: string;
  
  // Premium and payer
  premium: number;
  ppayer_surname: string;
  ppayer_name: string;
  ppayer_id: string;
  
  // Meta
  date_captured: string;
  unique_code: string;
}

interface ExtendedFuneralCoverRow {
  // Applicant KYC data
  applicant_title: string;
  applicant_first_name: string;
  applicant_surname: string;
  applicant_id_number: string;
  applicant_date_of_birth: string;
  applicant_gender: string;
  applicant_cell: string;
  applicant_email: string;
  applicant_postal_address1: string;
  applicant_postal_address2: string;
  applicant_suburb: string;
  applicant_city: string;
  applicant_postal_code: string;
  applicant_employer: string;
  applicant_occupation: string;
  
  // Core fields (Main Insured - if different from applicant)
  title: string;
  language: string;
  surname: string;
  gender: string;
  firstname: string;
  initials: string;
  id_number: string;
  date_of_birth: string;
  tel_w: string;
  cell: string;
  tel_h: string;
  email: string;
  postal_address1: string;
  postal2: string;
  suburb: string;
  town: string;
  code: string;
  employer: string;
  occupation: string;
  
  // Plan and cover amounts
  plan: string;
  cover_amount_a: number;
  cover_amount_b: number;
  cover_amount_c: number;
  
  // Spouse (from family_members)
  spouse_surname: string;
  spouse_first_name: string;
  spouse_id: string;
  spouse_dob: string;
  
  // Children 1-9
  child_surname: string;
  child_first_name: string;
  child_id: string;
  child_dob: string;
  child_2_surname: string;
  child_2_first_name: string;
  child_2_id: string;
  child_2_dob: string;
  child_3_surname: string;
  child_3_first_name: string;
  child_3_id: string;
  child_3_dob: string;
  child_4_surname: string;
  child_4_first_name: string;
  child_4_id: string;
  child_4_dob: string;
  child_5_surname: string;
  child_5_first_name: string;
  child_5_id: string;
  child_5_dob: string;
  child_6_surname: string;
  child_6_first_name: string;
  child_6_id: string;
  child_6_dob: string;
  child_7_surname: string;
  child_7_first_name: string;
  child_7_id: string;
  child_7_dob: string;
  child_8_surname: string;
  child_8_first_name: string;
  child_8_id: string;
  child_8_dob: string;
  child_9_surname: string;
  child_9_first_name: string;
  child_9_id: string;
  child_9_dob: string;
  
  // Parents (from parents_details)
  father_surname: string;
  father_first_name: string;
  father_id: string;
  father_dob: string;
  mother_surname: string;
  mother_first_name: string;
  mother_id: string;
  mother_dob: string;
  father_inlaw_surname: string;
  father_inlaw_first_name: string;
  father_inlaw_id: string;
  father_inlaw_dob: string;
  mother_inlaw_surname: string;
  mother_inlaw_first_name: string;
  mother_inlaw_id: string;
  mother_inlaw_dob: string;
  
  // Beneficiary
  beneficiary_relation: string;
  beneficiary_surname: string;
  beneficiary_first_name: string;
  beneficiary_id: string;
  beneficiary_dob: string;
  
  // Banking
  bank: string;
  branch: string;
  branch_code: string;
  account_number: string;
  type_of_account: string;
  debit_date: string;
  
  // Consultant
  consultant_surname: string;
  consultant_name: string;
  staff_number: string;
  
  // Premium and payer
  premium: number;
  ppayer_surname: string;
  ppayer_name: string;
  ppayer_id: string;
  
  // Documents
  bank_confirmation_attachment_url: string;
  passport_id_attachment_url: string;
  
  // Meta
  date_captured: string;
  unique_code: string;
}

// ========================================
// HELPER FUNCTIONS
// ========================================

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
}> {
  const policies = answers.generated_policies || [];
  if (!Array.isArray(policies)) {
    return [];
  }
  return policies;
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
      members[`member_${idx}_relation`] = String(dep.relationship || '');
      members[`member_${idx}_surname`] = String(dep.surname || '');
      members[`member_${idx}_first`] = String(dep.first_name || '');
      members[`member_${idx}_id`] = String(dep.id_number || '');
      members[`member_${idx}_dob`] = String(dep.date_of_birth || '');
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
  child_first_name: string;
  child_id: string;
  child_dob: string;
  child_2_surname: string;
  child_2_first_name: string;
  child_2_id: string;
  child_2_dob: string;
  child_3_surname: string;
  child_3_first_name: string;
  child_3_id: string;
  child_3_dob: string;
  child_4_surname: string;
  child_4_first_name: string;
  child_4_id: string;
  child_4_dob: string;
  child_5_surname: string;
  child_5_first_name: string;
  child_5_id: string;
  child_5_dob: string;
  child_6_surname: string;
  child_6_first_name: string;
  child_6_id: string;
  child_6_dob: string;
  child_7_surname: string;
  child_7_first_name: string;
  child_7_id: string;
  child_7_dob: string;
  child_8_surname: string;
  child_8_first_name: string;
  child_8_id: string;
  child_8_dob: string;
  child_9_surname: string;
  child_9_first_name: string;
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
      cols[`child${idx}_surname`] = child.surname;
      cols[`child${idx}_first_name`] = child.first_name;
      cols[`child${idx}_id`] = child.id;
      cols[`child${idx}_dob`] = child.dob;
    } else {
      cols[`child${idx}_surname`] = '';
      cols[`child${idx}_first_name`] = '';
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

// ========================================
// TRANSFORMER FUNCTIONS
// ========================================

/**
 * Transform for Individual/Family/Parent plans (Standard format)
 */
function transformForIndividualFamilyParent(
  appData: ApplicationData,
  policies: Array<{ policy_number: string; cover_amount: number; plan_type: string; policy_status: string }>
): StandardFuneralCoverRow[] {
  const { answers, documents, created_at } = appData;
  const mainInsured = answers.main_insured || {};
  const payment = answers.payment || {};
  const consultant = answers.consultant || {};
  const dependants = answers.dependants || [];
  
  // Map dependants to members
  const members = mapDependantsToMembers(Array.isArray(dependants) ? dependants : []);
  
  // Determine premium payer
  const payerDifferent = payment.payer_different === 'yes';
  const ppayerSurname = payerDifferent ? String(payment.payer_surname || '') : String(payment.account_holder || '').split(' ').pop() || '';
  const ppayerName = payerDifferent ? String(payment.payer_first_name || '') : String(payment.account_holder || '').split(' ')[0] || '';
  const ppayerId = payerDifferent ? String(payment.payer_id || '') : String(mainInsured.id_passport || '');
  
  // Create one row per policy
  const rows: StandardFuneralCoverRow[] = [];
  
  for (const policy of policies) {
    const row: StandardFuneralCoverRow = {
      // Applicant KYC data (using database column names from getApplicationFullWithIdentity)
      applicant_title: String(appData.applicant?.identity?.title || ''),
      applicant_first_name: String(appData.applicant?.identity?.first_name || ''),
      applicant_surname: String(appData.applicant?.identity?.last_name || ''),
      applicant_id_number: String(appData.applicant?.identity?.id_number || ''),
      applicant_date_of_birth: formatDate(appData.applicant?.identity?.date_of_birth),
      applicant_gender: String(appData.applicant?.identity?.sex || ''),
      applicant_cell: String(appData.applicant?.contact?.mobile_number || appData.applicant?.contact?.user_cell_phone || ''),
      applicant_email: String(appData.applicant?.contact?.email || appData.applicant?.contact?.user_email || ''),
      applicant_postal_address1: String(appData.applicant?.address?.[0]?.address_line_1 || ''),
      applicant_postal_address2: String(appData.applicant?.address?.[0]?.address_line_2 || ''),
      applicant_suburb: String(appData.applicant?.address?.[0]?.suburb || ''),
      applicant_city: String(appData.applicant?.address?.[0]?.city || ''),
      applicant_postal_code: String(appData.applicant?.address?.[0]?.postal_code || ''),
      applicant_employer: String(appData.applicant?.employment?.employer_name || ''),
      applicant_occupation: String(appData.applicant?.employment?.occupation || ''),
      
      // Core fields (Main Insured)
      language: String(mainInsured.language || ''),
      surname: String(mainInsured.surname || ''),
      gender: String(mainInsured.gender || ''),
      firstname: String(mainInsured.first_name || ''),
      initials: String(mainInsured.initials || ''),
      id_number: String(mainInsured.id_passport || ''),
      date_of_birth: formatDate(mainInsured.date_of_birth),
      tel_w: String(mainInsured.tel_work || ''),
      cell: String(mainInsured.cell || ''),
      tel_h: String(mainInsured.tel_home || ''),
      email: String(mainInsured.email || ''),
      postal_address1: String(mainInsured.postal_address_line1 || ''),
      postal2: String(mainInsured.postal_address_line2 || ''),
      suburb: String(mainInsured.suburb || ''),
      town: String(mainInsured.town || ''),
      code: String(mainInsured.postal_code || ''),
      employer: String(mainInsured.employer || ''),
      occupation: String(mainInsured.occupation || ''),
      cover_amount: Number(policy.cover_amount) || 0,
      
      // Members 1-4
      ...members,
      
      // Banking
      bank: String(payment.bank || ''),
      branch: String(payment.branch || ''),
      branch_code: String(payment.branch_code || ''),
      account_number: String(payment.account_number || ''),
      type_of_account: String(payment.account_type || ''),
      debit_date: String(payment.deduction_date || ''),
      
      // Consultant
      consultant_surname: String(consultant.surname || ''),
      consultant_name: String(consultant.first_names || ''),
      staff_number: String(consultant.staff_code || ''),
      
      // Premium and payer
      premium: Number(payment.premium) || 0,
      ppayer_surname: ppayerSurname,
      ppayer_name: ppayerName,
      ppayer_id: ppayerId,
      
      // Meta
      date_captured: formatDate(created_at),
      unique_code: String(policy.policy_number)
    };
    
    rows.push(row);
  }
  
  return rows;
}

/**
 * Transform for Extended plans
 */
function transformForExtended(
  appData: ApplicationData,
  policies: Array<{ policy_number: string; cover_amount: number; plan_type: string; policy_status: string }>
): ExtendedFuneralCoverRow[] {
  const { answers, documents, created_at } = appData;
  const mainInsured = answers.main_insured || {};
  const payment = answers.payment || {};
  const consultant = answers.consultant || {};
  const familyMembers = answers.family_members || {};
  const parentsDetails = answers.parents_details || {};
  const beneficiary = answers.beneficiary || {};
  
  // Parse children
  const children = parseChildrenDetails(familyMembers.children_details);
  const childrenCols = mapChildrenToColumns(children);
  
  // Parse parents
  const father = parseParentDetails(parentsDetails.father_details);
  const mother = parseParentDetails(parentsDetails.mother_details);
  const fatherInLaw = parseParentDetails(parentsDetails.father_in_law_details);
  const motherInLaw = parseParentDetails(parentsDetails.mother_in_law_details);
  
  // Get document URLs
  const docUrls = getDocumentUrls(documents);
  
  // Determine premium payer
  const payerDifferent = payment.payer_different === 'yes';
  const ppayerSurname = payerDifferent ? String(payment.payer_surname || '') : String(payment.account_holder || '').split(' ').pop() || '';
  const ppayerName = payerDifferent ? String(payment.payer_first_name || '') : String(payment.account_holder || '').split(' ')[0] || '';
  const ppayerId = payerDifferent ? String(payment.payer_id || '') : String(mainInsured.id_passport || '');
  
  // Determine plan type for extended
  const planSelection = answers.plan_selection || {};
  const extendedPlanType = String(planSelection.extended_cover || 'Extended');
  
  // Create one row per policy
  const rows: ExtendedFuneralCoverRow[] = [];
  
  for (const policy of policies) {
    const row: ExtendedFuneralCoverRow = {
      // Applicant KYC data (using database column names from getApplicationFullWithIdentity)
      applicant_title: String(appData.applicant?.identity?.title || ''),
      applicant_first_name: String(appData.applicant?.identity?.first_name || ''),
      applicant_surname: String(appData.applicant?.identity?.last_name || ''),
      applicant_id_number: String(appData.applicant?.identity?.id_number || ''),
      applicant_date_of_birth: formatDate(appData.applicant?.identity?.date_of_birth),
      applicant_gender: String(appData.applicant?.identity?.sex || ''),
      applicant_cell: String(appData.applicant?.contact?.mobile_number || appData.applicant?.contact?.user_cell_phone || ''),
      applicant_email: String(appData.applicant?.contact?.email || appData.applicant?.contact?.user_email || ''),
      applicant_postal_address1: String(appData.applicant?.address?.[0]?.address_line_1 || ''),
      applicant_postal_address2: String(appData.applicant?.address?.[0]?.address_line_2 || ''),
      applicant_suburb: String(appData.applicant?.address?.[0]?.suburb || ''),
      applicant_city: String(appData.applicant?.address?.[0]?.city || ''),
      applicant_postal_code: String(appData.applicant?.address?.[0]?.postal_code || ''),
      applicant_employer: String(appData.applicant?.employment?.employer_name || ''),
      applicant_occupation: String(appData.applicant?.employment?.occupation || ''),
      
      // Core fields (Main Insured)
      title: String(mainInsured.title || ''),
      language: String(mainInsured.language || ''),
      surname: String(mainInsured.surname || ''),
      gender: String(mainInsured.gender || ''),
      firstname: String(mainInsured.first_name || ''),
      initials: String(mainInsured.initials || ''),
      id_number: String(mainInsured.id_passport || ''),
      date_of_birth: formatDate(mainInsured.date_of_birth),
      tel_w: String(mainInsured.tel_work || ''),
      cell: String(mainInsured.cell || ''),
      tel_h: String(mainInsured.tel_home || ''),
      email: String(mainInsured.email || ''),
      postal_address1: String(mainInsured.postal_address_line1 || ''),
      postal2: String(mainInsured.postal_address_line2 || ''),
      suburb: String(mainInsured.suburb || ''),
      town: String(mainInsured.town || ''),
      code: String(mainInsured.postal_code || ''),
      employer: String(mainInsured.employer || ''),
      occupation: String(mainInsured.occupation || ''),
      
      // Plan and cover amounts
      plan: extendedPlanType,
      cover_amount_a: Number(policy.cover_amount) || 0,
      cover_amount_b: 0, // TODO: Determine logic for split cover amounts
      cover_amount_c: 0,
      
      // Spouse
      spouse_surname: String(familyMembers.spouse_surname || ''),
      spouse_first_name: String(familyMembers.spouse_first_name || ''),
      spouse_id: String(familyMembers.spouse_id_passport || ''),
      spouse_dob: formatDate(familyMembers.spouse_date_of_birth),
      
      // Children 1-9
      ...childrenCols,
      
      // Parents
      father_surname: father.surname,
      father_first_name: father.first_name,
      father_id: father.id,
      father_dob: father.dob,
      mother_surname: mother.surname,
      mother_first_name: mother.first_name,
      mother_id: mother.id,
      mother_dob: mother.dob,
      father_inlaw_surname: fatherInLaw.surname,
      father_inlaw_first_name: fatherInLaw.first_name,
      father_inlaw_id: fatherInLaw.id,
      father_inlaw_dob: fatherInLaw.dob,
      mother_inlaw_surname: motherInLaw.surname,
      mother_inlaw_first_name: motherInLaw.first_name,
      mother_inlaw_id: motherInLaw.id,
      mother_inlaw_dob: motherInLaw.dob,
      
      // Beneficiary
      beneficiary_relation: String(beneficiary.relationship || ''),
      beneficiary_surname: String(beneficiary.surname || ''),
      beneficiary_first_name: String(beneficiary.first_name || ''),
      beneficiary_id: String(beneficiary.id_number || ''),
      beneficiary_dob: '', // Not collected in form
      
      // Banking
      bank: String(payment.bank || ''),
      branch: String(payment.branch || ''),
      branch_code: String(payment.branch_code || ''),
      account_number: String(payment.account_number || ''),
      type_of_account: String(payment.account_type || ''),
      debit_date: String(payment.deduction_date || ''),
      
      // Consultant
      consultant_surname: String(consultant.surname || ''),
      consultant_name: String(consultant.first_names || ''),
      staff_number: String(consultant.staff_code || ''),
      
      // Premium and payer
      premium: Number(payment.premium) || 0,
      ppayer_surname: ppayerSurname,
      ppayer_name: ppayerName,
      ppayer_id: ppayerId,
      
      // Documents
      bank_confirmation_attachment_url: docUrls.bank_confirmation,
      passport_id_attachment_url: docUrls.id_document,
      
      // Meta
      date_captured: formatDate(created_at),
      unique_code: String(policy.policy_number)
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
 * @returns Object containing rows array and headers array
 */
export async function transformFuneralCoverToRows(appData: ApplicationData): Promise<{
  rows: any[];
  headers: any[];
  planType: string;
}> {
  const planType = determinePlanType(appData.answers);
  const policies = extractPolicies(appData.answers);
  
  if (policies.length === 0) {
    throw new Error('No generated policies found in application');
  }
  
  let rows: any[];
  let headers: any[];
  
  if (planType === 'extended') {
    rows = transformForExtended(appData, policies);
    headers = [
      // Applicant KYC columns
      { id: 'applicant_title', title: 'Applicant Title' },
      { id: 'applicant_first_name', title: 'Applicant First Name' },
      { id: 'applicant_surname', title: 'Applicant Surname' },
      { id: 'applicant_id_number', title: 'Applicant ID Number' },
      { id: 'applicant_date_of_birth', title: 'Applicant Date of Birth' },
      { id: 'applicant_gender', title: 'Applicant Gender' },
      { id: 'applicant_cell', title: 'Applicant Cell' },
      { id: 'applicant_email', title: 'Applicant Email' },
      { id: 'applicant_postal_address1', title: 'Applicant Address Line 1' },
      { id: 'applicant_postal_address2', title: 'Applicant Address Line 2' },
      { id: 'applicant_suburb', title: 'Applicant Suburb' },
      { id: 'applicant_city', title: 'Applicant City' },
      { id: 'applicant_postal_code', title: 'Applicant Postal Code' },
      { id: 'applicant_employer', title: 'Applicant Employer' },
      { id: 'applicant_occupation', title: 'Applicant Occupation' },
      // Main Insured columns (if different from applicant)
      { id: 'title', title: 'Main Insured Title' },
      { id: 'language', title: 'Main Insured Language' },
      { id: 'surname', title: 'Main Insured Surname' },
      { id: 'gender', title: 'Main Insured Gender' },
      { id: 'firstname', title: 'Main Insured First Name' },
      { id: 'initials', title: 'Main Insured Initials' },
      { id: 'id_number', title: 'Main Insured ID Number' },
      { id: 'date_of_birth', title: 'Main Insured Date of Birth' },
      { id: 'tel_w', title: 'Main Insured Tel W' },
      { id: 'cell', title: 'Main Insured Cell' },
      { id: 'tel_h', title: 'Main Insured Tel H' },
      { id: 'email', title: 'Main Insured Email' },
      { id: 'postal_address1', title: 'Main Insured Postal Address1' },
      { id: 'postal2', title: 'Main Insured Postal Address2' },
      { id: 'suburb', title: 'Main Insured Suburb' },
      { id: 'town', title: 'Main Insured Town' },
      { id: 'code', title: 'Main Insured Code' },
      { id: 'employer', title: 'Main Insured Employer' },
      { id: 'occupation', title: 'Main Insured Occupation' },
      { id: 'plan', title: 'Plan' },
      { id: 'cover_amount_a', title: 'Cover Amount A' },
      { id: 'cover_amount_b', title: 'Cover Amount B' },
      { id: 'cover_amount_c', title: 'Cover Amount C' },
      { id: 'spouse_surname', title: 'Spouse Surname' },
      { id: 'spouse_first_name', title: 'Spouse first name' },
      { id: 'spouse_id', title: 'Spouse ID' },
      { id: 'spouse_dob', title: 'Spouse DOB' },
      ...Array.from({ length: 9 }, (_, i) => {
        // First child has no number, rest have "2", "3", etc.
        const prefix = i === 0 ? 'Child' : `Child ${i + 1}`;
        const idx = i === 0 ? '' : `_${i + 1}`;
        return [
          { id: `child${idx}_surname`, title: `${prefix} Surname` },
          { id: `child${idx}_first_name`, title: `${prefix} first name` },
          { id: `child${idx}_id`, title: `${prefix} ID` },
          { id: `child${idx}_dob`, title: i === 4 ? 'Child 5DOB' : `${prefix} DOB` } // Special case for Child 5DOB (no space)
        ];
      }).flat(),
      { id: 'father_surname', title: 'Father Surname' },
      { id: 'father_first_name', title: 'Father first name' },
      { id: 'father_id', title: 'Father ID' },
      { id: 'father_dob', title: 'Father DOB' },
      { id: 'mother_surname', title: 'Mother Surname' },
      { id: 'mother_first_name', title: 'Mother first name' },
      { id: 'mother_id', title: 'Mother ID' },
      { id: 'mother_dob', title: 'Mother DOB' },
      { id: 'father_inlaw_surname', title: 'Father-inlaw Surname' },
      { id: 'father_inlaw_first_name', title: 'Father-Inlaw first name' },
      { id: 'father_inlaw_id', title: 'Father-Inlaw ID' },
      { id: 'father_inlaw_dob', title: 'Father-Inlaw DOB' },
      { id: 'mother_inlaw_surname', title: 'Mother-Inlaw Surname' },
      { id: 'mother_inlaw_first_name', title: 'Mother-Inlaw first name' },
      { id: 'mother_inlaw_id', title: 'Mother-Inlaw ID' },
      { id: 'mother_inlaw_dob', title: 'Mother-Inlaw DOB' },
      { id: 'beneficiary_relation', title: 'Beneficiary Relation' },
      { id: 'beneficiary_surname', title: 'Beneficiary Surname' },
      { id: 'beneficiary_first_name', title: 'Beneficiary First name' },
      { id: 'beneficiary_id', title: 'Beneficiary ID' },
      { id: 'beneficiary_dob', title: 'Beneficiary DOB' },
      { id: 'bank', title: 'Bank' },
      { id: 'branch', title: 'Branch' },
      { id: 'branch_code', title: 'Branch Code' },
      { id: 'account_number', title: 'Account Number' },
      { id: 'type_of_account', title: 'Type of Account' },
      { id: 'debit_date', title: 'Debit Order Date' },
      { id: 'consultant_surname', title: 'Consultant Surname' },
      { id: 'consultant_name', title: 'Consultant First name' },
      { id: 'staff_number', title: 'Staff Number' },
      { id: 'premium', title: 'Premium' },
      { id: 'ppayer_surname', title: 'Ppayer Surname' },
      { id: 'ppayer_name', title: 'Ppayer First name' },
      { id: 'ppayer_id', title: 'Ppayer ID' },
      { id: 'date_captured', title: 'Date Captured' },
      { id: 'unique_code', title: 'Unique code' },
      { id: 'bank_confirmation_attachment_url', title: 'Bank confirmation attachment URL' },
      { id: 'passport_id_attachment_url', title: 'Passport/ID attatchment URL' }
    ];
  } else {
    rows = transformForIndividualFamilyParent(appData, policies);
    headers = [
      // Applicant KYC columns
      { id: 'applicant_title', title: 'Applicant Title' },
      { id: 'applicant_first_name', title: 'Applicant First Name' },
      { id: 'applicant_surname', title: 'Applicant Surname' },
      { id: 'applicant_id_number', title: 'Applicant ID Number' },
      { id: 'applicant_date_of_birth', title: 'Applicant Date of Birth' },
      { id: 'applicant_gender', title: 'Applicant Gender' },
      { id: 'applicant_cell', title: 'Applicant Cell' },
      { id: 'applicant_email', title: 'Applicant Email' },
      { id: 'applicant_postal_address1', title: 'Applicant Address Line 1' },
      { id: 'applicant_postal_address2', title: 'Applicant Address Line 2' },
      { id: 'applicant_suburb', title: 'Applicant Suburb' },
      { id: 'applicant_city', title: 'Applicant City' },
      { id: 'applicant_postal_code', title: 'Applicant Postal Code' },
      { id: 'applicant_employer', title: 'Applicant Employer' },
      { id: 'applicant_occupation', title: 'Applicant Occupation' },
      // Main Insured columns (if different from applicant)
      { id: 'language', title: 'Main Insured Language' },
      { id: 'surname', title: 'Main Insured Surname' },
      { id: 'gender', title: 'Main Insured Gender' },
      { id: 'firstname', title: 'Main Insured First Name' },
      { id: 'initials', title: 'Main Insured Initials' },
      { id: 'id_number', title: 'Main Insured ID Number' },
      { id: 'date_of_birth', title: 'Main Insured Date of Birth' },
      { id: 'tel_w', title: 'Main Insured Tel W' },
      { id: 'cell', title: 'Main Insured Cell' },
      { id: 'tel_h', title: 'Main Insured Tel H' },
      { id: 'email', title: 'Main Insured Email' },
      { id: 'postal_address1', title: 'Main Insured Postal Address1' },
      { id: 'postal2', title: 'Main Insured Postal Address2' },
      { id: 'suburb', title: 'Main Insured Suburb' },
      { id: 'town', title: 'Main Insured Town' },
      { id: 'code', title: 'Main Insured Code' },
      { id: 'employer', title: 'Main Insured Employer' },
      { id: 'occupation', title: 'Main Insured Occupation' },
      { id: 'cover_amount', title: 'Cover Amount' },
      ...Array.from({ length: 4 }, (_, i) => {
        const idx = i + 1;
        return [
          { id: `member_${idx}_relation`, title: `Member ${idx} Relation` },
          { id: `member_${idx}_surname`, title: `Member ${idx} Surname` },
          { id: `member_${idx}_first`, title: `Member ${idx} First` },
          { id: `member_${idx}_id`, title: `Member ${idx} Id` },
          { id: `member_${idx}_dob`, title: `Member ${idx} DoB` }
        ];
      }).flat(),
      { id: 'bank', title: 'Bank' },
      { id: 'branch', title: 'Branch' },
      { id: 'branch_code', title: 'Branch Code' },
      { id: 'account_number', title: 'Account Number' },
      { id: 'type_of_account', title: 'Type of Account' },
      { id: 'debit_date', title: 'Debit Date' },
      { id: 'consultant_surname', title: 'Consultant Surname' },
      { id: 'consultant_name', title: 'Consultant Name' },
      { id: 'staff_number', title: 'Staff Number' },
      { id: 'premium', title: 'Premium' },
      { id: 'ppayer_surname', title: 'Ppayer Surname' },
      { id: 'ppayer_name', title: 'Ppayer Name' },
      { id: 'ppayer_id', title: 'Ppayer Id' },
      { id: 'date_captured', title: 'Date captured' },
      { id: 'unique_code', title: 'Unique code' }
    ];
  }
  
  return { rows, headers, planType };
}

/**
 * Transform funeral cover application to CSV
 * 
 * @param appData - Application data with answers and documents
 * @returns CSV content and suggested filename
 */
export async function transformFuneralCoverToCSV(appData: ApplicationData): Promise<{
  csvContent: string;
  filename: string;
}> {
  logger.info('Transforming funeral cover application to CSV', {
    module: 'EXPORT',
    applicationId: appData.application_id
  });
  
  // Use the rows function to get transformed data
  const { rows, headers, planType } = await transformFuneralCoverToRows(appData);
  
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
  
  const filename = `funeral_cover_${appData.application_id}_${planType}_${new Date().toISOString().split('T')[0]}.csv`;
  
  logger.info('CSV generation complete', {
    module: 'EXPORT',
    applicationId: appData.application_id,
    planType,
    rows: rows.length,
    filename
  });
  
  return { csvContent, filename };
}

