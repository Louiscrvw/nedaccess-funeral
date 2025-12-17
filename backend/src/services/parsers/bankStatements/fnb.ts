/**
 * FNB Namibia Bank Statement Parser
 * 
 * Handles the specific table format used by First National Bank Namibia.
 * FNB statements typically have columns: Date | Description | Debit | Credit | Balance
 */

import type { BankStatementTransaction, BankParser } from './types';
import { genericParser } from './generic';

/**
 * Extract statement period year from query results
 */
function getStatementPeriodYear(queryResults?: Record<string, any>): number {
  if (!queryResults) {
    return new Date().getFullYear();
  }
  
  // Try to extract from common FNB statement date fields
  const statementDate = queryResults.statement_date?.text || 
                        queryResults.period_end?.text ||
                        queryResults.statement_period?.text ||
                        queryResults.date?.text;
  
  if (statementDate) {
    // Parse date formats like "30/11/2024" or "30 Nov 2024" or just "2024"
    const match = statementDate.match(/(\d{4})/);
    if (match) {
      return parseInt(match[1], 10);
    }
  }
  
  // Fallback to current year
  return new Date().getFullYear();
}

/**
 * Parse a date string in FNB format
 * Supports DD/MM/YYYY, DD-MM-YYYY, DD/MM (no year), DD MMM YYYY
 */
function parseFNBDate(dateStr: string, referenceYear: number, previousMonth?: number): { date: Date; month: number } | null {
  if (!dateStr) return null;
  
  const cleaned = dateStr.trim();
  
  // DD/MM format (no year - common in FNB statements)
  const matchDDMM = cleaned.match(/^(\d{1,2})[\/\-](\d{1,2})$/);
  if (matchDDMM) {
    const day = parseInt(matchDDMM[1] || '1', 10);
    const month = parseInt(matchDDMM[2] || '1', 10) - 1; // 0-indexed
    let year = referenceYear;
    
    // Handle year rollover: if previous month was Oct/Nov/Dec and current is Jan/Feb, increment year
    if (previousMonth !== undefined && previousMonth >= 10 && month <= 1) {
      year = referenceYear + 1;
    }
    
    return { date: new Date(year, month, day), month };
  }
  
  // DD/MM/YYYY format (full year)
  const matchFull = cleaned.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (matchFull) {
    const day = parseInt(matchFull[1] || '1', 10);
    const month = parseInt(matchFull[2] || '1', 10) - 1;
    const year = parseInt(matchFull[3] || '2000', 10);
    return { date: new Date(year, month, day), month };
  }
  
  // DD MMM YYYY format
  const matchMonthName = cleaned.match(/^(\d{1,2})\s+(\w{3})\s+(\d{4})$/i);
  if (matchMonthName) {
    const months: Record<string, number> = {
      'jan': 0, 'feb': 1, 'mar': 2, 'apr': 3, 'may': 4, 'jun': 5,
      'jul': 6, 'aug': 7, 'sep': 8, 'oct': 9, 'nov': 10, 'dec': 11
    };
    const day = parseInt(matchMonthName[1] || '1', 10);
    const monthStr = (matchMonthName[2] || 'jan').toLowerCase();
    const month = months[monthStr] ?? 0;
    const year = parseInt(matchMonthName[3] || '2000', 10);
    return { date: new Date(year, month, day), month };
  }
  
  return null;
}

/**
 * Parse an amount string in FNB format
 * FNB uses space as thousands separator: 1 234 567.89
 * Credits are indicated by "Cr" suffix: 1500.00Cr
 */
