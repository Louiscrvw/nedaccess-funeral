import fs from 'fs';
import fsp from 'node:fs/promises';
import path from 'path';
import Mustache from 'mustache';
import puppeteer from 'puppeteer';
import { AppDataSource } from '../config/typeorm.ops';
import { env } from '../config/env';
import { encryptPath, decryptPath } from './paths';
import { escapeHtml } from '../utils/sanitize';
import type { CollectedData } from './validation';

interface TemplateData {
  application: {
    id: number;
    productName: string;
    submittedAt: string;
    status: string;
    trackingId?: string;
    application_date?: string;
    facility_letter?: string;
  };
  applicant: Record<string, any>;
  signatures: Record<string, string>;
  termsAndConditions?: string;
  generatedAt: string;
  certificateId: string;
  // VAF-specific top-level context (populated by buildVafContext)
  [key: string]: any;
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
  
  // Fetch addresses, employment, and contact details (for mobile number fallback)
  const [addresses, employment, contactDetailsRows] = await Promise.all([
    clientUserId ? QAddresses.getAddressesByUserId(clientUserId) : Promise.resolve([]),
    clientUserId ? QEmployment.getEmploymentDetailsByUserId(Number(clientUserId)).then(r => r ? [r] : []) : Promise.resolve([]),
    clientUserId
      ? AppDataSource.query('SELECT TOP 1 mobile_number FROM contact_details WHERE user_id = @0', [clientUserId])
      : Promise.resolve([]),
  ]);

  const mobileNumber = appRow.user_cell_phone || contactDetailsRows[0]?.mobile_number || '';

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
  
