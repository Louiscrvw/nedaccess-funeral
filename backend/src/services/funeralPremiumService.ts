/**
 * Funeral Premium Service
 * Handles premium calculation based on the Nedbank Flexible Funeral Plans pricing specification
 */

// ============================================================================
// TYPES
// ============================================================================

export type ParentAgeBand = 'PARENT_LT_64' | 'PARENT_64_TO_74';
export type ExtendedAgeBand = 'EXT_LT_19' | 'EXT_20_TO_64' | 'EXT_65_TO_74';

export interface PremiumBreakdown {
  individualPremium: number;
  familyPremium: number;
  parentsPremium: number;
  parentsBreakdown: Array<{
    role: string;
    name: string;
    age: number;
    ageBand: ParentAgeBand;
    cover: number;
    premium: number;
  }>;
  extendedPremium: number;
  extendedBreakdown: Array<{
    name: string;
    age: number;
    ageBand: ExtendedAgeBand;
    cover: number;
    premium: number;
  }>;
  totalMonthlyPremium: number;
  errors: string[];
}

// ============================================================================
// CONSTANTS - Premium Tables from Specification
// ============================================================================

export const MAX_TOTAL_COVER_PER_LIFE = 75000;
export const MAX_COVER_PER_POLICY_STANDARD = 30000;
export const MAX_COVER_PER_POLICY_EXTENDED = 20000;

export const VALID_COVER_AMOUNTS_STANDARD = [5000, 10000, 15000, 20000, 30000];
export const VALID_COVER_AMOUNTS_EXTENDED = [5000, 10000, 15000, 20000];

// Individual Plan - Fixed per policy
export const INDIVIDUAL_PREMIUMS: Record<number, number> = {
  5000: 19.50,
  10000: 39.00,
  15000: 58.50,
  20000: 78.00,
  30000: 117.00,
};

// Family Plan - Fixed per policy (premium doesn't change with number of children)
export const FAMILY_PREMIUMS: Record<number, number> = {
  5000: 26.00,
  10000: 52.00,
  15000: 78.00,
  20000: 104.00,
  30000: 156.00,
};

// Parents Plan - Per parent pricing with age bands
export const PARENT_PREMIUMS: Record<ParentAgeBand, Record<number, number>> = {
  PARENT_LT_64: {
    5000: 27.50,
    10000: 55.00,
    15000: 82.50,
    20000: 110.00,
    30000: 165.00,
  },
  PARENT_64_TO_74: {
    5000: 63.50,
    10000: 127.00,
    15000: 190.50,
    20000: 254.00,
    30000: 381.00,
  },
};

// Extended Family Plan - Per member pricing with age bands
export const EXTENDED_PREMIUMS: Record<ExtendedAgeBand, Record<number, number>> = {
  EXT_LT_19: {
    5000: 18.00,
    10000: 36.00,
    15000: 55.00,
    20000: 78.00,
  },
  EXT_20_TO_64: {
    5000: 35.00,
    10000: 70.00,
    15000: 105.00,
    20000: 140.00,
  },
  EXT_65_TO_74: {
    5000: 64.00,
    10000: 128.00,
    15000: 192.00,
    20000: 256.00,
  },
};

// ============================================================================
// AGE CALCULATION FUNCTIONS
// ============================================================================

/**
 * Calculate age from date of birth
 * @param dob - Date of birth (Date object or ISO string)
 * @returns Age in years
 */
export function calculateAgeFromDOB(dob: Date | string): number {
  const birthDate = typeof dob === 'string' ? new Date(dob) : dob;
  const today = new Date();
  
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDiff = today.getMonth() - birthDate.getMonth();
  
  // Adjust age if birthday hasn't occurred this year
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
    age--;
  }
  
  return age;
}

/**
 * Get parent age band based on age
 * @param age - Age in years
 * @returns Age band for parent pricing
 */
export function getParentAgeBand(age: number): ParentAgeBand {
  if (age < 64) {
    return 'PARENT_LT_64';
  }
  return 'PARENT_64_TO_74';
}

/**
 * Get extended family member age band based on age
 * @param age - Age in years
 * @returns Age band for extended member pricing
 */
export function getExtendedAgeBand(age: number): ExtendedAgeBand {
  if (age < 19) {
    return 'EXT_LT_19';
  }
  if (age <= 64) {
    return 'EXT_20_TO_64';
  }
  return 'EXT_65_TO_74';
}

// ============================================================================
// PREMIUM CALCULATION FUNCTIONS
// ============================================================================

/**
 * Calculate individual plan premium
 * @param cover - Cover amount
 * @returns Monthly premium
 */
export function calculateIndividualPremium(cover: number): number {
  const premium = INDIVIDUAL_PREMIUMS[cover];
  if (premium === undefined) {
    throw new Error(`Invalid cover amount for Individual plan: ${cover}. Valid amounts: ${VALID_COVER_AMOUNTS_STANDARD.join(', ')}`);
  }
  return premium;
}

/**
 * Calculate family plan premium
 * @param cover - Cover amount
 * @returns Monthly premium
 */
