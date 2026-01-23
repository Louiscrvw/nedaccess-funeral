/**
 * FNB Namibia Bank Statement Parser
 * 
 * Handles the specific table format used by First National Bank Namibia.
 * FNB statements typically have columns: Date | Description | Debit | Credit | Balance
 */

import type { BankStatementTransaction, BankParser } from './types';
import { genericParser } from './generic';

/**
 * Parse statement period from query results to extract full date range
 * Handles various formats like "30 August 2025 to 30 September 2025"
 */
function parseStatementPeriod(queryResults?: Record<string, any>): {
  startDate: Date;
  endDate: Date;
  startYear: number;
  endYear: number;
  startMonth: number;
  endMonth: number;
} {
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth();
  
  // Default fallback: current month period
  const defaultStart = new Date(currentYear, currentMonth - 2, 1);
  const defaultEnd = new Date(currentYear, currentMonth, 0);
  
  if (!queryResults) {
    return {
      startDate: defaultStart,
      endDate: defaultEnd,
      startYear: defaultStart.getFullYear(),
      endYear: defaultEnd.getFullYear(),
      startMonth: defaultStart.getMonth(),
      endMonth: defaultEnd.getMonth()
    };
  }
  
  // Extract statement period text
  const periodText = queryResults.statement_period?.text || 
                     queryResults.period?.text ||
                     queryResults.date_range?.text;
  
  if (!periodText) {
    console.log('[FNB_PARSER] No statement period found in query results, using defaults');
    return {
      startDate: defaultStart,
      endDate: defaultEnd,
      startYear: defaultStart.getFullYear(),
      endYear: defaultEnd.getFullYear(),
      startMonth: defaultStart.getMonth(),
      endMonth: defaultEnd.getMonth()
    };
  }
  
  console.log(`[FNB_PARSER] Parsing statement period: "${periodText}"`);
  
  // Month name mapping
  const months: Record<string, number> = {
    'january': 0, 'jan': 0,
    'february': 1, 'feb': 1,
    'march': 2, 'mar': 2,
    'april': 3, 'apr': 3,
    'may': 4,
    'june': 5, 'jun': 5,
    'july': 6, 'jul': 6,
    'august': 7, 'aug': 7,
    'september': 8, 'sep': 8, 'sept': 8,
    'october': 9, 'oct': 9,
    'november': 10, 'nov': 10,
    'december': 11, 'dec': 11
  };
  
  // Format 1: "30 August 2025 to 30 September 2025"
  const matchFormat1 = periodText.match(/(\d{1,2})\s+(\w+)\s+(\d{4})\s+to\s+(\d{1,2})\s+(\w+)\s+(\d{4})/i);
  if (matchFormat1) {
    const startDay = parseInt(matchFormat1[1] || '1', 10);
    const startMonthName = (matchFormat1[2] || '').toLowerCase();
    const startYear = parseInt(matchFormat1[3] || currentYear.toString(), 10);
    const endDay = parseInt(matchFormat1[4] || '1', 10);
    const endMonthName = (matchFormat1[5] || '').toLowerCase();
    const endYear = parseInt(matchFormat1[6] || currentYear.toString(), 10);
    
    const startMonth = months[startMonthName] ?? 0;
    const endMonth = months[endMonthName] ?? 0;
    
    const startDate = new Date(startYear, startMonth, startDay);
    const endDate = new Date(endYear, endMonth, endDay);
    
    console.log(`[FNB_PARSER] Parsed period: ${startDate.toISOString()} to ${endDate.toISOString()}`);
    
    return {
      startDate,
      endDate,
      startYear,
      endYear,
      startMonth,
      endMonth
    };
  }
  
  // Format 2: "30/08/2025 to 30/09/2025" or "30-08-2025 to 30-09-2025"
  const matchFormat2 = periodText.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})\s+to\s+(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/i);
  if (matchFormat2) {
    const startDay = parseInt(matchFormat2[1] || '1', 10);
    const startMonth = parseInt(matchFormat2[2] || '1', 10) - 1;
    const startYear = parseInt(matchFormat2[3] || currentYear.toString(), 10);
    const endDay = parseInt(matchFormat2[4] || '1', 10);
    const endMonth = parseInt(matchFormat2[5] || '1', 10) - 1;
    const endYear = parseInt(matchFormat2[6] || currentYear.toString(), 10);
    
    const startDate = new Date(startYear, startMonth, startDay);
    const endDate = new Date(endYear, endMonth, endDay);
    
    console.log(`[FNB_PARSER] Parsed period: ${startDate.toISOString()} to ${endDate.toISOString()}`);
    
    return {
      startDate,
      endDate,
      startYear,
      endYear,
      startMonth,
      endMonth
    };
  }
  
  // Format 3: "Aug 2025 - Sep 2025" or "August 2025 to September 2025"
  const matchFormat3 = periodText.match(/(\w+)\s+(\d{4})\s+(?:to|-)\s+(\w+)\s+(\d{4})/i);
  if (matchFormat3) {
    const startMonthName = (matchFormat3[1] || '').toLowerCase();
    const startYear = parseInt(matchFormat3[2] || currentYear.toString(), 10);
    const endMonthName = (matchFormat3[3] || '').toLowerCase();
    const endYear = parseInt(matchFormat3[4] || currentYear.toString(), 10);
    
    const startMonth = months[startMonthName] ?? 0;
    const endMonth = months[endMonthName] ?? 0;
    
    const startDate = new Date(startYear, startMonth, 1);
    const endDate = new Date(endYear, endMonth + 1, 0); // Last day of end month
    
    console.log(`[FNB_PARSER] Parsed period: ${startDate.toISOString()} to ${endDate.toISOString()}`);
    
    return {
      startDate,
      endDate,
      startYear,
      endYear,
      startMonth,
      endMonth
    };
  }
  
  // Fallback: try to extract any year from the text
  const yearMatch = periodText.match(/(\d{4})/);
  if (yearMatch) {
    const year = parseInt(yearMatch[1], 10);
    console.log(`[FNB_PARSER] Could not parse full period, extracted year: ${year}`);
    return {
      startDate: new Date(year, 0, 1),
      endDate: new Date(year, 11, 31),
      startYear: year,
      endYear: year,
      startMonth: 0,
      endMonth: 11
    };
  }
  
  console.log('[FNB_PARSER] Failed to parse statement period, using defaults');
  return {
    startDate: defaultStart,
    endDate: defaultEnd,
    startYear: defaultStart.getFullYear(),
    endYear: defaultEnd.getFullYear(),
    startMonth: defaultStart.getMonth(),
    endMonth: defaultEnd.getMonth()
  };
}

