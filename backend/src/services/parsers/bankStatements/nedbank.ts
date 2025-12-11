/**
 * Nedbank Namibia Statement Parser
 * 
 * Handles the specific table format used by Nedbank Namibia.
 * Nedbank statements typically have columns: Date | Description | Debit | Credit | Balance
 */

import type { BankStatementTransaction, BankParser } from './types';
import { genericParser } from './generic';

/**
 * Parse a date string in Nedbank format
 */
function parseNedbankDate(dateStr: string): Date | null {
  if (!dateStr) return null;
  
  const cleaned = dateStr.trim();
  
  // Nedbank uses DD/MM/YYYY or YYYY-MM-DD formats
  const match1 = cleaned.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (match1) {
    const day = parseInt(match1[1] || '1', 10);
    const month = parseInt(match1[2] || '1', 10) - 1;
    const year = parseInt(match1[3] || '2000', 10);
    return new Date(year, month, day);
  }
  
  const match2 = cleaned.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (match2) {
    const year = parseInt(match2[1] || '2000', 10);
    const month = parseInt(match2[2] || '1', 10) - 1;
    const day = parseInt(match2[3] || '1', 10);
    return new Date(year, month, day);
  }
  
  // DD MMM YYYY format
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
 * Parse an amount string in Nedbank format
 * Nedbank uses space as thousands separator: 1 234 567.89
 */
function parseNedbankAmount(amountStr: string): number | null {
  if (!amountStr) return null;
  
  // Remove currency symbols
  let cleaned = amountStr.replace(/N\$|NAD/gi, '').trim();
  
  // Check for negative indicator
  const isNegative = cleaned.includes('(') || cleaned.startsWith('-') || cleaned.endsWith('CR');
  cleaned = cleaned.replace(/[()]/g, '').replace(/^-/g, '').replace(/CR$/gi, '');
  
  // Remove spaces (thousands separator)
  cleaned = cleaned.replace(/\s/g, '');
  
  // Remove commas if used as thousands separator
  cleaned = cleaned.replace(/,/g, '');
  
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
 * Nedbank-specific parser implementation
 */
export const nedbankParser: BankParser = {
  bankType: 'nedbank',
  bankNames: ['nedbank', 'nedbank namibia', 'ned bank'],
  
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
      
      // Nedbank layout: Transaction Date | Value Date | Reference No. | Description | Debit | Credit | Balance
      const headerRow = rowArray[0] || [];
      const headerLower = headerRow.map(h => (h || '').toLowerCase());
      
      // Identify columns
      let transactionDateCol = headerLower.findIndex(h => h.includes('transaction') && h.includes('date'));
      let valueDateCol = headerLower.findIndex(h => h.includes('value') && h.includes('date'));
      let referenceCol = headerLower.findIndex(h => h.includes('reference') || h.includes('ref'));
      let descCol = headerLower.findIndex(h => h.includes('description') || h.includes('particular'));
      let debitCol = headerLower.findIndex(h => h.includes('debit') || h.includes('money out'));
      let creditCol = headerLower.findIndex(h => h.includes('credit') || h.includes('money in'));
      let balanceCol = headerLower.findIndex(h => h.includes('balance'));
      
      // Use transaction date as primary date column
      let dateCol = transactionDateCol !== -1 ? transactionDateCol : headerLower.findIndex(h => h.includes('date'));
      
      // Fallback positions for 7-column format
      if (dateCol === -1) dateCol = 0;
      if (valueDateCol === -1) valueDateCol = 1;
      if (referenceCol === -1) referenceCol = 2;
      if (descCol === -1) descCol = 3;
      if (debitCol === -1) debitCol = 4;
      if (creditCol === -1) creditCol = 5;
      if (balanceCol === -1) balanceCol = 6;
      
      // Process data rows
      for (let i = 1; i < rowArray.length; i++) {
        const row = rowArray[i];
        if (!row) continue;
        
        const dateStr = row[dateCol] || '';
        const description = row[descCol] || '';
        const debitStr = row[debitCol] || '';
        const creditStr = row[creditCol] || '';
        const balanceStr = row[balanceCol] || '';
        
        const date = parseNedbankDate(dateStr);
        if (!date) continue;
        
        const debit = parseNedbankAmount(debitStr);
        const credit = parseNedbankAmount(creditStr);
        const balance = parseNedbankAmount(balanceStr);
        
        // Skip rows without valid balance (e.g., footer tables)
        if (balance === null) {
          continue;
        }
        
        if (credit && credit > 0) {
          transactions.push({
            date,
            description,
            amount: credit,
            type: 'credit',
            balance: balance,
          });
        } else if (debit && debit > 0) {
          transactions.push({
            date,
            description,
            amount: debit,
            type: 'debit',
            balance: balance,
          });
        }
      }
    }
    
    // If Nedbank-specific parsing didn't work, fall back to generic
    if (transactions.length === 0) {
      return genericParser.parseTable(tableBlocks);
    }
    
    return transactions;
  }
};

export default nedbankParser;

