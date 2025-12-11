# Income Verification & OCR Queue Architecture Summary

## Session Date: December 2, 2025

---

## Part 1: Bank Statement Income Verification Implementation

### Overview
Implemented a comprehensive income verification system that uses AWS Textract to extract data from bank statements and compare against declared income.

### Architecture Flow
```
User uploads bank_statement PDF
        ↓
Application submitted → triggerDocumentOcr()
        ↓
Textract QUERIES mode (includes TABLES)
        ↓
OCR completes → Income verification triggered
        ↓
Results stored in income_verifications table
        ↓
Admin reviews flagged verifications
```

### Files Created/Modified

#### Backend - Core Services
| File | Purpose |
|------|---------|
| `backend/src/services/incomeVerification.ts` | Main verification logic |
| `backend/src/services/bankStatementParser.ts` | Orchestrates bank statement parsing |
| `backend/src/services/parsers/bankStatements/*.ts` | Bank-specific parsers (FNB, Standard Bank, Nedbank, Bank Windhoek, Generic) |
| `backend/src/queries/incomeVerifications.ts` | Database queries for income_verifications table |

#### Backend - Configuration & Integration
| File | Change |
|------|--------|
| `backend/src/PersonalLoan.json` | Added `income_type` field, updated `bank_statement` OCR to QUERIES mode |
| `backend/src/config/env.ts` | Added `INCOME_VERIFICATION_ENABLED`, `INCOME_VERIFICATION_TOLERANCE_PERCENT` |
| `backend/src/services/documentOcrService.ts` | Triggers income verification after QUERIES mode completes |
| `backend/src/entities/ops/DocumentOcr.ts` | Added `doc_key` and `application_id` columns |

#### Backend - Database
| File | Purpose |
|------|---------|
| `backend/src/migrations/ops/20251202120000-CreateIncomeVerificationTable.ts` | Creates `income_verifications` table |
| `backend/src/migrations/ops/20251202130000-AddDocKeyToDocumentOcr.ts` | Adds `doc_key` column to `document_ocr` |

#### Backend - Admin API
| File | Purpose |
|------|---------|
| `backend/src/routes/admin.incomeVerifications.ts` | Admin endpoints for reviewing verifications |

#### Frontend
| File | Purpose |
|------|---------|
| `frontend/src/pages/admin/IncomeVerificationsPage.tsx` | Admin page for reviewing income verifications |
| `frontend/src/lib/api.ts` | Added `AdminIncomeVerificationApi` |
| `frontend/src/app/router.tsx` | Added `/admin/income-verifications` route |
| `frontend/src/components/AdminLayout.tsx` | Added nav item |

### Income Verification Logic
1. Extract bank name via Textract query
2. Parse transaction tables using bank-specific parser
3. Find largest credit per month (likely salary)
4. Calculate average monthly income
5. Compare to declared `net_salary` with tolerance (default 20%)
6. Flag if variance exceeds tolerance or name mismatch

### Key Flags Generated
- Income variance exceeds tolerance
- Name mismatch between declared and extracted
- Insufficient statement period (3 months for salary, 6 for commission)
- No credit transactions found

---

## Part 2: Test Form for Income Verification

### Purpose
Created a minimal test form to quickly test income verification without completing the full Personal Loan application.

### Files Created
| File | Purpose |
|------|---------|
| `backend/src/TestIncomeVerification.json` | Minimal form definition |
| `backend/src/scripts/seedTestProduct.ts` | Script to insert test product |
| `backend/package.json` | Added `seed:test-product` script |

### Test Form Fields
- **Identity Section**: `first_name`, `last_name`
- **Income Section**: `income_type` (dropdown), `net_salary` (numeric)
- **Documents**: `bank_statement` (OCR), `payslip` (OCR)

### Usage
```bash
cd backend
yarn seed:test-product  # Creates product in database
```

---

## Part 3: OCR Queue Architecture Analysis

### Current Architecture Problems

| Issue | Impact |
|-------|--------|
| Database polling every 30 seconds | Delayed processing |
| `setImmediate` in API server | No scaling, blocks API |
| No rate limiting | Risk of hitting AWS Textract limits |
| Single worker | Cannot scale horizontally |
| Manual retry logic | Inconsistent error handling |

### Current Worker Comparison

| Feature | KYC Worker | Textract Worker |
|---------|------------|-----------------|
| Queue Type | Bull/Redis | Database polling |
| Scaling | Horizontal | Single process |
| Rate Limiting | N/A | None |
| Retry Logic | Exponential backoff | Manual |
| Job Priority | Supported | FIFO only |

---

## Part 4: OCR Queue Architecture Upgrade Plan

