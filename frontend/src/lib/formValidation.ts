/**
 * Form Validation Utilities
 * Validates form submissions with conditional required field logic
 * 
 * Phase 3.1: Unified FormValidationEngine using agent logic as source of truth
 */

import { isFieldVisible, isFieldRequired, isSectionVisible, getFieldValue, evaluateVisibilityCondition } from './formConditions';
import type { FieldBase, BaseSection, FormJson } from '../types/form';

/** Whitelist of system fields that bypass answer-key validation */
const SYSTEM_ANSWER_KEYS = new Set([
  'app.status',
  'verification.status',
  'verification.flags',
  'verification.notes',
  'verification.reviewed_by',
  'verification.reviewed_at',
  'invoice_verification.status',
  'invoice_verification.flags',
  'offer_details.approved_amount',
  'offer_details.interest_rate',
  'offer_details.loan_term_months',
  'offer_details.monthly_payment',
  'offer_details.expires_at',
]);

/** Section keys declared by a schema, including multi_group group keys */
function collectSectionKeys(schema: any): Set<string> {
  const sectionKeys = new Set<string>();
  if (schema?.sections) {
    schema.sections.forEach((section: any) => {
      sectionKeys.add(section.key);
      if (section.type === 'multi_group' && Array.isArray(section.groups)) {
        section.groups.forEach((g: any) => sectionKeys.add(g.key));
      }
    });
  }
  return sectionKeys;
}

/**
 * Validate that answer keys follow the correct format (section.field)
 * Used by agent application wizard to ensure keys are correctly formatted
 *
 * Keys are sorted into three buckets:
 *  - valid:     the key's section exists in the current schema
 *  - stale:     well-formed "section.field", but the section was retired by a
 *               schema change (a draft started on an older form version). These
 *               do not fail validation — an agent has no way to act on them, so
 *               blocking would leave the application permanently unsubmittable.
 *               Prune them with `pruneStaleAnswerKeys` instead.
 *  - malformed: not a usable key at all (no section part), which indicates a
 *               real bug in the calling code and does fail validation.
 */
export function validateAnswerKeys(
  formData: Record<string, any>,
  schema: any
): { valid: boolean; invalidKeys: string[]; staleKeys: string[]; validKeys: string[] } {
  const invalidKeys: string[] = [];
  const staleKeys: string[] = [];
  const validKeys: string[] = [];

  const validSectionKeys = collectSectionKeys(schema);

  Object.keys(formData).forEach(key => {
    // System fields are always valid
    if (SYSTEM_ANSWER_KEYS.has(key)) {
      validKeys.push(key);
      return;
    }

    // Valid formats:
    // 1. section.field (e.g., "employment.employer_name")
    // 2. section (for repeater sections, e.g., "assets", "liabilities")

    const sectionKey = key.includes('.') ? key.split('.')[0] : key;
    if (validSectionKeys.has(sectionKey)) {
      validKeys.push(key);
    } else if (key.includes('.') && sectionKey) {
      staleKeys.push(key);
    } else {
      invalidKeys.push(key);
    }
  });

  return {
    valid: invalidKeys.length === 0,
    invalidKeys,
    staleKeys,
    validKeys: validKeys.slice(0, 5), // Return sample of valid keys
  };
}

/**
 * Strip answers whose section no longer exists in the schema, so a draft started
 * on an older form version can still be saved and submitted.
 *
 * @returns the pruned answers plus the keys that were removed. Removed keys are
 * mapped to null so callers can persist the deletion through PATCH /answers.
 */
export function pruneStaleAnswerKeys(
  formData: Record<string, any>,
  schema: any
): { answers: Record<string, any>; removedKeys: string[] } {
  const { staleKeys } = validateAnswerKeys(formData, schema);
  if (staleKeys.length === 0) return { answers: formData, removedKeys: [] };

  const answers = { ...formData };
  for (const key of staleKeys) {
    delete answers[key];
  }

  return { answers, removedKeys: staleKeys };
}

export interface ValidationError {
  path: string;          // Field path (e.g., "employment.employment_type")
  label: string;         // Human-readable label
  message: string;       // Error message
  sectionTitle: string;  // Section name for grouping
  sectionKey: string;    // Section key for navigation
}

