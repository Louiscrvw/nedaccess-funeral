/**
 * Bank Statement Parser Service
 * 
 * Core service for parsing bank statements using Textract table extraction.
 * Routes to bank-specific parsers based on detected bank.
 */

import {
  identifyBank,
  parseTransactions,
  parseTransactionsAuto,
  type BankType,
  type BankStatementTransaction,
  type MonthlyCredit,
  type ParsedBankStatement,
} from './parsers/bankStatements';

export { identifyBank, parseTransactions, parseTransactionsAuto };
export type { BankType, BankStatementTransaction, MonthlyCredit, ParsedBankStatement };

/**
 * Extract all credit transactions from parsed transactions
 */
export function extractCredits(
  transactions: BankStatementTransaction[]
): BankStatementTransaction[] {
  return transactions.filter(t => t.type === 'credit');
}

/**
 * Group credit transactions by month (YYYY-MM format)
 */
export function groupCreditsByMonth(
  credits: BankStatementTransaction[]
): Map<string, BankStatementTransaction[]> {
  const grouped = new Map<string, BankStatementTransaction[]>();
  
  for (const credit of credits) {
    const monthKey = `${credit.date.getFullYear()}-${String(credit.date.getMonth() + 1).padStart(2, '0')}`;
    
    if (!grouped.has(monthKey)) {
      grouped.set(monthKey, []);
    }
    const monthCredits = grouped.get(monthKey);
    if (monthCredits) {
      monthCredits.push(credit);
    }
  }
  
  return grouped;
}

/**
 * Find the largest credit transaction for each month
 * This is assumed to be the salary/main income
 */
export function findLargestCreditPerMonth(
  groupedCredits: Map<string, BankStatementTransaction[]>
): MonthlyCredit[] {
  const largestCredits: MonthlyCredit[] = [];
  
  for (const [month, credits] of groupedCredits) {
    if (credits.length === 0) continue;
    
    // Sort by amount descending
    const sorted = [...credits].sort((a, b) => b.amount - a.amount);
    const largest = sorted[0];
    
    if (largest) {
      largestCredits.push({
        month,
        amount: largest.amount,
        date: largest.date,
        description: largest.description,
      });
    }
  }
  
  // Sort by month
  largestCredits.sort((a, b) => a.month.localeCompare(b.month));
  
  return largestCredits;
}

/**
 * Calculate average income from largest monthly credits
 * Uses weighted average to handle outlier months (e.g., bonuses)
 * Outliers (>10% above median) receive 0.5 weight, regular months receive 1.0 weight
 */
export function calculateAverageIncome(
  largestCredits: MonthlyCredit[],
  useWeightedAverage: boolean = true
): { average: number; outliers?: MonthlyCredit[] } {
  if (largestCredits.length === 0) return { average: 0 };
  
  if (!useWeightedAverage || largestCredits.length < 2) {
    // Simple average for small datasets
    const total = largestCredits.reduce((sum, credit) => sum + credit.amount, 0);
    return { average: total / largestCredits.length };
  }
  
  // Calculate median
  const amounts = [...largestCredits].map(c => c.amount).sort((a, b) => a - b);
  const medianValue = amounts.length % 2 === 0
    ? ((amounts[amounts.length / 2 - 1] ?? 0) + (amounts[amounts.length / 2] ?? 0)) / 2
    : (amounts[Math.floor(amounts.length / 2)] ?? 0);
  
  // Safety check for median
  if (medianValue === 0) {
    // Fallback to simple average if median calculation fails
    const total = largestCredits.reduce((sum, credit) => sum + credit.amount, 0);
    return { average: total / largestCredits.length };
  }
  
  // Identify outliers (>10% above median)
  const outliers: MonthlyCredit[] = [];
  
  for (const credit of largestCredits) {
    if (credit.amount > medianValue * 1.10) {
      outliers.push(credit);
    }
  }
  
  // Calculate weighted average
  let weightedSum = 0;
  let totalWeight = 0;
  
  for (const credit of largestCredits) {
    const weight = credit.amount > medianValue * 1.10 ? 0.5 : 1.0;
    weightedSum += credit.amount * weight;
    totalWeight += weight;
  }
  
  const average = totalWeight > 0 ? weightedSum / totalWeight : 0;
  return outliers.length > 0 ? { average, outliers } : { average };
}

/**
 * Calculate average income for commission-based earners.
 *
 * Algorithm:
 *   1. Sort months by amount (ascending)
 *   2. Remove the single lowest and single highest month
 *   3. Apply 80% factor to each remaining month
 *   4. Return the average of those adjusted figures
 *
 * Falls back to a simple average when fewer than 3 months are available
 * (not enough data to meaningfully strip the extremes).
 */
export function calculateCommissionIncome(largestCredits: MonthlyCredit[]): {
  average: number;
  adjustedMonths: Array<{ month: string; rawAmount: number; adjustedAmount: number }>;
  removedHighest: MonthlyCredit | null;
  removedLowest: MonthlyCredit | null;
} {
  if (largestCredits.length === 0) {
    return { average: 0, adjustedMonths: [], removedHighest: null, removedLowest: null };
  }

  if (largestCredits.length < 3) {
    // Not enough months to strip extremes — use simple average as fallback
    const total = largestCredits.reduce((sum, c) => sum + c.amount, 0);
    return {
      average: total / largestCredits.length,
      adjustedMonths: largestCredits.map(c => ({
        month: c.month,
        rawAmount: c.amount,
        adjustedAmount: c.amount,
      })),
      removedHighest: null,
      removedLowest: null,
    };
  }

  // Sort by amount ascending to easily identify min and max
  const sorted = [...largestCredits].sort((a, b) => a.amount - b.amount);

  const removedLowest = sorted[0]!;
  const removedHighest = sorted[sorted.length - 1]!;

  // Middle months (everything except first and last in sorted order)
  const middle = sorted.slice(1, sorted.length - 1);

  // Apply 80% factor to each remaining month
  const adjustedMonths = middle.map(c => ({
    month: c.month,
    rawAmount: c.amount,
    adjustedAmount: Math.round(c.amount * 0.8 * 100) / 100,
  }));

  const average =
    adjustedMonths.length > 0
      ? adjustedMonths.reduce((sum, m) => sum + m.adjustedAmount, 0) / adjustedMonths.length
      : 0;

  return {
    average: Math.round(average * 100) / 100,
    adjustedMonths,
    removedHighest,
    removedLowest,
  };
}

