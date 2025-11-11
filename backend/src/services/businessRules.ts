import { CollectedData, ValidationFailure } from './validation';
import { env } from '../config/env';

/**
 * Business Rules Validation Layer
 * 
 * Enforces business logic validation that goes beyond form-level validation.
 * This includes age requirements, income thresholds, debt-to-income ratios,
 * and product-specific business rules.
 */

export function validateBusinessRules(
  productKey: string,
  data: CollectedData
): ValidationFailure[] {
  const failures: ValidationFailure[] = [];

  // Universal age validation (applies to all products)
  const dobField = data.scalars['personal.date_of_birth'] || 
                   data.scalars['personal_details.date_of_birth'] ||
                   data.scalars['applicant.date_of_birth'];
  
  if (dobField) {
    const dob = new Date(String(dobField));
    const ageMs = Date.now() - dob.getTime();
    const age = ageMs / (365.25 * 24 * 60 * 60 * 1000);
    
    if (age < 18) {
      failures.push({
        path: 'personal.date_of_birth',
        message: 'applicant_must_be_18_or_older'
      });
    }
    
    // Additional sanity check - age can't be over 120 years
    if (age > 120) {
      failures.push({
        path: 'personal.date_of_birth',
        message: 'invalid_date_of_birth'
      });
    }
  }

  // Product-specific business rules
  if (productKey === 'personal_loan') {
    failures.push(...validatePersonalLoanRules(data));
  } else if (productKey === 'funeral_cover') {
    failures.push(...validateFuneralCoverRules(data));
  } else if (productKey === 'casa_account') {
    failures.push(...validateCasaAccountRules(data));
  } else if (productKey === 'outgoing_payment_order') {
    failures.push(...validateOutgoingPaymentOrderRules(data));
  }

  return failures;
}

/**
 * Personal Loan Business Rules
 */
function validatePersonalLoanRules(data: CollectedData): ValidationFailure[] {
  const failures: ValidationFailure[] = [];

  // Minimum income requirement
  const grossIncome = Number(data.scalars['income.gross_monthly_salary'] || 0);
  if (grossIncome > 0 && grossIncome < 5000) {
    failures.push({
      path: 'income.gross_monthly_salary',
      message: 'minimum_monthly_income_5000_required'
    });
  }

  // Net salary cannot exceed gross salary
  const netSalary = Number(data.scalars['income.net_salary'] || 0);
  if (netSalary > 0 && grossIncome > 0 && netSalary > grossIncome) {
    failures.push({
      path: 'income.net_salary',
      message: 'net_salary_cannot_exceed_gross_salary'
    });
  }

  // Debt-to-income ratio validation
  if (grossIncome > 0) {
    const totalMonthlyDebt = calculateTotalMonthlyDebt(data);
    const dti = totalMonthlyDebt / grossIncome;
    
    if (dti > 0.4) {
      failures.push({
        path: 'debt_obligations',
        message: 'debt_to_income_ratio_exceeds_40_percent'
      });
    }
  }

  // Loan amount validation
  const loanAmount = Number(data.scalars['loan_details.loan_amount'] || 0);
  if (loanAmount > 0 && grossIncome > 0) {
    // Maximum loan amount should not exceed 6x gross annual income
    const maxLoanAmount = grossIncome * 12 * 6;
    if (loanAmount > maxLoanAmount) {
      failures.push({
        path: 'loan_details.loan_amount',
        message: 'loan_amount_exceeds_maximum_based_on_income'
      });
    }
  }

  return failures;
}

/**
 * Calculate total monthly debt from debt obligations repeater section
 */
function calculateTotalMonthlyDebt(data: CollectedData): number {
  const debtObligations = data.sections['debt_obligations'] || [];
  
  if (!Array.isArray(debtObligations)) {
    return 0;
  }

  return debtObligations.reduce((sum, debt) => {
    const installment = Number(debt.installment || 0);
    return sum + installment;
  }, 0);
}

/**
 * Funeral Cover Business Rules
 */
function validateFuneralCoverRules(data: CollectedData): ValidationFailure[] {
  const failures: ValidationFailure[] = [];

  // At least one plan must be selected
  const hasIndividual = data.scalars['plan_selection.individual_plan'] === true;
  const hasFamily = data.scalars['plan_selection.family_plan'] === true;
  const hasParents = data.scalars['plan_selection.parents_plan'] === true;
  const hasExtended = data.scalars['plan_selection.extended_plan'] === true;

  if (!hasIndividual && !hasFamily && !hasParents && !hasExtended) {
    failures.push({
      path: 'plan_selection',
      message: 'at_least_one_plan_must_be_selected'
    });
  }

  // At least one beneficiary required
  const beneficiaries = data.sections['beneficiaries'] || data.sections['main_beneficiaries'] || [];
  if (!Array.isArray(beneficiaries) || beneficiaries.length === 0) {
    failures.push({
      path: 'beneficiaries',
      message: 'at_least_one_beneficiary_required'
    });
  }

  // If plan is selected, coverage amount must be selected
  if (hasIndividual && !data.scalars['plan_selection.individual_cover']) {
    failures.push({
      path: 'plan_selection.individual_cover',
      message: 'individual_cover_amount_required'
    });
  }

  if (hasFamily && !data.scalars['plan_selection.family_cover']) {
    failures.push({
      path: 'plan_selection.family_cover',
      message: 'family_cover_amount_required'
    });
  }

  if (hasExtended && !data.scalars['plan_selection.extended_cover']) {
    failures.push({
      path: 'plan_selection.extended_cover',
      message: 'extended_cover_amount_required'
    });
  }

  // Extended family count validation
  if (hasExtended) {
    const extendedCount = Number(data.scalars['plan_selection.extended_count'] || 0);
    if (extendedCount < 1 || extendedCount > 4) {
      failures.push({
        path: 'plan_selection.extended_count',
        message: 'extended_count_must_be_between_1_and_4'
      });
    }
  }

  return failures;
}

