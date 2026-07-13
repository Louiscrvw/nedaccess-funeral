/**
 * Nedbank Namibia Over-the-Counter (OTC) Account Statement Parser
 *
 * This parser handles the specific output produced by AWS Textract when analysing
 * Nedbank OTC printed statements.  Unlike the online banking statement format,
 * Textract returns only LINE/WORD blocks (no TABLE/CELL blocks) for these
 * documents.  Column assignment is therefore derived from the horizontal
 * (Left) position of each LINE block's BoundingBox.
 *
 * Statement column order (left → right):
 *   TXN DATE | TXN REFERENCE NO | TRANSACTION DESCRIPTION
 *   | TXN CHARGE | VAT AMOUNT | DEBIT AMOUNT | CREDIT AMOUNT | RUNNING BALANCE
 *
 * Date format in the transaction rows: YYYYMMDD (8 digits, no separators)
 */

import type { BankStatementTransaction, BankParser } from './types';
import { normalizeAmountString } from './amountParsing';

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/** Parse an 8-digit YYYYMMDD date string. Returns null when input is invalid. */
function parseOtcDate(raw: string): Date | null {
  const s = raw.trim();
  if (!/^\d{8}$/.test(s)) return null;

  const year  = parseInt(s.slice(0, 4), 10);
  const month = parseInt(s.slice(4, 6), 10) - 1; // 0-indexed
  const day   = parseInt(s.slice(6, 8), 10);

  const d = new Date(year, month, day);
  // Sanity-check: day/month must survive round-trip
  if (d.getFullYear() !== year || d.getMonth() !== month || d.getDate() !== day) {
    return null;
  }
  return d;
}

/** Parse a monetary amount string. Delegates locale-aware comma/period disambiguation to normalizeAmountString(). */
function parseOtcAmount(raw: string): number | null {
  if (!raw) return null;
  // Remove currency symbols and leading/trailing whitespace
  let s = raw.replace(/[N$RNAD]/gi, '').trim();
  const negative = s.startsWith('-');
  s = s.replace(/^-/, '');
  s = normalizeAmountString(s);
  const n = parseFloat(s);
  if (isNaN(n)) return null;
  return negative ? -n : n;
}

// ---------------------------------------------------------------------------
// Row grouping via vertical clustering
// ---------------------------------------------------------------------------

interface LineBlock {
  text: string;
  left: number; // BoundingBox.Left  (0–1)
  top:  number; // BoundingBox.Top   (0–1, page-relative)
  page: number; // Textract page number (1-indexed)
}

/** Group LINE blocks into logical rows by clustering on Top position. */
function groupIntoRows(lines: LineBlock[], toleranceY = 0.003): LineBlock[][] {
  if (lines.length === 0) return [];

  const sorted = [...lines].sort((a, b) => a.top - b.top);
  const rows: LineBlock[][] = [];
  let current: LineBlock[] = [sorted[0]!];
  let rowTop = sorted[0]!.top;

  for (let i = 1; i < sorted.length; i++) {
    const line = sorted[i]!;
    if (line.top - rowTop <= toleranceY) {
      current.push(line);
    } else {
      rows.push(current);
      current = [line];
      rowTop = line.top;
    }
  }
  rows.push(current);

  return rows;
}

// ---------------------------------------------------------------------------
// Column boundary detection
// ---------------------------------------------------------------------------

interface ColumnBoundaries {
  debitLeft:   number;
  creditLeft:  number;
  balanceLeft: number;
}

/**
 * Scan the header rows (the two rows that contain TXN DATE, TXN REFERENCE NO,
 * DEBIT, CREDIT, RUNNING etc.) and return the Left positions for the three
 * right-hand money columns that matter for income verification.
 *
 * Falls back to the values measured from the example document when the header
 * cannot be located.
 */
function detectColumnBoundaries(
  headerRows: LineBlock[][]
): ColumnBoundaries {
  // Defaults derived from the example OCR file
  const defaults: ColumnBoundaries = {
    debitLeft:   0.661,
    creditLeft:  0.753,
    balanceLeft: 0.843,
  };

  for (const row of headerRows) {
    for (const line of row) {
      const t = line.text.trim().toUpperCase();
      if (t === 'DEBIT')   defaults.debitLeft   = line.left;
      if (t === 'CREDIT')  defaults.creditLeft  = line.left;
      if (t === 'RUNNING') defaults.balanceLeft = line.left;
    }
  }

  return defaults;
}

// ---------------------------------------------------------------------------
// Column classification
// ---------------------------------------------------------------------------

type ColumnName =
  | 'date'
  | 'reference'
  | 'description'
  | 'txn_charge'
  | 'vat'
  | 'debit'
  | 'credit'
  | 'balance'
  | 'unknown';

