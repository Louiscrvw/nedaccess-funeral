/**
 * Allow QUERIES / ANALYZE_ID textract modes on document_ocr.
 * Original CreateCoreDataTables only allowed DETECT_TEXT / ANALYZE_DOCUMENT.
 */
import { MigrationInterface, QueryRunner } from 'typeorm';

export class ExpandDocumentOcrTextractModeCheck20260924140000 implements MigrationInterface {
  name = 'ExpandDocumentOcrTextractModeCheck20260924140000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Drop system-named CHECK on textract_mode (name varies by DB)
    const constraints: Array<{ name: string; definition: string }> = await queryRunner.query(`
      SELECT cc.name, cc.definition
      FROM sys.check_constraints cc
      WHERE cc.parent_object_id = OBJECT_ID('document_ocr')
        AND cc.definition LIKE '%textract_mode%'
    `);

    for (const c of constraints) {
      await queryRunner.query(`ALTER TABLE document_ocr DROP CONSTRAINT [${c.name}]`);
      console.log(`[Migration] Dropped constraint ${c.name}`);
    }

    await queryRunner.query(`
      ALTER TABLE document_ocr
      ADD CONSTRAINT CK_document_ocr_textract_mode
      CHECK (textract_mode IN ('DETECT_TEXT', 'ANALYZE_DOCUMENT', 'ANALYZE_ID', 'QUERIES'))
    `);
    console.log('[Migration] Added CK_document_ocr_textract_mode including QUERIES/ANALYZE_ID');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_document_ocr_textract_mode')
        ALTER TABLE document_ocr DROP CONSTRAINT CK_document_ocr_textract_mode
    `);
    await queryRunner.query(`
      ALTER TABLE document_ocr
      ADD CONSTRAINT CK_document_ocr_textract_mode
      CHECK (textract_mode IN ('DETECT_TEXT', 'ANALYZE_DOCUMENT'))
    `);
  }
}
