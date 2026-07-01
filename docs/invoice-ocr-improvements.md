# Invoice OCR Improvement Plan

**Project:** NedAccess — Vehicle Finance (VAF)
**Document:** Invoice OCR Checks & Validations — Improvement Specification
**Date:** 2026-06-29
**Author:** Brendus de Villiers, Innovox Digital Consulting

---

## Background

The current pipeline runs uploaded `vehicle_quote` documents through AWS Textract and compares extracted fields against the applicant's declared VAF form values. While functional, the pipeline has four core weaknesses that cause false positives and missed mismatches:

1. Textract QUERIES is unreliable on non-standard Namibian dealer invoices.
2. The three-strategy extractor runs blind with no feedback loop.
3. Field comparisons use fixed thresholds that do not adapt to data quality.
4. Manual review has no tooling to actually correct OCR results.

This document specifies improvements across all four areas, structured by pipeline phase. All changes must be backwards-compatible with the existing `document_ocr`, `invoice_verifications`, and `application_ocr_reviews` schema, with additive SQL Server migrations only.

---

## Key Architectural Decisions

| Decision | Resolution |
|---|---|
| Database | SQL Server throughout — all migrations use NVARCHAR(MAX), DATETIME2, GETUTCDATE(), BIGINT |
| Textract mode for `vehicle_quote` | Single `ANALYZE_DOCUMENT` job with `['FORMS', 'TABLES', 'QUERIES']` — replaces separate QUERIES mode |
| `query_results` shape for multi-phrasing | Option B: nested `{ winner, phrasings[] }` per alias |
| LLM fallback | Dropped — strategy waterfall stops at Regex (Priority 4) |
| Extras keyword detection | Dropped entirely |
| Phase 3.4 (price fallback logic) | Dropped entirely |
| Phase 5 (metrics table + Power BI) | Dropped entirely |
| `application_ocr_reviews` correction columns | Reuse existing columns (`corrected_data`, `review_notes`, `reviewer_id`, `reviewed_at`) — no new migration needed |
| Multi-page extraction | Deferred |
| Year match status | Binary MATCH / MISMATCH only — no PROBABLE_MATCH |

---

## Phase 1 — Textract Extraction Improvements

### 1.1 Consolidate Textract mode for vehicle quotes

Switch `vehicle_quote` documents from the standalone `QUERIES` mode to a single `ANALYZE_DOCUMENT` job with all three feature types. This eliminates a separate pipeline branch and gives all block types in one Textract call.

```typescript
features: ['FORMS', 'TABLES', 'QUERIES']
```

Pass the existing queries array via `QueriesConfig` in the `StartDocumentAnalysis` call. Update `documentOcrService.ts` to handle the unified job result.

### 1.2 Persist all raw Textract block types

Ensure ALL Textract block types are stored in `document_ocr.features`: LINE, WORD, KEY_VALUE_SET, CELL, TABLE. With the unified `ANALYZE_DOCUMENT` job this is automatic — store `result.raw.blocks` as-is in the `features` column. This allows re-parsing without re-calling Textract when extraction logic is updated.

### 1.3 Multiple query phrasings per field

Textract QUERIES is sensitive to exact phrasing. Namibian dealer invoices use inconsistent labels across dealerships. For every logical field, submit multiple query phrasings and take the highest-confidence non-empty result.

Add the following additional phrasings to the existing query set:

**`vehicle_price`**
- "What is the subtotal including VAT?"
- "What is the vehicle price including VAT?"
- "What is the total cost of the vehicle?"
- "What is the price?"

**`supplier_name`**
- "What is the name of the dealership?"
- "What is the supplier name?"
- "Who issued this invoice?"
- "What company issued this document?"

**`invoice_number`**
- "What is the invoice number?"
- "What is the quote number?"
- "What is the reference number?"
- "What is the document reference?"

**`vehicle_make`**
- "What is the vehicle make?"
- "What is the manufacturer?"
- "What brand is this vehicle?"

**`vehicle_model`**
- "What is the vehicle model?"
- "What is the vehicle description?"
- "What model of vehicle is this?"

#### Multi-phrasing storage schema (Option B)

Store phrasing results in `document_ocr.query_results` using a nested structure per alias. The existing `simple-json` / `NVARCHAR(MAX)` column accommodates this without schema change:

