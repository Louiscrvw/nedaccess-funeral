/**
 * One-off fix script: updates the funeral_cover signature template in the
 * signature_templates DB table to use the corrected HTML from disk.
 *
 * Fixes:
 *  - consultant_consultant_signature → consultant_signature (Mustache key mismatch)
 *
 * Run with:
 *   yarn ts-node src/scripts/fixFuneralSignatureTemplate.ts
 */
import * as fs from 'fs';
import * as path from 'path';
import { AppDataSource } from '../config/typeorm.ops';

const TEMPLATE_PATH = path.resolve(__dirname, '..', '..', 'templates', 'signaturedeclaration.html');

async function main() {
  console.log('Reading fixed HTML template from:', TEMPLATE_PATH);
  const templateHtml = fs.readFileSync(TEMPLATE_PATH, 'utf8');

  if (templateHtml.includes('consultant_consultant_signature')) {
    console.error('❌ Template still contains the old key "consultant_consultant_signature". Aborting.');
    process.exit(1);
  }

  console.log('✅ Template key check passed (no stale consultant_consultant_signature references).');

  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  try {
    const existing = await AppDataSource.query(
      "SELECT TOP 1 id FROM signature_templates WHERE product_key=@0 AND template_key=@1",
      ['funeral_cover', 'applicant_declaration']
    );

    if (existing.length === 0) {
      console.error('❌ No funeral_cover / applicant_declaration row found in signature_templates.');
      process.exit(1);
    }

    await AppDataSource.query(
      "UPDATE signature_templates SET template_html=@0, updated_at=GETUTCDATE() WHERE product_key=@1 AND template_key=@2",
      [templateHtml, 'funeral_cover', 'applicant_declaration']
    );

    console.log('✅ signature_templates updated successfully for funeral_cover / applicant_declaration.');

    const row = await AppDataSource.query(
      "SELECT id, product_key, template_key, is_active, updated_at FROM signature_templates WHERE product_key=@0 AND template_key=@1",
      ['funeral_cover', 'applicant_declaration']
    );
    console.log('Updated row:', row[0]);
  } catch (error: any) {
    console.error('❌ Script failed:', error);
    process.exit(1);
  } finally {
    if (AppDataSource.isInitialized) await AppDataSource.destroy();
  }
}

main().catch((err) => {
  console.error('Unhandled error:', err);
  process.exit(1);
});