const CREDIT_INCOME_PRODUCTS = new Set(['personal_loan', 'overdraft']);
const CREDIT_NET_INCOME_KEYS = [
  'income.gross_monthly_salary',
  'income.permanent_allowances',
  'income.pension_or_retirement_annuities',
  'income.disability_grant',
  'income.overtime_and_non_recurring_income',
  'income.commission_six_months_average',
  'income.maintenance',
];
/** All user-entered income amounts (defaults to 0; at least one must be > 0). */
const CREDIT_INCOME_AMOUNT_KEYS = [
  ...CREDIT_NET_INCOME_KEYS,
  'income.thirteenth_cheque_bonus',
  'income.rental_income',
  'income.other_income',
];
const CREDIT_PAYSLIP_DEDUCTION_KEYS = [
  'payslip.taxation',
  'payslip.union_fees',
  'payslip.pension_provident',
  'payslip.medical_aid',
  'payslip.assurance',
  'payslip.payslip_admin_orders',
  'payslip.garnishee_orders',
  'payslip.other_deductions',
  'payslip.housing_deductions',
  'payslip.vehicle_deductions',
  'payslip.non_current_month_deductions',
];
const CREDIT_PAYSLIP_COVERED_EMPLOYMENT = new Set([
  'Permanent Employee',
  'Fixed Term',
  'Contractor',
]);

function numericFormValue(formData: Record<string, any>, key: string): number {
  const value = Number(formData[key] ?? 0);
  return Number.isFinite(value) ? value : 0;
}

/**
 * Personal Loan and Overdraft submit/step validation. The calculated amount
 * mirrors useNetSalaryCalculation and deliberately excludes rental income,
 * other income and the 13th cheque from payslip net salary.
 */
export function validateCreditIncomeRules(
  productKey: string | undefined,
  formData: Record<string, any>,
  sectionKey?: string
): ValidationError[] {
  if (!productKey || !CREDIT_INCOME_PRODUCTS.has(productKey)) return [];
  if (sectionKey && sectionKey !== 'income' && sectionKey !== 'payslip') return [];

  const errors: ValidationError[] = [];
  const incomeType = String(formData['income.income_type'] ?? '').toLowerCase();
  const employmentType = String(formData['employment.employment_type'] ?? '');
  const grossIncome = numericFormValue(formData, 'income.gross_monthly_salary');
  const commissionAverage = numericFormValue(formData, 'income.commission_six_months_average');
  const storedNetSalary = numericFormValue(formData, 'income.net_salary');
  const totalPayslipDeductions = CREDIT_PAYSLIP_DEDUCTION_KEYS.reduce(
    (sum, key) => sum + numericFormValue(formData, key),
    0
  );
  const calculatedNetSalary =
    CREDIT_NET_INCOME_KEYS.reduce((sum, key) => sum + numericFormValue(formData, key), 0) -
    totalPayslipDeductions;
  const payslipVisible =
    incomeType === 'salary' || CREDIT_PAYSLIP_COVERED_EMPLOYMENT.has(employmentType);
  const monthlyDriver =
    incomeType === 'commission' ? commissionAverage : grossIncome;
  const sectionTitle = sectionKey === 'payslip' ? 'Payslip Details' : 'Income';
  const add = (path: string, label: string, message: string, errorSectionKey?: string) => {
    errors.push({
      path,
      label,
      message,
      sectionTitle: errorSectionKey === 'payslip' ? 'Payslip Details' : sectionTitle,
      sectionKey: errorSectionKey || sectionKey || 'income',
    });
  };

  if (sectionKey !== 'payslip') {
    const hasPositiveIncomeAmount = CREDIT_INCOME_AMOUNT_KEYS.some(
      (key) => numericFormValue(formData, key) > 0
    );
    if (!hasPositiveIncomeAmount) {
      add(
        'income.gross_monthly_salary',
        'Income amounts',
        'At least one income amount must be greater than 0'
      );
    }
    if (incomeType === 'salary' && grossIncome <= 0) {
      add(
        'income.gross_monthly_salary',
        'Gross Monthly Salary',
        'Gross monthly salary must be greater than 0'
      );
    }
    if (incomeType === 'commission' && commissionAverage <= 0) {
      add(
        'income.commission_six_months_average',
        'Commission (6-month average)',
        'Commission 6-month average must be greater than 0'
      );
    }
    if (monthlyDriver > 0 && monthlyDriver < 5000) {
      if (incomeType === 'commission') {
        add(
          'income.commission_six_months_average',
          'Commission (6-month average)',
          'Minimum monthly income of N$5,000 is required'
        );
      } else if (incomeType === 'salary' || grossIncome > 0) {
        add(
          'income.gross_monthly_salary',
          'Gross Monthly Salary',
          'Minimum monthly income of N$5,000 is required'
        );
      }
    }
  }

  // Payslip deductions are entered on Payslip Details — do not block Income Next.
  if (sectionKey !== 'income' && payslipVisible && totalPayslipDeductions <= 0) {
    add(
      'payslip.taxation',
      'Payslip Details',
      'At least one payslip deduction must be greater than 0'
    );
  }

  // Net depends on payslip deductions — do not block Income Next before Payslip.
  if (sectionKey !== 'income') {
    if (storedNetSalary <= 0 || calculatedNetSalary <= 0) {
      add(
        'income.net_salary',
        'Net Salary',
        'Net salary must be greater than 0 after deductions'
      );
    }
  }

  return errors;
}

