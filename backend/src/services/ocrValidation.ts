export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

/**
 * Validate Funeral Cover OCR extracted data
 * 
 * @param data - OCR extracted data with dot-notation keys
 * @returns Validation result with errors and warnings
 */
export function validateFuneralCoverOcr(data: Record<string, any>): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  // Banking validation
  if (data['banking.accountNumber']) {
    const accountNumber = String(data['banking.accountNumber']).trim();
    
    // Account number should be 8-16 digits
    if (!/^\d{8,16}$/.test(accountNumber)) {
      errors.push('Account number must be 8-16 digits (no spaces or special characters)');
    }
  } else {
    warnings.push('Account number not extracted');
  }

  if (data['banking.branchCode']) {
    const branchCode = String(data['banking.branchCode']).trim();
    
    // Branch code should be 6 digits
    if (!/^\d{6}$/.test(branchCode)) {
      errors.push('Branch code must be 6 digits');
    }
  } else {
    warnings.push('Branch code not extracted');
  }

  if (data['banking.bankName']) {
    const bankName = String(data['banking.bankName']).trim();
    
    // Bank name should be at least 3 characters
    if (bankName.length < 3) {
      errors.push('Bank name appears invalid (too short)');
    }
    
    // Common Namibian banks
    const validBanks = ['nedbank', 'fnb', 'standard bank', 'bank windhoek', 'bank of namibia'];
    const isKnownBank = validBanks.some(bank => bankName.toLowerCase().includes(bank));
    
    if (!isKnownBank) {
      warnings.push(`Bank name "${bankName}" is not a commonly recognized Namibian bank`);
    }
  } else {
    warnings.push('Bank name not extracted');
  }

  if (data['banking.accountHolder']) {
    const accountHolder = String(data['banking.accountHolder']).trim();
    
    // Account holder should be at least 3 characters
    if (accountHolder.length < 3) {
      errors.push('Account holder name appears invalid (too short)');
    }
    
    // Should contain at least one space (first and last name)
    if (!accountHolder.includes(' ')) {
      warnings.push('Account holder name may be incomplete (no space between names)');
    }
  } else {
    warnings.push('Account holder name not extracted');
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings
  };
}

/**
 * Validate Personal Loan OCR extracted data
 * 
 * @param data - OCR extracted data with dot-notation keys
 * @returns Validation result with errors and warnings
 */
export function validatePersonalLoanOcr(data: Record<string, any>): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  // Similar banking validation as funeral cover
  const bankingResult = validateFuneralCoverOcr(data);
  errors.push(...bankingResult.errors);
  warnings.push(...bankingResult.warnings);

  // Additional personal loan specific validation
  if (data['employment.employerName']) {
    const employerName = String(data['employment.employerName']).trim();
    
    if (employerName.length < 3) {
      errors.push('Employer name appears invalid (too short)');
    }
  }

  if (data['employment.monthlySalary']) {
    const salary = String(data['employment.monthlySalary']).replace(/[^\d.]/g, '');
    const salaryNum = parseFloat(salary);
    
    if (isNaN(salaryNum) || salaryNum <= 0) {
      errors.push('Monthly salary must be a valid positive number');
    }
    
    if (salaryNum < 2000) {
      warnings.push('Monthly salary appears very low (less than N$2,000)');
    }
    
    if (salaryNum > 1000000) {
      warnings.push('Monthly salary appears very high (over N$1,000,000)');
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings
  };
}

/**
 * Validate OCR data based on product type
 * 
 * @param productKey - Product slug/key
 * @param data - OCR extracted data
 * @returns Validation result
 */
export function validateOcrDataByProduct(productKey: string, data: Record<string, any>): ValidationResult {
  switch (productKey) {
    case 'funeral-cover':
    case 'funeral-cover-v2':
    case 'funeralcoverv2':
      return validateFuneralCoverOcr(data);
    
    case 'personal-loan':
    case 'personal-loan-v2':
    case 'personal_loan':
    case 'overdraft':
      return validatePersonalLoanOcr(data);
    
    default:
      // Generic validation for unknown products
      return {
        valid: true,
        errors: [],
        warnings: [`No specific validation rules defined for product: ${productKey}`]
      };
  }
}

/**
 * Clean and normalize OCR extracted data
 * Removes extra whitespace, standardizes formats
 * 
 * @param data - Raw OCR extracted data
 * @returns Cleaned data
 */
export function cleanOcrData(data: Record<string, any>): Record<string, any> {
  const cleaned: Record<string, any> = {};

  for (const [key, value] of Object.entries(data)) {
    if (typeof value === 'string') {
      // Trim whitespace
      let cleanedValue = value.trim();
      
      // Remove multiple spaces
      cleanedValue = cleanedValue.replace(/\s+/g, ' ');
      
      // Specific field cleaning
      if (key.includes('accountNumber') || key.includes('branchCode')) {
        // Remove all non-digits
        cleanedValue = cleanedValue.replace(/\D/g, '');
      }
      
      if (key.includes('Name')) {
        // Capitalize properly
        cleanedValue = cleanedValue
          .split(' ')
          .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
          .join(' ');
      }
      
      cleaned[key] = cleanedValue;
    } else {
      cleaned[key] = value;
    }
  }

  return cleaned;
}

