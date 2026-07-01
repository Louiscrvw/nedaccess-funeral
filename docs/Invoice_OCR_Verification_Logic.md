# Invoice OCR Checks & Validations — Detailed Logic

Applies to: **Vehicle Finance** product, `vehicle_quote` document.

---

## Overview

When an applicant uploads a pro forma invoice / vehicle quote, the system runs it through AWS Textract and then automatically compares the extracted fields against what the applicant entered in the Vehicle Finance (VAF) form. The pipeline has three distinct phases:

```
Document upload
      │
      ▼
AWS Textract (QUERIES mode)
      │
      ▼
Multi-strategy field extraction   ← invoiceOcrExtractor.ts
      │
      ▼
Declared vs extracted comparison  ← invoiceVerification.ts
      │
      ▼
Result saved to invoice_verifications table
```

---

## Phase 1 — AWS Textract Processing

**Trigger:** `documentOcrService.processDocument()` is called when a `vehicle_quote` document is uploaded.

**Textract mode:** `QUERIES` (with `FORMS` + `TABLES` features enabled).

### How the job runs

1. The document is uploaded to an S3 bucket (if not already there).
2. `startQueriesAnalysis()` starts an async Textract job with the configured query list.
3. `pollQueriesResult()` polls Textract with a **2-minute timeout** until the job reaches `SUCCEEDED` or `FAILED`.
4. `extractQueryAnswers()` converts the raw Textract blocks into a `Record<alias, { text, confidence }>` map.
5. Results are stored in the `document_ocr` table (`query_results` column as JSON).

### Textract query aliases

| Alias | Textract question asked |
|---|---|
| `vehicle_make` | What is the vehicle make / manufacturer? |
| `vehicle_model` | What is the vehicle model or description? |
| `vehicle_year` | What is the model year? |
| `vehicle_price` | What is the vehicle price (subtotal incl. VAT)? |
| `total_price` | What is the total / grand total price? |
| `supplier_name` | What is the supplier / dealership name? |
| `invoice_number` | What is the invoice or quote reference number? |
| `invoice_date` | What is the invoice date? |
| `vin_number` | What is the VIN, chassis number, or MMcode? |

### OCR record lifecycle

`status` values in `document_ocr`:

| Status | Meaning |
|---|---|
| `PENDING` | Job queued, not yet started |
| `PROCESSING` | Textract job in flight |
| `COMPLETED` | Results stored successfully |
| `FAILED` | Textract error, `error_message` column populated |

---

## Phase 2 — Multi-Strategy Field Extraction (`invoiceOcrExtractor.ts`)

Textract QUERIES alone is unreliable on many Namibian dealer invoices. The extractor applies **three strategies in priority order** for every field and takes the first non-empty result.

```
Priority 1  →  QUERIES result      (if confidence ≥ 50)
Priority 2  →  FORMS KV pairs      (fuzzy key lookup in KEY_VALUE_SET blocks)
Priority 3  →  Raw text regex      (pattern matching on LINE block text)
```

Each resolved field records which strategy won (`query`, `forms`, or `regex`) so it can be inspected in logs.

### Minimum query confidence

`MIN_QUERY_CONFIDENCE = 50` — any QUERIES result below 50% confidence is discarded and the next strategy is tried.

### Field-by-field extraction rules

#### `vehicle_make`
- **Strategy 1 (QUERIES):** alias `vehicle_make` at confidence ≥ 50.
- **Strategy 2 (FORMS):** fuzzy key match on `make`, `manufacturer`, or `brand`.
- **Strategy 3 (Regex):** finds `Vehicle Description` heading in the raw text and takes the **first whitespace-separated token** of the next line.
- *Note: QUERIES rarely finds make because most invoices have no explicit "Make:" label.*

#### `vehicle_model`
- **Strategy 1 (QUERIES):** alias `vehicle_model` **only if** the result does not look like a quote reference number (pattern `/^[A-Z]{1,3}\d{4,}/` or contains the word `quote`). QUERIES is unreliable here.
- **Strategy 2 (FORMS):** fuzzy key match on `vehicle description`, `model description`, or `model`.
- **Strategy 3 (Regex):** full line under `Vehicle Description` heading.
- *Note: FORMS / regex are preferred over QUERIES because Textract often returns the quote ref instead of the model.*

#### `vehicle_year`
- **Strategy 1 (QUERIES):** alias `vehicle_year` at confidence ≥ 50.
- **Strategy 2 (FORMS):** fuzzy key match on `model year` or `year`.
- **Strategy 3 (Regex):** `/Model\s+Year\s+(\d{4})/i` then fallback to any 4-digit year `/\b(20\d{2}|19\d{2})\b/`.

