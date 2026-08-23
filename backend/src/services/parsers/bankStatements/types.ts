/**
 * Bank Statement Parser Types
 * 
 * Common interfaces used across all bank-specific parsers
 */

/**
 * How the transaction value was determined by the balance-continuity pass.
 *   parsed          — amount cell and ledger agree; value taken from amount cell.
 *   repaired        — amount cell was corrupted (separators mangled); amount
 *                     replaced by the ledger delta, confirmed by digit match.
 *   sign_corrected  — credit/debit type was flipped; amount is correct.
 *   ledger_gap      — no row could explain the balance movement; synthesized
 *                     from the delta.  Excluded from income selection.
 */
export type TransactionOrigin = 'parsed' | 'repaired' | 'sign_corrected' | 'ledger_gap';

export interface BankStatementTransaction {
  date: Date;
  description: string;
  amount: number;
  type: 'credit' | 'debit';
  balance?: number;
  reference?: string;
  /** Set by the balance-continuity pass. Undefined on rows that bypassed it. */
  origin?: TransactionOrigin;
  /**
   * True when the amount normaliser was uncertain about the separator role.
   * The balance-continuity pass uses this to prioritise ledger validation.
   */
  ambiguousAmount?: boolean;
}

export interface ParsedBankStatement {
  bank: string;
  accountHolder: string;
  accountNumber: string;
  transactions: BankStatementTransaction[];
  periodStart: Date | null;
  periodEnd: Date | null;
  openingBalance?: number;
  closingBalance?: number;
}

export interface MonthlyCredit {
  month: string; // YYYY-MM format
  amount: number;
  date: Date;
  description: string;
}

export interface IncomeVerificationInput {
  applicationId: number;
  declaredIncome: number;
  declaredName: string;
  incomeType: 'salary' | 'commission';
  ocrTableBlocks: any[];
  bankNameFromOcr: string;
  accountHolderFromOcr: string;
}

export interface IncomeVerificationResult {
  status: 'PASSED' | 'FLAGGED' | 'ERROR';
  declaredIncome: number;
  extractedAverage: number;
  variancePercent: number;
  monthlyCredits: MonthlyCredit[];
  largestCreditsPerMonth: { month: string; amount: number }[];
  detectedBank: string;
  nameMatch: {
    declared: string;
    extracted: string;
    match: boolean;
    similarity: number;
  };
  flags: string[];
  rawTransactions: BankStatementTransaction[];
}

export type BankType = 'fnb' | 'standard_bank' | 'nedbank' | 'bank_windhoek' | 'nedbank_otc' | 'fnb_otc' | 'generic';

export interface BankParser {
  bankType: BankType;
  bankNames: string[]; // Names to match for bank identification
  parseTable(tableBlocks: any[], queryResults?: Record<string, any>): BankStatementTransaction[];
}

