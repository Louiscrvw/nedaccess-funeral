# Credit Check Worker — Trigger and Gating

## When it fires
On the **SUBMITTED** transition, alongside the existing bank-statement OCR trigger. Enqueue
from `backend/src/routes/applications.submit.ts`, the same place the OCR and SFTP jobs are
pushed.

## Gate: not every application needs a check
Fail closed. Enqueue **only if both** conditions hold:
1. The product/form definition contains a `creditCheck` block with `enabled: true`.
2. `credit_bureau_consent` is granted on the application (the `consent` section boolean, or
   the agent verbal-consent variant).

If either is missing, do nothing. No block means no enqueue. No consent means no enqueue and
never a bureau call.

## Product-definition block (new)
Add this top-level block to product definitions that require a check (mirrors how the per-
document `ocr` blocks work). The worker itself stays product-agnostic and reads this.
```json
"creditCheck": {
  "enabled": true,
  "triggerState": "SUBMITTED",
  "inquiryReason": "CustomerInquiry"
}
```
The submit handler reads the definition for the application's product, checks
`creditCheck.enabled`, and only then proceeds.

## Enqueue logic (submit handler)
```
on transition -> SUBMITTED:
  def = loadProductDefinition(application.productKey)
  if not def.creditCheck?.enabled: return            // gate 1
  if not consentGranted(application): return          // gate 2
  queue = getCreditCheckQueue()
  if queue == null: markCreditCheckPending(application); return   // Redis down, see 03
  queue.add(payload, { jobId: `credit-check:${userId}`, ...opts })
```
Record consent intent now so it can be written to `ApplicationCreditCheck` later even on reuse.

## Job payload
Keep it minimal. The processor re-reads authoritative data from the DB; do not trust the
payload as the source of identity.
```json
{
  "applicationId": "…",
  "userId": "…",
  "productKey": "personal_loan",
  "inquiryReason": "CustomerInquiry",
  "consentGranted": true,
  "consentSource": "user"
}
```
Identity fields (ID number, names, DOB, gender, mobile) are resolved inside the processor from
the KYC/profile record, not carried in the payload. Mapping is a coding-step concern.

## jobId (enqueue-time dedup)
`jobId = credit-check:{userId}`. Two applications from the same user submitted close together
collapse to one job instead of racing two bureau calls. This is the first line of idempotency
defence; the processor enforces the rest (see `03-queue-and-idempotency.md`).
