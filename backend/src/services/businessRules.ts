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
  } else if (productKey === 'funeral_cover_tcs') {
    failures.push(...validateFuneralCoverTcsRules(data));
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

  // Extended plan validation - check members have cover amounts
  if (hasExtended) {
    const extendedMembers = data.sections['extended_members'] || [];
    
    // Must have at least one member (form schema enforces this, but double-check)
    if (!Array.isArray(extendedMembers) || extendedMembers.length === 0) {
      failures.push({
        path: 'extended_members',
        message: 'at_least_one_extended_member_required'
      });
    } else {
      // Each member must have a cover amount
      let hasValidCover = false;
      for (let i = 0; i < extendedMembers.length; i++) {
        const member = extendedMembers[i];
        const coverAmount = Number(member?.cover_amount || 0);
        
        if (coverAmount > 0) {
          hasValidCover = true;
        }
        
        if (!member?.cover_amount) {
          failures.push({
            path: `extended_members[${i}].cover_amount`,
            message: 'cover_amount_required_for_extended_member'
          });
        }
      }
      
      // At least one member must have a valid cover amount
      if (!hasValidCover) {
        failures.push({
          path: 'extended_members',
          message: 'at_least_one_member_must_have_cover_amount'
        });
      }
    }
  }

  return failures;
}

/**
 * Helper function to calculate age from date of birth
 */
function calculateAge(dateOfBirth: unknown): number {
  if (!dateOfBirth) {
    return 0;
  }

  const dob = new Date(String(dateOfBirth));
  if (Number.isNaN(dob.getTime())) return 0;

  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const m = today.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) age--;

  return Math.max(0, age);
}

/**
 * Funeral Cover TCS Business Rules
 */