function parseFNBAmount(amountStr: string): { amount: number; isCredit: boolean } | null {
  if (!amountStr) return null;
  
  // Check for "Cr" suffix attached to number (e.g., "1500.00Cr")
  const isCredit = /Cr$/i.test(amountStr.trim());
  console.log(`[FNB_PARSER] parseFNBAmount: "${amountStr}" -> isCredit=${isCredit}`);
  
  // Remove "Cr" suffix, currency symbols, and whitespace
  let cleaned = amountStr.replace(/Cr$/gi, '').replace(/N\$|NAD/gi, '').trim();
  
  // Handle negative amounts (shown in parentheses or with minus)
  const isNegative = cleaned.includes('(') || cleaned.startsWith('-');
  cleaned = cleaned.replace(/[()]/g, '').replace(/^-/, '');
  
  // FNB uses space as thousands separator
  cleaned = cleaned.replace(/\s/g, '');
  
  // Handle comma as decimal separator (European format) if present
  if (cleaned.includes(',') && !cleaned.includes('.')) {
    cleaned = cleaned.replace(',', '.');
  } else {
    // Remove comma if used as thousands separator
    cleaned = cleaned.replace(/,/g, '');
  }
  
  const amount = parseFloat(cleaned);
  if (isNaN(amount)) return null;
  
  return { 
    amount: isNegative ? -amount : amount, 
    isCredit 
  };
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
 * FNB-specific parser implementation
 */
export const fnbParser: BankParser = {
  bankType: 'fnb',
  bankNames: ['fnb', 'first national bank', 'first national bank namibia', 'fnb namibia'],
  
  parseTable(tableBlocks: any[], queryResults?: Record<string, any>): BankStatementTransaction[] {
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
      
      // FNB layout: Date | Description | Amount | Balance
      // Amount column contains both credits (with "Cr" suffix) and debits (plain numbers)
      const headerRow = rowArray[0] || [];
      const headerLower = headerRow.map(h => (h || '').toLowerCase());
      
      console.log(`[FNB_PARSER] Header row:`, headerRow);
      console.log(`[FNB_PARSER] Total columns: ${maxCol}`);
      
      // Identify columns
      let dateCol = headerLower.findIndex(h => h.includes('date'));
      let descCol = headerLower.findIndex(h => h.includes('description') || h.includes('detail'));
      let amountCol = headerLower.findIndex(h => h.includes('amount'));
      let balanceCol = headerLower.findIndex(h => h.includes('balance'));
      
      // Fallback to positional if headers not found
      if (dateCol === -1) dateCol = 0;
      if (descCol === -1) descCol = 1;
      if (amountCol === -1) amountCol = 2;
      if (balanceCol === -1) balanceCol = 3;
      
      console.log(`[FNB_PARSER] Column mapping: date=${dateCol}, desc=${descCol}, amount=${amountCol}, balance=${balanceCol}`);
      
      // Get reference year from statement period
      const referenceYear = getStatementPeriodYear(queryResults);
      console.log(`[FNB_PARSER] Using reference year: ${referenceYear}`);
      
      // Process data rows
      let previousMonth: number | undefined = undefined;
      
      for (let i = 1; i < rowArray.length; i++) {
        const row = rowArray[i];
        if (!row) continue;
        
        const dateStr = row[dateCol] || '';
        const description = row[descCol] || '';
        const amountStr = row[amountCol] || '';
        const balanceStr = row[balanceCol] || '';
        
        console.log(`[FNB_PARSER] Row ${i}: date="${dateStr}", desc="${description}", amount="${amountStr}", balance="${balanceStr}"`);
        
        const dateResult = parseFNBDate(dateStr, referenceYear, previousMonth);
        if (!dateResult) {
          console.log(`[FNB_PARSER] Row ${i}: Skipped - invalid date`);
          continue;
        }
        
        const date = dateResult.date;
        previousMonth = dateResult.month; // Track for year rollover detection
        
        const amountParsed = parseFNBAmount(amountStr);
        if (!amountParsed) {
          console.log(`[FNB_PARSER] Row ${i}: Skipped - invalid amount`);
          continue;
        }
        
        console.log(`[FNB_PARSER] Row ${i}: amountParsed = { amount: ${amountParsed.amount}, isCredit: ${amountParsed.isCredit} }`);
        
        const balance = parseFNBAmount(balanceStr);
        console.log(`[FNB_PARSER] Row ${i}: balance parsed =`, balance);
        
        // Skip rows without valid balance (e.g., footer tables)
        if (balance === null || balance.amount === null) {
          console.log(`[FNB_PARSER] Row ${i}: SKIPPED - no valid balance`);
          continue;
        }
        
        console.log(`[FNB_PARSER] Row ${i}: ACCEPTED - adding transaction`);
        
        // Create transaction based on Cr suffix
        transactions.push({
          date,
          description,
          amount: amountParsed.amount,
          type: amountParsed.isCredit ? 'credit' : 'debit',
          balance: balance.amount,
        });
      }
    }
    
    // If FNB-specific parsing didn't work, fall back to generic
    if (transactions.length === 0) {
      return genericParser.parseTable(tableBlocks);
    }
    
    return transactions;
  }
};

export default fnbParser;

