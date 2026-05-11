import * as fs from 'fs';
import * as path from 'path';
import { AppDataSource } from '../config/typeorm.ops';

const TEMPLATES_DIR = path.resolve(__dirname, '..', '..', 'templates');

const TCS_TEMPLATE_HTML = fs.readFileSync(
  path.join(TEMPLATES_DIR, 'funeral_cover_tcs_signature.html'),
  'utf8'
);

const FIXED_TEMPLATE_HTML = fs.readFileSync(
  path.join(TEMPLATES_DIR, 'funeral_fixed_signature.html'),
  'utf8'
);

interface TemplateRow {
  productKey: string;
  templateKey: string;
  docKey: string;
  templateHtml: string;
  requiredFields: string | null;
}

const TEMPLATES: TemplateRow[] = [
  {
    productKey: 'funeral_cover_tcs',
    templateKey: 'applicant_declaration',
    docKey: 'signature_applicant_declaration',
    templateHtml: TCS_TEMPLATE_HTML,
    requiredFields: JSON.stringify(['declaration.signature']),
  },
  {
    productKey: 'funeral_fixed',
    templateKey: 'applicant_declaration',
    docKey: 'signature_applicant_declaration',
    templateHtml: FIXED_TEMPLATE_HTML,
    requiredFields: JSON.stringify(['declaration.signature']),
  },
];

async function main() {
  console.log('Connecting to OPS database...');

  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  for (const t of TEMPLATES) {
    console.log(`\nProcessing template: ${t.productKey} / ${t.templateKey}`);

    // Check for existing row
    const existing = await AppDataSource.query(
      `SELECT id FROM signature_templates WHERE product_key = @0 AND template_key = @1`,
      [t.productKey, t.templateKey]
    );

    if (existing.length > 0) {
      console.log(`  Found ${existing.length} existing row(s) — updating...`);
      await AppDataSource.query(
        `UPDATE signature_templates
         SET template_html = @0, doc_key = @1, required_fields = @2, is_active = 1, updated_at = GETUTCDATE()
         WHERE product_key = @3 AND template_key = @4`,
        [t.templateHtml, t.docKey, t.requiredFields, t.productKey, t.templateKey]
      );
      console.log(`  Updated successfully.`);
    } else {
      console.log(`  No existing row — inserting...`);
      await AppDataSource.query(
        `INSERT INTO signature_templates (product_key, template_key, doc_key, template_html, required_fields, is_active)
         VALUES (@0, @1, @2, @3, @4, @5)`,
        [t.productKey, t.templateKey, t.docKey, t.templateHtml, t.requiredFields, 1]
      );
      console.log(`  Inserted successfully.`);
    }
  }

  console.log('\nAll templates seeded successfully.');
  await AppDataSource.destroy();
  process.exit(0);
}

main().catch((err) => {
  console.error('Seed script failed:', err);
  process.exit(1);
});
