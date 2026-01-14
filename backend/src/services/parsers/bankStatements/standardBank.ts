/**
 * Standard Bank Namibia Statement Parser
 * 
 * Handles the specific table format used by Standard Bank Namibia.
 * Standard Bank statements typically have columns: Date | Description | Amount | Balance
 * With amount showing +/- for credits/debits
 */

import type { BankStatementTransaction, BankParser } from './types';
import { genericParser } from './generic';

/**
 * Parse a date string in Standard Bank format
 */
function parseStandardBankDate(dateStr: string): Date | null {
  if (!dateStr) return null;
  
  const cleaned = dateStr.trim();
  
  // Standard Bank uses various formats
  // DD/MM/YYYY
  const match1 = cleaned.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (match1) {
    const day = parseInt(match1[1] || '1', 10);
    const month = parseInt(match1[2] || '1', 10) - 1;
    const year = parseInt(match1[3] || '2000', 10);
    return new Date(year, month, day);
  }
  
  // YYYY-MM-DD
  const match2 = cleaned.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (match2) {
    const year = parseInt(match2[1] || '2000', 10);
    const month = parseInt(match2[2] || '1', 10) - 1;
    const day = parseInt(match2[3] || '1', 10);
    return new Date(year, month, day);
  }
  
  // DD MMM YYYY
  const months: Record<string, number> = {
    'jan': 0, 'feb': 1, 'mar': 2, 'apr': 3, 'may': 4, 'jun': 5,
    'jul': 6, 'aug': 7, 'sep': 8, 'oct': 9, 'nov': 10, 'dec': 11
  };
  
  const match3 = cleaned.match(/^(\d{1,2})\s+(\w{3})\s+(\d{4})$/i);
  if (match3) {
    const day = parseInt(match3[1] || '1', 10);
    const monthStr = (match3[2] || 'jan').toLowerCase();
    const month = months[monthStr] ?? 0;
    const year = parseInt(match3[3] || '2000', 10);
    return new Date(year, month, day);
  }
  
  return null;
}

/**
 * Parse an amount string in Standard Bank format
 * Uses comma as thousands separator: 1,234,567.89
 * Negative amounts shown with minus sign or in parentheses
 */
function parseStandardBankAmount(amountStr: string): number | null {
  if (!amountStr) return null;
  
  // Remove currency symbols
  let cleaned = amountStr.replace(/N\$|NAD|R/gi, '').trim();
  
  // Check for negative indicator
  const isNegative = cleaned.includes('(') || cleaned.startsWith('-') || cleaned.endsWith('-');
  cleaned = cleaned.replace(/[()]/g, '').replace(/^-|-$/g, '');
  
  // Remove thousands separator (comma)
  cleaned = cleaned.replace(/,/g, '');
  
  // Remove spaces
  cleaned = cleaned.replace(/\s/g, '');
  
  const amount = parseFloat(cleaned);
  if (isNaN(amount)) return null;
  
  return isNegative ? -amount : amount;
}

/**
 * Get text content from a Textract cell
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
 * Standard Bank-specific parser implementation
 */
export const standardBankParser: BankParser = {
  bankType: 'standard_bank',
  bankNames: ['standard bank', 'standard bank namibia', 'stanbic', 'sbsa'],
  
  parseTable(tableBlocks: any[]): BankStatementTransaction[] {
    const transactions: BankStatementTransaction[] = [];
    
    // Build block map
    const blockMap = new Map<string, any>();
    for (const block of tableBlocks) {
      if (block.Id) {
        blockMap.set(block.Id, block);
      }
    }
    
    // Find TABLE blocks
    const tables = tableBlocks.filter(b => b.BlockType === 'TABLE');
    
    for (const table of tables) {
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
      
      // Convert to array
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
      
      if (rowArray.length < 2) continue;
      
      // Standard Bank layout variations:
      // Date | Description | Amount | Balance (single amount column with +/-)
      // Date | Description | Debit | Credit | Balance
      const headerRow = rowArray[0] || [];
      const headerLower = headerRow.map(h => (h || '').toLowerCase());
      
      // Identify columns
      let dateCol = headerLower.findIndex(h => h.includes('date'));
      let descCol = headerLower.findIndex(h => h.includes('description') || h.includes('transaction'));
      let amountCol = headerLower.findIndex(h => h.includes('amount') && !h.includes('balance'));
      let debitCol = headerLower.findIndex(h => h.includes('debit') || h.includes('withdrawal'));
      let creditCol = headerLower.findIndex(h => h.includes('credit') || h.includes('deposit'));
      let balanceCol = headerLower.findIndex(h => h.includes('balance'));
      
      // Determine if single amount column or separate debit/credit
      const hasSeparateColumns = debitCol >= 0 && creditCol >= 0;
      
      // Fallback positions
      if (dateCol === -1) dateCol = 0;
      if (descCol === -1) descCol = 1;
      
      if (hasSeparateColumns) {
        if (balanceCol === -1) balanceCol = Math.max(debitCol, creditCol) + 1;
      } else {
        if (amountCol === -1) amountCol = 2;
        if (balanceCol === -1) balanceCol = 3;
      }
      
      // Process data rows
      for (let i = 1; i < rowArray.length; i++) {
        const row = rowArray[i];
        if (!row) continue;
        
        const dateStr = row[dateCol] || '';
        const description = row[descCol] || '';
        const balanceStr = balanceCol >= 0 ? row[balanceCol] || '' : '';
        
        const date = parseStandardBankDate(dateStr);
        if (!date) continue;
        
        const balance = parseStandardBankAmount(balanceStr);
        
        if (hasSeparateColumns) {
          // Separate debit/credit columns
          const debitStr = row[debitCol] || '';
          const creditStr = row[creditCol] || '';
          
          const debit = parseStandardBankAmount(debitStr);
          const credit = parseStandardBankAmount(creditStr);
          
          if (credit && credit > 0) {
            const transaction: any = {
              date,
              description,
              amount: credit,
              type: 'credit',
            };
            if (balance !== undefined && balance !== null) {
              transaction.balance = balance;
            }
            transactions.push(transaction);
          } else if (debit && debit > 0) {
            const transaction: any = {
              date,
              description,
              amount: debit,
              type: 'debit',
            };
            if (balance !== undefined && balance !== null) {
              transaction.balance = balance;
            }
            transactions.push(transaction);
          }
        } else {
          // Single amount column
          const amountStr = row[amountCol] || '';
          const amount = parseStandardBankAmount(amountStr);
          
          if (amount !== null && amount !== 0) {
            const transaction: any = {
              date,
              description,
              amount: Math.abs(amount),
              type: amount > 0 ? 'credit' : 'debit',
            };
            if (balance !== undefined && balance !== null) {
              transaction.balance = balance;
            }
            transactions.push(transaction);
          }
        }
      }
    }
    
    // If Standard Bank-specific parsing didn't work, fall back to generic
    if (transactions.length === 0) {
      return genericParser.parseTable(tableBlocks);
    }
    
    return transactions;
  }
};

export default standardBankParser;