  // Build contact object — mobile_number falls back to contact_details if users.cell_phone is empty
  const contact = appRow.user_email || mobileNumber ? {
    email: appRow.user_email,
    mobile_number: mobileNumber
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
  console.log('[SIGNATURE_DEBUG] Expected keys: ["declaration_signature", "consultant_signature"]');
  console.log('[SIGNATURE_DEBUG] Missing keys:', 
    ['declaration_signature', 'consultant_signature'].filter(k => !signatures[k]));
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

  // Delete any existing records for this (application_id, doc_key) before inserting
  const existing = await AppDataSource.query(
    `SELECT id, file_path FROM application_documents WHERE application_id = @0 AND doc_key = @1`,
    [applicationId, docKey]
  );
  if (existing.length > 0) {
    await AppDataSource.query(
      `DELETE FROM application_documents WHERE application_id = @0 AND doc_key = @1`,
      [applicationId, docKey]
    );
    // Best-effort cleanup of old files on disk
    for (const row of existing) {
      try {
        const oldFilePath = decryptPath(row.file_path);
        if (fs.existsSync(oldFilePath)) fs.unlinkSync(oldFilePath);
      } catch {
        // Ignore missing or unreadable files
      }
    }
    console.log(`[SIGNATURE_DOCS] Replaced ${existing.length} existing record(s) for ${docKey}, application ${applicationId}`);
  }

  // Insert fresh record
  await AppDataSource.query(
    `INSERT INTO application_documents (application_id, doc_key, file_path, size_bytes, mime_type, file_content)
     VALUES (@0, @1, @2, @3, @4, @5)`,
    [applicationId, docKey, encPath, sizeBytes, mimeType, pdfBuffer]
  );

  console.log(`[SIGNATURE_DOCS] Saved document: ${docKey} for application ${applicationId}`);
}

/**
 * Compute Personal Income Statement and Personal Balance Sheet Summary for the
 * VAF signature document. Walks the raw CollectedData (not the flattened map)
 * so we can iterate repeater sections per item. Mirrors the FE logic in
 * frontend/src/components/FinancialSummaryGrid.tsx but emits Mustache-friendly
 * pre-formatted strings (currency-formatted) and filters zero-value rows.
 */
function computeVafFinancialSummary(
  formData: CollectedData,
  formatCurrency: (v: string | number | null | undefined) => string
): { income_summary: any; balance_summary: any } {
  const sections = (formData?.sections || {}) as Record<string, any>;

  const toNumber = (v: any): number => {
    if (v == null || v === '') return 0;
    const n = typeof v === 'string' ? parseFloat(v) : Number(v);
    return Number.isFinite(n) ? n : 0;
  };

  // ---------- Field-key -> human label maps (mirrors VehicleFinance.json) ----------
  const incomeLabels: Record<string, string> = {
    gross_monthly_salary: 'Gross Monthly Salary',
    permanent_allowances: 'Permanent Allowances',
    pension_or_retirement_annuities: 'Pension or Retirement Annuities',
    thirteenth_cheque_bonus: '13th Cheque / Bonus',
    overtime_and_non_recurring_income: 'Overtime & Non-recurring Income',
    commission_six_months_average: 'Commission (6-month average)',
    rental_income: 'Rental Income',
    other_income: 'Other Income',
  };

  const deductionLabels: Record<string, string> = {
    taxation: 'Taxation',
    union_fees: 'Union Fees',
    pension_provident: 'Pension / Provident',
    medical_aid_deduction: 'Medical Aid',
    assurance: 'Assurance',
    payslip_admin_orders: 'Admin Orders',
    garnishee_orders: 'Garnishee Orders',
    other_deductions: 'Other Deductions',
    housing_deductions: 'Housing Deductions',
    vehicle_deductions: 'Vehicle Deductions',
    non_current_month_deductions: 'Non-current Month Deductions',
  };

  const householdLabels: Record<string, string> = {
    accommodation_rent: 'Accommodation / Rent / Bond Payment',
    transport: 'Transport / Fuel',
    food_groceries: 'Food & Groceries',
    education: 'Education / School Fees / Daycare',
    medical_expenses: 'Medical Expenses',
    water_and_electricity: 'Water & Electricity / Utilities',
    maintenance_expense: 'Child Support / Maintenance',
    insurance_premiums: 'Insurance Premiums (Life, Vehicle, Household)',
    subscriptions: 'Subscriptions (DStv, Internet, Gym etc.)',
    bank_fees_and_overdraft_interest: 'Bank Fees & Overdraft Interest',
    other_household_expenses: 'Other Household Expenses',
  };

  const otherAssetLabels: Record<string, string> = {
    household_furniture: 'Household Furniture',
    jewelry: 'Jewelry',
    clothes_and_attire: 'Clothes & Attire',
    weapons: 'Weapons / Firearms',
    other_1: 'Other',
  };

  const otherLiabilityLabels: Record<string, string> = {
    furniture_accounts: 'Furniture Accounts',
    jewelry_accounts: 'Jewelry Accounts',
    clothing_accounts: 'Clothing Accounts',
    other_liability_1: 'Other',
  };

  // ---------- Helpers ----------
  // Build rows from a "regular" (object) section, picking only known keys.
  const buildStandardRows = (
    sectionKey: string,
    labelMap: Record<string, string>,
    keys: string[]
  ): { rows: Array<{ label: string; amount: string }>; total: number } => {
    const sec = (sections[sectionKey] || {}) as Record<string, any>;
    const rows: Array<{ label: string; amount: string }> = [];
    let total = 0;
    for (const k of keys) {
      const n = toNumber(sec[k]);
      total += n;
      if (n !== 0) {
        rows.push({ label: labelMap[k] || k, amount: formatCurrency(n) });
      }
    }
    return { rows, total };
  };

  // Build a per-item label for a repeater row (e.g. "Toyota Hilux 2.8 GD-6", "Erf 123 - Finkenstein").
  const repeaterItemLabel = (sectionKey: string, item: Record<string, any>, index: number): string => {
    const erf = item.erf_no ? String(item.erf_no).trim() : '';
    const desc = item.description ? String(item.description).trim() : '';
    const year = item.model_year ? String(item.model_year).trim() : '';
    const inst = item.bank_institution ? String(item.bank_institution).trim() : '';
    const fac = item.facility_type ? String(item.facility_type).trim() : '';

    if (sectionKey === 'bs_residential_property' || sectionKey === 'bs_farms_and_vacant_plots') {
      const parts = [erf && `Erf ${erf}`, desc].filter(Boolean);
      return parts.length ? parts.join(' - ') : `Item ${index + 1}`;
    }
    if (sectionKey === 'bs_owned_vehicles') {
      const parts = [year, desc].filter(Boolean);
      return parts.length ? parts.join(' ') : `Vehicle ${index + 1}`;
    }
    if (sectionKey === 'bs_machinery_and_implements') {
      return desc || `Item ${index + 1}`;
    }
    if (sectionKey === 'bs_stocks_and_shares') {
      const institution = item.institution ? String(item.institution).trim() : '';
      return institution || `Investment ${index + 1}`;
    }
    if (sectionKey === 'bs_other_loan_balances') {
      const parts = [inst, fac].filter(Boolean);
      return parts.length ? parts.join(' - ') : `Loan ${index + 1}`;
    }
    return desc || `Item ${index + 1}`;
  };

  // Build rows from a repeater section, summing one named valueField per row.
  const buildRepeaterRows = (
    sectionKey: string,
    valueField: string
  ): { rows: Array<{ label: string; amount: string }>; total: number } => {
    const arr = sections[sectionKey];
    const rows: Array<{ label: string; amount: string }> = [];
    let total = 0;
    if (Array.isArray(arr)) {
      arr.forEach((rawItem, idx) => {
        const item = (rawItem || {}) as Record<string, any>;
        const n = toNumber(item[valueField]);
        total += n;
        if (n !== 0) {
          rows.push({
            label: repeaterItemLabel(sectionKey, item, idx),
            amount: formatCurrency(n),
          });
        }
      });
    }
    return { rows, total };
  };

  // ---------- Income Statement ----------
  const income = buildStandardRows('income', incomeLabels, Object.keys(incomeLabels));
  const deductions = buildStandardRows('income', deductionLabels, Object.keys(deductionLabels));
  const household = buildStandardRows('household_expenses', householdLabels, Object.keys(householdLabels));

  // Debt repayments come from monthly_repayment field across 5 balance-sheet repeaters.
  const debtRepaymentSections: Array<[string, string]> = [
    ['bs_residential_property', 'monthly_repayment'],
    ['bs_farms_and_vacant_plots', 'monthly_repayment'],
    ['bs_owned_vehicles', 'monthly_repayment'],
    ['bs_machinery_and_implements', 'monthly_repayment'],
    ['bs_other_loan_balances', 'monthly_repayment'],
  ];
  const debtRows: Array<{ label: string; amount: string }> = [];
  let debtTotal = 0;
  for (const [secKey, vf] of debtRepaymentSections) {
    const r = buildRepeaterRows(secKey, vf);
    debtTotal += r.total;
    debtRows.push(...r.rows);
  }

  const grossIncome = income.total;
  const grossExpenses = deductions.total + household.total + debtTotal;
  const netSurplus = grossIncome - grossExpenses;

  // ---------- Balance Sheet ----------
  // Asset groups
  const assetGroupSpecs: Array<{ key: string; label: string; valueField: string }> = [
    { key: 'bs_residential_property', label: 'Residential Property', valueField: 'value' },
    { key: 'bs_farms_and_vacant_plots', label: 'Farms & Vacant Plots', valueField: 'value' },
    { key: 'bs_owned_vehicles', label: 'Vehicles Owned', valueField: 'value' },
    { key: 'bs_stocks_and_shares', label: 'Stocks & Shares / Investments', valueField: 'value' },
    { key: 'bs_machinery_and_implements', label: 'Machinery & Implements', valueField: 'value' },
  ];

  const assetGroups: Array<{ label: string; items: Array<{ label: string; amount: string }>; subtotal: string }> = [];
  let totalAssets = 0;
  for (const spec of assetGroupSpecs) {
    const r = buildRepeaterRows(spec.key, spec.valueField);
    totalAssets += r.total;
    if (r.rows.length > 0) {
      assetGroups.push({ label: spec.label, items: r.rows, subtotal: formatCurrency(r.total) });
    }
  }
  // Other Assets (standard section)
  const otherAssets = buildStandardRows('bs_other_assets', otherAssetLabels, Object.keys(otherAssetLabels));
  totalAssets += otherAssets.total;
  if (otherAssets.rows.length > 0) {
    assetGroups.push({ label: 'Other Assets', items: otherAssets.rows, subtotal: formatCurrency(otherAssets.total) });
  }

  // Liability groups
  const liabilityGroupSpecs: Array<{ key: string; label: string; valueField: string }> = [
    { key: 'bs_residential_property', label: 'Residential Property Bonds', valueField: 'loan_balance' },
    { key: 'bs_farms_and_vacant_plots', label: 'Farms & Vacant Plots Bonds', valueField: 'loan_balance' },
    { key: 'bs_owned_vehicles', label: 'Vehicles Outstanding', valueField: 'outstanding' },
    { key: 'bs_machinery_and_implements', label: 'Machinery & Implements Outstanding', valueField: 'outstanding' },
    { key: 'bs_other_loan_balances', label: 'Other Loan Balances', valueField: 'outstanding' },
  ];

  const liabilityGroups: Array<{ label: string; items: Array<{ label: string; amount: string }>; subtotal: string }> = [];
  let totalLiabilities = 0;
  for (const spec of liabilityGroupSpecs) {
    const r = buildRepeaterRows(spec.key, spec.valueField);
    totalLiabilities += r.total;
    if (r.rows.length > 0) {
      liabilityGroups.push({ label: spec.label, items: r.rows, subtotal: formatCurrency(r.total) });
    }
  }
  // Other Liabilities (standard section)
  const otherLiabilities = buildStandardRows('bs_other_liabilities', otherLiabilityLabels, Object.keys(otherLiabilityLabels));
  totalLiabilities += otherLiabilities.total;
  if (otherLiabilities.rows.length > 0) {
    liabilityGroups.push({ label: 'Other Liabilities', items: otherLiabilities.rows, subtotal: formatCurrency(otherLiabilities.total) });
  }

  const netWorth = totalAssets - totalLiabilities;

  return {
    income_summary: {
      income: { rows: income.rows, subtotal: formatCurrency(income.total) },
      deductions: { rows: deductions.rows, subtotal: formatCurrency(deductions.total) },
      household: { rows: household.rows, subtotal: formatCurrency(household.total) },
      debt_repayments: { rows: debtRows, subtotal: formatCurrency(debtTotal) },
      gross_income: formatCurrency(grossIncome),
      gross_expenses: formatCurrency(grossExpenses),
      net_surplus: formatCurrency(netSurplus),
    },
    balance_summary: {
      asset_groups: assetGroups,
      liability_groups: liabilityGroups,
      total_assets: formatCurrency(totalAssets),
      total_liabilities: formatCurrency(totalLiabilities),
      net_worth: formatCurrency(netWorth),
    },
  };
}

/**
 * Build VAF-specific Mustache context with nested namespaces.
 * Maps flat form data to the structured context used in loanApplicationForm_VAF.html.
 */
function buildVafContext(
  flattenedData: Record<string, any>,
  formData: CollectedData,
  applicantProfile: ReturnType<typeof fetchApplicantProfile> extends Promise<infer T> ? T : never,
  agentProfile: { consultant_name: string; staff_code?: string } | null,
  formatCurrency: (v: string | number | null | undefined) => string
): Record<string, any> {
  const s = flattenedData; // short alias

  const fullName = [
    applicantProfile?.identity?.first_name || '',
    applicantProfile?.identity?.last_name || '',
  ].filter(Boolean).join(' ');

  const vehicleYear = parseInt(s.vehicle_details_vehicle_year || '0', 10);
  const currentYear = new Date().getFullYear();
  const vehicleAge = vehicleYear > 0 ? currentYear - vehicleYear : 0;

  const cashPrice = parseFloat(s.finance_details_cash_price || '0') || 0;
  const extras = parseFloat(s.finance_details_extras || '0') || 0;
  const deposit = parseFloat(s.finance_details_deposit_trade_in || '0') || 0;
  const principalDebt = parseFloat(s.finance_details_principal_debt || '0') || 0;
  const balloonAmt = parseFloat(s.finance_details_balloon_payment_amount || '0') || 0;
  const balloonPct = parseFloat(s.finance_details_balloon_payment_percentage || '0') || 0;
  const interestRate = parseFloat(s.finance_details_interest_rate || '0') || 0;
  const termMonths = s.finance_details_term_of_loan_months || '';
  const instalment = parseFloat(s.finance_details_proposed_monthly_instalment || '0') || 0;
  const totalCash = parseFloat(s.finance_details_total_cash_price_including_vat || '0') || 0;
  const tradeValue = parseFloat(s.vehicle_details_trade_value || '0') || 0;
  const retailValue = parseFloat(s.vehicle_details_retail_value || '0') || 0;

  const depositPct = cashPrice > 0 ? `${((deposit / cashPrice) * 100).toFixed(1)}%` : '0%';
  const balloonPctDisplay = balloonPct > 0 ? `${balloonPct}%` : '';

  const consultantName = agentProfile?.consultant_name || s.banker_info_banker_name_surname || '';

  const financialSummary = computeVafFinancialSummary(formData, formatCurrency);

  return {
    borrower: {
      client_group_name: fullName,
      cif_number: s.banker_info_cif_number || '',
      customer_number: '',
      group_number: '',
      pbs_dated: '',
      authority_initial: '',
      audited_accounts_per: '',
      management_accounts_per: '',
      client_since: '',
      review_month: '',
      roe: '',
    },
    application: {
      application_date: s.banker_info_application_date || '',
      facility_letter: '',
    },
    consultant: {
      name: consultantName,
    },
    income_summary: financialSummary.income_summary,
    balance_summary: financialSummary.balance_summary,
    vehicle: {
      make_model: `${s.vehicle_details_vehicle_make || ''} ${s.vehicle_details_vehicle_model || ''}`.trim(),
      purchase_price: formatCurrency(cashPrice || null),
      deposit: formatCurrency(deposit || null),
      finance_amount: formatCurrency(principalDebt || null),
      rv_amount: formatCurrency(balloonAmt || null),
      rv_percent: balloonPctDisplay,
      term_months: termMonths,
      interest_rate: interestRate > 0 ? `Prime + ${interestRate}%` : '',
      roe: '',
      calculated_installment: formatCurrency(instalment || null),
      emp_term: termMonths,
      emp_rate: interestRate > 0 ? `${interestRate}%` : '',
      retail_vaf_policy_link: '',
      risk_bucket: '',
      nav: '',
      vehicle_age: vehicleAge > 0 ? String(vehicleAge) : '',
      trade_value: formatCurrency(tradeValue || null),
      retail_value: formatCurrency(retailValue || null),
      finance_parameters_link: '',
      deposit_percent: depositPct,
      max_term: '72',
      max_rv: '30%',
    },
    rv: {
      total_cost: formatCurrency((cashPrice + extras) || null),
      rv_percent: balloonPctDisplay,
      rv_amount: formatCurrency(balloonAmt || null),
      rate: interestRate > 0 ? `${interestRate}%` : '',
      deposit: formatCurrency(deposit || null),
      deposit_percent: depositPct,
      pv: formatCurrency(principalDebt || null),
      term: termMonths,
      payment: formatCurrency(instalment || null),
    },
    credit_recommendation: { text: '' },
    decision: { status: '', decision_date: '' },
    decision_page: {
      group: fullName,
      client: fullName,
      risk_rating: '',
      roe: '',
      nbn_limit: '',
      nbn_collateral_advance: '',
      group_limit: '',
      group_collateral_advance: '',
      facility_od: '', facility_crc: '', facility_lg: '', facility_tl: '', facility_abf: '', facility_rhl: '',
      adv_od: '', adv_crc: '', adv_lg: '', adv_tl: '', adv_abf: '', adv_rhl: '',
      presented_by: consultantName,
      presented_date: s.banker_info_application_date || '',
      relationship_manager: consultantName,
      credit_manager: '',
      decision_text: '',
      decision_points: [],
      conditions_before_disbursement: [],
      collateral_to_be_perfected: [],
    },
    assets: {
      nedbank_logo: '',
      nedbank_africa_logo: '',
    },
  };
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

  // Get application details (including agent ID and api_metadata for tracking ID)
  const appRows = await AppDataSource.query(
    `SELECT a.id, wi.current_state as status, a.created_at, a.created_by_agent_id, p.name as product_name, a.api_metadata
     FROM applications a
     JOIN products p ON p.id = a.product_id
     LEFT JOIN workflow_instances wi ON wi.application_id = a.id
     WHERE a.id = @0`,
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
      console.log(`[SIGNATURE_DEBUG] Template contains 'consultant_signature': ${template.templateHtml.includes('consultant_signature')}`);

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
        employment_monthly_income: employment?.total_monthly_income || '',
        
        // Form answers (already flattened - includes consultant_signature)
        ...flattenedData,
        
        // Formatted currency amounts
        // individual_cover and family_cover live under plan_selection section
        // parents cover lives under parents_details.overall_cover_amount (different section)
        // extended cover is summed from the extended_members repeater
        plan_selection_individual_cover: formatCurrency(flattenedData.plan_selection_individual_cover),
        plan_selection_family_cover: formatCurrency(flattenedData.plan_selection_family_cover),
        plan_selection_parents_cover: formatCurrency(flattenedData.parents_details_overall_cover_amount),
        plan_selection_extended_cover: (() => {
          try {
            const members = JSON.parse(flattenedData.extended_members_json || '[]');
            const total = (members as any[]).reduce((sum: number, m: any) => sum + (parseFloat(m.cover_amount) || 0), 0);
            return total > 0 ? formatCurrency(total) : '';
          } catch { return ''; }
        })(),
        extended_members_list: (() => {
          try {
            const members = JSON.parse(flattenedData.extended_members_json || '[]');
            return (members as any[]).map((m: any) => ({
              first_name: m.first_name || '',
              surname: m.surname || '',
              id_number: m.id_number || '',
              date_of_birth: m.date_of_birth || '',
              relationship: m.relationship || '',
              gender: m.gender || '',
              cover_amount: formatCurrency(m.cover_amount),
            }));
          } catch { return []; }
        })(),
        has_extended_members: (() => {
          try {
            const members = JSON.parse(flattenedData.extended_members_json || '[]');
            return (members as any[]).length > 0;
          } catch { return false; }
        })(),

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

      // Extract EPC tracking ID from api_metadata or form answers
      const apiMetadata = app.api_metadata ? (() => { try { return JSON.parse(app.api_metadata); } catch { return {}; } })() : {};
      const trackingId: string = apiMetadata.trackingID || apiMetadata.quoteReferenceNumber || flattenedData.review_quote_tracking_id || '';

      const templateData: TemplateData = {
        application: {
          id: applicationId,
          productName: app.product_name || productKey,
          submittedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
          status: app.status || 'SUBMITTED',
          trackingId: trackingId || undefined,
          application_date: flattenedData.banker_info_application_date || '',
        },
        applicant: applicantData,
        signatures,
        termsAndConditions: '', // TODO: Extract from form definition if needed
        generatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
        certificateId: `SIG-${applicationId}-${template.templateKey}-${Date.now()}`,
      };

      // Inject VAF-specific nested context for vehicle_finance templates
      if (productKey === 'vehicle_finance') {
        const vafContext = buildVafContext(flattenedData, formData, applicantProfile, agentProfile, formatCurrency);
        Object.assign(templateData, vafContext);
        // Merge application fields that VAF template uses at top-level
        Object.assign(templateData.application, vafContext.application);
      }

      // Inject funeral_cover_tcs computed fields
      if (productKey === 'funeral_cover_tcs') {
        const tcsDependantsList = (() => {
          try {
            const rows = JSON.parse(flattenedData.dependants_json || '[]');
            return (rows as any[]).map((m: any) => ({
              first_name: m.first_name || '',
              surname: m.surname || '',
              id_number: m.id_number || '',
              date_of_birth: m.date_of_birth || '',
              relationship_to_you: m.relationship_to_you || '',
              gender: m.gender || '',
              cover_amount: formatCurrency(m.cover_amount),
            }));
          } catch { return []; }
        })();

        const familyPackagesList = (() => {
          try {
            const packages = JSON.parse(flattenedData.family_packages_json || '[]');
            return (packages as any[]).map((pkg: any, pkgIdx: number) => ({
              package_number: pkgIdx + 1,
              cover_amount: formatCurrency(pkg.cover_amount),
              members: (pkg.members || []).map((m: any) => ({
                title: m.title || '',
                first_name: m.first_name || '',
                surname: m.surname || '',
                id_number: m.id_number || '',
                date_of_birth: m.date_of_birth || '',
                gender: m.gender || '',
                relationship_to_you: m.relationship_to_you || '',
              })),
              has_members: (pkg.members || []).length > 0,
            }));
          } catch { return []; }
        })();

        const coverPlanLabels: Record<string, string> = {
          myself: 'Myself only',
          myself_and_dependants: 'Myself and my dependants',
          dependants_only: 'Dependants only',
        };
        const coverPlan = flattenedData.setup_plan_cover_plan || '';
        Object.assign(templateData.applicant, {
          dependants_list: tcsDependantsList,
          has_dependants: tcsDependantsList.length > 0,
          family_packages_list: familyPackagesList,
          has_family_packages: familyPackagesList.length > 0,
          tcs_cover_myself: coverPlan === 'myself' || coverPlan === 'myself_and_dependants',
          setup_plan_cover_plan_label: coverPlanLabels[coverPlan] || coverPlan,
          setup_plan_cover_escalation: flattenedData.setup_plan_cover_escalation || '0%',
          setup_plan_self_cover_amount_formatted: formatCurrency(flattenedData.setup_plan_self_cover_amount),
          review_quote_gross_premium_formatted: formatCurrency(flattenedData.review_quote_gross_premium),
          review_quote_discount_amount_formatted: formatCurrency(flattenedData.review_quote_discount_amount),
          review_quote_discount_percentage: flattenedData.review_quote_discount_percentage || '',
          review_quote_admin_fee_formatted: formatCurrency(flattenedData.review_quote_admin_fee),
          review_quote_total_premium_formatted: formatCurrency(flattenedData.review_quote_total_premium),
          has_beneficiary: !!flattenedData.beneficiary_beneficiary_first_name,
          payment_deduction_date: (() => {
            const raw = flattenedData.payment_deduction_date || '';
            if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
              return new Date(raw).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
            }
            return raw;
          })(),
        });
      }

      // Inject funeral_fixed computed fields
      if (productKey === 'funeral_fixed') {
        const packageType = flattenedData.package_selection_package_type || '';
        const fixedFamilyMembers = (() => {
          try {
            const packages = JSON.parse(flattenedData.family_packages_json || '[]');
            return (packages as any[]).flatMap((pkg: any) =>
              Array.isArray(pkg?.members) ? pkg.members : []
            ).map((m: any) => ({
              first_name: m.first_name || '',
              surname: m.surname || '',
              id_number: m.id_number || '',
              date_of_birth: m.date_of_birth || '',
              relationship: m.relationship_to_you || '',
              relationship_description: m.relationship_description || '',
            }));
          } catch { return []; }
        })();
        Object.assign(templateData.applicant, {
          plan_is_30k: packageType === 'individual_30k',
          plan_is_family: packageType === 'family_package',
          has_previous_policy: flattenedData.previous_policy_check_cancelled_previous_policy === 'yes',
          debit_is_nedbank: true,
          debit_is_other: false,
          has_beneficiary: !!(flattenedData.beneficiary_beneficiary_first_name || flattenedData.beneficiary_beneficiary_name),
          fixed_family_members: fixedFamilyMembers,
          has_fixed_family_members: fixedFamilyMembers.length > 0,
        });
      }

      // Debug: Log template data before rendering
      console.log('[SIGNATURE_DEBUG] Template data applicant keys with "signature":', 
        Object.keys(applicantData).filter(k => k.includes('signature')));
      console.log('[SIGNATURE_DEBUG] Template data signatures keys:', Object.keys(signatures));
      console.log('[SIGNATURE_DEBUG] Template data signatures.consultant_signature exists:',
        !!templateData.signatures.consultant_signature);
      console.log('[SIGNATURE_DEBUG] Template data signatures.consultant_signature value preview:',
        templateData.signatures.consultant_signature?.substring(0, 100));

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
  console.log(`[SIGNATURE_DEBUG] (PREVIEW) Template contains 'consultant_signature': ${template.templateHtml.includes('consultant_signature')}`);
  
  // NOTE: required_fields are intentionally NOT checked during preview.
  // The preview is shown to the agent before the client has signed, so signature
  // fields will not exist yet. required_fields are only enforced during final
  // document generation (generateSignatureDocuments).

  // Get application details (including agent ID and api_metadata for tracking ID)
  console.log(`[SIGNATURE_PREVIEW] Fetching application details... (elapsed: ${Date.now() - startTime}ms)`);
  const appRows = await AppDataSource.query(
    `SELECT a.id, wi.current_state as status, a.created_at, a.created_by_agent_id, p.name as product_name, a.api_metadata
     FROM applications a
     JOIN products p ON p.id = a.product_id
     LEFT JOIN workflow_instances wi ON wi.application_id = a.id
     WHERE a.id = @0`,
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
    // individual_cover and family_cover live under plan_selection section
    // parents cover lives under parents_details.overall_cover_amount (different section)
    // extended cover is summed from the extended_members repeater
    plan_selection_individual_cover: formatCurrency(flattenedData.plan_selection_individual_cover),
    plan_selection_family_cover: formatCurrency(flattenedData.plan_selection_family_cover),
    plan_selection_parents_cover: formatCurrency(flattenedData.parents_details_overall_cover_amount),
    plan_selection_extended_cover: (() => {
      try {
        const members = JSON.parse(flattenedData.extended_members_json || '[]');
        const total = (members as any[]).reduce((sum: number, m: any) => sum + (parseFloat(m.cover_amount) || 0), 0);
        return total > 0 ? formatCurrency(total) : '';
      } catch { return ''; }
    })(),
    extended_members_list: (() => {
      try {
        const members = JSON.parse(flattenedData.extended_members_json || '[]');
        return (members as any[]).map((m: any) => ({
          first_name: m.first_name || '',
          surname: m.surname || '',
          id_number: m.id_number || '',
          date_of_birth: m.date_of_birth || '',
          relationship: m.relationship || '',
          gender: m.gender || '',
          cover_amount: formatCurrency(m.cover_amount),
        }));
      } catch { return []; }
    })(),
    has_extended_members: (() => {
      try {
        const members = JSON.parse(flattenedData.extended_members_json || '[]');
        return (members as any[]).length > 0;
      } catch { return false; }
    })(),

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

  // Extract EPC tracking ID from api_metadata or form answers
  const apiMetadata = app.api_metadata ? (() => { try { return JSON.parse(app.api_metadata); } catch { return {}; } })() : {};
  const trackingId: string = apiMetadata.trackingID || apiMetadata.quoteReferenceNumber || flattenedData.review_quote_tracking_id || '';

  const templateData: TemplateData = {
    application: {
      id: applicationId,
      productName: app.product_name || productKey,
      submittedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      status: app.status || 'DRAFT',
      trackingId: trackingId || undefined,
      application_date: flattenedData.banker_info_application_date || '',
    },
    applicant: applicantData,  // Merged client profile + form data
    signatures,
    termsAndConditions: '',
    generatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    certificateId: `PREVIEW-${applicationId}-${Date.now()}`,
  };

  // Inject VAF-specific nested context for vehicle_finance templates
  if (productKey === 'vehicle_finance') {
    const vafContext = buildVafContext(flattenedData, formData, applicantProfile, agentProfile, formatCurrency);
    Object.assign(templateData, vafContext);
    Object.assign(templateData.application, vafContext.application);
  }

  // Inject funeral_cover_tcs computed fields
  if (productKey === 'funeral_cover_tcs') {
    const tcsDependantsList = (() => {
      try {
        const rows = JSON.parse(flattenedData.dependants_json || '[]');
        return (rows as any[]).map((m: any) => ({
          first_name: m.first_name || '',
          surname: m.surname || '',
          id_number: m.id_number || '',
          date_of_birth: m.date_of_birth || '',
          relationship_to_you: m.relationship_to_you || '',
          gender: m.gender || '',
          cover_amount: formatCurrency(m.cover_amount),
        }));
      } catch { return []; }
    })();

    const familyPackagesList = (() => {
      try {
        const packages = JSON.parse(flattenedData.family_packages_json || '[]');
        return (packages as any[]).map((pkg: any, pkgIdx: number) => ({
          package_number: pkgIdx + 1,
          cover_amount: formatCurrency(pkg.cover_amount),
          members: (pkg.members || []).map((m: any) => ({
            title: m.title || '',
            first_name: m.first_name || '',
            surname: m.surname || '',
            id_number: m.id_number || '',
            date_of_birth: m.date_of_birth || '',
            gender: m.gender || '',
            relationship_to_you: m.relationship_to_you || '',
          })),
          has_members: (pkg.members || []).length > 0,
        }));
      } catch { return []; }
    })();

    const coverPlanLabels: Record<string, string> = {
      myself: 'Myself only',
      myself_and_dependants: 'Myself and my dependants',
      dependants_only: 'Dependants only',
    };
    const coverPlan = flattenedData.setup_plan_cover_plan || '';
    Object.assign(templateData.applicant, {
      dependants_list: tcsDependantsList,
      has_dependants: tcsDependantsList.length > 0,
      family_packages_list: familyPackagesList,
      has_family_packages: familyPackagesList.length > 0,
      tcs_cover_myself: coverPlan === 'myself' || coverPlan === 'myself_and_dependants',
      setup_plan_cover_plan_label: coverPlanLabels[coverPlan] || coverPlan,
      setup_plan_cover_escalation: flattenedData.setup_plan_cover_escalation || '0%',
      setup_plan_self_cover_amount_formatted: formatCurrency(flattenedData.setup_plan_self_cover_amount),
      review_quote_gross_premium_formatted: formatCurrency(flattenedData.review_quote_gross_premium),
      review_quote_discount_amount_formatted: formatCurrency(flattenedData.review_quote_discount_amount),
      review_quote_discount_percentage: flattenedData.review_quote_discount_percentage || '',
      review_quote_admin_fee_formatted: formatCurrency(flattenedData.review_quote_admin_fee),
      review_quote_total_premium_formatted: formatCurrency(flattenedData.review_quote_total_premium),
      has_beneficiary: !!flattenedData.beneficiary_beneficiary_first_name,
    });
  }

  // Inject funeral_fixed computed fields
  if (productKey === 'funeral_fixed') {
    const packageType = flattenedData.package_selection_package_type || '';
    const fixedFamilyMembers = (() => {
      try {
        const packages = JSON.parse(flattenedData.family_packages_json || '[]');
        return (packages as any[]).flatMap((pkg: any) =>
          Array.isArray(pkg?.members) ? pkg.members : []
        ).map((m: any) => ({
          first_name: m.first_name || '',
          surname: m.surname || '',
          id_number: m.id_number || '',
          date_of_birth: m.date_of_birth || '',
          relationship: m.relationship_to_you || '',
          relationship_description: m.relationship_description || '',
        }));
      } catch { return []; }
    })();
    Object.assign(templateData.applicant, {
      plan_is_30k: packageType === 'individual_30k',
      plan_is_family: packageType === 'family_package',
      has_previous_policy: flattenedData.previous_policy_check_cancelled_previous_policy === 'yes',
      debit_is_nedbank: true,
      debit_is_other: false,
      has_beneficiary: !!(flattenedData.beneficiary_beneficiary_first_name || flattenedData.beneficiary_beneficiary_name),
      fixed_family_members: fixedFamilyMembers,
      has_fixed_family_members: fixedFamilyMembers.length > 0,
    });
  }

  // Debug: Log template data before rendering (same as generate function)
  console.log('[SIGNATURE_DEBUG] (PREVIEW) Template data applicant keys with "signature":', 
    Object.keys(applicantData).filter(k => k.includes('signature')));
  console.log('[SIGNATURE_DEBUG] (PREVIEW) Template data signatures keys:', Object.keys(signatures));
  console.log('[SIGNATURE_DEBUG] (PREVIEW) Template data signatures.consultant_signature exists:',
    !!templateData.signatures.consultant_signature);
  console.log('[SIGNATURE_DEBUG] (PREVIEW) Template data signatures.consultant_signature value preview:',
    templateData.signatures.consultant_signature?.substring(0, 100));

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