import fs from 'fs';
import fsp from 'node:fs/promises';
import path from 'path';
import Mustache from 'mustache';
import puppeteer from 'puppeteer';
import { AppDataSource } from '../config/typeorm.ops';
import { env } from '../config/env';
import { encryptPath } from './paths';
import { escapeHtml } from '../utils/sanitize';
import type { CollectedData } from './validation';

interface TemplateData {
  application: {
    id: number;
    productName: string;
    submittedAt: string;
    status: string;
  };
  applicant: Record<string, any>;
  signatures: Record<string, string>;
  termsAndConditions?: string;
  generatedAt: string;
  certificateId: string;
}

interface SignatureTemplate {
  id: string;
  productKey: string;
  templateKey: string;
  docKey: string;
  templateHtml: string;
  requiredFields: string | null;
  isActive: boolean;
}

/**
 * Fetch all active templates for a product
 */
export async function fetchActiveTemplates(productKey: string): Promise<SignatureTemplate[]> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  const templates = await AppDataSource.query(
    'SELECT id, product_key, template_key, doc_key, template_html, required_fields, is_active FROM signature_templates WHERE product_key=@0 AND is_active=1',
    [productKey]
  );

  return templates.map((t: any) => ({
    id: String(t.id),
    productKey: t.product_key,
    templateKey: t.template_key,
    docKey: t.doc_key,
    templateHtml: t.template_html,
    requiredFields: t.required_fields,
    isActive: t.is_active,
  }));
}

/**
 * Check if all required fields exist in the data
 */
function checkRequiredFields(requiredFields: string | null, data: CollectedData): boolean {
  if (!requiredFields) return true;

  try {
    const required: string[] = JSON.parse(requiredFields);
    for (const fieldPath of required) {
      // Check in scalars (format: section.field)
      if (!data.scalars[fieldPath]) {
        console.log(`[SIGNATURE_DOCS] Missing required field: ${fieldPath}`);
        return false;
      }
    }
    return true;
  } catch (e) {
    console.error('[SIGNATURE_DOCS] Failed to parse required_fields:', e);
    return false;
  }
}

/**
 * Escape a value for safe HTML rendering
 * Skip base64 data URLs (signatures/images)
 */
function escapeValue(value: any): any {
  if (typeof value === 'string') {
    // Don't escape base64 data URLs (signatures, images)
    if (value.startsWith('data:image/') || value.startsWith('data:application/')) {
      return value;
    }
    return escapeHtml(value);
  }
  return value;
}

/**
 * Flatten form data for template rendering
 * Converts dot notation (section.field) to underscore notation (section_field)
 * SECURITY: Escapes HTML in user-provided values to prevent XSS in PDFs
 */
function flattenFormData(data: CollectedData): Record<string, any> {
  const flattened: Record<string, any> = {};

  // Flatten scalar fields with HTML escaping
  for (const [key, value] of Object.entries(data.scalars)) {
    const flatKey = key.replace(/\./g, '_');
    flattened[flatKey] = escapeValue(value);
  }

  // Flatten section data with HTML escaping
  for (const [sectionKey, sectionData] of Object.entries(data.sections)) {
    if (Array.isArray(sectionData)) {
      // Repeater sections: escape each item and store as JSON string
      const escapedArray = sectionData.map(item => {
        if (typeof item === 'object' && item !== null) {
          const escaped: Record<string, any> = {};
          for (const [k, v] of Object.entries(item)) {
            escaped[k] = escapeValue(v);
          }
          return escaped;
        }
        return escapeValue(item);
      });
      flattened[`${sectionKey}_json`] = JSON.stringify(escapedArray);
    } else if (typeof sectionData === 'object' && sectionData !== null) {
      // Regular sections: flatten fields with HTML escaping
      for (const [fieldKey, fieldValue] of Object.entries(sectionData)) {
        const flatKey = `${sectionKey}_${fieldKey}`;
        flattened[flatKey] = escapeValue(fieldValue);
      }
    }
  }

  return flattened;
}

/**
 * Extract signature fields and convert to HTML img tags
 */
function extractSignatures(data: CollectedData): Record<string, string> {
  const signatures: Record<string, string> = {};

  for (const [key, value] of Object.entries(data.scalars)) {
    // Signature fields are stored as Base64 data URLs
    if (typeof value === 'string' && value.startsWith('data:image/')) {
      const flatKey = key.replace(/\./g, '_');
      // Convert to img tag with proper styling
      signatures[flatKey] = `<img src="${value}" style="max-width: 400px; border-bottom: 1px solid #000; display: block;" />`;
    }
  }

  return signatures;
}

/**
 * Render Mustache template with data
 */
