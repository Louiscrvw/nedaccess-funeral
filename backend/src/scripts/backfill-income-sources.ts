/**
 * One-time backfill script: populate income_sources from legacy employment_status + srcfunds_* data
 *
 * Run once after deploying the AddIncomeSourcesToEmployment migration:
 *   yarn ts-node src/scripts/backfill-income-sources.ts
 *
 * Safe to run multiple times – only processes rows where income_sources IS NULL.
 */

import { AppDataSource } from '../config/typeorm.ops';

interface LegacyRow {
  id: number;
  employment_status: string | null;
  srcfunds_salary: boolean | number;
  srcfunds_business: boolean | number;
  srcfunds_investment: boolean | number;
  srcfunds_pension: boolean | number;
  srcfunds_other: boolean | number;
}

function buildIncomeSources(row: LegacyRow): string {
  const sources: string[] = [];

  // employment_status → primary income source
  if (row.employment_status === 'EMPLOYED')      sources.push('PERMANENT_EMPLOYEE');
  if (row.employment_status === 'SELF_EMPLOYED') sources.push('SELF_EMPLOYED');
  if (row.employment_status === 'RETIRED')       sources.push('PENSIONER');
  // UNEMPLOYED and STUDENT have no direct mapping

  // srcfunds_* supplement (add only if not already derived above)
  const truthy = (v: boolean | number) => v === true || v === 1;
  if (truthy(row.srcfunds_business) && !sources.includes('SELF_EMPLOYED')) {
    sources.push('SELF_EMPLOYED');
  }
  if (truthy(row.srcfunds_pension) && !sources.includes('PENSIONER')) {
    sources.push('PENSIONER');
  }
  if (truthy(row.srcfunds_other)) {
    sources.push('OTHER');
  }
  if (truthy(row.srcfunds_investment) && !sources.includes('OTHER')) {
    sources.push('OTHER');
  }

  return [...new Set(sources)].join(',');
}

async function main() {
  console.log('[backfill-income-sources] Initialising database connection...');

  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  // Fetch all rows where income_sources has not been set yet
  const rows: LegacyRow[] = await AppDataSource.query(`
    SELECT id, employment_status,
           srcfunds_salary, srcfunds_business, srcfunds_investment, srcfunds_pension, srcfunds_other
    FROM employment_details
    WHERE income_sources IS NULL
  `);

  console.log(`[backfill-income-sources] Found ${rows.length} row(s) to process.`);

  let updated = 0;
  let leftEmpty = 0;

  for (const row of rows) {
    const value = buildIncomeSources(row);

    // Write the derived value (may be empty string if no mapping found)
    await AppDataSource.query(
      `UPDATE employment_details SET income_sources = @0 WHERE id = @1`,
      [value, row.id]
    );

    if (value) {
      updated++;
    } else {
      leftEmpty++;
    }
  }

  console.log(`[backfill-income-sources] Done.`);
  console.log(`  Updated with values : ${updated}`);
  console.log(`  Left empty (no map) : ${leftEmpty}`);
  console.log(`  Total processed     : ${rows.length}`);

  await AppDataSource.destroy();
}

main().catch(err => {
  console.error('[backfill-income-sources] FAILED:', err);
  process.exit(1);
});