#### `vehicle_price`
- Targets the **Subtotal (Incl. VAT)** line — includes VAT but excludes registration fees.
- **Strategy 1 (QUERIES):** alias `vehicle_price`.
- **Strategy 2 (FORMS):** fuzzy key match on `subtotal (incl`, `subtotal incl`, or `total incl`.
- **Strategy 3 (Regex):** `/Subtotal\s*\(Incl[^)]*\)\s+(N\$\s*[\d\s,]+\.?\d*)/i` then `/TOTAL\s+(N\$\s*[\d\s,]+\.?\d*)/i`.

#### `total_price`
- Grand total at the bottom of the invoice.
- **Strategy 1 (QUERIES):** alias `total_price`.
- **Strategy 2 (FORMS):** fuzzy key match on `total`.
- **Strategy 3 (Regex):** `/^TOTAL\s+(N\$\s*[\d\s,]+\.?\d*)/im`.

#### `supplier_name`
- **Strategy 1 (QUERIES):** alias `supplier_name`.
- **Strategy 2 (FORMS):** fuzzy key match on `dealership`, `seller`, `company`, or `from`.
- **Strategy 3 (Regex):** first non-empty line (≥ 4 chars) of the entire document text.

#### `invoice_number`
- **Strategy 1 (QUERIES):** alias `invoice_number` (often returns empty).
- **Strategy 2 (FORMS):** fuzzy key match on `quote`, `invoice no`, `invoice number`, `reference`, or `ref no`.
- **Strategy 3 (Regex):**
  - Parenthesised code: `/\(([A-Z]{1,3}\d{5,})\)/` — e.g. `Quote (Q12263499)` → `Q12263499`
  - Bare code: `/\b([A-Z]{1,3}\d{5,})\b/`

#### `invoice_date`
- **Strategy 1 (QUERIES):** alias `invoice_date`.
- **Strategy 2 (FORMS):** fuzzy key match on `date`.
- **Strategy 3 (Regex):** `/Date\s*:\s*([^\n]+)/i`.

#### `vin_number`
- Covers both VIN (17-char) and MMcode (numeric dealer code).
- **Strategy 1 (QUERIES):** alias `vin_number`.
- **Strategy 2 (FORMS):** fuzzy key match on `vin`, `chassis`, `mmcode`, `mm code`, or `stock`.
- **Strategy 3 (Regex):**
  - VIN: `/\bVIN\s*[:#]?\s*([A-HJ-NPR-Z0-9]{17})\b/i`
  - MMcode: `/MMcode\s*[:#]?\s*(\d{5,})/i`

---

## Phase 3 — Declared vs Extracted Comparison (`invoiceVerification.ts`)

`verifyInvoiceFromOcrResults()` is called immediately after phase 2 completes (via `setImmediate` — non-blocking).

### Step-by-step

#### Step 1 — Load declared form data

Fetches the applicant's answers from `application_answers` using these field keys:

| Field | `application_answers.field_key` |
|---|---|
| Vehicle make | `vehicle_details.vehicle_make` |
| Vehicle model | `vehicle_details.vehicle_model` |
| Vehicle year | `vehicle_details.vehicle_year` |
| Cash price | `finance_details.cash_price` |
| Supplier / dealership | `vehicle_details.supplier_dealership` |

If no form data is found, the verification result is set to `ERROR` with a flag.

#### Step 2 — Parse extracted values

- **Year:** extracted with `/\b(19|20)\d{2}\b/` from the raw text field.
- **Price:** parsed from OCR text with support for multiple formats:
  - Namibian format: `N$ 350,000.00`
  - Space-separated thousands: `350 000.00`
  - European format (dot-thousands, comma-decimal): `350.000,00`
  - South African: `R350000`
  - Plain numeric: `350000.50`
  - Currency symbols, letters, and whitespace are stripped before parsing.
  - Falls back to `total_price` if `vehicle_price` is empty.

#### Step 3 — Field comparisons

| Field | Method | Threshold |
|---|---|---|
| Make | Jaccard word-overlap similarity | ≥ 0.4 |
| Model | Jaccard word-overlap similarity | ≥ 0.3 |
| Year | Exact integer equality | — |
| Price | Absolute percentage variance | ≤ 5% |
| Supplier | Jaccard word-overlap similarity | ≥ 0.3 |

**Jaccard similarity** — how it works:
1. Both strings are normalised: lowercased, non-alphanumeric chars stripped, whitespace collapsed.
2. Each string is split into a set of words.
3. Score = `|intersection| / |union|` (ranges 0 → 1).

**Price variance** — how it works:
```
variance% = |declared - extracted| / declared × 100
```
A variance of ≤ 5% is considered a MATCH.