/**
 * Parse a date string in FNB format
 * Supports DD/MM/YYYY, DD-MM-YYYY, DD/MM (no year), DD MMM (no year), DD MMM YYYY
 */
function parseFNBDate(
  dateStr: string, 
  statementPeriod: { startDate: Date; endDate: Date; startYear: number; endYear: number; startMonth: number; endMonth: number },
  previousDate?: Date
): { date: Date; month: number } | null {
  if (!dateStr) return null;
  
  const cleaned = dateStr.trim();
  
  // Month name mapping
  const months: Record<string, number> = {
    'jan': 0, 'feb': 1, 'mar': 2, 'apr': 3, 'may': 4, 'jun': 5,
    'jul': 6, 'aug': 7, 'sep': 8, 'oct': 9, 'nov': 10, 'dec': 11,
    'january': 0, 'february': 1, 'march': 2, 'april': 3, 'june': 5,
    'july': 6, 'august': 7, 'september': 8, 'october': 9, 'november': 10, 'december': 11
  };
  
  // DD/MM/YYYY format (full year) - most reliable
  const matchFull = cleaned.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (matchFull) {
    const day = parseInt(matchFull[1] || '1', 10);
    const month = parseInt(matchFull[2] || '1', 10) - 1;
    const year = parseInt(matchFull[3] || '2000', 10);
    return { date: new Date(year, month, day), month };
  }
  
  // DD MMM YYYY format (full year)
  const matchMonthNameFull = cleaned.match(/^(\d{1,2})\s+(\w+)\s+(\d{4})$/i);
  if (matchMonthNameFull) {
    const day = parseInt(matchMonthNameFull[1] || '1', 10);
    const monthStr = (matchMonthNameFull[2] || 'jan').toLowerCase();
    const month = months[monthStr] ?? 0;
    const year = parseInt(matchMonthNameFull[3] || '2000', 10);
    return { date: new Date(year, month, day), month };
  }
  
  // DD MMM format (no year - common in FNB statements like "01 Sep")
  const matchMonthName = cleaned.match(/^(\d{1,2})\s+(\w+)$/i);
  if (matchMonthName) {
    const day = parseInt(matchMonthName[1] || '1', 10);
    const monthStr = (matchMonthName[2] || 'jan').toLowerCase();
    const month = months[monthStr] ?? 0;
    
    // Infer year based on statement period and previous transaction
    const year = inferYearForTransaction(month, statementPeriod, previousDate);
    
    console.log(`[FNB_PARSER] Inferred year for "${cleaned}": ${year} (month=${month})`);
    return { date: new Date(year, month, day), month };
  }
  
  // DD/MM format (no year)
  const matchDDMM = cleaned.match(/^(\d{1,2})[\/\-](\d{1,2})$/);
  if (matchDDMM) {
    const day = parseInt(matchDDMM[1] || '1', 10);
    const month = parseInt(matchDDMM[2] || '1', 10) - 1; // 0-indexed
    
    // Infer year based on statement period and previous transaction
    const year = inferYearForTransaction(month, statementPeriod, previousDate);
    
    console.log(`[FNB_PARSER] Inferred year for "${cleaned}": ${year} (month=${month})`);
    return { date: new Date(year, month, day), month };
  }
  
  return null;
}