export function calculateFamilyPremium(cover: number): number {
  const premium = FAMILY_PREMIUMS[cover];
  if (premium === undefined) {
    throw new Error(`Invalid cover amount for Family plan: ${cover}. Valid amounts: ${VALID_COVER_AMOUNTS_STANDARD.join(', ')}`);
  }
  return premium;
}

/**
 * Calculate parent premium based on age and cover
 * @param age - Parent's age
 * @param cover - Cover amount
 * @returns Monthly premium for this parent
 */
export function calculateParentPremium(age: number, cover: number): number {
  if (age > 74) {
    throw new Error(`Parent age ${age} exceeds maximum of 74 years`);
  }
  
  const ageBand = getParentAgeBand(age);
  const premiumTable = PARENT_PREMIUMS[ageBand];
  const premium = premiumTable[cover];
  
  if (premium === undefined) {
    throw new Error(`Invalid cover amount for Parents plan: ${cover}. Valid amounts: ${VALID_COVER_AMOUNTS_STANDARD.join(', ')}`);
  }
  
  return premium;
}

/**
 * Calculate extended family member premium based on age and cover
 * @param age - Member's age
 * @param cover - Cover amount
 * @returns Monthly premium for this member
 */
export function calculateExtendedMemberPremium(age: number, cover: number): number {
  if (age > 74) {
    throw new Error(`Extended family member age ${age} exceeds maximum of 74 years`);
  }
  
  const ageBand = getExtendedAgeBand(age);
  const premiumTable = EXTENDED_PREMIUMS[ageBand];
  const premium = premiumTable[cover];
  
  if (premium === undefined) {
    throw new Error(`Invalid cover amount for Extended plan: ${cover}. Valid amounts: ${VALID_COVER_AMOUNTS_EXTENDED.join(', ')}`);
  }
  
  return premium;
}

// ============================================================================
// TOTAL PREMIUM CALCULATION
// ============================================================================

/**
 * Calculate total premium from form data
 * @param formData - Form data object with all selections
 * @returns Premium breakdown with totals
 */