/**
 * Nedbank Namibia Personal Loan product limits for Loan Details.
 * Amount N$5,000–N$250,000, term 12–60 months.
 * Min income is enforced in validateCreditIncomeRules for PL and Overdraft.
 */
export function validatePersonalLoanProductRules(
  productKey: string | undefined,
  formData: Record<string, any>,
  sectionKey?: string
): ValidationError[] {
  if (productKey !== 'personal_loan') return [];
  if (sectionKey && sectionKey !== 'loan_details') {
    return [];
  }

  const errors: ValidationError[] = [];
  const loanAmount = numericFormValue(formData, 'loan_details.loan_amount');
  const loanTerm = numericFormValue(formData, 'loan_details.loan_term_in_months');

  const add = (
    path: string,
    label: string,
    message: string,
    errorSectionKey: string,
    sectionTitle: string
  ) => {
    errors.push({ path, label, message, sectionTitle, sectionKey: errorSectionKey });
  };

  if (!sectionKey || sectionKey === 'loan_details') {
    if (loanAmount > 0 && (loanAmount < 5000 || loanAmount > 250000)) {
      add(
        'loan_details.loan_amount',
        'Loan Amount',
        'Loan amount must be between N$5,000 and N$250,000',
        'loan_details',
        'Loan Details'
      );
    }
    if (loanTerm > 0 && (loanTerm < 12 || loanTerm > 60)) {
      add(
        'loan_details.loan_term_in_months',
        'Term',
        'Loan term must be between 12 and 60 months',
        'loan_details',
        'Loan Details'
      );
    }
  }

  return errors;
}

/**
 * Check if a field value is empty
 */
function isFieldEmpty(value: any): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string' && value.trim() === '') return true;
  if (Array.isArray(value) && value.length === 0) return true;
  return false;
}

/**
 * Validate a single field
 */
function validateField(
  field: FieldBase,
  formData: Record<string, any>,
  sectionKey: string,
  sectionTitle: string,
  userRoles?: string[]
): ValidationError | null {
  // Check if field is visible
  if (!isFieldVisible(field, formData, userRoles)) {
    return null; // Not visible = not validated
  }

  const required = isFieldRequired(field, formData);
  const fieldPath = `${sectionKey}.${field.key}`;
  const value = getFieldValue(formData, fieldPath) ?? getFieldValue(formData, field.key);
  const label = field.label || field.key;

  // Required booleans (consent toggles with *) must be explicitly switched on
  if (field.type === 'boolean') {
    if (required && value !== true) {
      return {
        path: fieldPath,
        label,
        message: `${label} is required`,
        sectionTitle,
        sectionKey,
      };
    }
    return null;
  }

  // Optional empty fields are valid, but populated optional fields must still
  // satisfy their configured constraints.
  if (isFieldEmpty(value)) {
    return required
      ? {
          path: fieldPath,
          label,
          message: `${label} is required`,
          sectionTitle,
          sectionKey,
        }
      : null;
  }

  const constrainedField = field as FieldBase & {
    min?: number;
    max?: number;
    minLength?: number;
    maxLength?: number;
    pattern?: string;
  };

  let message: string | null = null;
  if (field.type === 'numeric') {
    const numericValue = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(numericValue)) {
      message = `${label} must be a valid number`;
    } else if (constrainedField.min !== undefined && numericValue < constrainedField.min) {
      message = `${label} must be at least ${constrainedField.min.toLocaleString()}`;
    } else if (constrainedField.max !== undefined && numericValue > constrainedField.max) {
      message = `${label} must not exceed ${constrainedField.max.toLocaleString()}`;
    }
  } else if (typeof value === 'string') {
    const trimmed = value.trim();
    if (constrainedField.minLength !== undefined && trimmed.length < constrainedField.minLength) {
      message = `${label} must be at least ${constrainedField.minLength} characters`;
    } else if (constrainedField.maxLength !== undefined && trimmed.length > constrainedField.maxLength) {
      message = `${label} must not exceed ${constrainedField.maxLength} characters`;
    } else if (constrainedField.pattern) {
      try {
        if (!new RegExp(constrainedField.pattern).test(trimmed)) {
          message = formatPatternError(field, label);
        }
      } catch {
        // Invalid schema regexes are a configuration issue, not a user error.
      }
    }

    // Hard rules even if schema pattern is missing/stale in the client cache
    if (!message && isWorkContactNumberField(field) && !/^[0-9]{10}$/.test(trimmed)) {
      message = `${label} must be exactly 10 digits`;
    } else if (!message && isEmailField(field) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      message = `${label} must be a valid email address that includes @`;
    }
  }

  if (message) {
    return {
      path: fieldPath,
      label,
      message,
      sectionTitle,
      sectionKey,
    };
  }

  return null;
}

