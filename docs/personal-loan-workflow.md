# Personal Loan Workflow

## Overview

The personal loan workflow guides an application from initial draft through credit assessment, offer presentation, and final disbursement. The process involves the client/agent, NedAccess operations staff, an automated Blue Prism RPA system, and the Nedbank CDE (Credit Decision Engine).

---

## Workflow Diagram

```
Client/Agent                NedAccess                  Blue Prism (RPA)             CDE / Nedbank Systems
──────────────────────────────────────────────────────────────────────────────────────────────────────────
                            
[APPLICATION]  ──submit──▶  [SUBMITTED]
                                │
                                │  ◀── RPA picks up submitted apps
                                │
                            [UNDER_REVIEW]  ──────────────────────▶  Submits to CDE
                                │                                         │
                                │  ◀─── CDE returns credit decision ──────┘
                                │  ◀─── RPA posts offer + transitions ───
                                │
                      [PENDING_CREDIT_APPROVAL]
                          (Credit team email sent)
                                │
                    ┌───────────┼───────────┐
                    │           │           │
               [APPROVED]  [REJECTED]  [REFERRED]
                    │                       │
                    │ (auto when            └──▶ reconsider ──▶ [PENDING_CREDIT_APPROVAL]
                    │  offer exists)
                    ▼
               [OFFERED]
               (client email sent)
                    │
           ┌────────┴────────┐
           │                 │
       [ACCEPTED]        [DECLINED] ◀── Terminal
           │
    ┌──────┴──────┐
    │             │
[FULFILLMENT]  corrections
    │
[COMPLETED] ◀── Terminal
```

---

## States Reference

| State | Label | Who Can Edit | Terminal | Description |
|---|---|---|---|---|
| `APPLICATION` | Application | User, Agent, Admin, Ops | No | Draft — application is being filled in |
| `SUBMITTED` | Submitted | Admin, Ops | No | Submitted and waiting for RPA pickup |
| `UNDER_REVIEW` | Under Review | Admin, Ops | No | **Being captured in Nedbank internal systems (CDE) via Blue Prism robotics** |
| `PENDING_CREDIT_APPROVAL` | Pending Credit Approval | Admin, Ops | No | Awaiting human credit team review |
| `APPROVED` | Approved | Admin, Ops | No | Credit approved; offer presented automatically |
| `OFFERED` | Offer Made | User, Agent | No | Client is reviewing and deciding on the offer |
| `ACCEPTED` | Accepted | Admin, Ops | No | Client accepted the offer |
| `FULFILLMENT` | Fulfillment (RPA Processing) | Admin, Ops | No | RPA completing onboarding and disbursement |
| `COMPLETED` | Completed | — | **Yes** | Loan disbursed — workflow complete |
| `DECLINED` | Offer Declined | — | **Yes** | Client declined the offer |
| `OFFER_EXPIRED` | Offer Expired | — | **Yes** | Offer validity period elapsed; auto-closed by the system |
| `REJECTED` | Credit Declined | Admin, Ops | No | Credit assessment was declined (can be reconsidered) |
| `REFERRED` | Referred | Admin, Ops | No | Referred for special review |
| `PENDING_CORRECTION` | Pending Corrections | User, Agent, Admin, Ops | No | Corrections required before proceeding |
| `CANCELLED` | Cancelled | — | **Yes** | Application withdrawn or cancelled |

---

## Happy Path (Step by Step)

### Step 1 — Application Draft
**Status: `APPLICATION`**

- Client or agent fills in the application form on NedAccess.
- Editable by the client, agent, admin, or ops staff.
- Available actions:
  - **Submit** → moves to `SUBMITTED`
  - **Cancel** → moves to `CANCELLED`

---

### Step 2 — Submitted
**Status: `SUBMITTED`**

- Application has been submitted and is queued for processing.
- No further edits allowed by the client — admin/ops only.
- Blue Prism RPA polls NedAccess for `SUBMITTED` applications with `product_key = personal_loan`.
- Available actions (admin/ops or RPA):
  - **Start Review** → moves to `UNDER_REVIEW`
  - **Flag for Correction** → moves to `PENDING_CORRECTION`
  - **Cancel** → moves to `CANCELLED`

---

### Step 3 — Under Review
**Status: `UNDER_REVIEW`**

> **This status means the application is actively being captured in Nedbank's internal systems (CDE — Credit Decision Engine) via Blue Prism robotic process automation.**

- Blue Prism has picked up the application and is submitting it into Nedbank's CDE for credit assessment.
- The CDE performs the credit analysis and returns a decision with recommended loan terms.
- Once CDE responds, Blue Prism posts the offer details back to NedAccess and transitions the status.
- Available actions (admin/ops or RPA):
  - **Submit for Credit Review** → moves to `PENDING_CREDIT_APPROVAL`
  - **Flag for Correction** → moves to `PENDING_CORRECTION`
  - **Cancel** → moves to `CANCELLED`

---

### Step 4 — Pending Credit Approval
**Status: `PENDING_CREDIT_APPROVAL`**