function classifyColumn(left: number, bounds: ColumnBoundaries): ColumnName {
  // Use creditLeft as the hard boundary between debit and credit.
  // The midpoint was wrong: small debit amounts (right-aligned within the DEBIT
  // column) land between debitLeft and creditLeft but still belong to debit.
  const halfCreditBal = (bounds.creditLeft + bounds.balanceLeft) / 2;

  // Anything at or after balance anchor → balance
  if (left >= bounds.balanceLeft - 0.01) return 'balance';
  // At or past creditLeft → credit (or balance if close to balance anchor)
  if (left >= bounds.creditLeft) {
    if (left >= halfCreditBal) return 'balance';
    return 'credit';
  }
  // Left-hand columns
  if (left < 0.13)  return 'date';
  if (left < 0.26)  return 'reference';
  if (left < 0.53)  return 'description';
  if (left < 0.60)  return 'txn_charge';
  if (left < bounds.debitLeft) return 'vat';
  return 'debit';
}

// ---------------------------------------------------------------------------
// Main parser
// ---------------------------------------------------------------------------

export const nedbankOtcParser: BankParser = {
  bankType: 'nedbank_otc',
  // Detection is structural (no TABLE blocks + nedbank bank name), not by
  // matching bankNames — so this array stays empty.
  bankNames: [],

  parseTable(allBlocks: any[]): BankStatementTransaction[] {
    // -------------------------------------------------------------------
    // 1. Extract LINE blocks — include the Textract page number so we can
    //    process each page independently.  Textract Top coordinates are
    //    page-relative (0–1), so the same Top value on different pages does
    //    NOT mean the same physical row.
    // -------------------------------------------------------------------
    const lineBlocks: LineBlock[] = allBlocks
      .filter((b) => b.BlockType === 'LINE' && b.Text && b.Geometry?.BoundingBox)
      .map((b) => ({
        text: (b.Text as string).trim(),
        left: b.Geometry.BoundingBox.Left as number,
        top:  b.Geometry.BoundingBox.Top  as number,
        page: (b.Page as number) ?? 1,
      }));

    if (lineBlocks.length === 0) return [];

    // -------------------------------------------------------------------
    // 2. Detect column boundaries from page 1 header
    //    (Header layout is the same on every page; detecting once is enough.)
    // -------------------------------------------------------------------
    const page1Lines  = lineBlocks.filter((l) => l.page === 1);
    const txnDateLine = page1Lines.find((l) => l.text.toUpperCase() === 'TXN DATE');

    if (!txnDateLine) return [];

    const headerTop   = txnDateLine.top;
    const headerLines = page1Lines.filter(
      (l) => Math.abs(l.top - headerTop) <= 0.025
    );
    const bounds = detectColumnBoundaries(groupIntoRows(headerLines, 0.005));

    // -------------------------------------------------------------------
    // 3. Process each page independently to avoid cross-page row merging
    // -------------------------------------------------------------------
    const pages = [...new Set(lineBlocks.map((l) => l.page))].sort(
      (a, b) => a - b
    );
    const allTransactions: BankStatementTransaction[] = [];

    for (const page of pages) {
      const pageLines   = lineBlocks.filter((l) => l.page === page);
      const pageTxnDate = pageLines.find((l) => l.text.toUpperCase() === 'TXN DATE');
      // Pages without a header (e.g. purely informational pages) are skipped
      if (!pageTxnDate) continue;

      const pageTxnLines = pageLines.filter(
        (l) => l.top > pageTxnDate.top + 0.025
      );
      const txnRows = groupIntoRows(pageTxnLines, 0.003);

      for (const row of txnRows) {
        const cells: Partial<Record<ColumnName, string>> = {};

        for (const line of row) {
          const col = classifyColumn(line.left, bounds);
          if (col === 'unknown') continue;

          // Concatenate multiple description fragments that share the same row
          if (col === 'description' && cells.description) {
            cells.description += ' ' + line.text;
          } else {
            cells[col] = line.text;
          }
        }

        const dateStr = cells.date ?? '';
        const date    = parseOtcDate(dateStr);
        if (!date) continue;

        const description = cells.description?.trim() ?? '';
        const debitStr    = cells.debit   ?? '';
        const creditStr   = cells.credit  ?? '';
        const balanceStr  = cells.balance ?? '';

        const debit   = parseOtcAmount(debitStr);
        const credit  = parseOtcAmount(creditStr);
        const balance = parseOtcAmount(balanceStr);

        if (credit !== null && credit > 0) {
          const txn: BankStatementTransaction = {
            date,
            description,
            amount: credit,
            type: 'credit',
          };
          if (balance !== null) txn.balance = balance;
          allTransactions.push(txn);
        } else if (debit !== null && debit > 0) {
          const txn: BankStatementTransaction = {
            date,
            description,
            amount: debit,
            type: 'debit',
          };
          if (balance !== null) txn.balance = balance;
          allTransactions.push(txn);
        }
      }
    }

    return allTransactions;
  },
};

export default nedbankOtcParser;