function renderTemplate(templateHtml: string, data: TemplateData): string {
  try {
    return Mustache.render(templateHtml, data);
  } catch (e) {
    console.error('[SIGNATURE_DOCS] Template rendering failed:', e);
    throw new Error('template_render_failed');
  }
}

/**
 * Convert HTML to PDF using Puppeteer
 */
async function convertHtmlToPdf(html: string): Promise<Buffer> {
  const browser = await puppeteer.launch({
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'networkidle0' });

    const pdfBuffer = await page.pdf({
      format: 'A4',
      printBackground: true,
      margin: {
        top: '12mm',
        right: '12mm',
        bottom: '12mm',
        left: '12mm',
      },
    });

    return Buffer.from(pdfBuffer);
  } finally {
    await browser.close();
  }
}

/**
 * Save PDF to application_documents table
 */
async function saveToApplicationDocuments(
  applicationId: number,
  docKey: string,
  pdfBuffer: Buffer
): Promise<void> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  const storageRoot = env.STORAGE_ROOT;
  const docsDir = path.join(storageRoot, 'application_documents');
  fs.mkdirSync(docsDir, { recursive: true });

  const fileName = `${docKey}_app${applicationId}_${Date.now()}.pdf`;
  const filePath = path.join(docsDir, fileName);

  await fsp.writeFile(filePath, pdfBuffer);

  const sizeBytes = pdfBuffer.length;
  const mimeType = 'application/pdf';
  const encPath = encryptPath(filePath);

  // Insert into application_documents table
  await AppDataSource.query(
    `INSERT INTO application_documents (application_id, doc_key, file_path, size_bytes, mime_type, file_content)
     VALUES (@0, @1, @2, @3, @4, @5)`,
    [applicationId, docKey, encPath, sizeBytes, mimeType, pdfBuffer]
  );

  console.log(`[SIGNATURE_DOCS] Saved document: ${docKey} for application ${applicationId}`);
}

/**
 * Main entry point: Generate signature documents for an application
 */
export async function generateSignatureDocuments(
  applicationId: number,
  productKey: string,
  formData: CollectedData
): Promise<void> {
  console.log(`[SIGNATURE_DOCS] Generating documents for application ${applicationId}, product ${productKey}`);

  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  // Fetch active templates for this product
  const templates = await fetchActiveTemplates(productKey);

  if (templates.length === 0) {
    console.log(`[SIGNATURE_DOCS] No active templates found for product ${productKey}`);
    return;
  }

  console.log(`[SIGNATURE_DOCS] Found ${templates.length} active template(s)`);

  // Get application details
  const appRows = await AppDataSource.query(
    `SELECT a.id, a.status, a.created_at, p.name as product_name
     FROM applications a
     JOIN products p ON p.id = a.product_id
     WHERE a.id = @0
     UNION ALL
     SELECT aa.id, aa.status, aa.created_at, p.name as product_name
     FROM agent_applications aa
     JOIN products p ON p.id = aa.product_id
     WHERE aa.id = @0`,
    [applicationId]
  );

  if (appRows.length === 0) {
    throw new Error('application_not_found');
  }

  const app = appRows[0];

  // Process each template
  for (const template of templates) {
    try {
      console.log(`[SIGNATURE_DOCS] Processing template: ${template.templateKey}`);

      // Check required fields
      if (!checkRequiredFields(template.requiredFields, formData)) {
        console.log(`[SIGNATURE_DOCS] Skipping template ${template.templateKey}: required fields missing`);
        continue;
      }

      // Prepare template data
      const flattenedData = flattenFormData(formData);
      const signatures = extractSignatures(formData);

      const templateData: TemplateData = {
        application: {
          id: applicationId,
          productName: app.product_name || productKey,
          submittedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
          status: app.status || 'SUBMITTED',
        },
        applicant: flattenedData,
        signatures,
        termsAndConditions: '', // TODO: Extract from form definition if needed
        generatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
        certificateId: `SIG-${applicationId}-${template.templateKey}-${Date.now()}`,
      };

      // Render template
      const html = renderTemplate(template.templateHtml, templateData);

      // Convert to PDF
      const pdfBuffer = await convertHtmlToPdf(html);

      // Save to database
      await saveToApplicationDocuments(applicationId, template.docKey, pdfBuffer);

      console.log(`[SIGNATURE_DOCS] Successfully generated document: ${template.docKey}`);
    } catch (error: any) {
      console.error(`[SIGNATURE_DOCS] Failed to generate document for template ${template.templateKey}:`, error);
      // Continue with next template - don't fail entire process
    }
  }

  console.log(`[SIGNATURE_DOCS] Document generation completed for application ${applicationId}`);
}

