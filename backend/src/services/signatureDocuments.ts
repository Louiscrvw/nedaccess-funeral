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
    policyNumber?: string;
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
 * Fetch client/applicant profile data
 * Mirrors the CSV export logic to get identity, contact, address, employment
 */
async function fetchApplicantProfile(applicationId: number) {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  const { applications: QApplications } = await import('../queries');
  const { addresses: QAddresses, employmentDetails: QEmployment } = await import('../queries');
  
  // Fetch application with joined identity data
  const appRows = await QApplications.getApplicationFullWithIdentity(applicationId);
  
  if (!appRows || appRows.length === 0) {
    return null;
  }
  
  const appRow = appRows[0];
  const clientUserId = appRow.user_id;
  
  // Fetch addresses and employment
  const [addresses, employment] = await Promise.all([
    clientUserId ? QAddresses.getAddressesByUserId(clientUserId) : Promise.resolve([]),
    clientUserId ? QEmployment.getEmploymentDetailsByUserId(Number(clientUserId)).then(r => r ? [r] : []) : Promise.resolve([]),
  ]);
  
  // Build identity object
  const identity = appRow.first_name ? {
    first_name: appRow.first_name,
    last_name: appRow.last_name,
    middle_name: appRow.middle_name,
    id_number: appRow.id_number,
    id_type: appRow.id_type,
    date_of_birth: appRow.date_of_birth,
    sex: appRow.sex,
    nationality: appRow.nationality,
    title: appRow.title
  } : null;
  
  // Build contact object
  const contact = appRow.user_email || appRow.user_cell_phone ? {
    email: appRow.user_email,
    mobile_number: appRow.user_cell_phone
  } : null;
  
  return {
    identity,
    contact,
    addresses: addresses || [],
    employment: employment[0] || null
  };
}

/**
 * Fetch agent/consultant profile data
 */
