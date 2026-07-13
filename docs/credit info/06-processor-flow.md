# Credit Check Worker — Processor Flow

The ordered logic of `processCreditCheckJob()` in
`backend/src/services/creditCheckJobProcessor.ts`. This ties the other files together.

## Ordered steps
```
1. INITIALISE
   - Clear all optional report outputs (guards against stale carry-over).
   - Read payload: applicationId, userId, consentGranted, consentSource, inquiryReason.

2. CONSENT GUARD
   - If not consentGranted: set application creditCheckStatus = Failed
     (reason: no-consent); return. Never call the bureau without consent.

3. REUSE CHECK (cache first, every attempt)
   - reuse = SELECT TOP 1 FROM CreditCheck
       WHERE UserId=@userId AND Status IN ('Valid','NotFound')
         AND CheckedUtc >= DATEADD(DAY,-30,SYSUTCDATETIME())
       ORDER BY CheckedUtc DESC
   - If reuse found:
       - Write ApplicationCreditCheck(applicationId, reuse.CreditCheckId, consent...).
       - Set creditCheckStatus = Complete (or NotFound if reuse.Status=NotFound).
       - return. No bureau call.

4. INPROGRESS GUARD
   - If a recent InProgress row exists for this user: back off (let the active attempt finish);
     do not start a second bureau call.
   - Else insert CreditCheck(UserId, NationalId, Status='InProgress') as the claim.

5. RESOLVE IDENTITY
   - Read verified identity from the KYC/profile record by userId
     (idNumber, firstName, surname, gender->number, dateOfBirth, mobile).
   - Validate all required fields present and well-formed.
   - If invalid/missing: claim -> Failed (reason: identity); creditCheckStatus = Failed; return.
   - (Field mapping + gender coding are coding-step concerns.)

6. BUREAU CALLS (see 04-bureau-calls.md)
   - Call 1: token (reuse if a valid batch token is held).
   - Call 2: smart search.
       - If NOT (Success AND SubjectFound):
           - claim -> Status='NotFound'; creditCheckStatus = NotFound; return.
   - Call 3: custom report (CreditinfoId, fallback to NationalID once).
   - Call 4: PDF (non-fatal on failure; note pdfStatus=Missing if it fails).

7. EXTRACT (see 05-extraction-and-persistence.md)
   - Scalars -> header; collections -> child tables; apply per-field missing guards;
     empty -> NULL/0.

8. PERSIST (one transaction)
   - Insert CreditReport header, child rows, CreditReportPdf BLOB.
   - Update claim -> Status='Valid', set ReportToken, CreditinfoId.
   - Write ApplicationCreditCheck(applicationId, claim.CreditCheckId, consent...).
   - Commit; roll back on any failure.

9. ENRICH (no state change)
   - Set application creditCheckStatus = Complete.
   - Do NOT transition workflow state. Do NOT make a credit decision.
```

## Status field values
`creditCheckStatus` on the application: `Pending` (enqueued / queue unavailable) ->
`Complete` | `NotFound` | `Failed`. The existing review-readiness logic reads this alongside
OCR status. Nothing here advances the state machine.

## Failure handling
- Bureau unreachable after retries: claim -> Failed (reason), creditCheckStatus = Failed,
  application left in place (not advanced, not declined), visible to ops for manual retry
  (mirror the admin manual-OCR-retry route).
- Redis down at enqueue: creditCheckStatus = Pending; reclaim/retry picks it up later
  (see 03-queue-and-idempotency.md). No inline processing.

## Enrichment boundary (restate)
The worker attaches data and sets its status field. It never transitions the application and
never decides the loan. The human/ops credit-approval transitions in the workflow are untouched.
