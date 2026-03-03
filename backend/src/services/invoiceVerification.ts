/**
 * Invoice Verification Service
 *
 * Verifies vehicle details declared in the VAF form against the pro forma invoice /
 * vehicle quote uploaded by the applicant.  OCR extracts key fields (make, model,
 * year, price, supplier) via AWS Textract QUERIES mode and this service compares
 * them against the values entered in the VehicleFinance form.
 */

import { AppDataSource } from '../config/typeorm.ops';
import { audit } from './audit';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface InvoiceVerificationResult {
  status: 'PASSED' | 'FLAGGED' | 'ERROR';
  declared: {
    make: string;
    model: string;
    year: number | null;
    price: number | null;
    supplier: string;
  };
  extracted: {
    make: string;
    model: string;
    year: number | null;
    price: number | null;
    supplier: string;
    invoiceNumber: string;
    invoiceDate: string;
    vin: string;
  };
  matches: {
    make: boolean;
    model: boolean;
    year: boolean;
    price: boolean;
    supplier: boolean;
  };
  priceVariancePercent: number | null;
  flags: string[];
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Normalise a text string for fuzzy comparison */
function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Jaccard word-overlap similarity between two strings.
 * Returns a value between 0 (no overlap) and 1 (identical word sets).
 */
function jaccardSimilarity(a: string, b: string): number {
  if (!a && !b) return 1;
  if (!a || !b) return 0;
  const wordsA = new Set(normalise(a).split(' ').filter(Boolean));
  const wordsB = new Set(normalise(b).split(' ').filter(Boolean));
  if (wordsA.size === 0 && wordsB.size === 0) return 1;
  if (wordsA.size === 0 || wordsB.size === 0) return 0;
  const intersection = [...wordsA].filter(w => wordsB.has(w)).length;
  const union = new Set([...wordsA, ...wordsB]).size;
  return intersection / union;
}

/** Compare two text values with a minimum similarity threshold */
function compareText(declared: string, extracted: string, threshold = 0.4): boolean {
  if (!declared && !extracted) return true;
  if (!declared || !extracted) return false;
  return jaccardSimilarity(declared, extracted) >= threshold;
}

/** Parse a price string from OCR text
 *  Handles: "N$ 350,000.00", "350 000.00", "350.000,00", "R350000", "350000.50"
 */
function parseOcrPrice(raw: string | undefined): number | null {
  if (!raw) return null;
  // Strip currency symbols, letters, and whitespace
  let s = raw.replace(/[A-Za-z$£€\s]/g, '').trim();
  // Detect European format: digits.digits.digits,digits (dot as thousands, comma as decimal)
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else {
    // Remove thousands separators (commas or spaces between digit groups)
    s = s.replace(/,(?=\d{3}(\D|$))/g, '').replace(/\s(?=\d{3}(\D|$))/g, '');
  }
  const num = parseFloat(s);
  return isNaN(num) ? null : num;
}

/** Parse a year from an OCR text string */
function parseOcrYear(raw: string | undefined): number | null {
  if (!raw) return null;
  const match = raw.match(/\b(19|20)\d{2}\b/);
  return match ? parseInt(match[0], 10) : null;
}

/** Calculate the absolute percentage variance between two prices */
function priceVariance(declared: number, extracted: number): number {
  if (declared === 0) return extracted === 0 ? 0 : 100;
  return Math.abs((declared - extracted) / declared) * 100;
}

// ─── Application Data ─────────────────────────────────────────────────────────

async function getVehicleFormData(applicationId: number): Promise<{
  make: string;
  model: string;
  year: number | null;
  price: number | null;
  supplier: string;
} | null> {
  const rows = await AppDataSource.query(
    `SELECT
       aa_make.field_value   AS vehicle_make,
       aa_model.field_value  AS vehicle_model,
       aa_year.field_value   AS vehicle_year,
       aa_price.field_value  AS cash_price,
       aa_supp.field_value   AS supplier
     FROM applications a
     LEFT JOIN application_answers aa_make  ON aa_make.application_id  = a.id AND aa_make.field_key  = 'vehicle_details.vehicle_make'
     LEFT JOIN application_answers aa_model ON aa_model.application_id = a.id AND aa_model.field_key = 'vehicle_details.vehicle_model'
     LEFT JOIN application_answers aa_year  ON aa_year.application_id  = a.id AND aa_year.field_key  = 'vehicle_details.vehicle_year'
     LEFT JOIN application_answers aa_price ON aa_price.application_id = a.id AND aa_price.field_key = 'finance_details.cash_price'
     LEFT JOIN application_answers aa_supp  ON aa_supp.application_id  = a.id AND aa_supp.field_key  = 'vehicle_details.supplier_dealership'
     WHERE a.id = @0`,
    [applicationId]
  );

  if (!rows || rows.length === 0) return null;

  const row = rows[0];

  const parseField = (raw: string | null | undefined): string => {
    if (!raw) return '';
    try {
      const parsed = JSON.parse(raw);
      return typeof parsed === 'string' ? parsed : String(parsed);
    } catch {
      return String(raw);
    }
  };

  const parseNumericField = (raw: string | null | undefined): number | null => {
    const str = parseField(raw);
    if (!str) return null;
    const num = parseFloat(str);
    return isNaN(num) ? null : num;
  };

  return {
    make: parseField(row.vehicle_make),
    model: parseField(row.vehicle_model),
    year: parseNumericField(row.vehicle_year),
    price: parseNumericField(row.cash_price),
    supplier: parseField(row.supplier),
  };
}

// ─── Save Result ──────────────────────────────────────────────────────────────

async function saveVerificationResult(
  applicationId: number,
  documentOcrId: number | null,
  formData: { make: string; model: string; year: number | null; price: number | null; supplier: string },
  extracted: InvoiceVerificationResult['extracted'],
  result: InvoiceVerificationResult
): Promise<number> {
  const { invoiceVerifications: QInvoice } = await import('../queries');

  const rows = await QInvoice.create({
    applicationId,
    documentOcrId,
    declaredMake: formData.make || null,
    declaredModel: formData.model || null,
    declaredYear: formData.year,
    declaredPrice: formData.price,
    declaredSupplier: formData.supplier || null,
    extractedMake: extracted.make || null,
    extractedModel: extracted.model || null,
    extractedYear: extracted.year,
    extractedPrice: extracted.price,
    extractedSupplier: extracted.supplier || null,
    extractedInvoiceNumber: extracted.invoiceNumber || null,
    extractedInvoiceDate: extracted.invoiceDate || null,
    extractedVin: extracted.vin || null,
    priceVariancePercent: result.priceVariancePercent,
    makeMatchStatus: result.matches.make ? 'MATCH' : 'MISMATCH',
    modelMatchStatus: result.matches.model ? 'MATCH' : 'MISMATCH',
    yearMatchStatus: result.matches.year ? 'MATCH' : 'MISMATCH',
    supplierMatchStatus: result.matches.supplier ? 'MATCH' : 'MISMATCH',
    flags: result.flags.length > 0 ? JSON.stringify(result.flags) : null,
    status: result.status,
    rawOcrResults: null,
  });

  return rows[0]?.id ?? 0;
}

// ─── Main Entry Point ─────────────────────────────────────────────────────────

/**
 * Called by documentOcrService after vehicle_quote OCR completes.
 *
 * @param applicationId  - ID of the application
 * @param documentOcrId  - ID of the document_ocr record (for FK reference)
 * @param queryResults   - Key-value map of Textract QUERIES results
 *                         e.g. { vehicle_make: { text: 'Toyota' }, ... }
 */
export async function verifyInvoiceFromOcrResults(
  applicationId: number,
  documentOcrId: number,
  queryResults: Record<string, { text: string; confidence?: number; strategy?: string } | any>
): Promise<InvoiceVerificationResult> {
  console.log(`[INVOICE_VERIFY] Starting for application ${applicationId}`);

  try {
    // 1. Get declared vehicle details from form
    const formData = await getVehicleFormData(applicationId);
    if (!formData) {
      console.warn(`[INVOICE_VERIFY] No form data found for application ${applicationId}`);
      return {
        status: 'ERROR',
        declared: { make: '', model: '', year: null, price: null, supplier: '' },
        extracted: { make: '', model: '', year: null, price: null, supplier: '', invoiceNumber: '', invoiceDate: '', vin: '' },
        matches: { make: false, model: false, year: false, price: false, supplier: false },
        priceVariancePercent: null,
        flags: ['Could not load declared vehicle details from the form'],
      };
    }

    // 2. Extract OCR results
    const extractText = (alias: string): string =>
      queryResults[alias]?.text || queryResults[alias]?.answer || '';

    const extracted: InvoiceVerificationResult['extracted'] = {
      make: extractText('vehicle_make'),
      model: extractText('vehicle_model'),
      year: parseOcrYear(extractText('vehicle_year')),
      price: parseOcrPrice(extractText('vehicle_price')) ?? parseOcrPrice(extractText('total_price')),
      supplier: extractText('supplier_name'),
      invoiceNumber: extractText('invoice_number'),
      invoiceDate: extractText('invoice_date'),
      vin: extractText('vin_number'),
    };

    console.log(`[INVOICE_VERIFY] Form data:`, formData);
    console.log(`[INVOICE_VERIFY] Extracted:`, extracted);

    // 3. Compare fields
    const PRICE_TOLERANCE_PERCENT = 5;

    const makeMatch = compareText(formData.make, extracted.make, 0.4);
    const modelMatch = compareText(formData.model, extracted.model, 0.3);
    const yearMatch = formData.year !== null && extracted.year !== null
      ? formData.year === extracted.year
      : false;
    const supplierMatch = compareText(formData.supplier, extracted.supplier, 0.3);

    let priceVariancePct: number | null = null;
    let priceMatch = false;
    if (formData.price !== null && extracted.price !== null) {
      priceVariancePct = Math.round(priceVariance(formData.price, extracted.price) * 100) / 100;
      priceMatch = priceVariancePct <= PRICE_TOLERANCE_PERCENT;
    } else if (formData.price === null && extracted.price === null) {
      priceMatch = true;
    }

    // 4. Build flags
    const flags: string[] = [];

    if (!extracted.make && !extracted.model && !extracted.year && !extracted.price) {
      flags.push('Could not extract vehicle details from the invoice — please verify the document is legible');
    } else {
      if (!makeMatch) {
        flags.push(
          `Vehicle make mismatch: declared "${formData.make}" vs invoice "${extracted.make || 'not found'}"`
        );
      }
      if (!modelMatch) {
        flags.push(
          `Vehicle model mismatch: declared "${formData.model}" vs invoice "${extracted.model || 'not found'}"`
        );
      }
      if (formData.year !== null && extracted.year !== null && !yearMatch) {
        flags.push(
          `Vehicle year mismatch: declared ${formData.year} vs invoice ${extracted.year}`
        );
      } else if (formData.year !== null && extracted.year === null) {
        flags.push('Could not extract vehicle year from the invoice');
      }
      if (formData.price !== null && extracted.price !== null && !priceMatch) {
        flags.push(
          `Price variance of ${priceVariancePct?.toFixed(1)}% exceeds allowed ${PRICE_TOLERANCE_PERCENT}%: ` +
          `declared N$ ${formData.price.toLocaleString()} vs invoice N$ ${extracted.price.toLocaleString()}`
        );
      } else if (formData.price !== null && extracted.price === null) {
        flags.push('Could not extract vehicle price from the invoice');
      }
      if (formData.supplier && !supplierMatch) {
        flags.push(
          `Supplier / dealership mismatch: declared "${formData.supplier}" vs invoice "${extracted.supplier || 'not found'}"`
        );
      }
    }

    const status: 'PASSED' | 'FLAGGED' = flags.length > 0 ? 'FLAGGED' : 'PASSED';

    const result: InvoiceVerificationResult = {
      status,
      declared: {
        make: formData.make,
        model: formData.model,
        year: formData.year,
        price: formData.price,
        supplier: formData.supplier,
      },
      extracted,
      matches: {
        make: makeMatch,
        model: modelMatch,
        year: yearMatch,
        price: priceMatch,
        supplier: supplierMatch,
      },
      priceVariancePercent: priceVariancePct,
      flags,
    };

    // 5. Save to database
    const verificationId = await saveVerificationResult(
      applicationId,
      documentOcrId,
      formData,
      extracted,
      result
    );

    console.log(
      `[INVOICE_VERIFY] Completed for application ${applicationId}: ${status}, ` +
      `${flags.length} flag(s), verificationId=${verificationId}`
    );

    // 6. Audit log
    await audit({
      actorId: 'system',
      action: 'invoice.verification.completed',
      resourceType: 'application',
      resourceId: String(applicationId),
      applicationId: String(applicationId),
      meta: {
        status,
        priceVariancePercent: priceVariancePct,
        flagCount: flags.length,
        makeMatch,
        modelMatch,
        yearMatch,
        priceMatch,
      },
    });

    // 7. Store status in application_answers so frontend/workflow can react
    const { upsertApplicationAnswer } = await import('../queries/applicationAnswers');
    await upsertApplicationAnswer(applicationId, 'invoice_verification.status', status);

    if (status === 'FLAGGED') {
      await upsertApplicationAnswer(
        applicationId,
        'invoice_verification.flags',
        JSON.stringify(flags)
      );

      console.log(
        `[INVOICE_VERIFY] Application ${applicationId} invoice flagged with ${flags.length} issue(s)`
      );
    }

    return result;

  } catch (error: any) {
    console.error(`[INVOICE_VERIFY] Error for application ${applicationId}:`, error);

    return {
      status: 'ERROR',
      declared: { make: '', model: '', year: null, price: null, supplier: '' },
      extracted: { make: '', model: '', year: null, price: null, supplier: '', invoiceNumber: '', invoiceDate: '', vin: '' },
      matches: { make: false, model: false, year: false, price: false, supplier: false },
      priceVariancePercent: null,
      flags: [`Invoice verification failed: ${error?.message || 'Unknown error'}`],
    };
  }
}
