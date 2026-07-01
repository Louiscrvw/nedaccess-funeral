/**
 * Invoice Verification Service
 *
 * Verifies vehicle details declared in the VAF form against the pro forma invoice /
 * vehicle quote uploaded by the applicant. OCR extracts key fields via Textract and
 * this service compares them with confidence-aware thresholds and fuzzy matching.
 *
 * Match outcomes for text fields (make / model / supplier):
 *   MATCH          — similarity >= adjusted threshold
 *   PROBABLE_MATCH — similarity >= (threshold × 0.6) — surfaces in ops UI, no flag
 *   MISMATCH       — similarity < (threshold × 0.6)  — raises a flag
 *
 * Year and price comparisons remain binary.
 */

import { applications as QApplications } from '../queries';
import { audit } from './audit';

// ─── Types ────────────────────────────────────────────────────────────────────

export type TextMatchStatus = 'MATCH' | 'PROBABLE_MATCH' | 'MISMATCH';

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
    make: TextMatchStatus;
    model: TextMatchStatus;
    year: boolean;
    price: boolean;
    supplier: TextMatchStatus;
  };
  priceVariancePercent: number | null;
  flags: string[];
}

// ─── Text normalisation ───────────────────────────────────────────────────────

function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// ─── Similarity functions ─────────────────────────────────────────────────────

/**
 * Jaccard word-overlap similarity (0–1).
 */
function jaccardSimilarity(a: string, b: string): number {
  if (!a && !b) return 1;
  if (!a || !b) return 0;
  const wordsA = new Set(a.split(' ').filter(Boolean));
  const wordsB = new Set(b.split(' ').filter(Boolean));
  if (wordsA.size === 0 && wordsB.size === 0) return 1;
  if (wordsA.size === 0 || wordsB.size === 0) return 0;
  const intersection = [...wordsA].filter(w => wordsB.has(w)).length;
  const union = new Set([...wordsA, ...wordsB]).size;
  return intersection / union;
}

/**
 * Levenshtein edit distance between two strings.
 */
function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const prev: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  const curr: number[] = new Array(n + 1).fill(0);
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      curr[j] = a[i - 1] === b[j - 1]
        ? prev[j - 1]!
        : 1 + Math.min(prev[j]!, curr[j - 1]!, prev[j - 1]!);
    }
    for (let j = 0; j <= n; j++) prev[j] = curr[j]!;
  }
  return curr[n]!;
}

/**
 * Levenshtein similarity as a 0–1 ratio.
 */
function levenshteinSimilarity(a: string, b: string): number {
  if (!a && !b) return 1;
  if (!a || !b) return 0;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  return 1 - levenshteinDistance(a, b) / maxLen;
}

/**
 * Combined similarity: max(Jaccard, Levenshtein) + substring containment bonus.
 * Operates on pre-normalised strings.
 */
function textSimilarity(rawA: string, rawB: string): number {
  if (!rawA && !rawB) return 1;
  if (!rawA || !rawB) return 0;
  const a = normalise(rawA);
  const b = normalise(rawB);
  if (!a && !b) return 1;
  if (!a || !b) return 0;
  const jacc = jaccardSimilarity(a, b);
  const lev = levenshteinSimilarity(a, b);
  const base = Math.max(jacc, lev);
  const containsBonus = (a.includes(b) || b.includes(a)) ? 0.15 : 0;
  return Math.min(1, base + containsBonus);
}

// ─── Confidence-aware thresholds ──────────────────────────────────────────────

/**
 * Returns match and probable-match thresholds scaled by extraction confidence.
 * Lower extraction confidence → more lenient threshold (avoid false flags from noisy OCR).
 * Threshold never drops below 60% of the base value.
 */
function getMatchThreshold(
  baseThreshold: number,
  extractionConfidence: number
): { matchThreshold: number; probableMatchThreshold: number } {
  const scale = Math.max(0.6, extractionConfidence / 100);
  const matchThreshold = baseThreshold * scale;
  const probableMatchThreshold = matchThreshold * 0.6;
  return { matchThreshold, probableMatchThreshold };
}

/**
 * Maps a similarity score against confidence-aware thresholds to a
 * MATCH / PROBABLE_MATCH / MISMATCH outcome.
 */
function getMatchOutcome(
  similarity: number,
  matchThreshold: number,
  probableMatchThreshold: number
): TextMatchStatus {
  if (similarity >= matchThreshold) return 'MATCH';
  if (similarity >= probableMatchThreshold) return 'PROBABLE_MATCH';
  return 'MISMATCH';
}

