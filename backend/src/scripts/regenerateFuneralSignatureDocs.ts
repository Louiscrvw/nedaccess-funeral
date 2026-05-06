/**
 * One-off script: re-generates signature PDFs for all submitted/completed
 * funeral cover applications, replacing the broken documents that were
 * produced while the consultant_consultant_signature key mismatch was active.
 *
 * Safe to run multiple times — saveToApplicationDocuments does a
 * delete-then-insert per (application_id, doc_key).
 *
 * Run on staging first, verify a PDF, then run on production.
 *
 * Usage:
 *   yarn regen:funeral-signatures
 *
 * Or after building:
 *   node dist/scripts/regenerateFuneralSignatureDocs.js
 */
import { AppDataSource } from '../config/typeorm.ops';
import { generateSignatureDocuments } from '../services/signatureDocuments';
import { collectCurrentAnswers } from '../services/validation';

async function main() {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  const apps: Array<{ id: number; product_key: string }> = await AppDataSource.query(`
    SELECT a.id, p.key_slug AS product_key
    FROM applications a
    JOIN products p ON p.id = a.product_id
    JOIN workflow_instances wi ON wi.application_id = a.id
    WHERE p.key_slug IN ('funeral_cover', 'funeral_fixed')
      AND wi.current_state IN ('SUBMITTED', 'COMPLETED')
    ORDER BY a.id
  `);

  console.log(`Found ${apps.length} funeral application(s) to reprocess`);

  if (apps.length === 0) {
    console.log('Nothing to do.');
    await AppDataSource.destroy();
    return;
  }

  let success = 0;
  let failed = 0;

  for (const app of apps) {
    try {
      console.log(`Processing application ${app.id} (${app.product_key})...`);
      const formData = await collectCurrentAnswers(app.id);
      await generateSignatureDocuments(app.id, app.product_key, formData);
      console.log(`  Done`);
      success++;
    } catch (err: any) {
      console.error(`  Failed for application ${app.id}:`, err.message);
      failed++;
    }
  }

  console.log(`\nCompleted: ${success} succeeded, ${failed} failed`);

  await AppDataSource.destroy();
}

main().catch(err => {
  console.error('Unhandled error:', err);
  process.exit(1);
});
