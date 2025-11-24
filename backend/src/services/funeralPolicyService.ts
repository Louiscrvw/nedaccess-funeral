/**
 * Funeral Policy Service
 * Handles policy splitting logic for Funeral Cover applications to comply with regulatory limits
 */

export interface PolicySplit {
  totalPolicies: number;
  policies: Array<{
    amount: number;
    planType: string;
  }>;
  breakdown: string;
}

/**
 * Calculate how to split a total cover amount into multiple policies
 * to comply with per-policy and total limits
 * 
 * @param totalAmount - Total cover amount requested
 * @param planType - Type of plan (individual, family, or extended)
 * @returns PolicySplit object with policy breakdown
 */
export function calculatePolicySplit(
  totalAmount: number, 
  planType: 'individual' | 'family' | 'extended'
): PolicySplit {
  // Regulatory limits
  const maxPerPolicy = planType === 'extended' ? 20000 : 30000;
  const maxTotal = 75000;
  
  // Validation
  if (totalAmount > maxTotal) {
    throw new Error(`Total cover cannot exceed N$${maxTotal.toLocaleString()}`);
  }
  
  if (totalAmount <= 0) {
    throw new Error('Cover amount must be positive');
  }
  
  // Calculate split
  const fullPolicies = Math.floor(totalAmount / maxPerPolicy);
  const remainder = totalAmount % maxPerPolicy;
  
  const policies: Array<{ amount: number; planType: string }> = [];
  
  // Add full policies (at maximum amount)
  for (let i = 0; i < fullPolicies; i++) {
    policies.push({ amount: maxPerPolicy, planType });
  }
  
  // Add remainder policy if exists
  if (remainder > 0) {
    policies.push({ amount: remainder, planType });
  }
  
  // Generate breakdown string for display
  const breakdown = policies
    .map((p, idx) => `Policy ${idx + 1}: N$${p.amount.toLocaleString()}`)
    .join('; ');
  
  return {
    totalPolicies: policies.length,
    policies,
    breakdown
  };
}

/**
 * Generate policy numbers for a set of policies
 * 
 * @param count - Number of policies to generate numbers for
 * @param prefix - Optional prefix for policy numbers (default: 'FC')
 * @returns Array of unique policy numbers
 */
export function generatePolicyNumbers(count: number, prefix: string = 'FC'): string[] {
  const timestamp = Date.now();
  const policyNumbers: string[] = [];
  
  for (let i = 0; i < count; i++) {
    policyNumbers.push(`${prefix}-${timestamp}-${i + 1}`);
  }
  
  return policyNumbers;
}

