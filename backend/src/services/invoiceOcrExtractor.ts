/**
 * Invoice OCR Extractor
 *
 * Applies three strategies against the raw Textract blocks returned by a single
 * QUERIES + TABLES + FORMS job to produce the best possible field extraction for
 * vehicle invoice / quote documents.
 *
 * Priority (per field):
 *   1. QUERIES result  — if text is non-empty and confidence >= 50
 *   2. FORMS KV pairs  — fuzzy key lookup in KEY_VALUE_SET blocks
 *   3. Raw text regex  — pattern matching on LINE block text
 */

// ─── Types ────────────────────────────────────────────────────────────────────

export interface MergedInvoiceFields {
  /** Same alias keys as the Textract QUERIES config so invoiceVerification.ts is unchanged */
  vehicle_make:    { text: string; confidence?: number; strategy: string };
  vehicle_model:   { text: string; confidence?: number; strategy: string };
  vehicle_year:    { text: string; confidence?: number; strategy: string };
  vehicle_price:   { text: string; confidence?: number; strategy: string };
  total_price:     { text: string; confidence?: number; strategy: string };
  supplier_name:   { text: string; confidence?: number; strategy: string };
  invoice_number:  { text: string; confidence?: number; strategy: string };
  invoice_date:    { text: string; confidence?: number; strategy: string };
  vin_number:      { text: string; confidence?: number; strategy: string };
  [key: string]:   { text: string; confidence?: number; strategy: string };
}

// ─── Strategy 2: FORMS KV Extraction ─────────────────────────────────────────

/**
 * Extracts KEY_VALUE_SET pairs from Textract blocks (FORMS feature).
 * Returns a map of normalised key → value string.
 */
export function extractKvPairs(blocks: any[]): Record<string, string> {
  const kv: Record<string, string> = {};
  const blockMap = new Map<string, any>();
  for (const b of blocks) {
    if (b.Id) blockMap.set(b.Id, b);
  }

  for (const b of blocks) {
    if (b.BlockType !== 'KEY_VALUE_SET' || !b.EntityTypes?.includes('KEY')) continue;

    const keyParts: string[] = [];
    const valueParts: string[] = [];

    for (const rel of b.Relationships || []) {
      if (rel.Type === 'CHILD') {
        for (const cid of rel.Ids || []) {
          const cb = blockMap.get(cid);
          if (cb?.BlockType === 'WORD' && cb.Text) keyParts.push(cb.Text);
        }
      }
      if (rel.Type === 'VALUE') {
        for (const vid of rel.Ids || []) {
          const vb = blockMap.get(vid);
          if (!vb) continue;
          for (const vrel of vb.Relationships || []) {
            if (vrel.Type === 'CHILD') {
              for (const wid of vrel.Ids || []) {
                const wb = blockMap.get(wid);
                if (wb?.BlockType === 'WORD' && wb.Text) valueParts.push(wb.Text);
              }
            }
          }
        }
      }
    }

    const key = keyParts.join(' ').trim().toLowerCase();
    const val = valueParts.join(' ').trim();
    if (key && val) kv[key] = val;
  }

  return kv;
}

// ─── Strategy 3: Raw Text Extraction ─────────────────────────────────────────

/**
 * Joins all LINE blocks into a single text string (one line per block).
 */
