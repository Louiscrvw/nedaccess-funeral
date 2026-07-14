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
 * Maximum variance_percent value that fits in the DB column (DECIMAL(9,2)).
 * Used as the clamped ceiling when a data anomaly produces an out-of-range value.
 */
export const MAX_STORABLE_VARIANCE_PERCENT = 9999999.99;

/**
 * Clamp a variance percentage to a value that is safe to store in
 * income_verifications.variance_percent (DECIMAL(9,2)).
 *
 * Returns the clamped value and a flag indicating whether clamping occurred.
 * When wasClamped is true the caller should add a visible flag to the
 * verification record so reviewers know the figure is not a real measurement.
 */
export function clampVarianceForStorage(variance: number): { value: number; wasClamped: boolean } {
  if (!Number.isFinite(variance) || Math.abs(variance) > MAX_STORABLE_VARIANCE_PERCENT) {
    return {
      value: variance >= 0 ? MAX_STORABLE_VARIANCE_PERCENT : -MAX_STORABLE_VARIANCE_PERCENT,
      wasClamped: true,
    };
  }
  return { value: variance, wasClamped: false };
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
 * Filter out months that are not fully covered by the statement period.
 *
 * A month is considered partial when the statement ends before the last calendar
 * day of that month.  The statement end date is the latest transaction date across
 * ALL transactions (not just credits).  Partial months typically appear at the end
 * of the statement when a customer uploads mid-month (e.g. July 11 — July is
 * still running, so there may be no salary credit yet, and including it would
 * skew the average downward).
 *
 * Returns:
 *   complete  — months with full data; use these for the income average
 *   partial   — months to exclude from the average (surfaced as INFO flags)
 */
export function filterIncompleteMonths(
  largestCredits: MonthlyCredit[],
  allTransactions: BankStatementTransaction[],
): { complete: MonthlyCredit[]; partial: MonthlyCredit[] } {
  if (largestCredits.length === 0 || allTransactions.length === 0) {
    return { complete: largestCredits, partial: [] };
  }

  const statementEndDate = new Date(Math.max(...allTransactions.map(t => t.date.getTime())));

  const complete: MonthlyCredit[] = [];
  const partial: MonthlyCredit[] = [];

  for (const credit of largestCredits) {
    const [yearStr, monthStr] = credit.month.split('-');
    const year  = parseInt(yearStr  ?? '2000', 10);
    const month = parseInt(monthStr ?? '1',    10) - 1; // 0-indexed
    // Last calendar day of this month: day 0 of next month
    const lastDayOfMonth = new Date(year, month + 1, 0);

    if (statementEndDate < lastDayOfMonth) {
      partial.push(credit);
    } else {
      complete.push(credit);
    }
  }

  return { complete, partial };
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
  partialMonths?: MonthlyCredit[];
} {
  // Parse transactions
  const { bankType, transactions } = parseTransactionsAuto(tableBlocks, bankNameHint, queryResults);
  
  // Extract credits
  const credits = extractCredits(transactions);
  
  // Group by month
  const creditsByMonth = groupCreditsByMonth(credits);
  
  // Find largest per month (all months, including partial)
  const allMonthlyCredits = findLargestCreditPerMonth(creditsByMonth);

  // Remove partial months (month not yet ended when statement was cut) from averaging
  const { complete: largestCreditsPerMonth, partial: partialMonths } =
    filterIncompleteMonths(allMonthlyCredits, transactions);
  
  // Calculate weighted average (handles outliers like bonuses)
  const { average: averageIncome, outliers } = calculateAverageIncome(largestCreditsPerMonth, true);
  
  return {
    bankType,
    transactions,
    credits,
    creditsByMonth,
    largestCreditsPerMonth,
    averageIncome,
    ...(outliers      ? { outlierMonths: outliers }         : {}),
    ...(partialMonths?.length ? { partialMonths }           : {}),
  };
}

/**
 * Keywords that mark the start of a transaction-table header row across all
 * supported banks.  When a LINE block contains ALL tokens in any one group,
 * it is treated as the column-header row and everything after it is excluded
 * from the name-search scan.
 */
const TABLE_HEADER_KEYWORD_GROUPS: string[][] = [
  ['date', 'debit', 'credit'],
  ['date', 'description', 'balance'],
  ['date', 'detail', 'balance'],
  ['date', 'transaction', 'balance'],
  ['datum', 'debiet', 'krediet'],
  ['tran', 'code', 'description'],
  ['tran', 'code', 'balance'],
];

/**
 * Scan the header region of raw Textract LINE blocks for text that closely
 * matches the declared account-holder name.
 *
 * Used as a fallback when the Textract QUERIES `account_holder` answer is
 * empty (which happens when the name is printed in an unlabeled two-column
 * header block, so Textract's query engine finds no labeled answer to associate
 * with the question — while the OCR text itself is perfectly correct).
 *
 * Strategy:
 *   1. Collect all LINE blocks from the full block set.
 *   2. Locate the first LINE whose normalised text contains all tokens from any
 *      of the TABLE_HEADER_KEYWORD_GROUPS — that marks the start of the
 *      transaction table and is the search boundary.
 *   3. If no boundary is found, cap the search to the first 40 LINE blocks.
 *   4. For each LINE in the header window, run compareNames() and keep the
 *      best candidate that meets the ≥50% Jaccard threshold.
 *
 * Returns null when no candidate meets the threshold.
 */
export function findNameInRawBlocks(
  blocks: any[],
  declaredName: string,
): { text: string; similarity: number } | null {
  if (!blocks || blocks.length === 0 || !declaredName) return null;

  const lineBlocks = blocks.filter((b: any) => b.BlockType === 'LINE' && typeof b.Text === 'string');

  // Find the boundary — the first line that looks like a transaction-table header
  let boundaryIdx = lineBlocks.length; // default: no boundary found
  for (let i = 0; i < lineBlocks.length; i++) {
    const lower = (lineBlocks[i].Text as string).toLowerCase();
    const isHeader = TABLE_HEADER_KEYWORD_GROUPS.some(group =>
      group.every(kw => lower.includes(kw))
    );
    if (isHeader) {
      boundaryIdx = i;
      break;
    }
  }

  // Safety cap if no header boundary was detected
  const searchLimit = Math.min(boundaryIdx, 40);

  let bestMatch: { text: string; similarity: number } | null = null;

  for (let i = 0; i < searchLimit; i++) {
    const lineText = lineBlocks[i].Text as string;
    const result = compareNames(declaredName, lineText);
    if (result.match && result.similarity > (bestMatch?.similarity ?? 0)) {
      bestMatch = { text: lineText, similarity: result.similarity };
    }
  }

  return bestMatch;
}

