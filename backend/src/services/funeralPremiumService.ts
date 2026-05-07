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
    const overallCover = getValue('parents_details.overall_cover_amount');

    const parentDefs = [
      { key: 'father',        role: 'Father' },
      { key: 'mother',        role: 'Mother' },
      { key: 'father_in_law', role: 'Father-in-Law' },
      { key: 'mother_in_law', role: 'Mother-in-Law' },
    ];

    // Collect included parents with their ages
    const includedParents: Array<{ role: string; name: string; age: number; ageBand: ParentAgeBand }> = [];

    for (const { key, role } of parentDefs) {
      const include = getValue(`parents_details.include_${key}`);
      if (include !== true) continue;

      const dob = getValue(`parents_details.${key}_date_of_birth`) as string | undefined;
      const firstName = getValue(`parents_details.${key}_first_name`) as string || role;

      if (dob) {
        const age = calculateAgeFromDOB(dob);
        if (age > 74) {
          errors.push(`${role} age (${age}) exceeds maximum of 74 years`);
        } else {
          includedParents.push({ role, name: firstName, age, ageBand: getParentAgeBand(age) });
        }
      }
    }

    if (overallCover && includedParents.length > 0) {
      const totalCover = Number(overallCover);
      let remainingCover = totalCover;
      let parentIndex = 0;

      // Generate policies of up to N$30,000 each, cycling through included parents.
      // e.g. 75,000 with 1 parent → 3 policies (30k + 30k + 15k).
      while (remainingCover > 0) {
        const parent = includedParents[parentIndex % includedParents.length]!;
        const policyCover = Math.min(remainingCover, MAX_COVER_PER_POLICY_STANDARD);

        // Round down to the nearest valid cover amount
        let closestCover: number = VALID_COVER_AMOUNTS_STANDARD[0]!;
        for (const validCover of VALID_COVER_AMOUNTS_STANDARD) {
          if (validCover <= policyCover) closestCover = validCover;
        }

        try {
          const premium = calculateParentPremium(parent.age, closestCover);
          parentsPremium += premium;
          parentsBreakdown.push({
            role: parent.role,
            name: parent.name,
            age: parent.age,
            ageBand: parent.ageBand,
            cover: closestCover,
            premium,
          });
          remainingCover -= closestCover;
        } catch (err) {
          errors.push(`${parent.role}: ${(err as Error).message}`);
          break;
        }

        parentIndex++;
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
            // Split cover into policies of max N$20,000 each (same pattern as parents plan).
            // A member with 40,000 cover produces 2 policies (20k + 20k).
            let remainingCover = Number(memberCover);
            while (remainingCover > 0) {
              const policyCover = Math.min(remainingCover, MAX_COVER_PER_POLICY_EXTENDED);
              let closestCover: number = VALID_COVER_AMOUNTS_EXTENDED[0]!;
              for (const validCover of VALID_COVER_AMOUNTS_EXTENDED) {
                if (validCover <= policyCover) closestCover = validCover;
              }
              const premium = calculateExtendedMemberPremium(age, closestCover);
              extendedPremium += premium;
              extendedBreakdown.push({
                name: memberFirstName,
                age,
                ageBand,
                cover: closestCover,
                premium,
              });
              remainingCover -= closestCover;
            }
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