/**
 * CASA Account Business Rules
 */
function validateCasaAccountRules(data: CollectedData): ValidationFailure[] {
  const failures: ValidationFailure[] = [];

  // Passport fields required when ID type is PASSPORT
  const idType = data.scalars['identification.unique_id_name'];
  
  if (idType === 'PASSPORT') {
    if (!data.scalars['identification.ppt_iss_date']) {
      failures.push({
        path: 'identification.ppt_iss_date',
        message: 'passport_issue_date_required'
      });
    }
    
    if (!data.scalars['identification.ppt_exp_date']) {
      failures.push({
        path: 'identification.ppt_exp_date',
        message: 'passport_expiry_date_required'
      });
    }
    
    if (!data.scalars['identification.ppt_iss_place']) {
      failures.push({
        path: 'identification.ppt_iss_place',
        message: 'passport_issue_place_required'
      });
    }
    
    if (!data.scalars['identification.ppt_iss_country']) {
      failures.push({
        path: 'identification.ppt_iss_country',
        message: 'passport_issue_country_required'
      });
    }
    
    // Passport expiry validation - must not be expired
    const expiryDate = data.scalars['identification.ppt_exp_date'];
    if (expiryDate) {
      const expiry = new Date(String(expiryDate));
      if (expiry < new Date()) {
        failures.push({
          path: 'identification.ppt_exp_date',
          message: 'passport_has_expired'
        });
      }
    }
  }

  // Income validation - must be positive
  const totalIncome = Number(data.scalars['income_profile.total_income'] || 0);
  if (totalIncome <= 0) {
    failures.push({
      path: 'income_profile.total_income',
      message: 'total_income_must_be_greater_than_zero'
    });
  }

  return failures;
}

/**
 * Outgoing Payment Order Business Rules
 */
function validateOutgoingPaymentOrderRules(data: CollectedData): ValidationFailure[] {
  const failures: ValidationFailure[] = [];

  // Foreign amount and NAD amount must be positive
  const foreignAmount = Number(data.scalars['payment.foreign_amount'] || 0);
  const nadAmount = Number(data.scalars['payment.nad_amount'] || 0);

  if (foreignAmount <= 0) {
    failures.push({
      path: 'payment.foreign_amount',
      message: 'foreign_amount_must_be_greater_than_zero'
    });
  }

  if (nadAmount <= 0) {
    failures.push({
      path: 'payment.nad_amount',
      message: 'nad_amount_must_be_greater_than_zero'
    });
  }

  // Payment value date cannot be in the past
  const valueDate = data.scalars['payment.payment_value_date'];
  if (valueDate) {
    const paymentDate = new Date(String(valueDate));
    const today = new Date();
    today.setHours(0, 0, 0, 0); // Reset time to start of day
    
    if (paymentDate < today) {
      failures.push({
        path: 'payment.payment_value_date',
        message: 'payment_value_date_cannot_be_in_past'
      });
    }
  }

  // Intermediary bank details validation
  const hasIntermediaryBank = data.scalars['beneficiary_bank.has_intermediary_bank'] === true;
  if (hasIntermediaryBank) {
    if (!data.scalars['beneficiary_bank.intermediary_bank_name']) {
      failures.push({
        path: 'beneficiary_bank.intermediary_bank_name',
        message: 'intermediary_bank_name_required'
      });
    }
    
    if (!data.scalars['beneficiary_bank.intermediary_swift_address']) {
      failures.push({
        path: 'beneficiary_bank.intermediary_swift_address',
        message: 'intermediary_swift_address_required'
      });
    }
  }

  // Import permit validation
  const importPermitRequired = data.scalars['bop.import_permit_required'] === true;
  if (importPermitRequired) {
    if (!data.scalars['bop.import_permit_number']) {
      failures.push({
        path: 'bop.import_permit_number',
        message: 'import_permit_number_required'
      });
    }
    
    if (!data.scalars['bop.permit_date']) {
      failures.push({
        path: 'bop.permit_date',
        message: 'permit_date_required'
      });
    }
    
    if (!data.scalars['bop.permit_expiring_date']) {
      failures.push({
        path: 'bop.permit_expiring_date',
        message: 'permit_expiring_date_required'
      });
    }
    
    // Permit must not be expired
    const expiringDate = data.scalars['bop.permit_expiring_date'];
    if (expiringDate) {
      const expiry = new Date(String(expiringDate));
      if (expiry < new Date()) {
        failures.push({
          path: 'bop.permit_expiring_date',
          message: 'import_permit_has_expired'
        });
      }
    }
  }

  return failures;
}

