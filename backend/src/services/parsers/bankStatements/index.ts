/**
 * Bank Statement Parsers - Index
 * 
 * Exports all bank-specific parsers and provides utilities for
 * identifying and selecting the appropriate parser.
 */

export * from './types';

import { fnbParser } from './fnb';
import { standardBankParser } from './standardBank';
import { nedbankParser } from './nedbank';
import { bankWindhoekParser } from './bankWindhoek';
import { genericParser } from './generic';
import type { BankParser, BankType, BankStatementTransaction } from './types';

// Register all parsers
const parsers: BankParser[] = [
  fnbParser,
  standardBankParser,
  nedbankParser,
  bankWindhoekParser,
  genericParser, // Fallback
];

/**
 * Identify bank type from bank name string (e.g., from OCR)
 */
export function identifyBank(bankNameFromOcr: string): BankType {
  if (!bankNameFromOcr) return 'generic';
  
  const normalized = bankNameFromOcr.toLowerCase().trim();
  
  for (const parser of parsers) {
    if (parser.bankType === 'generic') continue; // Skip generic in matching
    
    for (const name of parser.bankNames) {
      if (normalized.includes(name)) {
        return parser.bankType;
      }
    }
  }
  
  return 'generic';
}

/**
 * Get the appropriate parser for a bank type
 */
export function getParser(bankType: BankType): BankParser {
  const parser = parsers.find(p => p.bankType === bankType);
  return parser || genericParser;
}

/**
 * Parse bank statement table blocks using appropriate parser
 */
export function parseTransactions(
  tableBlocks: any[],
  bankType: BankType,
  queryResults?: Record<string, any>
): BankStatementTransaction[] {
  const parser = getParser(bankType);
  return parser.parseTable(tableBlocks, queryResults);
}

/**
 * Auto-detect bank and parse transactions
 */
export function parseTransactionsAuto(
  tableBlocks: any[],
  bankNameHint?: string,
  queryResults?: Record<string, any>
): { bankType: BankType; transactions: BankStatementTransaction[] } {
  const bankType = bankNameHint ? identifyBank(bankNameHint) : 'generic';
  const transactions = parseTransactions(tableBlocks, bankType, queryResults);
  
  return { bankType, transactions };
}

// Export individual parsers
export { fnbParser } from './fnb';
export { standardBankParser } from './standardBank';
export { nedbankParser } from './nedbank';
export { bankWindhoekParser } from './bankWindhoek';
export { genericParser } from './generic';