/**
 * Compares two text fields and returns a ternary match outcome, scaling
 * the threshold by extraction confidence.
 */
function compareTextOutcome(
  declared: string,
  extracted: string,
  baseThreshold: number,
  extractionConfidence: number
): TextMatchStatus {
  if (!declared && !extracted) return 'MATCH';
  if (!declared || !extracted) return 'MISMATCH';
  const { matchThreshold, probableMatchThreshold } = getMatchThreshold(baseThreshold, extractionConfidence);
  const sim = textSimilarity(declared, extracted);
  return getMatchOutcome(sim, matchThreshold, probableMatchThreshold);
}

// ─── Price helpers ────────────────────────────────────────────────────────────

/**
 * Normalises a raw price string to a plain float.
 * Handles: "N$ 350,000.00", "350 000.00", "350.000,00" (European), "R350000"
 */
function parseOcrPrice(raw: string | undefined): number | null {
  if (!raw) return null;
  let s = raw.replace(/[A-Za-z$£€\s]/g, '').trim();
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else {
    s = s.replace(/,(?=\d{3}(\D|$))/g, '').replace(/\s(?=\d{3}(\D|$))/g, '');
  }
  const num = parseFloat(s);
  return isNaN(num) ? null : num;
}

function parseOcrYear(raw: string | undefined): number | null {
  if (!raw) return null;
  const match = raw.match(/\b(19|20)\d{2}\b/);
  return match ? parseInt(match[0], 10) : null;
}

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
  const rows = await QApplications.getVehicleFormDataForVerification(applicationId);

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

// ─── runComparison ────────────────────────────────────────────────────────────

interface ExtractedFields {
  make: string;
  model: string;
  year: number | null;
  price: number | null;
  supplier: string;
  invoiceNumber: string;
  invoiceDate: string;
  vin: string;
  /** Per-field extraction confidence watermarks (0–100). */
  confidence: {
    make: number;
    model: number;
    year: number;
    price: number;
    supplier: number;
  };
}

interface ComparisonResult {
  matches: InvoiceVerificationResult['matches'];
  priceVariancePercent: number | null;
  flags: string[];
  status: 'PASSED' | 'FLAGGED';
}

const PRICE_TOLERANCE_PERCENT = 5;

/**
 * Pure comparison function — takes declared form data and extracted OCR fields
 * and returns match outcomes + flags. No DB I/O so it can be called by both
 * the initial verification AND the correction API.
 */