- CDE decision and offer terms have been posted to NedAccess.
- **Email sent automatically to the credit team** with: Application ID, Client Name, Requested Amount, CDE Decision, CDE Recommended Amount.
- A credit officer reviews the application, documents, and CDE offer in the NedAccess admin UI.
- Available actions (admin/ops):
  - **Credit Approve** → moves to `APPROVED` *(triggers client approval email)*
  - **Credit Reject** → moves to `REJECTED` *(no client email — credit team communicates manually)*
  - **Credit Refer** → moves to `REFERRED` *(no client email)*
  - **Flag for Correction** → moves to `PENDING_CORRECTION`

---

### Step 5 — Approved → Offered (Automatic)
**Status: `APPROVED` then auto → `OFFERED`**

- Credit team clicks **Approve**.
- **Email sent automatically to the client** with: approved amount, interest rate, loan term, monthly payment.
- The system immediately auto-transitions to `OFFERED` (no manual action required) once the offer record exists.

---

### Step 6 — Offer Made
**Status: `OFFERED`**

- The client or agent reviews the loan offer.
- Available actions (user/agent):
  - **Accept Offer** → moves to `ACCEPTED`
  - **Decline Offer** → moves to `DECLINED` *(terminal)*
- **Auto-expiry (system):** The `OfferExpiryWorker` runs every 5 minutes. If `offer_details.expires_at` has passed and the offer has not been accepted or declined, the system fires `expire_offer` → `OFFER_EXPIRED` *(terminal)*. Null `expires_at` values are skipped.
  - USER apps: client is notified by email.
  - AGENT apps: agent is notified; client is not notified.
  - Once `OFFER_EXPIRED`, the user or agent may start a new application.

> **Agent applications**: Auto-accept — applications submitted by an agent automatically transition `OFFERED` → `ACCEPTED` without client input.

---

### Step 7 — Accepted
**Status: `ACCEPTED`**

- Client has accepted the offer.
- Blue Prism polls for `ACCEPTED` applications and proceeds with external onboarding.
- Available actions (admin/ops):
  - **Start Fulfillment** → moves to `FULFILLMENT`
  - **Return for Corrections** → moves to `PENDING_CORRECTION`

---

### Step 8 — Fulfillment
**Status: `FULFILLMENT`**

- Blue Prism is completing external onboarding, contracting, and disbursement within Nedbank systems.
- Available actions (admin/ops or RPA):
  - **Complete Loan** → moves to `COMPLETED` *(terminal)*

---

### Step 9 — Completed
**Status: `COMPLETED`** *(Terminal)*

- Loan has been onboarded and disbursed.
- No further transitions possible.
- No additional email sent at this stage — client was already notified at approval.

---

## Off-Path Transitions

### Corrections Required
Any of the following states can be flagged for correction:
`SUBMITTED` → `UNDER_REVIEW` → `PENDING_CREDIT_APPROVAL` → `APPROVED` → `ACCEPTED`

When flagged:
- Status moves to `PENDING_CORRECTION`
- From `PENDING_CORRECTION`:
  - **Return to Draft** → back to `APPLICATION` (client can edit and resubmit)
  - **Cancel** → `CANCELLED`

### Referred
- From `PENDING_CREDIT_APPROVAL` → `REFERRED`
- Credit team can:
  - **Reconsider** → back to `PENDING_CREDIT_APPROVAL`
  - **Return to Review** → back to `UNDER_REVIEW`

### Rejected
- From `PENDING_CREDIT_APPROVAL` → `REJECTED`
- Credit team can:
  - **Reconsider** → back to `PENDING_CREDIT_APPROVAL`
- Client communication on rejection is handled manually by the credit team (no automated email).

---

## Email Notifications Summary

| Transition | Credit Team Email | Client Email |
|---|---|---|
| → `SUBMITTED` | Backoffice notification (if configured) | No |
| → `PENDING_CREDIT_APPROVAL` | ✅ Yes — includes CDE decision and amounts | No |
| → `APPROVED` | No | ✅ Yes — includes offer terms |
| → `REJECTED` | No | No — credit team contacts manually |
| → `REFERRED` | No | No — credit team contacts manually |
| → `OFFERED` | No | No — client already notified at APPROVED |
| → `COMPLETED` | No | No |

---

## Automated vs Manual Steps

| Step | Automated | Manual |
|---|---|---|
| Client submits application | — | Client/Agent |
| RPA picks up SUBMITTED app | ✅ Blue Prism polls NedAccess | — |
| App transitions to UNDER_REVIEW | ✅ Blue Prism via API | — |
| CDE credit assessment | ✅ CDE (external) | — |
| Offer posted to NedAccess | ✅ Blue Prism via API | — |
| Transition to PENDING_CREDIT_APPROVAL | ✅ Blue Prism via API | — |
| Credit team email | ✅ NedAccess auto-sends | — |
| Credit decision (approve/reject/refer) | — | Credit Officer in NedAccess UI |
| Client approval email | ✅ NedAccess auto-sends | — |
| APPROVED → OFFERED transition | ✅ Auto when offer exists | — |
| Offer accept/decline | — | Client or Agent |
| Fulfillment & disbursement | ✅ Blue Prism (external systems) | — |
| Mark COMPLETED | ✅ Blue Prism via API | — |

---

## Document OCR Processing

Documents are automatically sent for OCR processing at the following stages:

| Stage | Documents Processed |
|---|---|
| `SUBMITTED` | Proof of Address, Bank Statement |
| `UNDER_REVIEW` | Payslip (if required), Additional Documents |
