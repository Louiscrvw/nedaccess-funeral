# OCR Implementation Summary

This document summarizes the OCR (Optical Character Recognition) flows and fixes implemented for NedAccess income verification.

## Overview

The OCR system uses AWS Textract to extract data from uploaded documents (bank statements, payslips) for income verification purposes. The extracted data is stored in the database and compared against user-declared values when an application is submitted.

---

## Architecture

### Components

| Component | Purpose |
|-----------|---------|
| `documentOcrService.ts` | Core OCR processing logic |
| `documentOcrTrigger.ts` | Triggers OCR based on workflow state |
| `textractWorker.ts` | Background worker processing OCR queue |
| `textractQueries.ts` | AWS Textract QUERIES mode operations |
| `incomeVerification.ts` | Compares extracted vs declared income |
| `bankStatementParser.ts` | Parses bank statement table data |

### Database Tables

| Table | Purpose |
|-------|---------|
| `document_ocr` | Stores OCR job status, results, and raw Textract blocks |
| `income_verifications` | Stores income verification comparison results |
| `application_documents` | Links documents to applications |

### OCR Modes

1. **DETECT_TEXT** - Basic text extraction
2. **ANALYZE_DOCUMENT** - Forms and tables extraction
3. **QUERIES** - Targeted questions with specific answers (used for income verification)

---

## Silent Background OCR

### Problem
The frontend was showing OCR status indicators and suggestion panels to users, which was not the intended UX. OCR should run invisibly in the background.

### Solution
Removed all user-facing OCR UI from:
- `ApplicationFormPage.tsx`
- `AgentApplicationDetailPage.tsx`

### Files Deleted
- `frontend/src/components/OcrStatusCard.tsx`
- `frontend/src/components/OcrSuggestionsPanel.tsx`

### Files Kept (for Admin)
- `frontend/src/components/OcrResultsPanel.tsx` - Admin review
- `frontend/src/components/OcrConfidenceIndicator.tsx` - Admin review
- `frontend/src/lib/ocrFieldMappings.ts` - Minimal version for admin UI

### Result
- Users see no OCR processing indicators
- OCR runs silently when documents are uploaded
- Admin can still review OCR results in admin panel

---

## OCR Trigger Timing Fix

### Problem
OCR was triggering immediately on document upload, regardless of the `triggerState` configuration in the form definition.

### Form Definition Example
```json
{
  "ocr": {
    "enabled": true,
    "mode": "QUERIES",
    "triggerState": "SUBMITTED",
    "queries": [...]
  }
}
```

### Root Cause
In `backend/src/routes/documents.ts`, the upload handler was checking only `ocr.enabled === true` without respecting `triggerState`.

### Fix Applied
```typescript
// Before (incorrect)
if (ocrDef?.enabled === true) {
  // Trigger OCR immediately
}

// After (correct)
const shouldTriggerOnUpload = ocrDef?.enabled === true && 
  (!ocrDef.triggerState || ocrDef.triggerState === 'UPLOAD');

if (shouldTriggerOnUpload) {
  // Trigger OCR immediately
} else if (ocrDef?.enabled === true && ocrDef.triggerState) {
  console.log(`OCR will be triggered on workflow state: ${ocrDef.triggerState}`);
}
```

### Result
- OCR only triggers on upload if `triggerState` is not set or is `'UPLOAD'`
- If `triggerState` is `'SUBMITTED'`, OCR triggers via `documentOcrTrigger.ts` when workflow transitions

---

## Workflow State Trigger

### How It Works
1. Application transitions to a workflow state (e.g., `SUBMITTED`)
2. `workflow.ts` calls `triggerDocumentOcr(applicationId, newState)`
3. `documentOcrTrigger.ts` reads form definition
4. Finds documents with `ocr.triggerState === newState`
5. Creates PENDING records and enqueues to Bull/Redis queue
6. OCR worker processes jobs asynchronously

---

## OCR Queue System

### Architecture
- **Queue**: Bull (Redis-based)
- **Queue Name**: `ocr-processing`
- **Worker**: `textractWorker.ts`
- **Concurrency**: 5 jobs
- **Rate Limit**: 1 job per 1000ms (AWS Textract limit)

### Important Note
Jobs must be enqueued to the correct queue name (`ocr-processing`). The worker only processes jobs from this queue.