### Target Architecture
```
┌─────────────┐     ┌─────────────┐     ┌─────────────────┐
│ API Server  │────▶│  OCR Queue  │────▶│ OCR Worker (×N) │
│ (triggers)  │     │   (Redis)   │     │ (separate PM2)  │
└─────────────┘     └─────────────┘     └─────────────────┘
                          │
                    Rate Limited
                    (1 job/sec for
                    async Textract)
```

### Key Features
- **Horizontal Scaling**: Multiple workers process same queue
- **Rate Limiting**: Respects AWS Textract 1 TPS limit
- **Job Priority**: Income verification documents processed first
- **Retry with Backoff**: Automatic exponential backoff
- **Dead Letter Queue**: Failed jobs retained for debugging
- **Graceful Shutdown**: Complete current job before exit

### Files to Create/Modify

| File | Change |
|------|--------|
| `backend/src/config/queue.ts` | Add `getOcrQueue()`, rate limiting |
| `backend/src/config/env.ts` | Add `OCR_QUEUE_*` environment variables |
| `backend/src/services/ocrJobProcessor.ts` | New job processing service |
| `backend/src/workers/ocrWorker.ts` | New Bull-based worker |
| `backend/src/services/documentOcrTrigger.ts` | Enqueue instead of `setImmediate` |
| `backend/src/server.ts` | Remove `startTextractWorker()` |
| `ecosystem.config.js` | Add OCR worker PM2 config |

### Queue Configuration
```typescript
{
  attempts: 3,
  backoff: { type: 'exponential', delay: 5000 },
  timeout: 300000, // 5 minutes
  removeOnComplete: 100,
  removeOnFail: 500,
}

// Rate Limiter
{
  max: 1,           // 1 job
  duration: 1000,   // per second
}
```

### Priority Levels
| Document Type | Priority | Rationale |
|---------------|----------|-----------|
| `bank_statement` | HIGH | Income verification |
| `payslip` | HIGH | Income verification |
| Other | NORMAL | Standard processing |

### Migration Strategy
1. Deploy new queue + worker alongside old polling
2. Switch trigger to use queue (feature flag)
3. Monitor queue health, disable old worker
4. Remove old worker code

### Estimated Effort
| Task | Time |
|------|------|
| Add environment variables | 30 min |
| Add OCR queue to queue.ts | 1 hour |
| Create ocrJobProcessor.ts | 2 hours |
| Create ocrWorker.ts | 1.5 hours |
| Update documentOcrTrigger.ts | 1 hour |
| PM2 configuration | 30 min |
| Testing | 4 hours |
| Deployment | 2 hours |
| **Total** | **~12-14 hours** |

---

## Environment Variables Summary

### Existing (Income Verification)
```env
INCOME_VERIFICATION_ENABLED=true
INCOME_VERIFICATION_TOLERANCE_PERCENT=20
```

### New (OCR Queue - Planned)
```env
OCR_QUEUE_CONCURRENCY=5
OCR_RATE_LIMIT_MAX=1
OCR_RATE_LIMIT_DURATION=1000
OCR_JOB_TIMEOUT=300000
```

---

## API Endpoints

### Admin Income Verification
| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/admin/income-verifications` | List with filters |
| GET | `/admin/income-verifications/stats` | Get counts by status |
| GET | `/admin/income-verifications/:id` | Get details |
| POST | `/admin/income-verifications/:id/review` | Mark as reviewed |
| GET | `/admin/applications/:id/income-verification` | Get by application |
| POST | `/admin/applications/:id/income-verification/retry` | Re-run verification |

---

## Testing Checklist

### Income Verification
- [ ] Upload bank statement to test form
- [ ] Submit application
- [ ] Verify OCR triggers on SUBMITTED state
- [ ] Check `income_verifications` table for results
- [ ] View flagged verifications in admin UI
- [ ] Test review workflow

### OCR Queue (After Implementation)
- [ ] Queue connects to Redis
- [ ] Jobs enqueued on submission
- [ ] Rate limiting works (1 TPS)
- [ ] Worker processes jobs
- [ ] Income verification triggers
- [ ] Failed jobs retry
- [ ] Graceful shutdown works
- [ ] Multiple workers scale

---

## Rollback Procedures

### Income Verification
Set `INCOME_VERIFICATION_ENABLED=false` in environment.

### OCR Queue (After Implementation)
1. Re-enable `startTextractWorker()` in server.ts
2. Revert `documentOcrTrigger.ts` to use `setImmediate`
3. Stop OCR worker PM2 process

---

## Next Steps

1. **Immediate**: Deploy income verification to staging, test with real bank statements
2. **Short-term**: Implement OCR queue architecture for scalability
3. **Medium-term**: Add monitoring/alerting for queue health
4. **Long-term**: Consider AWS native (SNS/SQS + Lambda) if serverless preferred

