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
 */
export function calculateAverageIncome(largestCredits: MonthlyCredit[]): number {
  if (largestCredits.length === 0) return 0;
  
  const total = largestCredits.reduce((sum, credit) => sum + credit.amount, 0);
  return total / largestCredits.length;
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
} {
  // Parse transactions
  const { bankType, transactions } = parseTransactionsAuto(tableBlocks, bankNameHint, queryResults);
  
  // Extract credits
  const credits = extractCredits(transactions);
  
  // Group by month
  const creditsByMonth = groupCreditsByMonth(credits);
  
  // Find largest per month
  const largestCreditsPerMonth = findLargestCreditPerMonth(creditsByMonth);
  
  // Calculate average
  const averageIncome = calculateAverageIncome(largestCreditsPerMonth);
  
  return {
    bankType,
    transactions,
    credits,
    creditsByMonth,
    largestCreditsPerMonth,
    averageIncome,
  };
}

