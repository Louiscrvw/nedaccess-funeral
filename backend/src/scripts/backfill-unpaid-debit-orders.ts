/**
 * Backfill Script: Populate unpaid_debit_order_count and unpaid_debit_orders for existing income verification records
 *
 * Historical records were verified before the unpaid debit order columns existed. Their
 * all_transactions JSON is already stored, so we can re-run detectUnpaidDebitOrders over
 * each row to populate the new columns without re-running OCR.
 *
 * Defaults to DRY RUN — reports what would be updated without writing anything.
 * Pass --apply to commit changes to the database.
 *
 * Usage:
 *   yarn ts-node src/scripts/backfill-unpaid-debit-orders.ts
 *   yarn ts-node src/scripts/backfill-unpaid-debit-orders.ts --apply
 */

import { AppDataSource } from '../config/typeorm.ops';
import { detectUnpaidDebitOrders } from '../services/incomeVerification';

interface VerificationRow {
  id: number;
  application_id: number | null;
  agent_application_id: number | null;
  all_transactions: string;
  unpaid_debit_order_count: number | null;
}

async function main() {
  const applyChanges = process.argv.includes('--apply');

  console.log('\n=== Backfill: unpaid_debit_order_count / unpaid_debit_orders ===\n');
  console.log(`Mode: ${applyChanges ? 'APPLY (writes to database)' : 'DRY RUN (no changes written)'}`);
  if (!applyChanges) {
    console.log('   (Run with --apply to commit changes)\n');
  }

  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
      console.log('Database connected\n');
    }

    // Fetch all records that have transaction data (the raw input we need to re-process)
    const rows = await AppDataSource.query<VerificationRow[]>(
      `SELECT id, application_id, agent_application_id, all_transactions, unpaid_debit_order_count
       FROM income_verifications
       WHERE all_transactions IS NOT NULL
       ORDER BY id ASC`
    );

    if (rows.length === 0) {
      console.log('No income verification records with all_transactions found.\n');
      return;
    }

    console.log(`Found ${rows.length} record(s) to process.\n`);

    let alreadyPopulated = 0;
    let willUpdate = 0;
    let withUnpaids = 0;
    let errors = 0;

    const updates: Array<{ id: number; appId: number | null; count: number; transactionsJson: string }> = [];

    for (const row of rows) {
      try {
        const transactions = JSON.parse(row.all_transactions);

        // Dates are stored as strings in JSON; detectUnpaidDebitOrders expects Date objects
        const hydrated = transactions.map((t: any) => ({
          ...t,
          date: new Date(t.date),
        }));

        const result = detectUnpaidDebitOrders(hydrated);
        const transactionsJson = JSON.stringify(result.transactions);

        if (row.unpaid_debit_order_count !== null && row.unpaid_debit_order_count === result.count) {
          alreadyPopulated++;
          continue;
        }

        willUpdate++;
        if (result.count > 0) withUnpaids++;

        const appId = row.application_id ?? row.agent_application_id;
        updates.push({ id: row.id, appId, count: result.count, transactionsJson });

        if (result.count > 0) {
          console.log(`  [id=${row.id}] app=${appId ?? 'N/A'} → ${result.count} unpaid(s):`);
          result.transactions.forEach(t =>
            console.log(`      ${t.month}  ${t.description}`)
          );
        }
      } catch (err) {
        console.error(`  [id=${row.id}] Failed to parse/process: ${err instanceof Error ? err.message : String(err)}`);
        errors++;
      }
    }

    console.log('\n--- Summary ---');
    console.log(`Total records:         ${rows.length}`);
    console.log(`Already up-to-date:    ${alreadyPopulated}`);
    console.log(`Would update:          ${willUpdate}`);
    console.log(`  Of which have unpaid orders: ${withUnpaids}`);
    console.log(`Parse errors:          ${errors}`);

    if (!applyChanges) {
      console.log('\nDry run complete. No changes written.');
      console.log('Run with --apply to commit these updates.\n');
      return;
    }

    if (updates.length === 0) {
      console.log('\nNothing to update.\n');
      return;
    }

    console.log(`\nApplying ${updates.length} update(s)...`);

    let successCount = 0;
    let errorCount = 0;

    for (const u of updates) {
      try {
        await AppDataSource.query(
          `UPDATE income_verifications
           SET unpaid_debit_order_count = @0,
               unpaid_debit_orders      = @1,
               updated_at               = GETUTCDATE()
           WHERE id = @2`,
          [u.count, u.transactionsJson, u.id]
        );
        successCount++;
      } catch (err) {
        console.error(`  [id=${u.id}] Update failed: ${err instanceof Error ? err.message : String(err)}`);
        errorCount++;
      }
    }

    console.log(`\nDone. Updated: ${successCount}, Errors: ${errorCount}\n`);

  } catch (err) {
    console.error('\nFatal error:', err);
    process.exit(1);
  } finally {
    if (AppDataSource.isInitialized) {
      await AppDataSource.destroy();
    }
  }
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