```typescript
// New query_results shape
type QueryResultsV2 = Record<string, {
  winner: { text: string; confidence?: number; phrase: string };
  phrasings: Array<{ text: string; confidence?: number; phrase: string }>;
}>;

// Example
{
  "vehicle_price": {
    "winner": { "text": "N$ 350,000", "confidence": 95, "phrase": "What is the subtotal including VAT?" },
    "phrasings": [
      { "text": "N$ 350,000", "confidence": 95, "phrase": "What is the subtotal including VAT?" },
      { "text": "350 000.00", "confidence": 72, "phrase": "What is the price?" }
    ]
  }
}
```

Update `fromQuery()` in `invoiceOcrExtractor.ts` to read `queryResults[alias]?.winner` instead of `queryResults[alias]`.

### 1.4 Enable TABLE feature parsing as Strategy 4 (previously Strategy 4)

Many Namibian dealer invoices present key information inside tables. The unified `ANALYZE_DOCUMENT` job now provides TABLE blocks. Add a fourth extraction strategy that scans TABLE cell content for known field patterns.

Update the strategy priority order:

```
Priority 1  →  QUERIES (winner across all phrasings, confidence >= 50)
Priority 2  →  TABLE cells                        (new)
Priority 3  →  FORMS KV pairs (fuzzy key lookup)
Priority 4  →  Raw text regex on LINE blocks
```

For TABLE parsing, scan all CELL blocks and apply the same fuzzy key matching used in FORMS strategy, treating the left-column cell as the key and the right-column cell as the value.

---

## Phase 2 — Field Extraction Improvements (`invoiceOcrExtractor.ts`)

### 2.1 Add extraction confidence watermark per field

Each resolved field already records the winning strategy. Extend the extraction result type to include `extractionConfidence` as a 0–100 integer:

| Strategy | Confidence assigned |
|---|---|
| QUERIES | Textract confidence value (as-is) |
| TABLE | 70 |
| FORMS | 65 |
| Regex | 50 |

This watermark is passed to Phase 3 comparison logic to dynamically adjust match thresholds. It is also stored in `invoice_verifications.extraction_metadata` for ops review visibility.

### 2.2 Normalise extracted values + per-field sanity guards

Before storing `extracted_*` columns in `invoice_verifications`, apply a normalisation and validation pass per field type. Add a `sanitizeFieldValue(fieldName, value)` function in `invoiceOcrExtractor.ts` called inside each field resolution block before calling `resolved()`.

**Vehicle make**
- Sanity guard: reject if value matches `^(19|20)\d{2}$` (bare year — contamination from year field)
- Strip common Namibian business suffixes: `Motors`, `Auto`, `Namibia`, `SA`, `(Pty) Ltd`, `Ltd`
- Map known abbreviations via `VEHICLE_MAKE_ALIASES` JSON key in `aws_config` table: `VW → Volkswagen`, `Merc → Mercedes-Benz`, `BMW → BMW`, `Toyota → Toyota`
- The alias map is editable by ops without a code deploy

**Vehicle model**
- Sanity guard: reject if value matches `^(19|20)\d{2}$` (bare year — the Hilux/2025 contamination case)
- Strip colour names (common list: `white`, `silver`, `black`, `red`, `blue`, `grey`)
- Attempt matching against the declared value both with and without trim codes (e.g. `1.4 Trendline` — also try matching `Trendline` alone)

**Price**
- Always normalise to a plain `float` in NAD
- Supported input formats: `N$ 350,000.00`, `NAD 350 000.00`, `350 000.00`, `350.000,00` (European), `R350000` (ZAR, treat as 1:1 proxy), `350000.50`
- Strip currency symbols, letters, and whitespace before numeric parsing

**Year**
- Always store as integer `YYYY`. Reject anything outside `1970–2030`

**VIN**
- Sanity guard: reject if value does not match a 17-character alphanumeric VIN pattern (`/^[A-HJ-NPR-Z0-9]{17}$/i`)
- Short numeric codes (e.g. `60039937`) are MMCodes/stock numbers — store in a separate pass if needed, not in `vin_number`

### 2.3 Handle multi-page documents (deferred)

Deferred to a future iteration after core extraction improvements are validated on single-page invoices.

