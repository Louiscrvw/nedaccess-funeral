/**
 * Bank Statement Parser Types
 * 
 * Common interfaces used across all bank-specific parsers
 */

export interface BankStatementTransaction {
  date: Date;
  description: string;
  amount: number;
  type: 'credit' | 'debit';
  balance?: number;
  reference?: string;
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

export type BankType = 'fnb' | 'standard_bank' | 'nedbank' | 'bank_windhoek' | 'nedbank_otc' | 'generic';

export interface BankParser {
  bankType: BankType;
  bankNames: string[]; // Names to match for bank identification
  parseTable(tableBlocks: any[], queryResults?: Record<string, any>): BankStatementTransaction[];
}