export function extractRawLines(blocks: any[]): string {
  return blocks
    .filter(b => b.BlockType === 'LINE' && b.Text)
    .map(b => b.Text as string)
    .join('\n');
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const MIN_QUERY_CONFIDENCE = 50;

/** Returns the value from a QUERIES result if confidence is sufficient */
function fromQuery(
  queryResults: Record<string, { text: string; confidence?: number }>,
  alias: string
): string | null {
  const r = queryResults[alias];
  if (!r?.text) return null;
  if (r.confidence !== undefined && r.confidence < MIN_QUERY_CONFIDENCE) return null;
  return r.text.trim() || null;
}

/**
 * Fuzzy KV lookup — checks if any stored key contains any of the search terms.
 * Returns the first match found.
 */
function fromKv(kv: Record<string, string>, ...searchTerms: string[]): string | null {
  for (const [key, val] of Object.entries(kv)) {
    for (const term of searchTerms) {
      if (key.includes(term.toLowerCase()) && val) return val.trim();
    }
  }
  return null;
}

/** Run a regex on raw text and return the first capture group */
function fromRegex(rawText: string, pattern: RegExp): string | null {
  const m = rawText.match(pattern);
  return m ? (m[1] ?? m[0]).trim() : null;
}

/** Wrap a resolved value with strategy metadata */
function resolved(text: string, strategy: string, confidence?: number) {
  return { text, confidence, strategy };
}
const empty = (strategy: string) => ({ text: '', strategy });

// ─── Merge Logic ──────────────────────────────────────────────────────────────

/**
 * Merges results from all three strategies into a single MergedInvoiceFields
 * object keyed by the same aliases used in the Textract QUERIES config.
 */
export function mergeInvoiceFields(
  queryResults: Record<string, { text: string; confidence?: number }>,
  kvPairs: Record<string, string>,
  rawText: string
): MergedInvoiceFields {

  // ── vehicle_make ──
  // QUERIES rarely finds this (no explicit "Make:" label on most invoices).
  // Best source: first word of the "Vehicle Description" body line.
  let vehicleMake: ReturnType<typeof resolved> | ReturnType<typeof empty>;
  {
    const q = fromQuery(queryResults, 'vehicle_make');
    const kv = fromKv(kvPairs, 'make', 'manufacturer', 'brand');
    // Regex: find line after "Vehicle Description" heading and take first token
    const descMatch = rawText.match(/Vehicle\s+Description\s*\n([^\n]+)/i);
    const fromDesc = descMatch ? descMatch[1]!.trim().split(/\s+/)[0] : null;
    const raw = fromDesc;

    const value = q || kv || raw;
    vehicleMake = value
      ? resolved(value, q ? 'query' : kv ? 'forms' : 'regex', queryResults['vehicle_make']?.confidence)
      : empty('none');
  }

  // ── vehicle_model ──
  // QUERIES often returns the quote reference instead of the model.
  // Best source: full line under "Vehicle Description" heading (strip make from front).
  let vehicleModel: ReturnType<typeof resolved> | ReturnType<typeof empty>;
  {
    const q = fromQuery(queryResults, 'vehicle_model');
    const kv = fromKv(kvPairs, 'vehicle description', 'model description', 'model');
    const descMatch = rawText.match(/Vehicle\s+Description\s*\n([^\n]+)/i);
    const fromDesc = descMatch ? descMatch[1]!.trim() : null;

    // Prefer FORMS/raw over QUERIES for model because QUERIES is unreliable here.
    // Only use QUERIES if it doesn't look like a quote reference (e.g. "Q12263499").
    const queryLooksLikeRef = q ? /^[A-Z]{1,3}\d{4,}/.test(q.replace(/\s/g, '')) || q.toLowerCase().includes('quote') : false;
    const queryValue = q && !queryLooksLikeRef ? q : null;

    const value = kv || fromDesc || queryValue;
    vehicleModel = value
      ? resolved(value, kv ? 'forms' : fromDesc ? 'regex' : 'query', queryResults['vehicle_model']?.confidence)
      : empty('none');
  }

  // ── vehicle_year ──
  // QUERIES works well here. Fallback to regex on "Model Year XXXX".
  let vehicleYear: ReturnType<typeof resolved> | ReturnType<typeof empty>;
  {
    const q = fromQuery(queryResults, 'vehicle_year');
    const kv = fromKv(kvPairs, 'model year', 'year');
    const raw = fromRegex(rawText, /Model\s+Year\s+(\d{4})/i)
             || fromRegex(rawText, /\b(20\d{2}|19\d{2})\b/);

    const value = q || kv || raw;
    vehicleYear = value
      ? resolved(value, q ? 'query' : kv ? 'forms' : 'regex', queryResults['vehicle_year']?.confidence)
      : empty('none');
  }

  // ── vehicle_price ──
  // Prefer the "Subtotal (Incl.)" line which includes VAT but excludes registration.
  // QUERIES returns the TOTAL (same amount in most Namibian quotes). Both are acceptable.
  let vehiclePrice: ReturnType<typeof resolved> | ReturnType<typeof empty>;
  {
    const q = fromQuery(queryResults, 'vehicle_price');
    const kv = fromKv(kvPairs, 'subtotal (incl', 'subtotal incl', 'total incl');
    const raw = fromRegex(rawText, /Subtotal\s*\(Incl[^)]*\)\s+(N\$\s*[\d\s,]+\.?\d*)/i)
             || fromRegex(rawText, /TOTAL\s+(N\$\s*[\d\s,]+\.?\d*)/i);

    const value = q || kv || raw;
    vehiclePrice = value
      ? resolved(value, q ? 'query' : kv ? 'forms' : 'regex', queryResults['vehicle_price']?.confidence)
      : empty('none');
  }

  // ── total_price ──
  // Grand total line at the bottom of the invoice.
  let totalPrice: ReturnType<typeof resolved> | ReturnType<typeof empty>;
  {
    const q = fromQuery(queryResults, 'total_price');
    const kv = fromKv(kvPairs, 'total');
    const raw = fromRegex(rawText, /^TOTAL\s+(N\$\s*[\d\s,]+\.?\d*)/im);

    const value = q || kv || raw;
    totalPrice = value
      ? resolved(value, q ? 'query' : kv ? 'forms' : 'regex', queryResults['total_price']?.confidence)
      : empty('none');
  }

  // ── supplier_name ──
  // QUERIES works well. Fallback to first non-empty line of the document.
  let supplierName: ReturnType<typeof resolved> | ReturnType<typeof empty>;
  {
    const q = fromQuery(queryResults, 'supplier_name');
    const kv = fromKv(kvPairs, 'dealership', 'seller', 'company', 'from');
    const raw = rawText.split('\n').map(l => l.trim()).find(l => l.length > 3) || null;

    const value = q || kv || raw;
    supplierName = value
      ? resolved(value, q ? 'query' : kv ? 'forms' : 'regex', queryResults['supplier_name']?.confidence)
      : empty('none');
  }

  // ── invoice_number ──
  // QUERIES returns empty. Look for reference patterns like Q12263499, INV-001, etc.
  let invoiceNumber: ReturnType<typeof resolved> | ReturnType<typeof empty>;
  {
    const q = fromQuery(queryResults, 'invoice_number');
    const kv = fromKv(kvPairs, 'quote', 'invoice no', 'invoice number', 'reference', 'ref no');
    // Extract code from parentheses e.g. "Quote (Q12263499)" → "Q12263499"
    const fromParens = fromRegex(rawText, /\(([A-Z]{1,3}\d{5,})\)/);
    // Or bare reference code
    const fromBare = fromRegex(rawText, /\b([A-Z]{1,3}\d{5,})\b/);
    const raw = fromParens || fromBare;

    const value = q || kv || raw;
    invoiceNumber = value
      ? resolved(value, q ? 'query' : kv ? 'forms' : 'regex', queryResults['invoice_number']?.confidence)
      : empty('none');
  }

  // ── invoice_date ──
  // QUERIES works well. KV fallback on "Date:" label.
  let invoiceDate: ReturnType<typeof resolved> | ReturnType<typeof empty>;
  {
    const q = fromQuery(queryResults, 'invoice_date');
    const kv = fromKv(kvPairs, 'date');
    const raw = fromRegex(rawText, /Date\s*:\s*([^\n]+)/i);

    const value = q || kv || raw;
    invoiceDate = value
      ? resolved(value, q ? 'query' : kv ? 'forms' : 'regex', queryResults['invoice_date']?.confidence)
      : empty('none');
  }

  // ── vin_number ──
  // VIN or MMcode — QUERIES may or may not find it depending on document layout.
  let vinNumber: ReturnType<typeof resolved> | ReturnType<typeof empty>;
  {
    const q = fromQuery(queryResults, 'vin_number');
    const kv = fromKv(kvPairs, 'vin', 'chassis', 'mmcode', 'mm code', 'stock');
    // VIN: 17-char alphanumeric
    const fromVin = fromRegex(rawText, /\bVIN\s*[:#]?\s*([A-HJ-NPR-Z0-9]{17})\b/i);
    // MMcode: numeric code on Toyota/Ford/etc. dealer quotes
    const fromMm = fromRegex(rawText, /MMcode\s*[:#]?\s*(\d{5,})/i);
    const raw = fromVin || fromMm;

    const value = q || kv || raw;
    vinNumber = value
      ? resolved(value, q ? 'query' : kv ? 'forms' : 'regex', queryResults['vin_number']?.confidence)
      : empty('none');
  }

  const merged: MergedInvoiceFields = {
    vehicle_make:   vehicleMake,
    vehicle_model:  vehicleModel,
    vehicle_year:   vehicleYear,
    vehicle_price:  vehiclePrice,
    total_price:    totalPrice,
    supplier_name:  supplierName,
    invoice_number: invoiceNumber,
    invoice_date:   invoiceDate,
    vin_number:     vinNumber,
  };

  console.log('[INVOICE_EXTRACTOR] Merged fields:', JSON.stringify(
    Object.fromEntries(Object.entries(merged).map(([k, v]) => [k, `${v.text} (${v.strategy})`])),
    null, 2
  ));

  return merged;
}