---

## Phase 3 — Comparison Logic Improvements (`invoiceVerification.ts`)

### 3.1 Extract `runComparison()` helper

Separate the pure comparison logic from the I/O logic in `verifyInvoiceFromOcrResults()`. Extract into a private function:

```typescript
function runComparison(
  formData: VehicleFormData,
  extracted: ExtractedInvoiceFields,
  extractionMetadata: ExtractionMetadata
): ComparisonResult
```

`verifyInvoiceFromOcrResults()` calls `runComparison()` then saves a new `invoice_verifications` row (unchanged behaviour). The correction API calls `runComparison()` then updates the existing row.

### 3.2 Confidence-aware match thresholds

Replace fixed Jaccard thresholds with confidence-scaled thresholds. When OCR extraction confidence is low, loosen the match threshold proportionally to avoid generating false FLAGGED results.

```typescript
function getMatchThreshold(
  fieldName: 'make' | 'model' | 'supplier',
  extractionConfidence: number
): number {
  const base = { make: 0.4, model: 0.3, supplier: 0.3 }[fieldName];
  const confidenceFactor = extractionConfidence / 100;
  return base * Math.max(0.6, confidenceFactor);
}
```

The floor of `0.6` ensures the threshold never drops below 60% of the base value.

### 3.3 Add phonetic and fuzzy matching for name fields

Jaccard word-overlap alone fails for:
- Single-word OCR dropouts (`Toyota` vs `Toyot`)
- Abbreviations (`MBNAM` vs `Mercedes-Benz Namibia`)
- Word order differences (`Windhoek VW` vs `VW Windhoek`)

Add Levenshtein edit-distance scoring as a second pass. Use `max(jaccardScore, editDistanceScore)` as the final similarity for make, model, and supplier fields.

For supplier specifically, also apply substring containment logic: if the declared value contains the extracted value (or vice versa) at word level, treat it as MATCH regardless of Jaccard score.

A lightweight Levenshtein implementation can be included inline (no external dependency — ~20 lines). Normalise edit distance as `1 - (editDistance / max(len_a, len_b))` to get a 0–1 score.

### 3.4 Add a `PROBABLE_MATCH` comparison outcome

Replace the binary `MATCH` / `MISMATCH` field comparison status with a three-state outcome for make, model, and supplier fields. Year remains binary (strict integer equality — no fuzzy band applies).

| Similarity | Status |
|---|---|
| `>= threshold` | `MATCH` |
| `>= threshold × 0.6` | `PROBABLE_MATCH` |
| `< threshold × 0.6` | `MISMATCH` |

Only `MISMATCH` generates a flag and contributes to a `FLAGGED` verification status. `PROBABLE_MATCH` is stored in `*_match_status` columns but does not trigger a flag.

```typescript
function getMatchOutcome(
  score: number,
  threshold: number
): 'MATCH' | 'PROBABLE_MATCH' | 'MISMATCH' {
  if (score >= threshold) return 'MATCH';
  if (score >= threshold * 0.6) return 'PROBABLE_MATCH';
  return 'MISMATCH';
}
```

---

## Phase 4 — Ops Review Tooling

### 4.1 Correction API endpoint

Add `PATCH /ocr-reviews/:id/correct`:

1. Accept `corrected_values` (required, keyed by field name) and `correction_note` (optional).
2. Load the existing `document_ocr` record to get original `query_results`.
3. Merge corrected values over `query_results`: for each key in `corrected_values`, set `queryResults[key] = { winner: { text: correctedValue }, phrasings: [] }`.
4. Call `runComparison()` with the merged values.
5. Update the existing `invoice_verifications` row with the corrected comparison result.
6. Write corrected values to `application_ocr_reviews.corrected_data`, `correction_note` to `application_ocr_reviews.review_notes`, `corrected_by` to `application_ocr_reviews.reviewer_id`, timestamp to `application_ocr_reviews.reviewed_at`.
7. Set `review_status = CORRECTED`.
8. Upsert `application_answers` rows for `invoice_verification.status` and `invoice_verification.flags`.
9. Write an audit event `invoice.verification.corrected` with `correctedFields`, `previousStatus`, `newStatus`.

`corrected_values` body example:

