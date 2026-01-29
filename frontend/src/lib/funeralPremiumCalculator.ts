/**
 * Funeral Premium Calculator
 * Frontend implementation for real-time premium calculation
 * Mirrors backend/src/services/funeralPremiumService.ts
 */

// ============================================================================
// TYPES
// ============================================================================

export type ParentAgeBand = 'PARENT_LT_64' | 'PARENT_64_TO_74';
export type ExtendedAgeBand = 'EXT_LT_19' | 'EXT_20_TO_64' | 'EXT_65_TO_74';

export interface ParentBreakdownItem {
  role: string;
  name: string;
  age: number;
  ageBand: ParentAgeBand;
  ageBandLabel: string;
  cover: number;
  premium: number;
}

export interface ExtendedBreakdownItem {
  name: string;
  age: number;
  ageBand: ExtendedAgeBand;
  ageBandLabel: string;
  cover: number;
  premium: number;
}

export interface PremiumBreakdown {
  individualPremium: number;
  familyPremium: number;
  parentsPremium: number;
  parentsBreakdown: ParentBreakdownItem[];
  parentsBreakdownText: string;
  extendedPremium: number;
  extendedBreakdown: ExtendedBreakdownItem[];
  extendedBreakdownText: string;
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

// Age band labels for display
export const PARENT_AGE_BAND_LABELS: Record<ParentAgeBand, string> = {
  PARENT_LT_64: 'Under 64 years',
  PARENT_64_TO_74: '64-74 years',
};

export const EXTENDED_AGE_BAND_LABELS: Record<ExtendedAgeBand, string> = {
  EXT_LT_19: 'Under 19 years',
  EXT_20_TO_64: '20-64 years',
  EXT_65_TO_74: '65-74 years',
};

// ============================================================================
// AGE CALCULATION FUNCTIONS
// ============================================================================

/**
 * Calculate age from date of birth
 */
export function calculateAgeFromDOB(dob: Date | string): number {
  const birthDate = typeof dob === 'string' ? new Date(dob) : dob;
  const today = new Date();
  
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDiff = today.getMonth() - birthDate.getMonth();
  
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
    age--;
  }
  
  return age;
}

/**
 * Get parent age band based on age
 */
export function getParentAgeBand(age: number): ParentAgeBand {
  if (age < 64) {
    return 'PARENT_LT_64';
  }
  return 'PARENT_64_TO_74';
}

/**
 * Get extended family member age band based on age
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
 * Calculate individual plan premium with policy splitting for amounts > N$30,000
 */
export function calculateIndividualPremium(cover: number): number | null {
  // For amounts up to N$30,000, use direct lookup
  if (cover <= MAX_COVER_PER_POLICY_STANDARD) {
    const premium = INDIVIDUAL_PREMIUMS[cover];
    return premium ?? null;
  }
  
  // For amounts > N$30,000, split into multiple policies
  // Max N$30,000 per policy as per specification
  let remainingCover = cover;
  let totalPremium = 0;
  
  while (remainingCover > 0) {
    const policyCover = Math.min(remainingCover, MAX_COVER_PER_POLICY_STANDARD);
    
    // Find the closest valid cover amount for this policy
    let closestCover = 5000; // Start with minimum
    for (const validCover of VALID_COVER_AMOUNTS_STANDARD) {
      if (validCover <= policyCover) {
        closestCover = validCover;
      }
    }
    
    const policyPremium = INDIVIDUAL_PREMIUMS[closestCover];
    if (!policyPremium) {
      return null; // Invalid cover amount
    }
    
    totalPremium += policyPremium;
    remainingCover -= closestCover;
  }
  
  return totalPremium;
}

/**
 * Calculate family plan premium with policy splitting for amounts > N$30,000
 */
export function calculateFamilyPremium(cover: number): number | null {
  // For amounts up to N$30,000, use direct lookup
  if (cover <= MAX_COVER_PER_POLICY_STANDARD) {
    const premium = FAMILY_PREMIUMS[cover];
    return premium ?? null;
  }
  
  // For amounts > N$30,000, split into multiple policies
  let remainingCover = cover;
  let totalPremium = 0;
  
  while (remainingCover > 0) {
    const policyCover = Math.min(remainingCover, MAX_COVER_PER_POLICY_STANDARD);
    
    // Find the closest valid cover amount for this policy
    let closestCover = 5000;
    for (const validCover of VALID_COVER_AMOUNTS_STANDARD) {
      if (validCover <= policyCover) {
        closestCover = validCover;
      }
    }
    
    const policyPremium = FAMILY_PREMIUMS[closestCover];
    if (!policyPremium) {
      return null;
    }
    
    totalPremium += policyPremium;
    remainingCover -= closestCover;
  }
  
  return totalPremium;
}