function isEmailField(field: FieldBase): boolean {
  const key = (field.key || '').toLowerCase();
  const label = (field.label || '').toLowerCase();
  return key.includes('email') || label.includes('email');
}

function isWorkContactNumberField(field: FieldBase): boolean {
  const key = (field.key || '').toLowerCase();
  return key === 'work_contact_number' || key.endsWith('.work_contact_number');
}

function formatPatternError(field: FieldBase, label: string): string {
  if (isEmailField(field)) {
    return `${label} must be a valid email address that includes @`;
  }
  if (isWorkContactNumberField(field)) {
    return `${label} must be exactly 10 digits`;
  }
  const pattern = (field as FieldBase & { pattern?: string }).pattern || '';
  if (pattern.includes('{10}') || pattern.includes('[0-9]{10}')) {
    return `${label} must be exactly 10 digits`;
  }
  return `${label} has an invalid format`;
}

/**
 * Validate a repeater section
 */
function validateRepeaterSection(
  section: BaseSection & { repeater?: boolean; itemLabel?: string },
  formData: Record<string, any>,
  userRoles?: string[]
): ValidationError[] {
  const errors: ValidationError[] = [];
  const sectionData = formData[section.key];

  // If repeater is empty or doesn't exist, it's OPTIONAL - don't require any items
  if (!Array.isArray(sectionData) || sectionData.length === 0) {
    return errors; // No validation errors for empty repeater sections
  }

  // Validate each item in the repeater
  sectionData.forEach((item: any, index: number) => {
    // Check if the item is completely empty (user clicked "Add" but didn't fill anything)
    // If ALL form fields are empty, skip validation for this item
    // Only check fields defined in the schema, ignore metadata like id, _tempId, etc.
    const formFieldKeys = (section.fields || []).map(f => f.key);
    const itemHasAnyData = formFieldKeys.some(key => {
      const value = item[key];
      return !isFieldEmpty(value);
    });

    // Skip validation for completely empty items
    if (!itemHasAnyData) {
      return;
    }

    // Item has some data, so validate required fields
    (section.fields || []).forEach(field => {
      // Check if field is visible for this item
      if (!isFieldVisible(field, item, userRoles)) {
        return;
      }

      const required = isFieldRequired(field, item);
      const value = item[field.key];
      const label = field.label || field.key;

      if (field.type === 'boolean') {
        if (required && value !== true) {
          errors.push({
            path: `${section.key}.${field.key}`,
            label,
            message: `${label} is required in ${section.itemLabel || 'item'} #${index + 1}`,
            sectionTitle: section.title,
            sectionKey: section.key,
          });
        }
        return;
      }

      if (isFieldEmpty(value)) {
        if (required) {
          errors.push({
            path: `${section.key}.${field.key}`, // Don't include index in user-facing path
            label,
            message: `${label} is required in ${section.itemLabel || 'item'} #${index + 1}`,
            sectionTitle: section.title,
            sectionKey: section.key,
          });
        }
        return;
      }

      const constrainedField = field as FieldBase & {
        min?: number;
        max?: number;
        minLength?: number;
        maxLength?: number;
        pattern?: string;
      };
      let constraintMessage: string | null = null;
      if (field.type === 'numeric') {
        const numericValue = Number(value);
        if (!Number.isFinite(numericValue)) {
          constraintMessage = `${label} must be a valid number`;
        } else if (constrainedField.min !== undefined && numericValue < constrainedField.min) {
          constraintMessage = `${label} must be at least ${constrainedField.min.toLocaleString()}`;
        } else if (constrainedField.max !== undefined && numericValue > constrainedField.max) {
          constraintMessage = `${label} must not exceed ${constrainedField.max.toLocaleString()}`;
        }
      } else if (typeof value === 'string') {
        const trimmed = value.trim();
        if (constrainedField.minLength !== undefined && trimmed.length < constrainedField.minLength) {
          constraintMessage = `${label} must be at least ${constrainedField.minLength} characters`;
        } else if (constrainedField.maxLength !== undefined && trimmed.length > constrainedField.maxLength) {
          constraintMessage = `${label} must not exceed ${constrainedField.maxLength} characters`;
        } else if (constrainedField.pattern) {
          try {
            if (!new RegExp(constrainedField.pattern).test(trimmed)) {
              constraintMessage = formatPatternError(field, label);
            }
          } catch {
            // Invalid schema regexes are a configuration issue, not a user error.
          }
        } else if (isEmailField(field) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
          constraintMessage = `${label} must be a valid email address that includes @`;
        } else if (isWorkContactNumberField(field) && !/^[0-9]{10}$/.test(trimmed)) {
          constraintMessage = `${label} must be exactly 10 digits`;
        }
      }

      if (constraintMessage) {
        errors.push({
          path: `${section.key}.${field.key}`,
          label,
          message: `${constraintMessage} in ${section.itemLabel || 'item'} #${index + 1}`,
          sectionTitle: section.title,
          sectionKey: section.key,
        });
      }
    });
  });

  return errors;
}

