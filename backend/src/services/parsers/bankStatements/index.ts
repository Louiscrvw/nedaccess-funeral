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
import { fnbOtcParser } from './fnbOTC';
import { genericParser } from './generic';
import type { BankParser, BankType, BankStatementTransaction } from './types';

// Register all parsers
const parsers: BankParser[] = [
  fnbParser,
  standardBankParser,
  nedbankParser,
  bankWindhoekParser,
  nedbankOtcParser,
  fnbOtcParser,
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
 * Detect FNB OTC / interim statement structure from raw blocks.
 *
 * Requires both signals:
 *   1. Exact-match LINE labels for the column header row: SERVICE, FEE,
 *      TRANSACTION, AMOUNT, ACCOUNT, BALANCE.  Exact matching is mandatory —
 *      a substring test for SERVICE would false-positive on the
 *      "SERVICE CONSULTANTS" branch label printed in the same header region.
 *   2. "FIRST NATIONAL BANK" present in any LINE text, distinguishing this
 *      layout from non-FNB banks that might share a similar column structure.
 */
function isFnbOtcStructure(blocks: any[]): boolean {
  const lineTexts = blocks
    .filter(b => b.BlockType === 'LINE' && typeof b.Text === 'string')
    .map(b => (b.Text as string).trim().toUpperCase());

  const exactLabels = new Set(lineTexts);
  const hasColumnHeaders =
    exactLabels.has('SERVICE') &&
    exactLabels.has('FEE') &&
    exactLabels.has('TRANSACTION') &&
    exactLabels.has('AMOUNT') &&
    exactLabels.has('ACCOUNT') &&
    exactLabels.has('BALANCE');

  const hasFnb = lineTexts.some(t => t.includes('FIRST NATIONAL BANK'));

  return hasColumnHeaders && hasFnb;
}

/**
 * Scan the LINE blocks in the document header region (first 40 blocks, or up
 * to the first transaction-table header row) for a known bank name.
 *
 * Used when the Textract bank_name query answer is empty so the routing does
 * not fall through to genericParser for statements whose bank is legible in
 * the OCR text.
 *
 * Returns null when no known bank is identified.
 */
function detectBankTypeFromLines(blocks: any[]): BankType | null {
  const lineBlocks = blocks.filter(
    b => b.BlockType === 'LINE' && typeof b.Text === 'string',
  );

  const searchLimit = Math.min(lineBlocks.length, 40);

  for (let i = 0; i < searchLimit; i++) {
    const text = lineBlocks[i]!.Text as string;
    const bankType = identifyBank(text);
    if (bankType !== 'generic') return bankType;
  }

  return null;
}

/**
 * Auto-detect bank and parse transactions.
 *
 * Structural routing (checked before bank-name matching):
 *   - Nedbank OTC: "TXN DATE" + "TXN REFERENCE" column headers in LINE blocks.
 *   - FNB OTC: exact-match column headers (SERVICE, FEE, TRANSACTION, AMOUNT,
 *     ACCOUNT, BALANCE) + "FIRST NATIONAL BANK" in LINE text.
 *
 * Bank-name fallback: when bankNameHint is absent or empty, the first 40 LINE
 * blocks in the document header region are scanned for a known bank name.
 * This fixes the root cause of statements falling through to genericParser
 * when the Textract bank_name query returns no answer.
 */
export function parseTransactionsAuto(
  tableBlocks: any[],
  bankNameHint?: string,
  queryResults?: Record<string, any>
): { bankType: BankType; transactions: BankStatementTransaction[] } {
  const bankType = bankNameHint ? identifyBank(bankNameHint) : 'generic';

  // Nedbank OTC detection via structure. The column headers "TXN DATE" and
  // "TXN REFERENCE NO" are unique to Nedbank OTC and are safe structural
  // markers. nedbankOtcParser uses LINE block geometry and ignores TABLE blocks.
  if (isNedbankOtcStructure(tableBlocks)) {
    const transactions = nedbankOtcParser.parseTable(tableBlocks);
    return { bankType: 'nedbank_otc', transactions };
  }

  // FNB OTC detection: exact-match column-header labels + FIRST NATIONAL BANK.
  if (isFnbOtcStructure(tableBlocks)) {
    const transactions = fnbOtcParser.parseTable(tableBlocks);
    return { bankType: 'fnb_otc', transactions };
  }

  // When bank_name query was unanswered, scan LINE blocks in the header window
  // for a known bank name before falling through to the generic parser.
  let resolvedBankType = bankType;
  if (resolvedBankType === 'generic') {
    const detectedFromLines = detectBankTypeFromLines(tableBlocks);
    if (detectedFromLines) resolvedBankType = detectedFromLines;
  }

  const transactions = parseTransactions(tableBlocks, resolvedBankType, queryResults);
  return { bankType: resolvedBankType, transactions };
}

// Export individual parsers
export { fnbParser } from './fnb';
export { standardBankParser } from './standardBank';
export { nedbankParser } from './nedbank';
export { bankWindhoekParser } from './bankWindhoek';
export { nedbankOtcParser } from './nedbankOTC';
export { fnbOtcParser } from './fnbOTC';
export { genericParser } from './generic';

