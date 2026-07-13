/**
 * Generic Bank Statement Parser
 * 
 * Fallback parser that attempts to extract transactions from any bank statement
 * by analyzing common table structures and patterns.
 */

import type { BankStatementTransaction, BankParser } from './types';
import { normalizeAmountString } from './amountParsing';

/**
 * Parse a date string in various formats
 */
function parseDate(dateStr: string): Date | null {
  if (!dateStr) return null;
  
  const cleaned = dateStr.trim();
  
  // Common date formats in Namibian bank statements
  // DD/MM/YYYY or DD-MM-YYYY
  const formatDDMMYYYY = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/;
  // YYYY/MM/DD or YYYY-MM-DD
  const formatYYYYMMDD = /^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/;
  // MM/DD/YY format (common in US bank statements)
  const formatMMDDYY = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2})$/;
  
  // Try DD/MM/YYYY or DD-MM-YYYY
  const match1 = cleaned.match(formatDDMMYYYY);
  if (match1) {
    const day = parseInt(match1[1] || '1', 10);
    const month = parseInt(match1[2] || '1', 10) - 1;
    const year = parseInt(match1[3] || '2000', 10);
    return new Date(year, month, day);
  }
  
  // Try YYYY/MM/DD or YYYY-MM-DD
  const match2 = cleaned.match(formatYYYYMMDD);
  if (match2) {
    const year = parseInt(match2[1] || '2000', 10);
    const month = parseInt(match2[2] || '1', 10) - 1;
    const day = parseInt(match2[3] || '1', 10);
    return new Date(year, month, day);
  }
  
  // Try MM/DD/YY format (assumes 2000s for 2-digit year)
  const match3 = cleaned.match(formatMMDDYY);
  if (match3) {
    const month = parseInt(match3[1] || '1', 10) - 1;
    const day = parseInt(match3[2] || '1', 10);
    let year = parseInt(match3[3] || '00', 10);
    year = year < 50 ? 2000 + year : 1900 + year; // 00-49 -> 2000s, 50-99 -> 1900s
    return new Date(year, month, day);
  }
  
  // Try native Date parsing as fallback
  const parsed = new Date(cleaned);
  if (!isNaN(parsed.getTime())) {
    return parsed;
  }
  
  return null;
}

/**
 * Parse an amount string, handling various formats.
 * Returns both the amount and whether it's explicitly marked as a credit (with "Cr" suffix).
 * Delegates locale-aware comma/period disambiguation to normalizeAmountString().
 */
function parseAmount(amountStr: string): { amount: number; isCredit: boolean } | null {
  if (!amountStr) return null;
  
  // Check for "Cr" suffix (FNB and other banks use this to indicate credits)
  const isCredit = /Cr$/i.test(amountStr.trim());
  
  // Remove "Cr" suffix, currency symbols and whitespace (including $ for USD)
  let cleaned = amountStr.replace(/Cr$/gi, '').replace(/[N$R€£\s]/gi, '').trim();
  
  // Handle negative amounts (parentheses or minus sign)
  const isNegative = cleaned.includes('(') || cleaned.startsWith('-');
  cleaned = cleaned.replace(/[()]/g, '').replace(/^-/, '');
  
  cleaned = normalizeAmountString(cleaned);
  
  const amount = parseFloat(cleaned);
  if (isNaN(amount)) return null;
  
  return { 
    amount: isNegative ? -amount : amount,
    isCredit
  };
}

/**
 * Extract text from a Textract cell block
 */
function getCellText(cell: any, blockMap: Map<string, any>): string {
  if (!cell.Relationships) return '';
  
  const wordRel = cell.Relationships.find((r: any) => r.Type === 'CHILD');
  if (!wordRel) return '';
  
  const words: string[] = [];
  for (const id of wordRel.Ids || []) {
    const block = blockMap.get(id);
    if (block && (block.BlockType === 'WORD' || block.BlockType === 'LINE')) {
      words.push(block.Text || '');
    }
  }
  
  return words.join(' ').trim();
}

/**
 * Analyze table headers to identify column types
 */
function identifyColumns(headerRow: string[]): {
  dateCol: number;
  descCol: number;
  debitCol: number;
  creditCol: number;
  balanceCol: number;
} {
  let dateCol = -1;
  let descCol = -1;
  let debitCol = -1;
  let creditCol = -1;
  let balanceCol = -1;
  
  const lowerHeaders = headerRow.map(h => h.toLowerCase());
  
  for (let i = 0; i < lowerHeaders.length; i++) {
    const header = lowerHeaders[i] || '';
    
    if (header.includes('date') || header.includes('datum')) {
      dateCol = i;
    } else if (header.includes('description') || header.includes('detail') || 
               header.includes('particular') || header.includes('reference') ||
               header.includes('transaction')) {
      descCol = i;
    } else if (header.includes('debit') || header.includes('withdraw') || 
               header.includes('payment') || header.includes('out')) {
      debitCol = i;
    } else if (header.includes('credit') || header.includes('deposit') || 
               header.includes('receipt') || header.includes('in')) {
      creditCol = i;
    } else if (header.includes('balance') || header.includes('saldo')) {
      balanceCol = i;
    } else if (header === 'amount' || header.includes('amount')) {
      // Single "Amount" column - can be either credit or debit based on +/-
      debitCol = i;
      creditCol = i; // Same column
    }
  }
  
  // If we couldn't identify columns by header, try positional heuristics
  // Typical layout: Date | Description | Debit | Credit | Balance
  if (dateCol === -1 && headerRow.length >= 5) {
    dateCol = 0;
    descCol = 1;
    debitCol = 2;
    creditCol = 3;
    balanceCol = 4;
  } else if (dateCol === -1 && headerRow.length >= 4) {
    dateCol = 0;
    descCol = 1;
    // Single amount column with +/- or separate
    debitCol = 2;
    creditCol = 2; // Same column
    balanceCol = 3;
  } else if (dateCol === -1 && headerRow.length === 3) {
    // 3-column table: Date | Description | Amount
    dateCol = 0;
    descCol = 1;
    debitCol = 2;
    creditCol = 2; // Same column for amounts
    balanceCol = -1; // No balance column
  }
  
  return { dateCol, descCol, debitCol, creditCol, balanceCol };
}

