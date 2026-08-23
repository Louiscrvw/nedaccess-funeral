/**
 * Read-only regression harness: re-parse stored OCR blocks and compare with
 * the persisted income_verifications row.
 *
 * Replays every completed bank-statement OCR record through the current
 * parseBankStatementForVerification pipeline and diffs the result against
 * whatever was written to income_verifications at the time.
 *
 * Output is sorted by magnitude of change (largest income delta first), with
 * per-bank rollups at the end.  This is the standing gate for Slice 1 — run
 * it before and after each parser change to size the impact against real data.
 *
 * NEVER writes to the database.  There is no --apply mode.
 *
 * Usage (PowerShell):
 *   cd backend
 *   yarn tsx src/scripts/reparse-bank-statements.ts
 *   yarn tsx src/scripts/reparse-bank-statements.ts --verbose
 *
 * Scripts are an explicit exception to the no-inline-SQL rule
 * (see .cursor/rules/01-sql-files-rule.mdc).
 */

import { AppDataSource } from '../config/typeorm.ops';
import { parseBankStatementForVerification } from '../services/bankStatementParser';

// ---------------------------------------------------------------------------
// Database row shapes
// ---------------------------------------------------------------------------

interface OcrRow {
  ocr_id: number;
  iv_id: number | null;
  application_id: number | null;
  agent_application_id: number | null;
  features: string | null;
  query_results: string | null;
  detected_bank: string | null;
  declared_income: string | null;
  extracted_average: string | null;
  status: string | null;
  all_transactions: string | null;
}

// ---------------------------------------------------------------------------
// Report entry
// ---------------------------------------------------------------------------

interface Entry {
  ocrId: number;
  ivId: number | null;
  appRef: string;
  bank: string;
  prevAvg: number;
  newAvg: number;
  avgDelta: number;
  prevTxCount: number;
  newTxCount: number;
  prevCreditCount: number;
  newCreditCount: number;
  prevStatus: string;
  repairedCount: number;
  signCorrectedCount: number;
  ledgerGapCount: number;
  parseFlags: string[];
  error: string | null;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function pct(a: number, b: number): string {
  if (b === 0) return a === 0 ? '0%' : '∞%';
  return `${((a - b) / Math.abs(b) * 100).toFixed(1)}%`;
}

function bar(entry: Entry): string {
  const sign = entry.avgDelta >= 0 ? '+' : '';
  return `  OCR ${String(entry.ocrId).padStart(5)} | ${entry.bank.padEnd(15)} | ` +
    `prev N$${entry.prevAvg.toFixed(0).padStart(8)} → new N$${entry.newAvg.toFixed(0).padStart(8)} ` +
    `(${sign}${entry.avgDelta.toFixed(0)} / ${pct(entry.newAvg, entry.prevAvg)}) | ` +
    `txn ${entry.prevTxCount}→${entry.newTxCount} | cr ${entry.prevCreditCount}→${entry.newCreditCount} | ` +
    `repaired=${entry.repairedCount} gap=${entry.ledgerGapCount} flip=${entry.signCorrectedCount}`;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const verbose = process.argv.includes('--verbose');

  console.log('\n=== Bank Statement Re-parse Harness (read-only) ===\n');
  console.log('Replays stored OCR blocks through the current parser and diffs against income_verifications.\n');

  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }
  console.log('Database connected.\n');

  // Pull every completed bank-statement OCR + its most recent income verification.
  const rows = await AppDataSource.query<OcrRow[]>(
    `SELECT
       ocr.id                     AS ocr_id,
       iv.id                      AS iv_id,
       COALESCE(iv.application_id, iv.agent_application_id)
                                  AS application_id,
       iv.agent_application_id,
       ocr.features,
       ocr.query_results,
       iv.detected_bank,
       iv.declared_income,
       iv.extracted_average,
       iv.status,
       iv.all_transactions
     FROM document_ocr ocr
     JOIN application_documents ad ON ad.id = ocr.application_document_id
     JOIN income_verifications   iv ON iv.document_ocr_id = ocr.id
     WHERE ad.doc_key = 'bank_statement'
       AND ocr.status  = 'COMPLETED'
       AND ocr.features IS NOT NULL
     ORDER BY ocr.id ASC`
  );

  if (rows.length === 0) {
    console.log('No completed bank-statement OCR records with income verifications found.\n');
    await AppDataSource.destroy();
    return;
  }

  console.log(`Found ${rows.length} record(s) to process.\n`);

  const entries: Entry[] = [];
  let errCount = 0;

