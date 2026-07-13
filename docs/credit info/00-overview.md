# Credit Check Worker — Overview

## What this is
A background worker in NedAccess that enriches loan applications with Creditinfo Namibia
bureau data. It runs a four-call bureau enquiry, stores the structured report plus a PDF, and
attaches the result to the application. It is a **fourth Bull queue** alongside the existing
`kyc-processing`, `ocr-processing`, and `sftp-export` queues.

## Hard boundaries (do not cross)
- The worker **never changes workflow state**. No transitions, ever.
- The worker **never makes a credit decision**. No score thresholds, no auto-decline.
- The worker only enriches: it writes report data and sets its own status field on the
  application. The existing review flow reads that field the same way it reads OCR status.

## Reuse model (the core rule)
A credit check is **user-scoped and valid for 30 days**. Before calling the bureau, the worker
looks for the user's most recent valid check within the last 30 days. If found, it reuses it
(no bureau call). Only if none exists does it run a fresh enquiry.
- Both `SubjectFound` and `SubjectNotFound` are reusable outcomes.
- Failed calls do **not** occupy the 30-day window.
- Not every application needs a check (see `02-trigger-and-gating.md`).

## Codebase conventions to follow
Mirror the existing queue pattern exactly:
- Queue factory in `backend/src/config/queue.ts` → add `getCreditCheckQueue()`.
- Worker process in `backend/src/workers/creditCheckWorker.ts` (dedicated PM2 process).
- Job logic in `backend/src/services/creditCheckJobProcessor.ts` → `processCreditCheckJob()`.
- Enqueue from the application submit handler (`backend/src/routes/applications.submit.ts`).
- SQL Server via the existing DB access layer. Parameterised queries only.

## End-to-end flow (summary)
1. Application transitions to SUBMITTED.
2. Submit handler checks the product definition + consent, and enqueues a job (or skips).
3. Worker picks up the job, re-checks the 30-day cache for that user.
4. If a valid check exists → attach it to the application, done.
5. If not → run token, search, report, PDF; persist; write the check row.
6. Worker sets `creditCheckStatus` on the application. No state transition.

## Reading order for the coder
1. `01-data-model.md` — tables and DDL (build first, everything sits on it)
2. `02-trigger-and-gating.md` — when a job is enqueued
3. `03-queue-and-idempotency.md` — Bull config and duplicate-call protection
4. `04-bureau-calls.md` — the four Creditinfo API calls
5. `05-extraction-and-persistence.md` — parsing the report and writing it
6. `06-processor-flow.md` — the ordered processor logic tying it all together

## Two assumptions to verify first
- A completed KYC/profile record holding verified identity (ID number, names, DOB, gender,
  mobile) exists for the user by the time the loan reaches SUBMITTED.
- The exact shape of the existing document-BLOB storage the PDF table should mirror.
Identity-field mapping and gender coding are handled in the coding steps, not here.
