# Credit Check Worker — Queue and Idempotency

## Why this file matters
The danger is a **duplicate paid bureau call**. Bull retries failed jobs. If the bureau call
succeeds but the DB persist then crashes (or the job exceeds its timeout mid-write), the retry
re-runs and calls the bureau again, creating a second hard enquiry and a second charge. The
defences below make bureau calls at-most-once in the normal case and self-healing on crash.

## Bull queue config
Use Bull v4 (not BullMQ), same as the existing queues. Add `getCreditCheckQueue()` in
`backend/src/config/queue.ts`.
- Attempts: 3, exponential backoff (base ~5000ms), matching kyc/ocr.
- Timeout: generous (the report call is large). Set above the largest observed report write.
- `removeOnComplete: true`, `removeOnFail: false` (keep failed jobs for debugging).
- Concurrency: low (1–2). Bureau calls are serial per subject and rate-sensitive.

## Idempotency — three layers
1. **Enqueue dedup**: `jobId = credit-check:{userId}` (set in the submit handler). Bull refuses
   a duplicate active job for the same user.
2. **Cache re-check first, every attempt**: the processor's first DB action is the 30-day reuse
   query. A retry after a mid-persist crash finds the committed report (if the prior attempt got
   that far) and skips straight to attaching it, instead of re-calling the bureau.
3. **InProgress intent row + reclaim**: closes the bureau-succeeded-but-persist-failed gap.

## InProgress intent row lifecycle
```
processor start:
  reuse = findValidCheck(userId)          // Valid or NotFound within 30 days
  if reuse: attach(applicationId, reuse); setStatus(Complete/NotFound); return

  claim = insert CreditCheck(UserId, NationalId, Status='InProgress')   // intent, before bureau
  try:
     ... run bureau calls + persist report (one transaction) ...
     update claim -> Status='Valid' (or 'NotFound'), set ReportToken
     attach(applicationId, claim)
  catch:
     update claim -> Status='Failed', FailureReason=...
     setStatus(application, 'Failed')
```
Write the InProgress row **before** the bureau call. A concurrent/retry attempt that sees a
recent InProgress row for the user must not start a second bureau call; it should back off and
let the active attempt finish (or fail into reclaim).

## Stale-InProgress reclaim sweep
A dead job can leave an InProgress row that would otherwise block the user forever. Add a light
sweep (same pattern as the existing `textractPollingWorker` DB-poll companion) that flips
InProgress rows older than ~15 minutes to `Failed` (reason: `stale-reclaimed`), freeing the
user for a fresh attempt. Tune the window above the job timeout.

## No synchronous fallback for this queue
The existing queues fall back to `setImmediate` synchronous processing when Redis is down.
**Do not do that here.** Running a paid, compliance-sensitive bureau call inline on the API
request thread (or silently never running it) are both unacceptable.
- If `getCreditCheckQueue()` returns null (Redis unreachable), mark the application
  `creditCheckStatus = Pending` (queue unavailable) and return. The reclaim/retry path picks it
  up when Redis returns. Do not process inline.

## PM2 — both environments
Define a `credit-check-worker` PM2 process in **staging and production**. The existing
`kyc-worker` has no staging equivalent, which silently strands staging jobs. Do not repeat that
gap: this worker must exist in both.