  for (const row of rows) {
    const appRef = row.application_id
      ? `app ${row.application_id}`
      : row.agent_application_id
      ? `agent-app ${row.agent_application_id}`
      : 'unknown';

    const prevAvg = parseFloat(row.extracted_average ?? '0') || 0;
    const bank = row.detected_bank ?? 'unknown';

    // Hydrate stored transactions for counts.
    let prevTxns: any[] = [];
    try { prevTxns = JSON.parse(row.all_transactions ?? '[]'); } catch { /* ignore */ }
    const prevTxCount = prevTxns.length;
    const prevCreditCount = prevTxns.filter((t: any) => t.type === 'credit').length;

    let entry: Entry;

    try {
      const features = JSON.parse(row.features ?? '{}');
      const blocks: any[] = features.blocks ?? [];
      const queryResults: Record<string, any> = JSON.parse(row.query_results ?? '{}');
      const declaredIncome = parseFloat(row.declared_income ?? '0') || 0;

      const result = parseBankStatementForVerification(
        blocks,
        bank,
        queryResults,
        undefined,
        undefined,
        1,
        declaredIncome ? { declaredIncome, maxCreditAmount: declaredIncome * 3, maxDeclaredIncomeMultiple: 50 } : undefined,
      );

      const repairedCount      = result.transactions.filter((t: any) => t.origin === 'repaired').length;
      const signCorrectedCount = result.transactions.filter((t: any) => t.origin === 'sign_corrected').length;
      const ledgerGapCount     = result.transactions.filter((t: any) => t.origin === 'ledger_gap').length;

      entry = {
        ocrId:            row.ocr_id,
        ivId:             row.iv_id,
        appRef,
        bank:             result.bankType ?? bank,
        prevAvg,
        newAvg:           result.averageIncome,
        avgDelta:         result.averageIncome - prevAvg,
        prevTxCount,
        newTxCount:       result.transactions.length,
        prevCreditCount,
        newCreditCount:   result.credits.length,
        prevStatus:       row.status ?? '',
        repairedCount,
        signCorrectedCount,
        ledgerGapCount,
        parseFlags:       result.parseQualityFlags,
        error:            null,
      };
    } catch (err: any) {
      errCount++;
      entry = {
        ocrId:            row.ocr_id,
        ivId:             row.iv_id,
        appRef,
        bank,
        prevAvg,
        newAvg:           0,
        avgDelta:         -prevAvg,
        prevTxCount,
        newTxCount:       0,
        prevCreditCount,
        newCreditCount:   0,
        prevStatus:       row.status ?? '',
        repairedCount:    0,
        signCorrectedCount: 0,
        ledgerGapCount:   0,
        parseFlags:       [],
        error:            String(err?.message ?? err),
      };
      console.error(`  ERROR on OCR ${row.ocr_id} (${appRef}): ${entry.error}`);
    }

    entries.push(entry);
  }

  // ---------------------------------------------------------------------------
  // Sort by absolute income delta (largest impact first).
  // ---------------------------------------------------------------------------
  entries.sort((a, b) => Math.abs(b.avgDelta) - Math.abs(a.avgDelta));

  console.log('─'.repeat(120));
  console.log('Results (sorted by |income delta|, largest first):\n');

  for (const e of entries) {
    if (e.error) {
      console.log(`  OCR ${String(e.ocrId).padStart(5)} | ${e.bank.padEnd(15)} | ERROR: ${e.error}`);
      continue;
    }
    const changed =
      Math.abs(e.avgDelta) > 1 ||
      e.prevTxCount !== e.newTxCount ||
      e.prevCreditCount !== e.newCreditCount ||
      e.repairedCount > 0 ||
      e.ledgerGapCount > 0;

    if (!verbose && !changed) continue;
    console.log(bar(e));

    if (verbose && e.parseFlags.length > 0) {
      for (const flag of e.parseFlags) {
        console.log(`    FLAG: ${flag}`);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Per-bank rollup.
  // ---------------------------------------------------------------------------
  const byBank = new Map<string, Entry[]>();
  for (const e of entries) {
    if (!byBank.has(e.bank)) byBank.set(e.bank, []);
    byBank.get(e.bank)!.push(e);
  }

  console.log('\n' + '─'.repeat(120));
  console.log('Per-bank rollup:\n');
  console.log(`  ${'Bank'.padEnd(18)} | Count | Repaired | Gaps | Flipped | Avg income delta`);
  console.log(`  ${'-'.repeat(18)}-|-------|----------|------|---------|------------------`);
  for (const [bankName, bankEntries] of [...byBank.entries()].sort()) {
    const totalRepaired  = bankEntries.reduce((s, e) => s + e.repairedCount, 0);
    const totalGaps      = bankEntries.reduce((s, e) => s + e.ledgerGapCount, 0);
    const totalFlipped   = bankEntries.reduce((s, e) => s + e.signCorrectedCount, 0);
    const avgDelta       = bankEntries.reduce((s, e) => s + e.avgDelta, 0) / bankEntries.length;
    const sign = avgDelta >= 0 ? '+' : '';
    console.log(
      `  ${bankName.padEnd(18)} | ${String(bankEntries.length).padStart(5)} | ` +
      `${String(totalRepaired).padStart(8)} | ${String(totalGaps).padStart(4)} | ` +
      `${String(totalFlipped).padStart(7)} | ${sign}N$${avgDelta.toFixed(0)}`
    );
  }

  // ---------------------------------------------------------------------------
  // Summary.
  // ---------------------------------------------------------------------------
  const totalRepaired      = entries.reduce((s, e) => s + e.repairedCount, 0);
  const totalGaps          = entries.reduce((s, e) => s + e.ledgerGapCount, 0);
  const totalFlipped       = entries.reduce((s, e) => s + e.signCorrectedCount, 0);
  const changed            = entries.filter(e => !e.error && (Math.abs(e.avgDelta) > 1 || e.prevTxCount !== e.newTxCount)).length;
  const unchanged          = entries.length - changed - errCount;

  console.log('\n' + '─'.repeat(120));
  console.log(`Summary: ${entries.length} records processed`);
  console.log(`  Changed:   ${changed}`);
  console.log(`  Unchanged: ${unchanged}`);
  console.log(`  Errors:    ${errCount}`);
  console.log(`  Total amount repairs:    ${totalRepaired}`);
  console.log(`  Total ledger gaps:       ${totalGaps}`);
  console.log(`  Total sign corrections:  ${totalFlipped}`);
  console.log('');

  await AppDataSource.destroy();
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
