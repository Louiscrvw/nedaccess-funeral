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
import { nedbankOtcParser } from './nedbankOTC';
import { genericParser } from './generic';
import type { BankParser, BankType, BankStatementTransaction } from './types';

// Register all parsers
const parsers: BankParser[] = [
  fnbParser,
  standardBankParser,
  nedbankParser,
  bankWindhoekParser,
  nedbankOtcParser,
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
 * Detect Nedbank OTC structure from raw blocks.
 *
 * OTC printed statements always contain column headers "TXN DATE" and
 * "TXN REFERENCE NO" as LINE blocks. These strings are unique to Nedbank OTC
 * output and do not appear in any other bank's statement format.
 * Used as a fallback when the bank_name Textract query is unanswered.
 */
function isNedbankOtcStructure(blocks: any[]): boolean {
  const lines = blocks
    .filter(b => b.BlockType === 'LINE' && typeof b.Text === 'string')
    .map(b => b.Text as string);
  const hasTxnDate = lines.some(t => t.toUpperCase().includes('TXN DATE'));
  const hasTxnRef  = lines.some(t => t.toUpperCase().includes('TXN REFERENCE'));
  return hasTxnDate && hasTxnRef;
}

/**
 * Auto-detect bank and parse transactions.
 *
 * OTC detection: when the bank resolves to 'nedbank' but the block set contains
 * no TABLE blocks (i.e. Textract only produced LINE/WORD blocks), the document
 * is an Over-the-Counter printed statement and requires the geometry-based
 * nedbankOtcParser instead of the normal TABLE-based nedbankParser.
 *
 * Structural fallback: when bank_name is not answered by Textract (bank type
 * falls back to 'generic') but the block set contains Nedbank OTC column
 * headers and no TABLE blocks, the OTC parser is used anyway.
 */
export function parseTransactionsAuto(
  tableBlocks: any[],
  bankNameHint?: string,
  queryResults?: Record<string, any>
): { bankType: BankType; transactions: BankStatementTransaction[] } {
  const bankType = bankNameHint ? identifyBank(bankNameHint) : 'generic';

  // OTC detection via structure alone. We do NOT check for the absence of TABLE
  // blocks because startQueriesAnalysis requests TABLES+FORMS alongside QUERIES,
  // so Textract may produce TABLE blocks even for OTC statements. The column
  // headers "TXN DATE" and "TXN REFERENCE NO" are unique to Nedbank OTC documents
  // and are safe structural markers. nedbankOtcParser uses LINE block geometry
  // only and ignores TABLE blocks regardless.
  if (isNedbankOtcStructure(tableBlocks)) {
    const transactions = nedbankOtcParser.parseTable(tableBlocks);
    return { bankType: 'nedbank_otc', transactions };
  }

  const transactions = parseTransactions(tableBlocks, bankType, queryResults);
  return { bankType, transactions };
}

// Export individual parsers
export { fnbParser } from './fnb';
export { standardBankParser } from './standardBank';
export { nedbankParser } from './nedbank';
export { bankWindhoekParser } from './bankWindhoek';
export { nedbankOtcParser } from './nedbankOTC';
export { genericParser } from './generic';