/**
 * Calculate parent premium based on age and cover
 */
export function calculateParentPremium(age: number, cover: number): number | null {
  if (age > 74) {
    return null;
  }
  
  const ageBand = getParentAgeBand(age);
  const premiumTable = PARENT_PREMIUMS[ageBand];
  return premiumTable[cover] ?? null;
}

/**
 * Calculate extended family member premium based on age and cover
 */
export function calculateExtendedMemberPremium(age: number, cover: number): number | null {
  if (age > 74) {
    return null;
  }
  
  const ageBand = getExtendedAgeBand(age);
  const premiumTable = EXTENDED_PREMIUMS[ageBand];
  return premiumTable[cover] ?? null;
}

// ============================================================================
// TOTAL PREMIUM CALCULATION
// ============================================================================

/**
 * Calculate total premium from form data
 * This function works with the sectionDataMap structure from AgentApplicationWizardPage
 */
export function calculateTotalPremium(
  sectionDataMap: Record<string, Record<string, unknown>>
): PremiumBreakdown {
  const errors: string[] = [];
  let individualPremium = 0;
  let familyPremium = 0;
  let parentsPremium = 0;
  let extendedPremium = 0;
  
  const parentsBreakdown: ParentBreakdownItem[] = [];
  const extendedBreakdown: ExtendedBreakdownItem[] = [];
  
  // Helper to get value from section data
  const getValue = (sectionKey: string, fieldKey: string): unknown => {
    return sectionDataMap[sectionKey]?.[fieldKey];
  };
  
  // Helper to check if a value is truthy (handles boolean, string, or checkbox values)
  const isTruthy = (value: unknown): boolean => {
    return value === true || value === 'true' || value === 'yes' || value === 'Yes';
  };
  
  // -------------------------------------------------------------------------
  // INDIVIDUAL PLAN
  // -------------------------------------------------------------------------
  const individualPlan = getValue('plan_selection', 'individual_plan');
  const individualCover = getValue('plan_selection', 'individual_cover');
  
  if (isTruthy(individualPlan) && individualCover) {
    const premium = calculateIndividualPremium(Number(individualCover));
    if (premium !== null) {
      individualPremium = premium;
    } else {
      errors.push(`Invalid Individual plan cover amount: N$${individualCover}`);
    }
  }
  
  // -------------------------------------------------------------------------
  // FAMILY PLAN
  // -------------------------------------------------------------------------
  const familyPlan = getValue('plan_selection', 'family_plan');
  const familyCover = getValue('plan_selection', 'family_cover');
  
  if (isTruthy(familyPlan) && familyCover) {
    const premium = calculateFamilyPremium(Number(familyCover));
    if (premium !== null) {
      familyPremium = premium;
    } else {
      errors.push(`Invalid Family plan cover amount: N$${familyCover}`);
    }
  }
  
  // -------------------------------------------------------------------------
  // PARENTS PLAN
  // -------------------------------------------------------------------------
  const parentsPlan = getValue('plan_selection', 'parents_plan');
  
  if (isTruthy(parentsPlan)) {
    const parentsData = sectionDataMap['parents_details'] || {};
    const overallCover = parentsData['overall_cover_amount'];
    
    // Process each parent type
    const parentTypes = [
      { key: 'father', role: 'Father' },
      { key: 'mother', role: 'Mother' },
      { key: 'father_in_law', role: 'Father-in-Law' },
      { key: 'mother_in_law', role: 'Mother-in-Law' },
    ];
    
    // Collect included parents with their details
    const includedParents: Array<{ key: string; role: string; dob: string; firstName: string; age: number }> = [];
    
    for (const { key, role } of parentTypes) {
      const include = parentsData[`include_${key}`];
      if (isTruthy(include)) {
        const dob = parentsData[`${key}_date_of_birth`] as string | undefined;
        const firstName = parentsData[`${key}_first_name`] as string || role;
        
        if (dob) {
          const age = calculateAgeFromDOB(dob);
          
          if (age > 74) {
            errors.push(`${role} age (${age}) exceeds maximum of 74 years`);
          } else {
            includedParents.push({ key, role, dob, firstName, age });
          }
        }
      }
    }
    
    // If we have an overall cover amount, split it among included parents
    if (overallCover && includedParents.length > 0) {
      const totalCover = Number(overallCover);
      let remainingCover = totalCover;
      
      // Split cover among parents (up to N$30,000 per parent/policy)
      // This mirrors the backend policy generation logic
      for (const parent of includedParents) {
        if (remainingCover <= 0) break;
        
        // Calculate this parent's share (split evenly, capped at policy max)
        const idealShare = Math.ceil(remainingCover / (includedParents.length - includedParents.indexOf(parent)));
        const parentCover = Math.min(idealShare, MAX_COVER_PER_POLICY_STANDARD);
        
        // Find closest valid cover amount
        let closestCover = 5000;
        for (const validCover of VALID_COVER_AMOUNTS_STANDARD) {
          if (validCover <= parentCover) {
            closestCover = validCover;
          }
        }
        
        const premium = calculateParentPremium(parent.age, closestCover);
        if (premium !== null) {
          parentsPremium += premium;
          const ageBand = getParentAgeBand(parent.age);
          parentsBreakdown.push({
            role: parent.role,
            name: parent.firstName,
            age: parent.age,
            ageBand,
            ageBandLabel: PARENT_AGE_BAND_LABELS[ageBand],
            cover: closestCover,
            premium,
          });
          
          remainingCover -= closestCover;
        } else {
          errors.push(`${parent.role}: Invalid cover amount N$${closestCover}`);
        }
      }
    } else {
      // Fallback: Try individual cover amounts per parent (legacy support)
      for (const { key, role } of parentTypes) {
        const include = parentsData[`include_${key}`];
        if (isTruthy(include)) {
          const dob = parentsData[`${key}_date_of_birth`] as string | undefined;
          const cover = parentsData[`${key}_cover_amount`];
          const firstName = parentsData[`${key}_first_name`] as string || role;
          
          if (dob && cover) {
            const age = calculateAgeFromDOB(dob);
            
            if (age <= 74) {
              const premium = calculateParentPremium(age, Number(cover));
              if (premium !== null) {
                parentsPremium += premium;
                const ageBand = getParentAgeBand(age);
                parentsBreakdown.push({
                  role,
                  name: firstName,
                  age,
                  ageBand,
                  ageBandLabel: PARENT_AGE_BAND_LABELS[ageBand],
                  cover: Number(cover),
                  premium,
                });
              }
            }
          }
        }
      }
    }
  }
  
  // -------------------------------------------------------------------------
  // EXTENDED FAMILY PLAN
  // -------------------------------------------------------------------------
  const extendedPlan = getValue('plan_selection', 'extended_plan');
  
  if (isTruthy(extendedPlan)) {
    const extendedMembers = sectionDataMap['extended_members'] as unknown;
    
    if (extendedMembers && Array.isArray(extendedMembers)) {
      for (let i = 0; i < extendedMembers.length; i++) {
        const member = extendedMembers[i] as Record<string, unknown> | undefined;
        if (!member) continue;
        
        const memberDob = member.date_of_birth as string | undefined;
        const memberCover = member.cover_amount;
        const memberFirstName = member.first_name as string || `Member ${i + 1}`;
        
        if (memberDob && memberCover) {
          const age = calculateAgeFromDOB(memberDob);
          
          if (age > 74) {
            errors.push(`Extended member ${memberFirstName} age (${age}) exceeds maximum of 74 years`);
          } else {
            const premium = calculateExtendedMemberPremium(age, Number(memberCover));
            if (premium !== null) {
              extendedPremium += premium;
              const ageBand = getExtendedAgeBand(age);
              extendedBreakdown.push({
                name: memberFirstName,
                age,
                ageBand,
                ageBandLabel: EXTENDED_AGE_BAND_LABELS[ageBand],
                cover: Number(memberCover),
                premium,
              });
            } else {
              errors.push(`Extended member ${memberFirstName}: Invalid cover amount N$${memberCover}`);
            }
          }
        }
      }
    }
  }
  
  // Generate breakdown texts
  const parentsBreakdownText = parentsBreakdown
    .map(p => `${p.role} (${p.ageBandLabel}): N$${p.premium.toFixed(2)}`)
    .join('; ');
  
  const extendedBreakdownText = extendedBreakdown
    .map(m => `${m.name} (${m.ageBandLabel}): N$${m.premium.toFixed(2)}`)
    .join('; ');
  
  // Calculate total
  const totalMonthlyPremium = individualPremium + familyPremium + parentsPremium + extendedPremium;
  
  return {
    individualPremium,
    familyPremium,
    parentsPremium,
    parentsBreakdown,
    parentsBreakdownText,
    extendedPremium,
    extendedBreakdown,
    extendedBreakdownText,
    totalMonthlyPremium,
    errors,
  };
}

/**
 * Format currency for display
 */
export function formatCurrency(amount: number): string {
  return `N$ ${amount.toFixed(2)}`;
}