---

## QUERIES Mode with Tables

### Textract Features Requested
```typescript
// textractQueries.ts
FeatureTypes: ['QUERIES', 'TABLES']
```

This extracts both:
1. **Query answers** - Responses to specific questions
2. **Table data** - Structured data like transaction lists

### Query Example (Bank Statement)
```json
{
  "queries": [
    { "alias": "bank_name", "text": "What is the bank name on this statement?" },
    { "alias": "account_holder", "text": "What is the account holder name?" },
    { "alias": "account_number", "text": "What is the account number?" }
  ]
}
```

### Storage
- **Query Results**: `document_ocr.query_results` (JSON)
- **Raw Blocks**: `document_ocr.features` (includes TABLE blocks for parsing)

---

## Income Verification Flow

### Trigger
After OCR completes for a `bank_statement` document with QUERIES mode, income verification is triggered automatically.

### Verification Steps
1. Extract salary data from query results
2. Parse table blocks for transactions
3. Get declared salary from application answers
4. Compare extracted vs declared
5. Store result in `income_verifications` table

### Result Fields
- `declared_salary` - User-entered value
- `extracted_salary` - OCR-extracted value
- `salary_match` - Boolean comparison result
- `match_percentage` - Similarity percentage

---

## Workflow Actions Fix

### Problem
Regular users were seeing admin-only actions (approve/reject) on applications in UNDER_REVIEW state.

### Root Cause
`/workflow/actions` endpoint was returning all transitions without filtering by user role.

### Fix Applied
```typescript
// workflow.applications.ts
const editableBy: string[] = (state as any).editableBy || [];
const canTakeActions = editableBy.length > 0 && roles.some(r => editableBy.includes(r));

const actions = canTakeActions 
  ? transitions.filter(t => !!t.action).map(t => ({ action: t.action, to: t.to }))
  : [];  // Empty for users without appropriate role
```

### Result
- Actions only shown to users with roles in `editableBy` array
- Regular users see no actions for UNDER_REVIEW state

---

## Certificate Verification URL Fix

### Problem
Certificate URLs like `https://nedaccess.today-ww.net/cert/{uuid}` gave 404 errors.

### Root Cause
- `PUBLIC_VERIFY_URL` env var not configured
- Frontend SPA intercepted `/cert/*` routes before reaching backend

### Fix Applied
Added to staging `.env`:
```
PUBLIC_VERIFY_URL=https://nedaccess.today-ww.net/api
```

### Result
- New certificates have URL: `https://nedaccess.today-ww.net/api/cert/{uuid}`
- Backend handles verification directly

---

## Test Form: Income Verification

### Form Definition
`backend/src/TestIncomeVerification.json`

### Documents Configured
1. **bank_statement** - Mode: QUERIES, Trigger: SUBMITTED
2. **payslip** - Mode: QUERIES, Trigger: SUBMITTED

### Workflow States
```
APPLICATION -> SUBMITTED -> UNDER_REVIEW -> APPROVED/REJECTED
```

---

## Troubleshooting

### Check OCR Status
```sql
SELECT ad.doc_key, do.status, do.textract_mode, do.query_results
FROM application_documents ad
LEFT JOIN document_ocr do ON do.application_document_id = ad.id
WHERE ad.application_id = @appId;
```

### View OCR Worker Logs
```bash
ssh deployer@nedaccess.today-ww.net "pm2 logs ocr-worker-staging --lines 50"
```

### Check Redis Queue
```bash
ssh deployer@nedaccess.today-ww.net "redis-cli KEYS 'bull:ocr-processing:*'"
```

---

## Files Modified

### Backend
- `backend/src/routes/documents.ts` - OCR trigger timing fix
- `backend/src/routes/workflow.applications.ts` - Role-based action filtering

### Frontend
- `frontend/src/pages/ApplicationFormPage.tsx` - Removed OCR UI
- `frontend/src/pages/AgentApplicationDetailPage.tsx` - Removed OCR UI
- `frontend/src/lib/ocrFieldMappings.ts` - Minimal version for admin

### Deleted
- `frontend/src/components/OcrStatusCard.tsx`
- `frontend/src/components/OcrSuggestionsPanel.tsx`

---

*Last Updated: December 2025*