/**
 * Generic parser implementation
 */
export const genericParser: BankParser = {
  bankType: 'generic',
  bankNames: [], // Matches everything as fallback
  
  parseTable(tableBlocks: any[]): BankStatementTransaction[] {
    const transactions: BankStatementTransaction[] = [];
    
    // Build a map of block IDs to blocks for quick lookup
    const blockMap = new Map<string, any>();
    for (const block of tableBlocks) {
      if (block.Id) {
        blockMap.set(block.Id, block);
      }
    }
    
    // Find TABLE blocks
    const tables = tableBlocks.filter(b => b.BlockType === 'TABLE');
    
    for (const table of tables) {
      // Get all cells for this table
      const cellRel = table.Relationships?.find((r: any) => r.Type === 'CHILD');
      if (!cellRel) continue;
      
      const cells: any[] = [];
      for (const id of cellRel.Ids || []) {
        const cell = blockMap.get(id);
        if (cell && cell.BlockType === 'CELL') {
          cells.push(cell);
        }
      }
      
      if (cells.length === 0) continue;
      
      // Organize cells into rows
      const rows = new Map<number, Map<number, string>>();
      let maxCol = 0;
      
      for (const cell of cells) {
        const rowIdx = cell.RowIndex || 1;
        const colIdx = cell.ColumnIndex || 1;
        maxCol = Math.max(maxCol, colIdx);
        
        if (!rows.has(rowIdx)) {
          rows.set(rowIdx, new Map());
        }
        const row = rows.get(rowIdx);
        if (row) {
          row.set(colIdx, getCellText(cell, blockMap));
        }
      }
      
      // Convert to array format
      const rowArray: string[][] = [];
      const sortedRowIndices = Array.from(rows.keys()).sort((a, b) => a - b);
      
      for (const rowIdx of sortedRowIndices) {
        const row = rows.get(rowIdx);
        if (!row) continue;
        
        const rowData: string[] = [];
        for (let col = 1; col <= maxCol; col++) {
          rowData.push(row.get(col) || '');
        }
        rowArray.push(rowData);
      }
      
      if (rowArray.length < 2) continue; // Need header + at least one data row
      
      // First row is assumed to be header
      const headerRow = rowArray[0] || [];
      const columns = identifyColumns(headerRow);
      
      // Process data rows
      for (let i = 1; i < rowArray.length; i++) {
        const row = rowArray[i];
        if (!row) continue;
        
        const dateStr = columns.dateCol >= 0 ? row[columns.dateCol] || '' : '';
        const description = columns.descCol >= 0 ? row[columns.descCol] || '' : '';
        const debitStr = columns.debitCol >= 0 ? row[columns.debitCol] || '' : '';
        const creditStr = columns.creditCol >= 0 && columns.creditCol !== columns.debitCol 
          ? row[columns.creditCol] || '' 
          : '';
        const balanceStr = columns.balanceCol >= 0 ? row[columns.balanceCol] || '' : '';
        
        const date = parseDate(dateStr);
        if (!date) continue; // Skip rows without valid date
        
        const debitParsed = parseAmount(debitStr);
        const creditParsed = parseAmount(creditStr);
        const balanceParsed = parseAmount(balanceStr);
        
        // Skip rows without valid balance IF table has a balance column
        // (If table has no balance column at all, we allow it as fallback)
        if (columns.balanceCol >= 0 && balanceParsed === null) {
          continue;
        }
        
        // Determine transaction type and amount
        let amount = 0;
        let type: 'credit' | 'debit' = 'debit';
        
        if (columns.creditCol === columns.debitCol) {
          // Single amount column - check for "Cr" suffix first, then use sign
          if (!debitParsed) {
            continue; // Skip if no valid amount
          }
          
          if (debitParsed.isCredit) {
            // Explicitly marked as credit with "Cr" suffix (e.g., "1500.00Cr")
            type = 'credit';
            amount = Math.abs(debitParsed.amount);
          } else if (debitParsed.amount < 0) {
            // Negative amount is a debit
            type = 'debit';
            amount = Math.abs(debitParsed.amount);
          } else {
            // Positive amount WITHOUT "Cr" suffix is a debit (e.g., "105.00")
            type = 'debit';
            amount = debitParsed.amount;
          }
        } else {
          // Separate debit/credit columns
          if (creditParsed && creditParsed.amount > 0) {
            type = 'credit';
            amount = creditParsed.amount;
          } else if (debitParsed && debitParsed.amount > 0) {
            type = 'debit';
            amount = debitParsed.amount;
          }
        }
        
        if (amount > 0) {
          const transaction: any = {
            date,
            description,
            amount,
            type,
          };
          if (balanceParsed?.amount !== undefined && balanceParsed?.amount !== null) {
            transaction.balance = balanceParsed.amount;
          }
          transactions.push(transaction);
        }
      }
    }
    
    return transactions;
  }
};

export default genericParser;

