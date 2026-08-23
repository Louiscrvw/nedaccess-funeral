import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Backfills the application_id column on document_ocr rows where it is NULL.
 *
 * The column was added and historically backfilled by 20251202130000-AddDocKeyToDocumentOcr,
 * but the ongoing INSERT path (insertOcrRecord in queries/documents.ts) never included
 * application_id in its column list, so every new row since that migration has had
 * application_id = NULL.
 *
 * The textract-polling-worker reads application_id directly from document_ocr to pass
 * to finalizeQueriesOcrResult. When it is NULL, Number(null) = 0 (falsy), so the
 * income-verification and invoice-verification branches are silently skipped every time.
 *
 * This migration repairs all existing NULL rows by joining back to application_documents,
 * mirroring the original AddDocKeyToDocumentOcr backfill. The application code fix
 * (insertOcrRecord now includes application_id) ensures new rows are populated correctly
 * going forward.
 */
export class BackfillDocumentOcrApplicationId20260723100000 implements MigrationInterface {
  name = 'BackfillDocumentOcrApplicationId20260723100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Count rows that need backfilling
    const countResult = await queryRunner.query(`
      SELECT COUNT(*) as count
      FROM document_ocr ocr
      JOIN application_documents ad ON ad.id = ocr.application_document_id
      WHERE ocr.application_id IS NULL
        AND ocr.application_document_id IS NOT NULL
    `);
    const count = countResult[0]?.count ?? 0;
    console.log(`[Migration] BackfillDocumentOcrApplicationId: ${count} rows need backfilling`);

    if (count > 0) {
      await queryRunner.query(`
        UPDATE ocr
        SET ocr.application_id = ad.application_id
        FROM document_ocr ocr
        JOIN application_documents ad ON ad.id = ocr.application_document_id
        WHERE ocr.application_id IS NULL
          AND ocr.application_document_id IS NOT NULL
      `);
      console.log(`[Migration] BackfillDocumentOcrApplicationId: backfilled ${count} rows from application_documents`);
    }

    // Also handle any legacy rows that still use the agent FK column
    // (pre-unification agent documents not yet remapped to application_document_id)
    const agentTableExists = await queryRunner.query(`
      SELECT 1 FROM sys.tables WHERE name = 'agent_application_documents'
    `);
    if (agentTableExists && agentTableExists.length > 0) {
      const agentCountResult = await queryRunner.query(`
        SELECT COUNT(*) as count
        FROM document_ocr ocr
        JOIN agent_application_documents aad ON aad.id = ocr.agent_application_document_id
        WHERE ocr.application_id IS NULL
          AND ocr.agent_application_document_id IS NOT NULL
      `);
      const agentCount = agentCountResult[0]?.count ?? 0;
      if (agentCount > 0) {
        await queryRunner.query(`
          UPDATE ocr
          SET ocr.application_id = aad.application_id
          FROM document_ocr ocr
          JOIN agent_application_documents aad ON aad.id = ocr.agent_application_document_id
          WHERE ocr.application_id IS NULL
            AND ocr.agent_application_document_id IS NOT NULL
        `);
        console.log(`[Migration] BackfillDocumentOcrApplicationId: backfilled ${agentCount} legacy agent rows`);
      }
    }

    console.log('[Migration] BackfillDocumentOcrApplicationId: complete');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Cannot safely reverse: we cannot distinguish rows that were NULL before this
    // migration from rows that had a legitimate value. No-op down is intentional.
    console.log('[Migration] BackfillDocumentOcrApplicationId: down is a no-op (cannot safely reverse a data backfill)');
  }
}