/**
 * Infer the year for a transaction based on its month, the statement period, and previous transaction
 */
function inferYearForTransaction(
  transactionMonth: number,
  statementPeriod: { startDate: Date; endDate: Date; startYear: number; endYear: number; startMonth: number; endMonth: number },
  previousDate?: Date
): number {
  const { startYear, endYear, startMonth, endMonth } = statementPeriod;
  
  // Case 1: Statement period is within a single year
  if (startYear === endYear) {
    // Transaction month is within the statement period
    if (transactionMonth >= startMonth && transactionMonth <= endMonth) {
      return startYear;
    }
    
    // Transaction month is before the period - likely from the same year (or previous year if very early)
    if (transactionMonth < startMonth) {
      // If previous transaction exists and was in a later month, this must be previous year
      if (previousDate && previousDate.getMonth() > transactionMonth && previousDate.getMonth() >= startMonth) {
        return startYear - 1;
      }
      return startYear;
    }
    
    // Transaction month is after the period
    if (transactionMonth > endMonth) {
      // If previous transaction exists and was in an earlier month, this could be next year
      if (previousDate && previousDate.getMonth() < transactionMonth && previousDate.getMonth() <= endMonth) {
        return startYear + 1;
      }
      return startYear;
    }
    
    return startYear;
  }
  
  // Case 2: Statement period spans two years (e.g., Dec 2024 to Jan 2025)
  // This typically means startMonth > endMonth (e.g., 11 > 0 for Dec to Jan)
  
  // Transaction month matches the start month or is between start and Dec
  if (transactionMonth >= startMonth || transactionMonth === 11) {
    // Check if we should use startYear or if we've already rolled over
    if (previousDate) {
      const prevMonth = previousDate.getMonth();
      const prevYear = previousDate.getFullYear();
      
      // If previous transaction was in a later month of the year boundary, we've rolled over
      if (prevYear === endYear && prevMonth <= endMonth) {
        // We're in the end year now, but this transaction is from start year
        if (transactionMonth >= startMonth) {
          return startYear;
        }
      }
      
      // If previous transaction was in the start year, check if we should roll over
      if (prevYear === startYear && prevMonth >= startMonth) {
        // Check if this transaction month suggests we've moved to the next year
        if (transactionMonth <= endMonth && transactionMonth < startMonth) {
          return endYear;
        }
        return startYear;
      }
    }
    
    return startYear;
  }
  
  // Transaction month is in the end year range (typically Jan-Mar for a Dec-Jan statement)
  if (transactionMonth <= endMonth) {
    return endYear;
  }
  
  // Fallback: use previous transaction date if available
  if (previousDate) {
    const prevMonth = previousDate.getMonth();
    
    // If current month is less than previous month, we likely rolled over to next year
    if (transactionMonth < prevMonth && prevMonth >= 10 && transactionMonth <= 2) {
      return previousDate.getFullYear() + 1;
    }
    
    return previousDate.getFullYear();
  }
  
  // Final fallback
  return startYear;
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
      
      // Parse statement period to get full date range
      const statementPeriod = parseStatementPeriod(queryResults);
      console.log(`[FNB_PARSER] Statement period: ${statementPeriod.startDate.toISOString().split('T')[0]} to ${statementPeriod.endDate.toISOString().split('T')[0]} (years: ${statementPeriod.startYear}-${statementPeriod.endYear})`);
      
      // Process data rows
      let previousDate: Date | undefined = undefined;
      let transactionsOutsidePeriod = 0;
      
      for (let i = 1; i < rowArray.length; i++) {
        const row = rowArray[i];
        if (!row) continue;
        
        const dateStr = row[dateCol] || '';
        const description = row[descCol] || '';
        const amountStr = row[amountCol] || '';
        const balanceStr = row[balanceCol] || '';
        
        console.log(`[FNB_PARSER] Row ${i}: date="${dateStr}", desc="${description}", amount="${amountStr}", balance="${balanceStr}"`);
        
        const dateResult = parseFNBDate(dateStr, statementPeriod, previousDate);
        if (!dateResult) {
          console.log(`[FNB_PARSER] Row ${i}: Skipped - invalid date`);
          continue;
        }
        
        const date = dateResult.date;
        
        // Validate transaction is within reasonable range of statement period
        const daysDiff = Math.abs((date.getTime() - statementPeriod.startDate.getTime()) / (1000 * 60 * 60 * 24));
        const maxDaysOutside = 180; // 6 months
        if (date < statementPeriod.startDate && daysDiff > maxDaysOutside) {
          console.log(`[FNB_PARSER] Row ${i}: WARNING - Transaction date ${date.toISOString().split('T')[0]} is ${Math.floor(daysDiff)} days before statement period start`);
          transactionsOutsidePeriod++;
        }
        if (date > statementPeriod.endDate && daysDiff > maxDaysOutside) {
          console.log(`[FNB_PARSER] Row ${i}: WARNING - Transaction date ${date.toISOString().split('T')[0]} is ${Math.floor(daysDiff)} days after statement period end`);
          transactionsOutsidePeriod++;
        }
        
        previousDate = date; // Track for chronological validation
        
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
      
      // Log summary of date parsing
      if (transactionsOutsidePeriod > 0) {
        console.log(`[FNB_PARSER] WARNING: ${transactionsOutsidePeriod} transactions found significantly outside statement period`);
      }
    }
    
    // If FNB-specific parsing didn't work, fall back to generic
    if (transactions.length === 0) {
      console.log('[FNB_PARSER] No transactions parsed, falling back to generic parser');
      return genericParser.parseTable(tableBlocks);
    }
    
    console.log(`[FNB_PARSER] Successfully parsed ${transactions.length} transactions`);
    return transactions;
  }
};

export default fnbParser;