function validateFuneralCoverTcsRules(data: CollectedData): ValidationFailure[] {
  const failures: ValidationFailure[] = [];

  // Check main member's age if any optional benefit is selected
  const mainDob = data.scalars['setup_plan.date_of_birth'];
  const mainAge = calculateAge(mainDob);
  
  const hasMainFamilySupporter = data.scalars['optional_benefits.main_family_supporter'] === true;
  const hasMainPremiumWaiver = data.scalars['optional_benefits.main_premium_waiver'] === true;
  const hasMainCashback = data.scalars['optional_benefits.main_cashback'] === true;
  
  // Validate main member age for optional benefits (must be 65 or younger)
  if ((hasMainFamilySupporter || hasMainPremiumWaiver || hasMainCashback) && mainAge > 65) {
    failures.push({
      path: 'optional_benefits',
      message: 'main_member_must_be_65_or_younger_for_optional_benefits'
    });
  }
  
  // Validate main member age is at least 18 if date of birth is provided
  if (mainDob && mainAge < 18) {
    failures.push({
      path: 'setup_plan.date_of_birth',
      message: 'main_member_must_be_18_or_older'
    });
  }
  
  // Validate main member age is reasonable (not more than 120 years)
  if (mainDob && mainAge > 120) {
    failures.push({
      path: 'setup_plan.date_of_birth',
      message: 'invalid_date_of_birth'
    });
  }
  
  // Validate beneficiary is provided if premium waiver benefit is selected
  if (hasMainPremiumWaiver) {
    const beneficiaryId = data.scalars['beneficiary.beneficiary_id_number'];
    if (!beneficiaryId || String(beneficiaryId).trim() === '') {
      failures.push({
        path: 'beneficiary.beneficiary_id_number',
        message: 'beneficiary_required_for_premium_waiver_benefit'
      });
    }
  }
  
  // Validate previous policy information if client has cancelled a previous policy
  const hasCancelledPreviousPolicy = data.scalars['previous_policy.has_cancelled_previous_policy'] === true;
  
  if (hasCancelledPreviousPolicy) {
    const previousInsurerName = data.scalars['previous_policy.previous_insurer_name'];
    const previousPolicyNumber = data.scalars['previous_policy.previous_policy_number'];
    
    if (!previousInsurerName || String(previousInsurerName).trim() === '') {
      failures.push({
        path: 'previous_policy.previous_insurer_name',
        message: 'previous_insurer_name_required_when_policy_cancelled'
      });
    }
    
    if (!previousPolicyNumber || String(previousPolicyNumber).trim() === '') {
      failures.push({
        path: 'previous_policy.previous_policy_number',
        message: 'previous_policy_number_required_when_policy_cancelled'
      });
    }
  }
  
  // Validate dependant ages by category
  const dependants = data.sections['dependants'] || [];
  if (Array.isArray(dependants)) {
    dependants.forEach((dep: any, index: number) => {
      const depDob = dep.date_of_birth;
      if (!depDob) return;
      
      const depAge = calculateAge(depDob);
      const category = dep.category_all || dep.category_restricted;
      
      // Grandparents: 35–74 years (must not yet have turned 75)
      if (category === 'grandparent') {
        if (depAge < 35) {
          failures.push({
            path: `dependants[${index}].date_of_birth`,
            message: 'grandparent_must_be_35_or_older'
          });
        }
        if (depAge >= 75) {
          failures.push({
            path: `dependants[${index}].date_of_birth`,
            message: 'grandparent_must_be_under_75'
          });
        }
      }

      // Parents: must not yet have turned 75
      if (category === 'parent') {
        if (depAge >= 75) {
          failures.push({
            path: `dependants[${index}].date_of_birth`,
            message: 'parent_must_be_under_75'
          });
        }
      }
      
      // Domestic workers: 15-65 years
      if (category === 'domestic_worker') {
        if (depAge < 15) {
          failures.push({
            path: `dependants[${index}].date_of_birth`,
            message: 'domestic_worker_must_be_15_or_older'
          });
        }
        if (depAge > 65) {
          failures.push({
            path: `dependants[${index}].date_of_birth`,
            message: 'domestic_worker_must_be_65_or_younger'
          });
        }
      }
      
      // Children: max 18 years
      if (category === 'child') {
        if (depAge > 18) {
          failures.push({
            path: `dependants[${index}].date_of_birth`,
            message: 'child_must_be_18_or_younger'
          });
        }
      }
    });
  }
  
  // Validate maximum 5 domestic workers
  if (Array.isArray(dependants)) {
    const domesticWorkerCount = dependants.filter((dep: any) => 
      dep.relationship_to_you === 'employee'
    ).length;
    
    if (domesticWorkerCount > 5) {
      failures.push({
        path: 'dependants',
        message: 'maximum_5_domestic_workers_exceeded'
      });
    }
  }
  
  // Validate domestic worker beneficiary fields
  if (Array.isArray(dependants)) {
    dependants.forEach((dep: any, index: number) => {
      const isDomesticWorker = dep.relationship_to_you === 'employee';
      
      if (isDomesticWorker) {
        // Check required beneficiary fields
        if (!dep.beneficiary_first_name || String(dep.beneficiary_first_name).trim() === '') {
          failures.push({
            path: `dependants[${index}].beneficiary_first_name`,
            message: 'beneficiary_first_name_required_for_domestic_worker'
          });
        }
        
        if (!dep.beneficiary_last_name || String(dep.beneficiary_last_name).trim() === '') {
          failures.push({
            path: `dependants[${index}].beneficiary_last_name`,
            message: 'beneficiary_last_name_required_for_domestic_worker'
          });
        }
        
        if (!dep.beneficiary_date_of_birth) {
          failures.push({
            path: `dependants[${index}].beneficiary_date_of_birth`,
            message: 'beneficiary_date_of_birth_required_for_domestic_worker'
          });
        } else {
          // Validate beneficiary is 18+ years old
          const beneficiaryAge = calculateAge(dep.beneficiary_date_of_birth);
          if (beneficiaryAge < 18) {
            failures.push({
              path: `dependants[${index}].beneficiary_date_of_birth`,
              message: 'beneficiary_must_be_18_or_older'
            });
          }
        }
        
        if (!dep.beneficiary_relationship) {
          failures.push({
            path: `dependants[${index}].beneficiary_relationship`,
            message: 'beneficiary_relationship_required_for_domestic_worker'
          });
        }
        
        if (!dep.beneficiary_id_number || String(dep.beneficiary_id_number).trim() === '') {
          failures.push({
            path: `dependants[${index}].beneficiary_id_number`,
            message: 'beneficiary_id_number_required_for_domestic_worker'
          });
        } else {
          // Beneficiary must not be the main member themselves
          const mainMemberId = String(data.scalars['identity_id_number'] ?? '').trim();
          const benId = String(dep.beneficiary_id_number).trim();
          if (mainMemberId && benId === mainMemberId) {
            failures.push({
              path: `dependants[${index}].beneficiary_id_number`,
              message: 'beneficiary_id_cannot_match_main_member_id'
            });
          }
        }
      }
    });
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