```json
{
  "vehicle_make": "Toyota",
  "vehicle_model": "Hilux",
  "vehicle_price": 350000.00,
  "supplier_name": "CMC Motors Namibia"
}
```

### 4.2 Expose extraction metadata in the verification API response

The ops portal needs per-field extraction quality data to support review. Add `extraction_metadata` as a `NVARCHAR(MAX)` column to `invoice_verifications` (SQL Server migration). Populate it from `ExtractionMetadata` during `saveVerificationResult()`.

Fields exposed in the API response payload:

| Field | Description |
|---|---|
| `extraction_strategy` | Which strategy won per field: `query`, `table`, `forms`, `regex` |
| `extraction_confidence` | 0–100 confidence watermark per field |
| `probable_match_fields` | Array of field names that landed in `PROBABLE_MATCH` |

### 4.3 Frontend ops panel updates

Update the invoice verification review panel to:

- Render `PROBABLE_MATCH` in amber (distinct from green MATCH and red MISMATCH)
- Update `InvoiceVerification` interface types:

```typescript
makeMatchStatus: 'MATCH' | 'PROBABLE_MATCH' | 'MISMATCH' | null;
modelMatchStatus: 'MATCH' | 'PROBABLE_MATCH' | 'MISMATCH' | null;
yearMatchStatus: 'MATCH' | 'MISMATCH' | null;  // year stays binary
supplierMatchStatus: 'MATCH' | 'PROBABLE_MATCH' | 'MISMATCH' | null;
```

---

## Database Migration Summary

All migrations are additive. No existing columns are altered or dropped. All SQL is SQL Server syntax.

```sql
-- invoice_verifications: new columns for extraction metadata
ALTER TABLE invoice_verifications
  ADD extraction_metadata NVARCHAR(MAX) NULL;

-- No migration needed for application_ocr_reviews:
-- corrected_data, review_notes, reviewer_id, reviewed_at already exist
```

Add `VEHICLE_MAKE_ALIASES` (JSON string, default `'{}'`) to `aws_config`.

---

## File Change Summary

| File | Changes required |
|---|---|
| `documentOcrService.ts` | Switch `vehicle_quote` to `ANALYZE_DOCUMENT` with FORMS+TABLES+QUERIES; persist all block types |
| `invoiceOcrExtractor.ts` | Strategy 4 (table cells); confidence watermark (TABLE=70, FORMS=65, Regex=50); normalisation + sanity guards; multi-phrasing Option B `fromQuery()` update |
| `invoiceVerification.ts` | Extract `runComparison()`; confidence-aware thresholds; PROBABLE_MATCH outcome; Levenshtein matching |
| `invoiceVerifications.ts` (query) | Expose `extraction_metadata` in response payload |
| New migration | `invoice_verifications.extraction_metadata` column |
| `aws_config` seed | `VEHICLE_MAKE_ALIASES` JSON config key |
| New API route | `PATCH /ocr-reviews/:id/correct` |
| `frontend/src/lib/api.ts` | Update `InvoiceVerification` match status union types |
| Ops review panel component | Render PROBABLE_MATCH in amber |

---

## Implementation Order

1. **Consolidate Textract mode** — switch `vehicle_quote` to single `ANALYZE_DOCUMENT` job with `['FORMS', 'TABLES', 'QUERIES']`; persist all block types (zero logic risk, enables everything else)
2. **Multi-phrasing per alias** (Phase 1.3) — implement Option B nested structure in `query_results`
3. **TABLE cell extraction as Strategy 4** (Phase 1.4 + 2.1) — confidence watermarks TABLE=70, FORMS=65, Regex=50
4. **Normalisation + sanity guards** (Phase 2.2) — price parsing, make alias map from `aws_config`, model/year/VIN type guards
5. **`PROBABLE_MATCH` outcome** (Phase 3.4) — proportional band (`× 0.6`); update frontend match status types and ops panel
6. **Confidence-aware thresholds + Levenshtein matching** (Phase 3.2 + 3.3)
7. **Extract `runComparison()` + correction API** (Phase 4.1) — `PATCH /ocr-reviews/:id/correct`; writes to existing `application_ocr_reviews` columns
8. **Expose extraction metadata in API response** (Phase 4.2) — `extraction_metadata` column migration + API payload update
