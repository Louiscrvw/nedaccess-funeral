/**
 * Re-run demo OCR + income verification for an application (local only).
 *
 * Usage: npx ts-node --transpile-only src/scripts/runDemoOcr.ts [applicationId]
 * Requires OCR_DEMO_MODE=true in .env
 */
import { AppDataSource } from '../config/typeorm.ops';
import { env } from '../config/env';
import {
  clearExistingOcrResults,
  createPendingOcrRecord,
  processDocument,
  type OcrConfig,
} from '../services/documentOcrService';

async function main() {
  const applicationId = Number(process.argv[2] || 25);
  if (!Number.isFinite(applicationId) || applicationId <= 0) {
    throw new Error('Usage: npx ts-node src/scripts/runDemoOcr.ts <applicationId>');
  }

  if (!env.OCR_DEMO_MODE) {
    console.error('OCR_DEMO_MODE is not true — set OCR_DEMO_MODE=true in backend/.env');
    process.exit(1);
  }

  await AppDataSource.initialize();

  // Ensure local DB allows QUERIES mode (legacy CHECK only had DETECT_TEXT/ANALYZE_DOCUMENT)
  const constraints: Array<{ name: string; definition: string }> = await AppDataSource.query(`
    SELECT name, definition
    FROM sys.check_constraints
    WHERE parent_object_id = OBJECT_ID('document_ocr')
      AND definition LIKE '%textract_mode%'
  `);
  const allowsQueries = constraints.some((c) => c.definition.includes('QUERIES'));
  if (!allowsQueries) {
    for (const c of constraints) {
      await AppDataSource.query(`ALTER TABLE document_ocr DROP CONSTRAINT [${c.name}]`);
      console.log(`[DEMO_OCR] Dropped stale constraint ${c.name}`);
    }
    await AppDataSource.query(`
      ALTER TABLE document_ocr
      ADD CONSTRAINT CK_document_ocr_textract_mode
      CHECK (textract_mode IN ('DETECT_TEXT', 'ANALYZE_DOCUMENT', 'ANALYZE_ID', 'QUERIES'))
    `);
    console.log('[DEMO_OCR] Expanded textract_mode CHECK to include QUERIES');
  }

  const docs = await AppDataSource.query(
    `SELECT TOP 1 id, doc_key FROM application_documents
     WHERE application_id = @0 AND doc_key = 'bank_statement'
     ORDER BY id DESC`,
    [applicationId]
  );
  if (!docs.length) {
    throw new Error(`No bank_statement document found for application ${applicationId}`);
  }
  const documentId = Number(docs[0].id);
  console.log(`[DEMO_OCR] bank_statement document id=${documentId}`);

  console.log(`[DEMO_OCR] Clearing prior OCR/IV for application ${applicationId}...`);
  const cleared = await clearExistingOcrResults(applicationId, ['bank_statement']);
  console.log(`[DEMO_OCR] Cleared:`, cleared);

  const ocrConfig: OcrConfig = {
    mode: 'QUERIES',
    queries: [
      { alias: 'bank_name', text: 'What is the name of the bank?' },
      { alias: 'account_holder', text: 'What is the account holder?' },
      { alias: 'account_number', text: 'What is the account number?' },
      { alias: 'statement_period', text: 'What is the statement period?' },
    ],
  };

  await createPendingOcrRecord(documentId, ocrConfig, 'bank_statement', applicationId, false);
  console.log(`[DEMO_OCR] Processing document ${documentId} in demo mode...`);
  await processDocument(documentId, ocrConfig, false);

  // finalizeQueriesOcrResult schedules income verification via setImmediate
  await new Promise((r) => setTimeout(r, 5000));

  const ocr = await AppDataSource.query(
    `SELECT TOP 5 o.id, o.status, o.doc_key, o.textract_mode, o.processed_at
     FROM document_ocr o
     WHERE o.application_document_id = @0
     ORDER BY o.id DESC`,
    [documentId]
  );
  console.log('[DEMO_OCR] document_ocr rows:', ocr);

  const iv = await AppDataSource.query(
    `SELECT TOP 5 id, application_id, status, flags, created_at
     FROM income_verifications
     WHERE application_id = @0
     ORDER BY id DESC`,
    [applicationId]
  );
  console.log('[DEMO_OCR] income_verifications:', iv);

  await AppDataSource.destroy();
  console.log('[DEMO_OCR] Done. Check Admin → Income Verifications for application', applicationId);
}

main().catch(async (err) => {
  console.error(err);
  try {
    if (AppDataSource.isInitialized) await AppDataSource.destroy();
  } catch {
    /* ignore */
  }
  process.exit(1);
});