#### Step 4 — Flag generation

Flags are human-readable strings added when:

| Condition | Flag message |
|---|---|
| All extracted fields are empty | `Could not extract vehicle details from the invoice — please verify the document is legible` |
| Make mismatch | `Vehicle make mismatch: declared "X" vs invoice "Y"` |
| Model mismatch | `Vehicle model mismatch: declared "X" vs invoice "Y"` |
| Year mismatch | `Vehicle year mismatch: declared YYYY vs invoice YYYY` |
| Year not extracted | `Could not extract vehicle year from the invoice` |
| Price variance > 5% | `Price variance of N.N% exceeds allowed 5%: declared N$ X vs invoice N$ Y` |
| Price not extracted | `Could not extract vehicle price from the invoice` |
| Supplier mismatch | `Supplier / dealership mismatch: declared "X" vs invoice "Y"` |

#### Step 5 — Overall status

| Condition | `status` |
|---|---|
| Zero flags | `PASSED` |
| One or more flags | `FLAGGED` |
| Exception thrown | `ERROR` |

#### Step 6 — Persist result

Record written to `invoice_verifications` table with all declared, extracted, match, and flag columns.  
Two `application_answers` rows are also upserted:
- `invoice_verification.status` → `PASSED` / `FLAGGED`
- `invoice_verification.flags` → JSON array of flag strings (only when FLAGGED)

#### Step 7 — Audit log

An audit event `invoice.verification.completed` is written with `status`, `priceVariancePercent`, `flagCount`, and individual match booleans.

---

## Confidence Review (`checkAndCreateOcrReview`)

Runs **in parallel** with invoice verification (separate `setImmediate`) after any QUERIES-mode OCR job completes.

- Calculates average confidence across all query results.
- Threshold: `OCR_CONFIDENCE_THRESHOLD` from `aws_config` DB table (default: **90%**).
- If average confidence < threshold **and** no review record already exists for the application → creates a row in `application_ocr_reviews` with status `PENDING`.
- This flags the OCR for manual ops review (notification to ops team is noted as `TODO`).

---

## Database Tables

### `document_ocr`
Stores the raw Textract job and its results.

| Column | Purpose |
|---|---|
| `textract_mode` | `QUERIES` for invoice docs |
| `queries` | JSON array of `{ alias, text }` sent to Textract |
| `query_results` | JSON map of `alias → { text, confidence }` |
| `kv_pairs` | KEY_VALUE_SET pairs from FORMS feature |
| `features` | Raw Textract blocks (for table / KV re-parsing) |
| `status` | PENDING / PROCESSING / COMPLETED / FAILED |
| `job_id` | Textract async job ID |

### `invoice_verifications`
One row per verification run per application.

| Column | Purpose |
|---|---|
| `declared_*` | Values from the VAF form |
| `extracted_*` | Values parsed from OCR |
| `*_match_status` | `MATCH` or `MISMATCH` per field |
| `price_variance_percent` | Calculated % difference |
| `flags` | JSON array of human-readable flag strings |
| `status` | PENDING / PASSED / FLAGGED / REVIEWED / ERROR |
| `reviewed_by` / `reviewed_at` | Set when an agent manually reviews |

### `application_ocr_reviews`
Created when OCR confidence falls below threshold.

| Column | Purpose |
|---|---|
| `review_status` | PENDING / APPROVED / REJECTED / CORRECTED |
| `confidence_score` | Average confidence at time of creation |
| `original_data` | Raw OCR results at creation time |

---

## Retry / Reset

- **Retry OCR:** `retryFailedOcr(ocrId)` — resets the `document_ocr` record to `PENDING` and re-processes.
- **Clear results:** `clearExistingOcrResults(applicationId, ['vehicle_quote'])` — deletes OCR records, reviews, and the matching `invoice_verifications` row so the full pipeline can re-run on a fresh upload.

---

## Key Source Files

| File | Role |
|---|---|
| `backend/src/services/documentOcrService.ts` | Textract job orchestration, triggers verification |
| `backend/src/services/invoiceOcrExtractor.ts` | 3-strategy field extraction (QUERIES → FORMS → regex) |
| `backend/src/services/invoiceVerification.ts` | Declared vs extracted comparison, flag generation |
| `backend/src/queries/invoiceVerifications.ts` | DB queries for `invoice_verifications` table |
| `backend/src/entities/ops/DocumentOcr.ts` | TypeORM entity for `document_ocr` |
| `backend/src/entities/ops/ApplicationOcrReview.ts` | TypeORM entity for `application_ocr_reviews` |
| `backend/src/migrations/ops/20260228000001-AddInvoiceVerificationsTable.ts` | Schema migration |
