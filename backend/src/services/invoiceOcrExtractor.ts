/**
 * Invoice OCR Extractor
 *
 * Four strategies against raw Textract blocks from a unified
 * QUERIES + TABLES + FORMS job to produce the best possible field
 * extraction for vehicle invoice / quote documents.
 *
 * Priority (per field):
 *   1. QUERIES winner    — highest-confidence hit across all phrasings (conf >= 50)
 *   2. TABLE cells       — left-column / right-column key-value pairs
 *   3. FORMS KV pairs    — fuzzy key lookup in KEY_VALUE_SET blocks
 *   4. Raw text regex    — pattern matching on LINE block text
 *
 * Extraction confidence watermarks:
 *   QUERIES → Textract's own confidence value
 *   TABLE   → 70
 *   FORMS   → 65
 *   Regex   → 50
 */

import { awsConfig as QAwsConfig } from '../queries';
import type { QueryResultsV2 } from './textractQueries';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface MergedInvoiceField {
  text: string;
  confidence?: number;
  strategy: string;
  /** Normalised 0–100 confidence watermark used by comparison threshold scaling. */
  extractionConfidence: number;
}

export interface MergedInvoiceFields {
  vehicle_make:    MergedInvoiceField;
  vehicle_model:   MergedInvoiceField;
  vehicle_year:    MergedInvoiceField;
  vehicle_price:   MergedInvoiceField;
  total_price:     MergedInvoiceField;
  supplier_name:   MergedInvoiceField;
  invoice_number:  MergedInvoiceField;
  invoice_date:    MergedInvoiceField;
  vin_number:      MergedInvoiceField;
  [key: string]:   MergedInvoiceField;
}

// ─── Confidence watermarks ────────────────────────────────────────────────────

const CONFIDENCE = {
  QUERIES: (textractConf?: number): number => textractConf ?? 75,
  TABLE: 70,
  FORMS: 65,
  REGEX: 50,
} as const;

// ─── Make alias map cache ─────────────────────────────────────────────────────

let _makeAliasCache: Record<string, string> | null = null;
let _makeAliasCacheTime = 0;
const ALIAS_CACHE_TTL_MS = 5 * 60 * 1000;

async function loadMakeAliases(): Promise<Record<string, string>> {
  const now = Date.now();
  if (_makeAliasCache && now - _makeAliasCacheTime < ALIAS_CACHE_TTL_MS) {
    return _makeAliasCache;
  }
  try {
    const configRow = await QAwsConfig.getAwsConfig('VEHICLE_MAKE_ALIASES');
    _makeAliasCache = configRow?.config_value ? JSON.parse(configRow.config_value) : {};
  } catch {
    _makeAliasCache = {};
  }
  _makeAliasCacheTime = Date.now();
  return _makeAliasCache!;
}

// ─── Strategy 1 helpers ───────────────────────────────────────────────────────

const MIN_QUERY_CONFIDENCE = 50;

function fromQuery(
  queryResults: QueryResultsV2,
  alias: string
): { text: string; confidence?: number } | null {
  const r = queryResults[alias];
  if (!r?.winner?.text) return null;
  const conf = r.winner.confidence;
  if (conf !== undefined && conf < MIN_QUERY_CONFIDENCE) return null;
  const text = r.winner.text.trim();
  if (!text) return null;
  const result: { text: string; confidence?: number } = { text };
  if (conf !== undefined) result.confidence = conf;
  return result;
}

// ─── Strategy 2: TABLE Cell Extraction ───────────────────────────────────────

/**
 * Scans TABLE blocks and treats the left-column CELL in each row as the key
 * and the adjacent right-column CELL as the value.
 */
export function extractTableCells(blocks: any[]): Record<string, string> {
  const blockMap = new Map<string, any>();
  for (const b of blocks) {
    if (b.Id) blockMap.set(b.Id, b);
  }

  const kv: Record<string, string> = {};

  for (const b of blocks) {
    if (b.BlockType !== 'TABLE') continue;

    const rows: Record<number, Array<{ col: number; text: string }>> = {};

    for (const rel of b.Relationships ?? []) {
      if (rel.Type !== 'CHILD') continue;
      for (const cellId of rel.Ids ?? []) {
        const cell = blockMap.get(cellId);
        if (cell?.BlockType !== 'CELL') continue;

        const rowIndex: number = cell.RowIndex ?? 0;
        const colIndex: number = cell.ColumnIndex ?? 0;

        const wordParts: string[] = [];
        for (const crel of cell.Relationships ?? []) {
          if (crel.Type !== 'CHILD') continue;
          for (const wid of crel.Ids ?? []) {
            const w = blockMap.get(wid);
            if (w?.BlockType === 'WORD' && w.Text) wordParts.push(w.Text);
          }
        }

        if (!rows[rowIndex]) rows[rowIndex] = [];
        rows[rowIndex].push({ col: colIndex, text: wordParts.join(' ').trim() });
      }
    }

    for (const row of Object.values(rows)) {
      const sorted = row.sort((a, b) => a.col - b.col);
      if (sorted.length >= 2 && sorted[0]?.text && sorted[1]?.text) {
        kv[sorted[0]!.text.toLowerCase()] = sorted[1]!.text;
      }
    }
  }

  return kv;
}

