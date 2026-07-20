/**
 * Backfill Script: Populate calculation_metadata for historical salaried income verification records
 *
 * Records verified before calculation_metadata was added store monthly_credits but no per-month
 * weight/exclusion trace. This script reconstructs that trace by running calculateAverageIncome
 * over the stored monthly_credits using the current system_settings outlier thresholds, then
 * only writes the result when the recomputed average matches the stored extracted_average (within
 * a small epsilon). Records where they diverge (e.g. outlier thresholds changed since verification,
 * or the record predates the two-tier outlier scheme) are logged and left for manual retry.
 *
 * Commission records are intentionally skipped — their stored average comes from
 * calculateCommissionIncome (strip highest/lowest + 80% factor), which produces a different number
 * than calculateAverageIncome and cannot be reconstructed via this path.
 *
 * Defaults to DRY RUN — reports what would be updated without writing anything.
 * Pass --apply to commit changes to the database.
 *
 * Usage:
 *   yarn ts-node src/scripts/backfill-calculation-metadata.ts
 *   yarn ts-node src/scripts/backfill-calculation-metadata.ts --apply
 */

import { AppDataSource } from '../config/typeorm.ops';
import { env } from '../config/env';
import { getIntegrationConfig } from '../services/integrationConfig';
import {
  calculateAverageIncome,
  DEFAULT_PAY_CYCLE_CONFIG,
  DEFAULT_OUTLIER_CONFIG,
  type OutlierConfig,
  type CalculationMetadata,
} from '../services/bankStatementParser';
import type { MonthlyCredit } from '../services/bankStatementParser';

const MATCH_EPSILON = 0.02; // N$0.02 tolerance for floating-point drift

interface VerificationRow {
  id: number;
  application_id: number | null;
  agent_application_id: number | null;
  income_type: string;
  monthly_credits: string;
  extracted_average: number | null;
}

async function main() {
  const applyChanges = process.argv.includes('--apply');

  console.log('\n=== Backfill: calculation_metadata for salaried income verifications ===\n');
  console.log(`Mode: ${applyChanges ? 'APPLY (writes to database)' : 'DRY RUN (no changes written)'}`);
  if (!applyChanges) {
    console.log('   (Run with --apply to commit changes)\n');
  }

  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
      console.log('Database connected\n');
    }

    // Fetch current outlier config from system_settings (falls back to env defaults)
    const [softOutlierPercent, hardExcludePercent, minMonthsAfterExclusion] = await Promise.all([
      getIntegrationConfig('income_verification_soft_outlier_percent', env.INCOME_VERIFICATION_SOFT_OUTLIER_PERCENT) as Promise<number>,
      getIntegrationConfig('income_verification_hard_exclude_percent', env.INCOME_VERIFICATION_HARD_EXCLUDE_PERCENT) as Promise<number>,
      getIntegrationConfig('income_verification_min_months_after_exclusion', env.INCOME_VERIFICATION_MIN_MONTHS_AFTER_EXCLUSION) as Promise<number>,
    ]);
    const outlierConfig: OutlierConfig = { softOutlierPercent, hardExcludePercent, minMonthsAfterExclusion };

    console.log('Outlier config used for reconstruction:');
    console.log(`  soft_outlier_percent:          ${softOutlierPercent}%`);
    console.log(`  hard_exclude_percent:          ${hardExcludePercent}%`);
    console.log(`  min_months_after_exclusion:    ${minMonthsAfterExclusion}\n`);

    const rows = await AppDataSource.query<VerificationRow[]>(
      `SELECT id, application_id, agent_application_id, income_type, monthly_credits, extracted_average
       FROM income_verifications
       WHERE calculation_metadata IS NULL
         AND monthly_credits IS NOT NULL
         AND income_type = 'salary'
       ORDER BY id ASC`
    );

    if (rows.length === 0) {
      console.log('No salaried income verification records without calculation_metadata found.\n');
      return;
    }

    console.log(`Found ${rows.length} salaried record(s) to process.\n`);

    let alreadyPopulated = 0;
    let willUpdate = 0;
    let mismatched = 0;
    let errors = 0;

    const updates: Array<{ id: number; appId: number | null; metadataJson: string }> = [];

    for (const row of rows) {
      try {
        const rawCredits: Array<{ month: string; amount: number; date: string }> = JSON.parse(row.monthly_credits);
        if (!Array.isArray(rawCredits) || rawCredits.length === 0) {
          console.log(`  [id=${row.id}] Skipped — empty monthly_credits array`);
          continue;
        }

        const monthlyCredits: MonthlyCredit[] = rawCredits.map((c: any) => ({
          month: c.month,
          amount: c.amount,
          date: new Date(c.date),
          description: c.description ?? '',
        }));

        const { average: recomputedAverage, trace } = calculateAverageIncome(monthlyCredits, true, outlierConfig);

        const storedAverage = row.extracted_average ?? 0;
        const diff = Math.abs(recomputedAverage - storedAverage);
        if (diff > MATCH_EPSILON) {
          mismatched++;
          const appId = row.application_id ?? row.agent_application_id;
          console.log(
            `  [id=${row.id}] app=${appId ?? 'N/A'} MISMATCH — stored ${storedAverage.toFixed(2)}, recomputed ${recomputedAverage.toFixed(2)} (diff=${diff.toFixed(2)}) — skipped, retry verification manually`
          );
          continue;
        }

        const metadata: CalculationMetadata = {
          payCycleConfig: DEFAULT_PAY_CYCLE_CONFIG,
          outlierConfig,
          streams: [trace],
        };

        willUpdate++;
        const appId = row.application_id ?? row.agent_application_id;
        updates.push({ id: row.id, appId, metadataJson: JSON.stringify(metadata) });

      } catch (err) {
        console.error(`  [id=${row.id}] Failed to process: ${err instanceof Error ? err.message : String(err)}`);
        errors++;
      }
    }

    console.log('\n--- Summary ---');
    console.log(`Total records:               ${rows.length}`);
    console.log(`Already populated:           ${alreadyPopulated}`);
    console.log(`Would update (avg matched):  ${willUpdate}`);
    console.log(`Mismatched — skipped:        ${mismatched}`);
    console.log(`Parse/process errors:        ${errors}`);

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
           SET calculation_metadata = @0,
               updated_at           = GETUTCDATE()
           WHERE id = @1`,
          [u.metadataJson, u.id]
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