function ageLastBirthday(value: unknown): number | null {
  if (!value) return null;
  const dob = new Date(String(value));
  if (Number.isNaN(dob.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const month = today.getMonth() - dob.getMonth();
  if (month < 0 || (month === 0 && today.getDate() < dob.getDate())) age--;
  return age;
}

function validateLifeCoverSectionRules(
  sectionKey: string,
  formData: Record<string, any>,
  sectionTitle: string
): ValidationError[] {
  const errors: ValidationError[] = [];
  const add = (path: string, label: string, message: string) => {
    errors.push({ path, label, message, sectionTitle, sectionKey });
  };
  const number = (key: string) => {
    const parsed = Number(formData[key]);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const enabled = (key: string) => formData[key] === true || formData[key] === 'true' || formData[key] === 1;

  if (sectionKey === 'life_assured') {
    const age = ageLastBirthday(formData['life_assured.date_of_birth']);
    if (age !== null && (age < 18 || age > 64)) {
      add('life_assured.date_of_birth', 'Date of birth', 'Life assured must be between 18 and 64 years old');
    }
    if (!String(formData['life_assured.occupation'] ?? '').trim()) {
      add('life_assured.occupation', 'Occupation', 'Occupation is required');
    }
  }

  if (sectionKey === 'rating_inputs') {
    if (!String(formData['rating_inputs.smoker_status'] ?? '').trim()) {
      add('rating_inputs.smoker_status', 'Smoker status', 'Smoker status is required');
    }
    if (!String(formData['rating_inputs.education'] ?? '').trim()) {
      add('rating_inputs.education', 'Highest education level', 'Education is required');
    }
    const incomeBand = String(formData['rating_inputs.income'] ?? '').trim();
    if (!incomeBand) {
      add('rating_inputs.income', 'Monthly income band', 'Income band is required');
    } else if (incomeBand === 'under_6000' || incomeBand === '0_5999') {
      add(
        'rating_inputs.income',
        'Monthly income band',
        'Monthly income must be at least N$6,000 to apply for MyCover Life. Please select a higher income band. You may return after 30 days with a higher income band.'
      );
    }
  }

  if (sectionKey === 'death_cover') {
    const deathCover = number('death_cover.death_cover_amount');
    if (enabled('death_cover.add_accidental_death')) {
      const adb = number('death_cover.accidental_death_cover_amount');
      if (adb > 0 && adb < 100000) {
        add(
          'death_cover.accidental_death_cover_amount',
          'Accidental Death cover amount',
          'Accidental Death cover must be at least N$100,000'
        );
      }
      if (adb > deathCover) {
        add(
          'death_cover.accidental_death_cover_amount',
          'Accidental Death cover amount',
          'Accidental Death cover cannot exceed the Death benefit cover'
        );
      }
    }

    if (enabled('death_cover.add_grocery')) {
      const grocery = number('death_cover.grocery_cover_amount');
      const cap = Math.min(5000, deathCover * 0.1);
      if (grocery > cap) {
        add(
          'death_cover.grocery_cover_amount',
          'Grocery monthly cover amount',
          `Grocery cover cannot exceed N$${cap.toLocaleString()} (10% of Death cover, capped at N$5,000)`
        );
      }
    }

    if (enabled('death_cover.add_funeral_rider') && enabled('funeral_main.include_funeral_main')) {
      add(
        'death_cover.add_funeral_rider',
        'Funeral rider',
        'Funeral cannot be selected as both a Death rider and a main cover'
      );
    }

    const funeralRider = number('death_cover.funeral_rider_cover_amount');
    if (enabled('death_cover.add_funeral_rider') && funeralRider > 0 && (funeralRider < 10000 || funeralRider > 75000)) {
      add(
        'death_cover.funeral_rider_cover_amount',
        'Funeral rider cover amount',
        'Funeral cover must be between N$10,000 and N$75,000'
      );
    }
  }

  if (sectionKey === 'funeral_main') {
    const mainCover = number('funeral_main.cover_amount');
    if (enabled('death_cover.add_funeral_rider') && enabled('funeral_main.include_funeral_main')) {
      add(
        'funeral_main.include_funeral_main',
        'Funeral main cover',
        'Funeral cannot be selected as both a Death rider and a main cover'
      );
    }
    if (
      enabled('funeral_main.add_accidental_death') &&
      number('funeral_main.accidental_death_cover_amount') > mainCover
    ) {
      add(
        'funeral_main.accidental_death_cover_amount',
        'Accidental Death cover amount',
        'Accidental Death cover cannot exceed the Funeral main cover'
      );
    }
    if (enabled('funeral_main.include_funeral_main') && mainCover > 0 && (mainCover < 10000 || mainCover > 75000)) {
      add(
        'funeral_main.cover_amount',
        'Funeral main cover amount',
        'Funeral cover must be between N$10,000 and N$75,000'
      );
    }
  }

  if (sectionKey === 'funeral_family_members') {
    const members = Array.isArray(formData.funeral_family_members) ? formData.funeral_family_members : [];
    const relationships = members.map((member: any) => String(member?.relationship ?? '').toLowerCase());
    const parentRels = new Set(['parent', 'father_in_law', 'mother_in_law', 'father', 'mother']);
    if (relationships.filter((relationship: string) => relationship === 'spouse').length > 1) {
      add('funeral_family_members', 'Funeral family members', 'Only one spouse may be added');
    }
    if (relationships.filter((relationship: string) => relationship === 'child').length > 5) {
      add('funeral_family_members', 'Funeral family members', 'No more than five children may be added');
    }
    if (relationships.filter((relationship: string) => parentRels.has(relationship)).length > 4) {
      add('funeral_family_members', 'Funeral family members', 'No more than four parents may be added');
    }
    if (members.length + 1 > 10) {
      add('funeral_family_members', 'Funeral family members', 'A policy may cover no more than ten lives');
    }
    const mainGender = String(formData['life_assured.gender'] ?? '').trim().toUpperCase();
    members.forEach((member: any, index: number) => {
      const relationship = String(member?.relationship ?? '').toLowerCase();
      const age = ageLastBirthday(member?.date_of_birth);
      const memberGender = String(member?.gender ?? '').trim().toUpperCase();
      if (relationship === 'spouse' && age !== null && (age < 18 || age > 64)) {
        add('funeral_family_members', 'Funeral family members', `Spouse #${index + 1} must be between 18 and 64 years old`);
      }
      if (relationship === 'child' && age !== null && age >= 18) {
        add('funeral_family_members', 'Funeral family members', `Child #${index + 1} must be under 18 years old at onboarding`);
      }
      if (parentRels.has(relationship) && age !== null && (age < 18 || age > 84)) {
        add('funeral_family_members', 'Funeral family members', `Parent #${index + 1} must be between 18 and 84 years old`);
      }
      if (relationship === 'spouse' && mainGender && memberGender && memberGender === mainGender) {
        add('funeral_family_members', 'Funeral family members', `Spouse #${index + 1} gender must differ from the life assured`);
      }
    });
  }

  if (sectionKey === 'funeral_family_cover') {
    const familyCover = number('funeral_family_cover.cover_amount');
    const parentCover = enabled('death_cover.add_funeral_rider')
      ? number('death_cover.funeral_rider_cover_amount')
      : enabled('funeral_main.include_funeral_main')
        ? number('funeral_main.cover_amount')
        : number('death_cover.death_cover_amount');
    if (familyCover > 0 && (familyCover < 10000 || familyCover > 75000)) {
      add(
        'funeral_family_cover.cover_amount',
        'Funeral Family cover amount',
        'Funeral Family cover must be between N$10,000 and N$75,000'
      );
    }
    if (parentCover > 0 && familyCover > parentCover) {
      add(
        'funeral_family_cover.cover_amount',
        'Funeral Family cover amount',
        'Funeral Family cover cannot exceed its parent cover'
      );
    }
  }

  if (sectionKey === 'discounts' && enabled('discounts.staff_application')) {
    add('discounts.staff_application', 'Staff application', 'Staff discount is not available on MyCover Life');
  }

  if (sectionKey === 'consultant') {
    const commission = number('consultant.commission_percent');
    if (formData['consultant.commission_percent'] !== undefined && formData['consultant.commission_percent'] !== '' && (commission < 0 || commission > 100)) {
      add('consultant.commission_percent', 'Commission percentage', 'Commission must be between 0 and 100');
    }
  }

  if (sectionKey === 'death_beneficiaries') {
    const beneficiaries = Array.isArray(formData.death_beneficiaries) ? formData.death_beneficiaries : [];
    if (beneficiaries.length > 0) {
      const total = beneficiaries.reduce(
        (sum: number, beneficiary: any) => sum + Number(beneficiary?.percentage_of_proceeds || 0),
        0
      );
      if (Math.abs(total - 100) > 0.01) {
        add('death_beneficiaries', 'Death beneficiaries', 'Beneficiary percentages must total 100%');
      }
    }
  }

  if (sectionKey === 'funeral_beneficiary') {
    const age = ageLastBirthday(formData['funeral_beneficiary.beneficiary_date_of_birth']);
    if (age !== null && age < 18) {
      add(
        'funeral_beneficiary.beneficiary_date_of_birth',
        'Beneficiary date of birth',
        'Funeral beneficiary must be 18 years or older'
      );
    }
  }

  return errors;
}

/**
 * Validate one visible section before allowing forward navigation.
 * Final submission still validates the complete form and the backend remains
 * authoritative for all business rules.
 */
export function validateFormSection(
  formDefinition: any,
  sectionKey: string,
  formData: Record<string, any>,
  userRoles?: string[]
): ValidationError[] {
  const section = formDefinition?.sections?.find((candidate: any) => candidate.key === sectionKey);
  if (!section || !isSectionVisible(section, formData)) return [];

  let errors: ValidationError[] = [];
  if (section.type === 'repeater') {
    errors = validateRepeaterSection(section, formData, userRoles);
  } else if (!['financial_summary', 'multi_group', 'family_packages'].includes(section.type)) {
    for (const field of section.fields || []) {
      const error = validateField(field, formData, section.key, section.title, userRoles);
      if (error) errors.push(error);
    }
  }

  if (formDefinition.productKey === 'life_cover') {
    errors.push(...validateLifeCoverSectionRules(sectionKey, formData, section.title));
  }
  errors.push(...validateCreditIncomeRules(formDefinition.productKey, formData, sectionKey));
  errors.push(...validatePersonalLoanProductRules(formDefinition.productKey, formData, sectionKey));

  const seen = new Set<string>();
  return errors.filter((error) => {
    const key = `${error.path}:${error.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Validate form submission
 * 
 * Walks through all sections, fields, and documents, checking visible required items
 * 
 * @param formDefinition - Form definition from JSON
 * @param formData - Current form data
 * @param userRoles - User's roles (for agent-only fields)
 * @param uploadedDocuments - Array of uploaded documents (with doc_key field)
 * @returns Array of validation errors (empty if valid)
 */
export function validateFormSubmission(
  formDefinition: any,
  formData: Record<string, any>,
  userRoles?: string[],
  uploadedDocuments?: any[]
): ValidationError[] {
  const errors: ValidationError[] = [];

  if (!formDefinition?.sections) {
    return errors;
  }

  // Walk through all sections
  for (const section of formDefinition.sections) {
    // TEMPORARY: Skip assets/liabilities validation entirely
    if (section.key === 'assets' || section.key === 'liabilities') {
      continue;
    }

    // Check if section is visible
    if (!isSectionVisible(section, formData)) {
      continue;
    }

    // Handle repeater sections specially
    if (section.type === 'repeater') {
      const repeaterErrors = validateRepeaterSection(section, formData, userRoles);
      errors.push(...repeaterErrors);
      continue;
    }

    // Financial summary, multi_group, and family_packages sections manage their own data -- skip scalar validation
    if (section.type === 'financial_summary' || section.type === 'multi_group' || section.type === 'family_packages') {
      continue;
    }

    // Validate regular section fields
    for (const field of section.fields || []) {
      const error = validateField(
        field,
        formData,
        section.key,
        section.title,
        userRoles
      );
      if (error) {
        errors.push(error);
      }
    }
  }

  // Validate documents
  if (formDefinition.documents && Array.isArray(formDefinition.documents)) {
    const uploadedDocKeys = new Set((uploadedDocuments || []).map((d: any) => d.doc_key));

    for (const docDef of formDefinition.documents) {
      // Check if document is visible first
      const isVisible = !docDef.visibleWhen || evaluateVisibilityCondition(docDef.visibleWhen, formData);
      
      // Skip if not visible
      if (!isVisible) {
        continue;
      }

      // Check if document is required
      let isRequired = docDef.required === true;

      // Also check conditional requirement (requiredWhen)
      if (docDef.requiredWhen) {
        isRequired = evaluateVisibilityCondition(docDef.requiredWhen, formData);
      }

      // If required and visible, check if uploaded
      if (isRequired && !uploadedDocKeys.has(docDef.key)) {
        errors.push({
          path: `documents.${docDef.key}`,
          label: docDef.label || docDef.key,
          message: `${docDef.label || docDef.key} is required`,
          sectionTitle: 'Required Documents',
          sectionKey: 'documents',
        });
      }
    }
  }

  errors.push(...validateCreditIncomeRules(formDefinition.productKey, formData));
  errors.push(...validatePersonalLoanProductRules(formDefinition.productKey, formData));

  const seen = new Set<string>();
  return errors.filter((error) => {
    const key = `${error.path}:${error.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Format validation errors for display
 * Groups errors by section and formats as readable message
 */
export function formatValidationErrors(errors: ValidationError[]): string {
  if (errors.length === 0) return '';

  // Group errors by section
  const errorsBySection = errors.reduce((acc, error) => {
    if (!acc[error.sectionTitle]) {
      acc[error.sectionTitle] = [];
    }
    acc[error.sectionTitle].push(error);
    return acc;
  }, {} as Record<string, ValidationError[]>);

  // Format as text
  let message = 'Please complete the following required fields:\n\n';

  for (const [sectionTitle, sectionErrors] of Object.entries(errorsBySection)) {
    message += `${sectionTitle}:\n`;
    for (const error of sectionErrors) {
      message += `• ${error.message}\n`;
    }
    message += '\n';
  }

  return message.trim();
}

/**
 * Scroll to first error field in the form
 */
export function scrollToFirstError(fieldPath: string): void {
  // Try multiple selectors to find the field
  const selectors = [
    `[name="${fieldPath}"]`,
    `[name="${fieldPath.split('.').pop()}"]`,
    `#${fieldPath.replace(/\./g, '-')}`,
  ];

  for (const selector of selectors) {
    const element = document.querySelector(selector);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'center' });
      
      // Try to focus the element if it's focusable
      if (element instanceof HTMLElement && 'focus' in element) {
        setTimeout(() => (element as any).focus(), 300);
      }
      return;
    }
  }

  // If specific field not found, try to find the section
  const sectionKey = fieldPath.split('.')[0];
  const sectionElement = document.querySelector(`[data-section="${sectionKey}"]`);
  if (sectionElement) {
    sectionElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

/**
 * ============================================================================
 * Phase 3.1: Unified FormValidationEngine
 * ============================================================================
 * Consolidated validation logic using agent page as source of truth
 * Supports both plain state and react-hook-form
 */

export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
  invalidKeys?: string[];
  validKeys?: string[];
}

/**
 * FormValidationEngine - Unified validation logic for all form types
 * 
 * Uses AgentApplicationWizardPage validation as the source of truth.
 * Consolidates field-level, form-level, and conditional validation.
 * 
 * Usage:
 * ```typescript
 * const engine = new FormValidationEngine();
 * const result = engine.validateForm(schema, formData, userRoles);
 * if (!result.valid) {
 *   // Handle errors
 * }
 * ```
 */
export class FormValidationEngine {
  /**
   * Validate a single field
   * Returns error message or null if valid
   */
  validateField(
    field: FieldBase,
    value: any,
    formData: Record<string, any>,
    userRoles?: string[]
  ): string | null {
    // Prefer the shared section-aware validator so required/format rules stay in sync.
    // Temporarily inject the value under field.key for getFieldValue lookups.
    const dataWithValue = {
      ...formData,
      [field.key]: value,
    };
    const error = validateField(field, dataWithValue, '', '', userRoles);
    return error?.message ?? null;
  }

  /**
   * Validate entire form
   * Returns validation result with all errors
   */
  validateForm(
    schema: FormJson | any,
    formData: Record<string, any>,
    userRoles?: string[],
    uploadedDocuments?: any[]
  ): ValidationResult {
    const errors = validateFormSubmission(
      schema,
      formData,
      userRoles,
      uploadedDocuments
    );

    return {
      valid: errors.length === 0,
      errors,
    };
  }

  /**
   * Check if a field is required based on conditional logic
   */
  isFieldRequired(
    field: FieldBase,
    formData: Record<string, any>
  ): boolean {
    return isFieldRequired(field, formData);
  }

  /**
   * Validate answer keys format (section.field)
   * Used by agent application wizard
   */
  validateAnswerKeys(
    schema: FormJson | any,
    answers: Record<string, any>
  ): ValidationResult {
    const result = validateAnswerKeys(answers, schema);
    
    return {
      valid: result.valid,
      errors: [],
      invalidKeys: result.invalidKeys,
      validKeys: result.validKeys,
    };
  }

  /**
   * Validate a repeater section
   */
  validateRepeaterSection(
    section: BaseSection & { repeater?: boolean; itemLabel?: string },
    formData: Record<string, any>,
    userRoles?: string[]
  ): ValidationError[] {
    return validateRepeaterSection(section, formData, userRoles);
  }

  /**
   * Batch validate multiple fields
   * Useful for validating a section or step
   */
  validateFields(
    fields: FieldBase[],
    formData: Record<string, any>,
    sectionKey: string,
    userRoles?: string[]
  ): Record<string, string> {
    const errors: Record<string, string> = {};

    fields.forEach(field => {
      const fieldPath = `${sectionKey}.${field.key}`;
      const value = getFieldValue(formData, fieldPath);
      const error = this.validateField(field, value, formData, userRoles);
      
      if (error) {
        errors[fieldPath] = error;
      }
    });

    return errors;
  }
}

/**
 * Default singleton instance for convenience
 */
export const formValidationEngine = new FormValidationEngine();