export function calculateTotalPremium(formData: Record<string, unknown>): PremiumBreakdown {
  const errors: string[] = [];
  let individualPremium = 0;
  let familyPremium = 0;
  let parentsPremium = 0;
  let extendedPremium = 0;
  
  const parentsBreakdown: PremiumBreakdown['parentsBreakdown'] = [];
  const extendedBreakdown: PremiumBreakdown['extendedBreakdown'] = [];
  
  // Helper to safely get nested values
  const getValue = (path: string): unknown => {
    const parts = path.split('.');
    let current: unknown = formData;
    for (const part of parts) {
      if (current === null || current === undefined || typeof current !== 'object') {
        return undefined;
      }
      current = (current as Record<string, unknown>)[part];
    }
    return current;
  };
  
  // -------------------------------------------------------------------------
  // INDIVIDUAL PLAN
  // -------------------------------------------------------------------------
  const individualPlan = getValue('plan_selection.individual_plan');
  const individualCover = getValue('plan_selection.individual_cover');
  
  if (individualPlan === true && individualCover) {
    try {
      individualPremium = calculateIndividualPremium(Number(individualCover));
    } catch (err) {
      errors.push((err as Error).message);
    }
  }
  
  // -------------------------------------------------------------------------
  // FAMILY PLAN
  // -------------------------------------------------------------------------
  const familyPlan = getValue('plan_selection.family_plan');
  const familyCover = getValue('plan_selection.family_cover');
  
  if (familyPlan === true && familyCover) {
    try {
      familyPremium = calculateFamilyPremium(Number(familyCover));
    } catch (err) {
      errors.push((err as Error).message);
    }
  }
  
  // -------------------------------------------------------------------------
  // PARENTS PLAN
  // -------------------------------------------------------------------------
  const parentsPlan = getValue('plan_selection.parents_plan');
  
  if (parentsPlan === true) {
    // Father
    const includeFather = getValue('parents_details.include_father');
    if (includeFather === true) {
      const fatherDob = getValue('parents_details.father_date_of_birth') as string | undefined;
      const fatherCover = getValue('parents_details.father_cover_amount');
      const fatherFirstName = getValue('parents_details.father_first_name') as string || 'Father';
      
      if (fatherDob && fatherCover) {
        try {
          const age = calculateAgeFromDOB(fatherDob);
          const ageBand = getParentAgeBand(age);
          const premium = calculateParentPremium(age, Number(fatherCover));
          parentsPremium += premium;
          parentsBreakdown.push({
            role: 'Father',
            name: fatherFirstName,
            age,
            ageBand,
            cover: Number(fatherCover),
            premium,
          });
        } catch (err) {
          errors.push(`Father: ${(err as Error).message}`);
        }
      }
    }
    
    // Mother
    const includeMother = getValue('parents_details.include_mother');
    if (includeMother === true) {
      const motherDob = getValue('parents_details.mother_date_of_birth') as string | undefined;
      const motherCover = getValue('parents_details.mother_cover_amount');
      const motherFirstName = getValue('parents_details.mother_first_name') as string || 'Mother';
      
      if (motherDob && motherCover) {
        try {
          const age = calculateAgeFromDOB(motherDob);
          const ageBand = getParentAgeBand(age);
          const premium = calculateParentPremium(age, Number(motherCover));
          parentsPremium += premium;
          parentsBreakdown.push({
            role: 'Mother',
            name: motherFirstName,
            age,
            ageBand,
            cover: Number(motherCover),
            premium,
          });
        } catch (err) {
          errors.push(`Mother: ${(err as Error).message}`);
        }
      }
    }
    
    // Father-in-Law
    const includeFatherInLaw = getValue('parents_details.include_father_in_law');
    if (includeFatherInLaw === true) {
      const filDob = getValue('parents_details.father_in_law_date_of_birth') as string | undefined;
      const filCover = getValue('parents_details.father_in_law_cover_amount');
      const filFirstName = getValue('parents_details.father_in_law_first_name') as string || 'Father-in-Law';
      
      if (filDob && filCover) {
        try {
          const age = calculateAgeFromDOB(filDob);
          const ageBand = getParentAgeBand(age);
          const premium = calculateParentPremium(age, Number(filCover));
          parentsPremium += premium;
          parentsBreakdown.push({
            role: 'Father-in-Law',
            name: filFirstName,
            age,
            ageBand,
            cover: Number(filCover),
            premium,
          });
        } catch (err) {
          errors.push(`Father-in-Law: ${(err as Error).message}`);
        }
      }
    }
    
    // Mother-in-Law
    const includeMotherInLaw = getValue('parents_details.include_mother_in_law');
    if (includeMotherInLaw === true) {
      const milDob = getValue('parents_details.mother_in_law_date_of_birth') as string | undefined;
      const milCover = getValue('parents_details.mother_in_law_cover_amount');
      const milFirstName = getValue('parents_details.mother_in_law_first_name') as string || 'Mother-in-Law';
      
      if (milDob && milCover) {
        try {
          const age = calculateAgeFromDOB(milDob);
          const ageBand = getParentAgeBand(age);
          const premium = calculateParentPremium(age, Number(milCover));
          parentsPremium += premium;
          parentsBreakdown.push({
            role: 'Mother-in-Law',
            name: milFirstName,
            age,
            ageBand,
            cover: Number(milCover),
            premium,
          });
        } catch (err) {
          errors.push(`Mother-in-Law: ${(err as Error).message}`);
        }
      }
    }
  }
  
  // -------------------------------------------------------------------------
  // EXTENDED FAMILY PLAN
  // -------------------------------------------------------------------------
  const extendedPlan = getValue('plan_selection.extended_plan');
  
  if (extendedPlan === true) {
    const extendedMembers = getValue('extended_members') as Array<Record<string, unknown>> | undefined;
    
    if (extendedMembers && Array.isArray(extendedMembers)) {
      for (let i = 0; i < extendedMembers.length; i++) {
        const member = extendedMembers[i];
        if (!member) continue;
        
        const memberDob = member.date_of_birth as string | undefined;
        const memberCover = member.cover_amount;
        const memberFirstName = member.first_name as string || `Member ${i + 1}`;
        
        if (memberDob && memberCover) {
          try {
            const age = calculateAgeFromDOB(memberDob);
            const ageBand = getExtendedAgeBand(age);
            const premium = calculateExtendedMemberPremium(age, Number(memberCover));
            extendedPremium += premium;
            extendedBreakdown.push({
              name: memberFirstName,
              age,
              ageBand,
              cover: Number(memberCover),
              premium,
            });
          } catch (err) {
            errors.push(`Extended Member ${i + 1}: ${(err as Error).message}`);
          }
        }
      }
    }
  }
  
  // Calculate total
  const totalMonthlyPremium = individualPremium + familyPremium + parentsPremium + extendedPremium;
  
  return {
    individualPremium,
    familyPremium,
    parentsPremium,
    parentsBreakdown,
    extendedPremium,
    extendedBreakdown,
    totalMonthlyPremium,
    errors,
  };
}

/**
 * Validate that the provided premium matches the calculated premium
 * @param formData - Form data with all selections
 * @param providedPremium - Premium value from the form
 * @param tolerance - Allowed difference (default 0.01 for rounding)
 * @returns Validation result with errors if any
 */
export function validatePremium(
  formData: Record<string, unknown>,
  providedPremium: number,
  tolerance: number = 0.01
): { valid: boolean; calculatedPremium: number; errors: string[] } {
  const breakdown = calculateTotalPremium(formData);
  const diff = Math.abs(breakdown.totalMonthlyPremium - providedPremium);
  
  const errors = [...breakdown.errors];
  
  if (diff > tolerance) {
    errors.push(
      `Premium mismatch: provided N$${providedPremium.toFixed(2)}, calculated N$${breakdown.totalMonthlyPremium.toFixed(2)}`
    );
  }
  
  return {
    valid: errors.length === 0,
    calculatedPremium: breakdown.totalMonthlyPremium,
    errors,
  };
}