export function runComparison(
  formData: { make: string; model: string; year: number | null; price: number | null; supplier: string },
  extracted: ExtractedFields
): ComparisonResult {
  const makeOutcome = compareTextOutcome(formData.make, extracted.make, 0.4, extracted.confidence.make);
  const modelOutcome = compareTextOutcome(formData.model, extracted.model, 0.3, extracted.confidence.model);
  const supplierOutcome = compareTextOutcome(formData.supplier, extracted.supplier, 0.3, extracted.confidence.supplier);

  const yearMatch = formData.year !== null && extracted.year !== null
    ? formData.year === extracted.year
    : false;

  let priceVariancePct: number | null = null;
  let priceMatch = false;
  if (formData.price !== null && extracted.price !== null) {
    priceVariancePct = Math.round(priceVariance(formData.price, extracted.price) * 100) / 100;
    priceMatch = priceVariancePct <= PRICE_TOLERANCE_PERCENT;
  } else if (formData.price === null && extracted.price === null) {
    priceMatch = true;
  }

  const flags: string[] = [];

  if (!extracted.make && !extracted.model && !extracted.year && !extracted.price) {
    flags.push('Could not extract vehicle details from the invoice — please verify the document is legible');
  } else {
    if (makeOutcome === 'MISMATCH') {
      flags.push(
        `Vehicle make mismatch: declared "${formData.make}" vs invoice "${extracted.make || 'not found'}"`
      );
    }
    if (modelOutcome === 'MISMATCH') {
      flags.push(
        `Vehicle model mismatch: declared "${formData.model}" vs invoice "${extracted.model || 'not found'}"`
      );
    }
    if (formData.year !== null && extracted.year !== null && !yearMatch) {
      flags.push(`Vehicle year mismatch: declared ${formData.year} vs invoice ${extracted.year}`);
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
    if (formData.supplier && supplierOutcome === 'MISMATCH') {
      flags.push(
        `Supplier / dealership mismatch: declared "${formData.supplier}" vs invoice "${extracted.supplier || 'not found'}"`
      );
    }
  }

  return {
    matches: {
      make: makeOutcome,
      model: modelOutcome,
      year: yearMatch,
      price: priceMatch,
      supplier: supplierOutcome,
    },
    priceVariancePercent: priceVariancePct,
    flags,
    status: flags.length > 0 ? 'FLAGGED' : 'PASSED',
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
    makeMatchStatus: result.matches.make,
    modelMatchStatus: result.matches.model,
    yearMatchStatus: result.matches.year ? 'MATCH' : 'MISMATCH',
    supplierMatchStatus: result.matches.supplier,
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
 * @param queryResults   - MergedInvoiceFields from the extraction pipeline
 */
export async function verifyInvoiceFromOcrResults(
  applicationId: number,
  documentOcrId: number,
  queryResults: Record<string, { text: string; confidence?: number; strategy?: string; extractionConfidence?: number } | any>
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
        matches: { make: 'MISMATCH', model: 'MISMATCH', year: false, price: false, supplier: 'MISMATCH' },
        priceVariancePercent: null,
        flags: ['Could not load declared vehicle details from the form'],
      };
    }

    // 2. Extract OCR results from MergedInvoiceFields
    const getText = (alias: string): string =>
      (queryResults[alias]?.text || queryResults[alias]?.answer || '').trim();

    const getConf = (alias: string): number =>
      queryResults[alias]?.extractionConfidence ?? 75;

    const rawPrice = getText('vehicle_price') || getText('total_price');
    const extractedFields: ExtractedFields = {
      make: getText('vehicle_make'),
      model: getText('vehicle_model'),
      year: parseOcrYear(getText('vehicle_year')),
      price: parseOcrPrice(rawPrice) ?? null,
      supplier: getText('supplier_name'),
      invoiceNumber: getText('invoice_number'),
      invoiceDate: getText('invoice_date'),
      vin: getText('vin_number'),
      confidence: {
        make: getConf('vehicle_make'),
        model: getConf('vehicle_model'),
        year: getConf('vehicle_year'),
        price: getConf('vehicle_price'),
        supplier: getConf('supplier_name'),
      },
    };

    const extracted: InvoiceVerificationResult['extracted'] = {
      make: extractedFields.make,
      model: extractedFields.model,
      year: extractedFields.year,
      price: extractedFields.price,
      supplier: extractedFields.supplier,
      invoiceNumber: extractedFields.invoiceNumber,
      invoiceDate: extractedFields.invoiceDate,
      vin: extractedFields.vin,
    };

    console.log(`[INVOICE_VERIFY] Form data:`, formData);
    console.log(`[INVOICE_VERIFY] Extracted:`, extracted);

    // 3. Run comparison
    const comparison = runComparison(formData, extractedFields);
    const { matches, priceVariancePercent: priceVariancePct, flags, status } = comparison;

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
      matches,
      priceVariancePercent: priceVariancePct,
      flags,
    };

    // 4. Save to database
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

    // 5. Audit log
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
        makeMatch: matches.make,
        modelMatch: matches.model,
        yearMatch: matches.year,
        priceMatch: matches.price,
        supplierMatch: matches.supplier,
      },
    });

    // 6. Store status in application_answers so frontend/workflow can react
    const { upsertApplicationAnswer } = await import('../queries/applicationAnswers');
    await upsertApplicationAnswer(applicationId, 'invoice_verification.status', status);

    if (status === 'FLAGGED') {
      await upsertApplicationAnswer(
        applicationId,
        'invoice_verification.flags',
        JSON.stringify(flags)
      );
      console.log(`[INVOICE_VERIFY] Application ${applicationId} invoice flagged with ${flags.length} issue(s)`);
    }

    return result;

  } catch (error: any) {
    console.error(`[INVOICE_VERIFY] Error for application ${applicationId}:`, error);

    return {
      status: 'ERROR',
      declared: { make: '', model: '', year: null, price: null, supplier: '' },
      extracted: { make: '', model: '', year: null, price: null, supplier: '', invoiceNumber: '', invoiceDate: '', vin: '' },
      matches: { make: 'MISMATCH', model: 'MISMATCH', year: false, price: false, supplier: 'MISMATCH' },
      priceVariancePercent: null,
      flags: [`Invoice verification failed: ${error?.message || 'Unknown error'}`],
    };
  }
}