async function fetchAgentProfile(agentId: number | null) {
  if (!agentId) return null;
  
  const { agentProfiles: QAgentProfiles } = await import('../queries');
  
  try {
    // Get agent profile values
    const profileValues = await QAgentProfiles.getAgentProfileForPrefill(agentId);
    
    // Get agent_number from users table
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const userRows = await AppDataSource.query(
      'SELECT agent_number FROM users WHERE id = @0',
      [agentId]
    );
    
    return {
      consultant_name: profileValues['consultant_name'] || '',
      consultant_phone: profileValues['consultant_phone'] || '',
      consultant_email: profileValues['consultant_email'] || '',
      staff_code: profileValues['cc_number'] || userRows[0]?.agent_number || '',
      namfisa_registered: profileValues['namfisa_registered'] || '',
      namfisa_license: profileValues['namfisa_license'] || '',
    };
  } catch (error) {
    console.error('[SIGNATURE_DOCS] Failed to fetch agent profile:', error);
    return null;
  }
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
  
  console.log('[SIGNATURE_DEBUG] ========== EXTRACTING SIGNATURES ==========');
  console.log('[SIGNATURE_DEBUG] Total scalar keys:', Object.keys(data.scalars).length);
  console.log('[SIGNATURE_DEBUG] Scalar keys containing "signature":', 
    Object.keys(data.scalars).filter(k => k.includes('signature')));

  for (const [key, value] of Object.entries(data.scalars)) {
    if (key.includes('signature')) {
      console.log(`[SIGNATURE_DEBUG] Processing key: "${key}"`);
      console.log(`[SIGNATURE_DEBUG]   - Type: ${typeof value}`);
      console.log(`[SIGNATURE_DEBUG]   - Is string: ${typeof value === 'string'}`);
      console.log(`[SIGNATURE_DEBUG]   - Value length: ${typeof value === 'string' ? value.length : 'N/A'}`);
      console.log(`[SIGNATURE_DEBUG]   - Starts with 'data:image/': ${typeof value === 'string' && value.startsWith('data:image/')}`);
      console.log(`[SIGNATURE_DEBUG]   - Value preview: ${typeof value === 'string' ? value.substring(0, 60) + '...' : JSON.stringify(value)}`);
    }
    
    // Original extraction logic - Signature fields are stored as Base64 data URLs
    if (typeof value === 'string' && value.startsWith('data:image/')) {
      const flatKey = key.replace(/\./g, '_');
      signatures[flatKey] = `<img src="${value}" style="max-width: 400px; border-bottom: 1px solid #000; display: block;" />`;
      console.log(`[SIGNATURE_DEBUG] ✓ Successfully added to signatures as: "${flatKey}"`);
    } else if (key.includes('signature')) {
      console.log(`[SIGNATURE_DEBUG] ✗ Skipped (failed check)`);
    }
  }

  console.log('[SIGNATURE_DEBUG] Final signatures object keys:', Object.keys(signatures));
  console.log('[SIGNATURE_DEBUG] Expected keys: ["declaration_signature", "consultant_consultant_signature"]');
  console.log('[SIGNATURE_DEBUG] Missing keys:', 
    ['declaration_signature', 'consultant_consultant_signature'].filter(k => !signatures[k]));
  console.log('[SIGNATURE_DEBUG] ==========================================');
  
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
    timeout: 30000, // 30 second launch timeout
  });

  try {
    const page = await browser.newPage();
    
    // Set default timeouts to prevent hanging
    page.setDefaultNavigationTimeout(30000);
    page.setDefaultTimeout(30000);

    // Use 'load' instead of 'networkidle0' for faster, more reliable rendering
    await page.setContent(html, { 
      waitUntil: 'load',
      timeout: 30000
    });

    const pdfBuffer = await page.pdf({
      format: 'A4',
      printBackground: true,
      margin: {
        top: '12mm',
        right: '12mm',
        bottom: '12mm',
        left: '12mm',
      },
      timeout: 30000, // PDF generation timeout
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

  // Get application details (including agent ID)
  const appRows = await AppDataSource.query(
    `SELECT a.id, a.status, a.created_at, a.created_by_agent_id, p.name as product_name
     FROM applications a
     JOIN products p ON p.id = a.product_id
     WHERE a.id = @0
     UNION ALL
     SELECT aa.id, aa.status, aa.created_at, aa.agent_id as created_by_agent_id, p.name as product_name
     FROM agent_applications aa
     JOIN products p ON p.id = aa.product_id
     WHERE aa.id = @0`,
    [applicationId]
  );

  if (appRows.length === 0) {
    throw new Error('application_not_found');
  }

  const app = appRows[0];
  const agentId = app.created_by_agent_id;

  // Process each template
  for (const template of templates) {
    try {
      console.log(`[SIGNATURE_DOCS] Processing template: ${template.templateKey}`);
      console.log(`[SIGNATURE_DEBUG] Template contains 'consultant_consultant_signature': ${template.templateHtml.includes('consultant_consultant_signature')}`);

      // Check required fields
      if (!checkRequiredFields(template.requiredFields, formData)) {
        console.log(`[SIGNATURE_DOCS] Skipping template ${template.templateKey}: required fields missing`);
        continue;
      }

      // Prepare template data
      const flattenedData = flattenFormData(formData);
      const signatures = extractSignatures(formData);

      // Fetch client profile data (CRITICAL FIX)
      const applicantProfile = await fetchApplicantProfile(applicationId);

      // Fetch agent/consultant profile data
      const agentProfile = await fetchAgentProfile(agentId);

      // Helper: Format date to YYYY-MM-DD (remove time/timezone)
      const formatDate = (dateStr: string | null | undefined): string => {
        if (!dateStr) return '';
        try {
          const date = new Date(dateStr);
          const formatted = date.toISOString().split('T')[0];
          return formatted || dateStr;
        } catch {
          return dateStr;
        }
      };

      // Helper: Format currency as N$ amount
      const formatCurrency = (amount: string | number | null | undefined): string => {
        if (!amount) return '';
        const num = typeof amount === 'string' ? parseFloat(amount) : amount;
        if (isNaN(num)) return amount?.toString() || '';
        return `N$ ${num.toLocaleString('en-NA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      };

      // Get postal address from addresses array
      const postalAddress: any = applicantProfile?.addresses?.find((a: any) => a.address_type === 'postal');
      const residentialAddress: any = applicantProfile?.addresses?.find((a: any) => a.address_type === 'residential');
      const employment: any = applicantProfile?.employment;

      // Build comprehensive applicant data (merge client profile + form data + agent data)
      const applicantData = {
        // Client profile fields (flattened for template)
        identity_title: applicantProfile?.identity?.title || '',
        identity_first_name: applicantProfile?.identity?.first_name || '',
        identity_last_name: applicantProfile?.identity?.last_name || '',
        identity_middle_name: applicantProfile?.identity?.middle_name || '',
        identity_id_number: applicantProfile?.identity?.id_number || '',
        identity_id_type: applicantProfile?.identity?.id_type || '',
        identity_date_of_birth: formatDate(applicantProfile?.identity?.date_of_birth),
        identity_sex: applicantProfile?.identity?.sex || '',
        identity_nationality: applicantProfile?.identity?.nationality || '',
        contact_email: applicantProfile?.contact?.email || '',
        contact_mobile: applicantProfile?.contact?.mobile_number || '',
        
        // Address fields
        postal_address: postalAddress ? `${postalAddress.street_address || ''}, ${postalAddress.city || ''}, ${postalAddress.postal_code || ''}`.replace(/^,\s*|,\s*$/g, '') : '',
        residential_address: residentialAddress ? `${residentialAddress.street_address || ''}, ${residentialAddress.city || ''}`.replace(/^,\s*|,\s*$/g, '') : '',
        
        // Employment fields
        employment_monthly_income: employment?.monthly_income || '',
        
        // Form answers (already flattened - includes consultant_signature)
        ...flattenedData,
        
        // Formatted currency amounts
        plan_selection_individual_cover: formatCurrency(flattenedData.plan_selection_individual_cover),
        plan_selection_family_cover: formatCurrency(flattenedData.plan_selection_family_cover),
        plan_selection_parents_cover: formatCurrency(flattenedData.plan_selection_parents_cover),
        
        // Fix consultant date field (consultant.date -> consultant_date for template)
        consultant_signature_date: flattenedData.consultant_date || '',
        
        // Agent/Consultant profile fields
        agent_consultant_name: agentProfile?.consultant_name || '',
        agent_consultant_phone: agentProfile?.consultant_phone || '',
        agent_consultant_email: agentProfile?.consultant_email || '',
        agent_staff_code: agentProfile?.staff_code || '',
        agent_namfisa_registered: agentProfile?.namfisa_registered || '',
        agent_namfisa_license: agentProfile?.namfisa_license || '',
      };

      // Generate unique policy number
      const policyNumber = `NNLA-${applicationId}-${Date.now()}`;

      const templateData: TemplateData = {
        application: {
          id: applicationId,
          productName: app.product_name || productKey,
          submittedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
          status: app.status || 'SUBMITTED',
          policyNumber: policyNumber,
        },
        applicant: applicantData,
        signatures,
        termsAndConditions: '', // TODO: Extract from form definition if needed
        generatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
        certificateId: `SIG-${applicationId}-${template.templateKey}-${Date.now()}`,
      };

      // Debug: Log template data before rendering
      console.log('[SIGNATURE_DEBUG] Template data applicant keys with "signature":', 
        Object.keys(applicantData).filter(k => k.includes('signature')));
      console.log('[SIGNATURE_DEBUG] Template data signatures keys:', Object.keys(signatures));
      console.log('[SIGNATURE_DEBUG] Template data signatures.consultant_consultant_signature exists:', 
        !!templateData.signatures.consultant_consultant_signature);
      console.log('[SIGNATURE_DEBUG] Template data signatures.consultant_consultant_signature value preview:',
        templateData.signatures.consultant_consultant_signature?.substring(0, 100));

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

/**
 * Preview signature document without saving (for agent preview)
 */
export async function previewSignatureDocument(
  applicationId: number,
  productKey: string,
  formData: CollectedData
): Promise<Buffer | null> {
  const startTime = Date.now();
  console.log(`[SIGNATURE_PREVIEW] Starting preview for application ${applicationId}, product ${productKey}`);

  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  // Fetch active templates (same as generateSignatureDocuments)
  console.log(`[SIGNATURE_PREVIEW] Fetching templates...`);
  const templates = await fetchActiveTemplates(productKey);
  console.log(`[SIGNATURE_PREVIEW] Templates fetched (elapsed: ${Date.now() - startTime}ms)`);
  if (templates.length === 0) {
    console.log(`[SIGNATURE_PREVIEW] No active templates found`);
    return null;
  }

  // Use first active template for preview
  const template = templates[0];
  if (!template) {
    console.log(`[SIGNATURE_PREVIEW] No template found`);
    return null;
  }
  console.log(`[SIGNATURE_DEBUG] (PREVIEW) Template contains 'consultant_consultant_signature': ${template.templateHtml.includes('consultant_consultant_signature')}`);
  
  // Check required fields
  console.log(`[SIGNATURE_PREVIEW] Checking required fields... (elapsed: ${Date.now() - startTime}ms)`);
  if (!checkRequiredFields(template.requiredFields, formData)) {
    console.log(`[SIGNATURE_PREVIEW] Required fields missing`);
    return null;
  }

  // Get application details (including agent ID)
  console.log(`[SIGNATURE_PREVIEW] Fetching application details... (elapsed: ${Date.now() - startTime}ms)`);
  const appRows = await AppDataSource.query(
    `SELECT a.id, a.status, a.created_at, a.created_by_agent_id, p.name as product_name
     FROM applications a
     JOIN products p ON p.id = a.product_id
     WHERE a.id = @0
     UNION ALL
     SELECT aa.id, aa.status, aa.created_at, aa.agent_id as created_by_agent_id, p.name as product_name
     FROM agent_applications aa
     JOIN products p ON p.id = aa.product_id
     WHERE aa.id = @0`,
    [applicationId]
  );

  if (appRows.length === 0) {
    console.log(`[SIGNATURE_PREVIEW] Application not found`);
    return null;
  }

  const app = appRows[0];
  const agentId = app.created_by_agent_id;
  console.log(`[SIGNATURE_PREVIEW] App details fetched (elapsed: ${Date.now() - startTime}ms)`);

  // Prepare template data (reuse existing functions)
  console.log(`[SIGNATURE_PREVIEW] Flattening form data...`);
  const flattenedData = flattenFormData(formData);
  const signatures = extractSignatures(formData);
  console.log(`[SIGNATURE_PREVIEW] Form data processed (elapsed: ${Date.now() - startTime}ms)`);
  
  // Fetch client profile data (CRITICAL FIX)
  console.log(`[SIGNATURE_PREVIEW] Fetching applicant profile...`);
  const applicantProfile = await fetchApplicantProfile(applicationId);
  console.log(`[SIGNATURE_PREVIEW] Applicant profile fetched (elapsed: ${Date.now() - startTime}ms)`);

  // Fetch agent/consultant profile data
  console.log(`[SIGNATURE_PREVIEW] Fetching agent profile...`);
  const agentProfile = await fetchAgentProfile(agentId);
  console.log(`[SIGNATURE_PREVIEW] Agent profile fetched (elapsed: ${Date.now() - startTime}ms)`);

  // Helper: Format date to YYYY-MM-DD (remove time/timezone)
  const formatDate = (dateStr: string | null | undefined): string => {
    if (!dateStr) return '';
    try {
      const date = new Date(dateStr);
      const formatted = date.toISOString().split('T')[0];
      return formatted || dateStr;
    } catch {
      return dateStr;
    }
  };

  // Helper: Format currency as N$ amount
  const formatCurrency = (amount: string | number | null | undefined): string => {
    if (!amount) return '';
    const num = typeof amount === 'string' ? parseFloat(amount) : amount;
    if (isNaN(num)) return amount?.toString() || '';
    return `N$ ${num.toLocaleString('en-NA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  // Get postal address from addresses array
  const postalAddress: any = applicantProfile?.addresses?.find((a: any) => a.address_type === 'postal');
  const residentialAddress: any = applicantProfile?.addresses?.find((a: any) => a.address_type === 'residential');
  const employment: any = applicantProfile?.employment;

  // Build comprehensive applicant data (merge client profile + form data + agent data)
  const applicantData = {
    // Client profile fields (flattened for template)
    identity_title: applicantProfile?.identity?.title || '',
    identity_first_name: applicantProfile?.identity?.first_name || '',
    identity_last_name: applicantProfile?.identity?.last_name || '',
    identity_middle_name: applicantProfile?.identity?.middle_name || '',
    identity_id_number: applicantProfile?.identity?.id_number || '',
    identity_id_type: applicantProfile?.identity?.id_type || '',
    identity_date_of_birth: formatDate(applicantProfile?.identity?.date_of_birth),
    identity_sex: applicantProfile?.identity?.sex || '',
    identity_nationality: applicantProfile?.identity?.nationality || '',
    contact_email: applicantProfile?.contact?.email || '',
    contact_mobile: applicantProfile?.contact?.mobile_number || '',
    
    // Address fields
    postal_address: postalAddress ? `${postalAddress.street_address || ''}, ${postalAddress.city || ''}, ${postalAddress.postal_code || ''}`.replace(/^,\s*|,\s*$/g, '') : '',
    residential_address: residentialAddress ? `${residentialAddress.street_address || ''}, ${residentialAddress.city || ''}`.replace(/^,\s*|,\s*$/g, '') : '',
    
    // Employment fields
    employment_monthly_income: employment?.monthly_income || '',
    
    // Form answers (already flattened - includes consultant_signature)
    ...flattenedData,
    
    // Formatted currency amounts
    plan_selection_individual_cover: formatCurrency(flattenedData.plan_selection_individual_cover),
    plan_selection_family_cover: formatCurrency(flattenedData.plan_selection_family_cover),
    plan_selection_parents_cover: formatCurrency(flattenedData.plan_selection_parents_cover),
    
    // Fix consultant date field (consultant.date -> consultant_date for template)
    consultant_signature_date: flattenedData.consultant_date || '',
    
    // Agent/Consultant profile fields
    agent_consultant_name: agentProfile?.consultant_name || '',
    agent_consultant_phone: agentProfile?.consultant_phone || '',
    agent_consultant_email: agentProfile?.consultant_email || '',
    agent_staff_code: agentProfile?.staff_code || '',
    agent_namfisa_registered: agentProfile?.namfisa_registered || '',
    agent_namfisa_license: agentProfile?.namfisa_license || '',
  };

  // Generate unique policy number (preview version)
  const policyNumber = `NNLA-PREVIEW-${applicationId}-${Date.now()}`;

  const templateData: TemplateData = {
    application: {
      id: applicationId,
      productName: app.product_name || productKey,
      submittedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      status: app.status || 'DRAFT',
      policyNumber: policyNumber,
    },
    applicant: applicantData,  // Merged client profile + form data
    signatures,
    termsAndConditions: '',
    generatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    certificateId: `PREVIEW-${applicationId}-${Date.now()}`,
  };

  // Debug: Log template data before rendering (same as generate function)
  console.log('[SIGNATURE_DEBUG] (PREVIEW) Template data applicant keys with "signature":', 
    Object.keys(applicantData).filter(k => k.includes('signature')));
  console.log('[SIGNATURE_DEBUG] (PREVIEW) Template data signatures keys:', Object.keys(signatures));
  console.log('[SIGNATURE_DEBUG] (PREVIEW) Template data signatures.consultant_consultant_signature exists:', 
    !!templateData.signatures.consultant_consultant_signature);
  console.log('[SIGNATURE_DEBUG] (PREVIEW) Template data signatures.consultant_consultant_signature value preview:',
    templateData.signatures.consultant_consultant_signature?.substring(0, 100));

  // Render template
  console.log(`[SIGNATURE_PREVIEW] Rendering HTML template (elapsed: ${Date.now() - startTime}ms)`);
  const html = renderTemplate(template.templateHtml, templateData);
  console.log(`[SIGNATURE_PREVIEW] HTML rendered (elapsed: ${Date.now() - startTime}ms)`);
  
  // Convert to PDF (no saving)
  console.log(`[SIGNATURE_PREVIEW] Converting HTML to PDF (elapsed: ${Date.now() - startTime}ms)`);
  const pdfBuffer = await convertHtmlToPdf(html);
  console.log(`[SIGNATURE_PREVIEW] PDF generated (elapsed: ${Date.now() - startTime}ms)`);
  
  console.log(`[SIGNATURE_PREVIEW] Preview completed successfully for application ${applicationId} (total time: ${Date.now() - startTime}ms)`);
  return pdfBuffer;
}