/**
 * Calculate variance percentage between two amounts
 */
export function calculateVariance(declared: number, extracted: number): number {
  if (declared === 0) return extracted === 0 ? 0 : 100;
  
  const variance = Math.abs(declared - extracted) / declared * 100;
  return Math.round(variance * 100) / 100; // Round to 2 decimal places
}

/**
 * Simple name matching with similarity score
 * Returns a score from 0 to 1 where 1 is exact match
 */
export function compareNames(name1: string, name2: string): { match: boolean; similarity: number } {
  if (!name1 || !name2) {
    return { match: false, similarity: 0 };
  }
  
  // Normalize names
  const normalize = (name: string) => 
    name.toLowerCase()
      .replace(/[^a-z\s]/g, '') // Remove non-letters
      .replace(/\s+/g, ' ')     // Normalize whitespace
      .trim();
  
  const n1 = normalize(name1);
  const n2 = normalize(name2);
  
  // Exact match
  if (n1 === n2) {
    return { match: true, similarity: 1 };
  }
  
  // Split into words
  const words1 = new Set(n1.split(' ').filter(w => w.length > 1));
  const words2 = new Set(n2.split(' ').filter(w => w.length > 1));
  
  // Check for common words
  const common = new Set([...words1].filter(w => words2.has(w)));
  
  // Calculate Jaccard similarity
  const union = new Set([...words1, ...words2]);
  const similarity = union.size > 0 ? common.size / union.size : 0;
  
  // Consider a match if at least 50% of words match
  const match = similarity >= 0.5;
  
  return { match, similarity: Math.round(similarity * 100) / 100 };
}

/**
 * Validate statement period coverage
 * Returns true if statement covers required months
 */
export function validateStatementPeriod(
  transactions: BankStatementTransaction[],
  requiredMonths: number
): { valid: boolean; actualMonths: number; message?: string } {
  if (transactions.length === 0) {
    return { valid: false, actualMonths: 0, message: 'No transactions found' };
  }
  
  // Get date range
  const dates = transactions.map(t => t.date.getTime());
  const minDate = new Date(Math.min(...dates));
  const maxDate = new Date(Math.max(...dates));
  
  // Calculate months covered
  const monthsDiff = 
    (maxDate.getFullYear() - minDate.getFullYear()) * 12 +
    (maxDate.getMonth() - minDate.getMonth()) + 1;
  
  const valid = monthsDiff >= requiredMonths;
  
  return {
    valid,
    actualMonths: monthsDiff,
    ...(valid ? {} : { message: `Statement covers ${monthsDiff} months, but ${requiredMonths} months required` }),
  };
}

/**
 * Validate statement recency - ensures statements are not too old
 * Checks that the latest transaction is within the last 3 months
 */
export function validateStatementRecency(
  transactions: BankStatementTransaction[]
): { valid: boolean; message?: string } {
  if (transactions.length === 0) {
    return { valid: false, message: 'No transactions found' };
  }
  
  const maxDate = new Date(Math.max(...transactions.map(t => t.date.getTime())));
  const now = new Date();
  const threeMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 3, 1);
  
  if (maxDate < threeMonthsAgo) {
    const monthsOld = Math.floor((now.getTime() - maxDate.getTime()) / (1000 * 60 * 60 * 24 * 30));
    return { 
      valid: false, 
      message: `Statement is too old: latest transaction is ${monthsOld} months old (must be within last 3 months)` 
    };
  }
  
  return { valid: true };
}

/**
 * Main parsing function - combines all steps
 */
export function parseBankStatementForVerification(
  tableBlocks: any[],
  bankNameHint?: string,
  queryResults?: Record<string, any>
): {
  bankType: BankType;
  transactions: BankStatementTransaction[];
  credits: BankStatementTransaction[];
  creditsByMonth: Map<string, BankStatementTransaction[]>;
  largestCreditsPerMonth: MonthlyCredit[];
  averageIncome: number;
  outlierMonths?: MonthlyCredit[];
} {
  // Parse transactions
  const { bankType, transactions } = parseTransactionsAuto(tableBlocks, bankNameHint, queryResults);
  
  // Extract credits
  const credits = extractCredits(transactions);
  
  // Group by month
  const creditsByMonth = groupCreditsByMonth(credits);
  
  // Find largest per month
  const largestCreditsPerMonth = findLargestCreditPerMonth(creditsByMonth);
  
  // Calculate weighted average (handles outliers like bonuses)
  const { average: averageIncome, outliers } = calculateAverageIncome(largestCreditsPerMonth, true);
  
  return {
    bankType,
    transactions,
    credits,
    creditsByMonth,
    largestCreditsPerMonth,
    averageIncome,
    ...(outliers ? { outlierMonths: outliers } : {}),
  };
}