// ─── Strategy 3: FORMS KV Extraction ─────────────────────────────────────────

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

    for (const rel of b.Relationships ?? []) {
      if (rel.Type === 'CHILD') {
        for (const cid of rel.Ids ?? []) {
          const cb = blockMap.get(cid);
          if (cb?.BlockType === 'WORD' && cb.Text) keyParts.push(cb.Text);
        }
      }
      if (rel.Type === 'VALUE') {
        for (const vid of rel.Ids ?? []) {
          const vb = blockMap.get(vid);
          if (!vb) continue;
          for (const vrel of vb.Relationships ?? []) {
            if (vrel.Type === 'CHILD') {
              for (const wid of vrel.Ids ?? []) {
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

// ─── Strategy 4: Raw Text Extraction ─────────────────────────────────────────

export function extractRawLines(blocks: any[]): string {
  return blocks
    .filter(b => b.BlockType === 'LINE' && b.Text)
    .map(b => b.Text as string)
    .join('\n');
}

// ─── Shared helpers ───────────────────────────────────────────────────────────

function fromKvMap(kv: Record<string, string>, ...searchTerms: string[]): string | null {
  for (const [key, val] of Object.entries(kv)) {
    for (const term of searchTerms) {
      if (key.includes(term.toLowerCase()) && val) return val.trim();
    }
  }
  return null;
}

function fromRegex(rawText: string, pattern: RegExp): string | null {
  const m = rawText.match(pattern);
  return m ? (m[1] ?? m[0]).trim() : null;
}

function resolved(
  text: string,
  strategy: string,
  extractionConfidence: number,
  textractConf?: number
): MergedInvoiceField {
  const field: MergedInvoiceField = { text, strategy, extractionConfidence };
  if (textractConf !== undefined) field.confidence = textractConf;
  return field;
}

function emptyField(): MergedInvoiceField {
  return { text: '', strategy: 'none', extractionConfidence: 0 };
}

// ─── Sanity guards ────────────────────────────────────────────────────────────

const BARE_YEAR_RE = /^(19|20)\d{2}$/;
const VALID_VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/i;

/**
 * Validates that a raw extracted value makes sense for the given field.
 * Returns the trimmed value if valid, or null if it should be rejected.
 */
function sanitizeFieldValue(fieldName: string, value: string): string | null {
  const v = value.trim();
  if (!v) return null;

  switch (fieldName) {
    case 'vehicle_make':
    case 'vehicle_model':
      // Bare 4-digit year in a text field = cross-field contamination (e.g. Hilux/2025 bug)
      if (BARE_YEAR_RE.test(v)) return null;
      return v;

    case 'vehicle_year': {
      // Extract the first 4-digit sequence in the string
      const match = v.match(/\b(19|20)\d{2}\b/);
      if (!match) return null;
      const year = parseInt(match[0], 10);
      if (year < 1970 || year > 2030) return null;
      return String(year);
    }

    case 'vin_number':
      // Only accept proper 17-char VINs — MMCodes / stock numbers are rejected
      if (!VALID_VIN_RE.test(v)) return null;
      return v.toUpperCase();

    default:
      return v;
  }
}

// ─── Normalisation helpers ────────────────────────────────────────────────────

const BUSINESS_SUFFIXES = /\s*\b(Motors?|Auto|Namibia|SA|Pty\.?\s*Ltd\.?|Ltd\.?|cc|Inc\.?)\b/gi;
const COLOUR_NAMES = /\b(white|silver|black|red|blue|grey|gray|green|orange|yellow|brown)\b\s*/gi;

async function normaliseMake(raw: string): Promise<string> {
  const aliases = await loadMakeAliases();
  const stripped = raw.replace(BUSINESS_SUFFIXES, '').trim();
  const key = Object.keys(aliases).find(k => k.toLowerCase() === stripped.toLowerCase());
  return key ? aliases[key]! : stripped;
}

function normaliseModel(raw: string): string {
  return raw.replace(COLOUR_NAMES, '').replace(/\s{2,}/g, ' ').trim();
}

/**
 * Normalises a raw price string to a plain NAD float.
 * Handles: "N$ 350,000.00", "NAD 350 000.00", "350.000,00" (European),
 *          "R350000" (ZAR, treated 1:1), "350 000.50"
 */
export function normalisePrice(raw: string): number | null {
  let v = raw.trim();
  if (!v) return null;

  // Strip leading currency symbols
  v = v.replace(/^(N\$|NAD|R)\s*/i, '');

  // Detect European format: e.g. "350.000,00"
  const stripped = v.replace(/\s/g, '');
  if (/^\d{1,3}(\.\d{3})+,\d{2}$/.test(stripped)) {
    v = stripped.replace(/\./g, '').replace(',', '.');
  } else {
    // Strip spaces and commas used as thousands separators
    v = stripped.replace(/,/g, '');
  }

  const n = parseFloat(v);
  return isNaN(n) ? null : n;
}

// ─── Merge Logic ──────────────────────────────────────────────────────────────

/**
 * Merges results from all four strategies into a single MergedInvoiceFields
 * object. Each field carries `extractionConfidence` for downstream threshold
 * scaling and `strategy` for ops debugging.
 */
export async function mergeInvoiceFields(
  queryResults: QueryResultsV2,
  tableKvPairs: Record<string, string>,
  kvPairs: Record<string, string>,
  rawText: string
): Promise<MergedInvoiceFields> {

  // ── vehicle_make ──
  let vehicleMake: MergedInvoiceField;
  {
    const q = fromQuery(queryResults, 'vehicle_make');
    const tbl = fromKvMap(tableKvPairs, 'make', 'manufacturer', 'brand');
    const kv = fromKvMap(kvPairs, 'make', 'manufacturer', 'brand');
    const descMatch = rawText.match(/Vehicle\s+Description\s*\n([^\n]+)/i);
    const rawFirst = descMatch ? descMatch[1]!.trim().split(/\s+/)[0] ?? null : null;

    const qClean = q ? sanitizeFieldValue('vehicle_make', q.text) : null;
    const tblClean = tbl ? sanitizeFieldValue('vehicle_make', tbl) : null;
    const kvClean = kv ? sanitizeFieldValue('vehicle_make', kv) : null;
    const rawClean = rawFirst ? sanitizeFieldValue('vehicle_make', rawFirst) : null;

    if (qClean) {
      vehicleMake = resolved(await normaliseMake(qClean), 'query', CONFIDENCE.QUERIES(q!.confidence), q!.confidence);
    } else if (tblClean) {
      vehicleMake = resolved(await normaliseMake(tblClean), 'table', CONFIDENCE.TABLE);
    } else if (kvClean) {
      vehicleMake = resolved(await normaliseMake(kvClean), 'forms', CONFIDENCE.FORMS);
    } else if (rawClean) {
      vehicleMake = resolved(await normaliseMake(rawClean), 'regex', CONFIDENCE.REGEX);
    } else {
      vehicleMake = emptyField();
    }
  }

  // ── vehicle_model ──
  let vehicleModel: MergedInvoiceField;
  {
    const q = fromQuery(queryResults, 'vehicle_model');
    const tbl = fromKvMap(tableKvPairs, 'model', 'vehicle description', 'description');
    const kv = fromKvMap(kvPairs, 'vehicle description', 'model description', 'model');
    const descMatch = rawText.match(/Vehicle\s+Description\s*\n([^\n]+)/i);
    const rawDesc = descMatch ? descMatch[1]!.trim() : null;

    // QUERIES is unreliable for model — reject quote references and bare years
    const qText = q?.text ?? '';
    const queryIsUnreliable = /^[A-Z]{1,3}\d{4,}/.test(qText.replace(/\s/g, ''))
      || qText.toLowerCase().includes('quote');
    const qClean = q && !queryIsUnreliable ? sanitizeFieldValue('vehicle_model', qText) : null;
    const tblClean = tbl ? sanitizeFieldValue('vehicle_model', tbl) : null;
    const kvClean = kv ? sanitizeFieldValue('vehicle_model', kv) : null;
    const rawClean = rawDesc ? sanitizeFieldValue('vehicle_model', rawDesc) : null;

    // TABLE / FORMS / Regex preferred over QUERIES for model
    if (tblClean) {
      vehicleModel = resolved(normaliseModel(tblClean), 'table', CONFIDENCE.TABLE);
    } else if (kvClean) {
      vehicleModel = resolved(normaliseModel(kvClean), 'forms', CONFIDENCE.FORMS);
    } else if (rawClean) {
      vehicleModel = resolved(normaliseModel(rawClean), 'regex', CONFIDENCE.REGEX);
    } else if (qClean) {
      vehicleModel = resolved(normaliseModel(qClean), 'query', CONFIDENCE.QUERIES(q!.confidence), q!.confidence);
    } else {
      vehicleModel = emptyField();
    }
  }

  // ── vehicle_year ──
  let vehicleYear: MergedInvoiceField;
  {
    const q = fromQuery(queryResults, 'vehicle_year');
    const tbl = fromKvMap(tableKvPairs, 'year', 'model year', 'manufacture year');
    const kv = fromKvMap(kvPairs, 'model year', 'year');
    const rawYear = fromRegex(rawText, /Model\s+Year\s+(\d{4})/i)
                 || fromRegex(rawText, /\b(20\d{2}|19\d{2})\b/);

    const qClean = q ? sanitizeFieldValue('vehicle_year', q.text) : null;
    const tblClean = tbl ? sanitizeFieldValue('vehicle_year', tbl) : null;
    const kvClean = kv ? sanitizeFieldValue('vehicle_year', kv) : null;
    const rawClean = rawYear ? sanitizeFieldValue('vehicle_year', rawYear) : null;

    if (qClean) {
      vehicleYear = resolved(qClean, 'query', CONFIDENCE.QUERIES(q!.confidence), q!.confidence);
    } else if (tblClean) {
      vehicleYear = resolved(tblClean, 'table', CONFIDENCE.TABLE);
    } else if (kvClean) {
      vehicleYear = resolved(kvClean, 'forms', CONFIDENCE.FORMS);
    } else if (rawClean) {
      vehicleYear = resolved(rawClean, 'regex', CONFIDENCE.REGEX);
    } else {
      vehicleYear = emptyField();
    }
  }

  // ── vehicle_price ──
  let vehiclePrice: MergedInvoiceField;
  {
    const q = fromQuery(queryResults, 'vehicle_price');
    const tbl = fromKvMap(tableKvPairs, 'subtotal', 'vehicle price', 'selling price');
    const kv = fromKvMap(kvPairs, 'subtotal (incl', 'subtotal incl', 'total incl');
    const rawPrice = fromRegex(rawText, /Subtotal\s*\(Incl[^)]*\)\s+(N\$\s*[\d\s,]+\.?\d*)/i)
                  || fromRegex(rawText, /TOTAL\s+(N\$\s*[\d\s,]+\.?\d*)/i);

    if (q) {
      vehiclePrice = resolved(q.text, 'query', CONFIDENCE.QUERIES(q.confidence), q.confidence);
    } else if (tbl) {
      vehiclePrice = resolved(tbl, 'table', CONFIDENCE.TABLE);
    } else if (kv) {
      vehiclePrice = resolved(kv, 'forms', CONFIDENCE.FORMS);
    } else if (rawPrice) {
      vehiclePrice = resolved(rawPrice, 'regex', CONFIDENCE.REGEX);
    } else {
      vehiclePrice = emptyField();
    }
  }

  // ── total_price ──
  let totalPrice: MergedInvoiceField;
  {
    const q = fromQuery(queryResults, 'total_price');
    const tbl = fromKvMap(tableKvPairs, 'total', 'grand total', 'amount due');
    const kv = fromKvMap(kvPairs, 'total');
    const rawPrice = fromRegex(rawText, /^TOTAL\s+(N\$\s*[\d\s,]+\.?\d*)/im);

    if (q) {
      totalPrice = resolved(q.text, 'query', CONFIDENCE.QUERIES(q.confidence), q.confidence);
    } else if (tbl) {
      totalPrice = resolved(tbl, 'table', CONFIDENCE.TABLE);
    } else if (kv) {
      totalPrice = resolved(kv, 'forms', CONFIDENCE.FORMS);
    } else if (rawPrice) {
      totalPrice = resolved(rawPrice, 'regex', CONFIDENCE.REGEX);
    } else {
      totalPrice = emptyField();
    }
  }

  // ── supplier_name ──
  let supplierName: MergedInvoiceField;
  {
    const q = fromQuery(queryResults, 'supplier_name');
    const tbl = fromKvMap(tableKvPairs, 'dealer', 'dealership', 'supplier', 'seller');
    const kv = fromKvMap(kvPairs, 'dealership', 'seller', 'company', 'from');
    const rawFirst = rawText.split('\n').map(l => l.trim()).find(l => l.length > 3) ?? null;

    if (q) {
      supplierName = resolved(q.text, 'query', CONFIDENCE.QUERIES(q.confidence), q.confidence);
    } else if (tbl) {
      supplierName = resolved(tbl, 'table', CONFIDENCE.TABLE);
    } else if (kv) {
      supplierName = resolved(kv, 'forms', CONFIDENCE.FORMS);
    } else if (rawFirst) {
      supplierName = resolved(rawFirst, 'regex', CONFIDENCE.REGEX);
    } else {
      supplierName = emptyField();
    }
  }

  // ── invoice_number ──
  let invoiceNumber: MergedInvoiceField;
  {
    const q = fromQuery(queryResults, 'invoice_number');
    const tbl = fromKvMap(tableKvPairs, 'quote', 'invoice', 'reference', 'ref');
    const kv = fromKvMap(kvPairs, 'quote', 'invoice no', 'invoice number', 'reference', 'ref no');
    const fromParens = fromRegex(rawText, /\(([A-Z]{1,3}\d{5,})\)/);
    const fromBare = fromRegex(rawText, /\b([A-Z]{1,3}\d{5,})\b/);
    const rawRef = fromParens ?? fromBare;

    if (q) {
      invoiceNumber = resolved(q.text, 'query', CONFIDENCE.QUERIES(q.confidence), q.confidence);
    } else if (tbl) {
      invoiceNumber = resolved(tbl, 'table', CONFIDENCE.TABLE);
    } else if (kv) {
      invoiceNumber = resolved(kv, 'forms', CONFIDENCE.FORMS);
    } else if (rawRef) {
      invoiceNumber = resolved(rawRef, 'regex', CONFIDENCE.REGEX);
    } else {
      invoiceNumber = emptyField();
    }
  }

  // ── invoice_date ──
  let invoiceDate: MergedInvoiceField;
  {
    const q = fromQuery(queryResults, 'invoice_date');
    const tbl = fromKvMap(tableKvPairs, 'date', 'invoice date', 'quote date');
    const kv = fromKvMap(kvPairs, 'date');
    const rawDate = fromRegex(rawText, /Date\s*:\s*([^\n]+)/i);

    if (q) {
      invoiceDate = resolved(q.text, 'query', CONFIDENCE.QUERIES(q.confidence), q.confidence);
    } else if (tbl) {
      invoiceDate = resolved(tbl, 'table', CONFIDENCE.TABLE);
    } else if (kv) {
      invoiceDate = resolved(kv, 'forms', CONFIDENCE.FORMS);
    } else if (rawDate) {
      invoiceDate = resolved(rawDate, 'regex', CONFIDENCE.REGEX);
    } else {
      invoiceDate = emptyField();
    }
  }

  // ── vin_number ──
  let vinNumber: MergedInvoiceField;
  {
    const q = fromQuery(queryResults, 'vin_number');
    const tbl = fromKvMap(tableKvPairs, 'vin', 'chassis', 'stock number');
    const kv = fromKvMap(kvPairs, 'vin', 'chassis', 'mmcode', 'mm code', 'stock');
    const rawVin = fromRegex(rawText, /\bVIN\s*[:#]?\s*([A-HJ-NPR-Z0-9]{17})\b/i);

    const qClean = q ? sanitizeFieldValue('vin_number', q.text) : null;
    const tblClean = tbl ? sanitizeFieldValue('vin_number', tbl) : null;
    const kvClean = kv ? sanitizeFieldValue('vin_number', kv) : null;
    const rawClean = rawVin ? sanitizeFieldValue('vin_number', rawVin) : null;

    if (qClean) {
      vinNumber = resolved(qClean, 'query', CONFIDENCE.QUERIES(q!.confidence), q!.confidence);
    } else if (tblClean) {
      vinNumber = resolved(tblClean, 'table', CONFIDENCE.TABLE);
    } else if (kvClean) {
      vinNumber = resolved(kvClean, 'forms', CONFIDENCE.FORMS);
    } else if (rawClean) {
      vinNumber = resolved(rawClean, 'regex', CONFIDENCE.REGEX);
    } else {
      vinNumber = emptyField();
    }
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
    Object.fromEntries(
      Object.entries(merged).map(([k, v]) => [k, `${v.text} (${v.strategy}:${v.extractionConfidence})`])
    ),
    null, 2
  ));

  return merged;
}
