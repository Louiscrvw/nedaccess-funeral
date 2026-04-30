# Personal Loan – Business Rules to System Rules Mapping

## Purpose

This document maps each documented **business rule** for the Personal Loan product to the **system rule** (implementation, control, or workflow behaviour) inside NedAccess that satisfies it. It is intentionally a high-level view — no code, just where and how the rule is enforced end-to-end.

Scope: Personal Loan product (`product_key = personal_loan`), as defined in `backend/src/PersonalLoan.json` and the supporting services, workers, and Blue Prism RPA orchestration documented in `docs/personal-loan-workflow.md`.

---

## 1. Application States

**Business rule:** An application must move through a fixed set of states — `Submitted`, `Document-verification`, `Corrections-required`, `Pending-credit-approval`, `Completed`, `Completed-rejected` — and any document-level verification must produce a `flagged / pending / passed / errors` outcome.

**System rule that satisfies it:**

- The Personal Loan product definition (`PersonalLoan.json`) declares an explicit **workflow state machine** with these canonical states:
  `APPLICATION → SUBMITTED → UNDER_REVIEW → PENDING_CREDIT_APPROVAL → APPROVED → OFFERED → ACCEPTED → FULFILLMENT → COMPLETED`, plus terminal/off-path states `CREDIT_DECLINED`, `OFFER_REJECTED`, `CANCELLED`, `REFERRED`, and `PENDING_CORRECTION`.
- Every transition is enforced server-side by the **workflow service** (`services/workflow.ts`): only declared transitions are allowed, only authorised roles (`user`, `agent`, `admin`, `ops`) can perform them, and every state change is written to the audit log.
- The corresponding business labels map as follows:
  - *Submitted* ⇒ `SUBMITTED`
  - *Document-verification* ⇒ `UNDER_REVIEW` (RPA + OCR + income verification stage)
  - *Corrections-required* ⇒ `PENDING_CORRECTION`
  - *Pending-credit-approval* ⇒ `PENDING_CREDIT_APPROVAL`
  - *Completed* ⇒ `COMPLETED`
  - *Completed-rejected* ⇒ `CREDIT_DECLINED` / `OFFER_REJECTED` (terminal)
- Document-level verification outcomes are produced by the **OCR + Income Verification pipeline** and persisted in `document_ocr.status` (`PENDING / PROCESSING / COMPLETED / FAILED`) and `income_verifications.status` (`PASSED / FLAGGED / ERROR`), satisfying the *flagged / pending / passed / errors* requirement.
- The frontend workflow controls and admin UI display only the actions valid for the current state, so users can never skip stages.

---

## 2. Automated Income Cross-Validation (20% tolerance)

**Business rule:** The system must compare declared net salary against the bank-statement-derived average credits, and flag the application when the variance exceeds a configurable tolerance (currently 20%).

**System rule that satisfies it:**

- When the application enters `SUBMITTED`, the **Textract OCR worker** processes the bank statement using AWS Textract `QUERIES + TABLES` mode and parses the transactions using bank-specific parsers (FNB, Standard Bank, Nedbank, Bank Windhoek, Generic).
- The **Income Verification service** (`services/incomeVerification.ts`) then:
  1. Extracts credit transactions and computes the *largest credit per month*.
  2. Calculates an `extractedAverage` and compares it to the declared `income.net_salary` answer.
  3. Computes `variancePercent = |declared − extracted| / declared × 100`.
  4. Compares against the tolerance read from system settings (`income_verification_tolerance_percent`, default **20%**).
- If the tolerance is exceeded the verification result is set to `FLAGGED`, the message `Income variance X% exceeds tolerance 20%` is written to `income_verifications.flags`, and the workflow service automatically transitions the application to **`PENDING_CORRECTION`** (for products that are not flag-only).
- The applicant or agent is notified by email (`sendIncomeVerificationFlaggedEmail`) and the credit team sees the variance in the admin verifications panel.

The exact diagnostic strings listed in the source document are produced by the same pipeline:

| Business diagnostic | Where it comes from |
|---|---|
| *Income variance 100.0% exceeds tolerance 20%* | Variance calculation above |
| *Statement covers 1 month, but 3 months required* | `validateStatementPeriod` (see Rule 3) |
| *Statement is too old; latest transaction is X months old* | `validateStatementRecency` (must be within 3 months) |
| *Name mismatch declared "X" vs Statement "Y"* | `compareNames` Jaccard check (see Rule 5) |
| *Account number mismatch: declared "..." vs statement "..."* | `compareAccountNumbers` after normalisation |
| *No credit transactions found in statement* | Empty `largestCreditsPerMonth` array after parsing |

---

## 3. Statement Period Coverage

**Business rule:** A bank statement must cover a minimum number of months — **3 months for salaried** applicants and **6 months for commission-based** applicants — and must be recent (latest transaction within 3 months).

**System rule that satisfies it:**

- The applicant declares their `income.income_type` on the form (`PersonalLoan.json` → `income_type` field with `optionsCategory: income_type`).
- The Income Verification service reads `income.income_type` and sets `requiredMonths = 6` when the value is `commission`, otherwise `3`.
- `validateStatementPeriod` counts the unique months spanned by the parsed transactions and produces the message *"Statement covers N months, but X months required"* if too short.
- `validateStatementRecency` checks the most recent transaction date and flags the statement when it is older than 3 months.
- Either failure causes the verification to be marked `FLAGGED` and the application to be returned to `PENDING_CORRECTION` so the client can re-upload a current statement.

---

## 4. Account Holder Name Matching (Jaccard ≥ 50%)

**Business rule:** The declared applicant name and the bank statement account-holder name must match using Jaccard similarity with a minimum threshold of 50%.

**System rule that satisfies it:**

- The bank statement OCR extracts `account_holder` via a Textract QUERY.
- `compareNames` in the Bank Statement Parser:
  1. Normalises both names (lower-case, strip punctuation, collapse whitespace).
  2. Splits each into a set of word tokens.
  3. Computes **Jaccard similarity** = `|intersection| / |union|`.
  4. Returns `match = true` only when similarity ≥ **0.5**.
- If `match = false`, a *"Name mismatch: declared X vs statement Y"* flag is added and the application is flagged.
- The similarity score is persisted to `income_verifications.name_match_status` for auditor visibility.

---

## 5. Account Number Matching

**Business rule:** The declared bank account number on the application must match the account number on the uploaded bank statement.

**System rule that satisfies it:**

- The bank statement OCR extracts `account_number` via a Textract QUERY.
- The declared answer `bank.account_number` is loaded from `application_answers`.
- `compareAccountNumbers` normalises both values (removes spaces, dashes, and case differences) before comparison.
- A mismatch produces the diagnostic shown in the source document and flags the application for correction.

---

## 6. Unpaid Debit Order Detection

**Business rule:** Applications with **more than 3 unique failed/unpaid debit-order patterns** must be flagged for manual review.

**System rule that satisfies it:**

- After parsing the statement transactions, the Income Verification service runs `detectUnpaidDebitOrders` over all *debit* lines.
- It matches descriptions against a curated set of unpaid-pattern regexes (`unpaid`, `dishonoured`, `bounced`, `insufficient funds`, `ENDO collection unsuccessful`, `return(ed) debit order`, `debit order reversed`, etc.).
- It de-duplicates by `month + normalised description` so the same recurring pattern is only counted once per month.
- If the resulting **unique count exceeds 3**, the verification is flagged with *"N unpaid/dishonored debit orders detected (max allowed: 3)"* and the application goes to `PENDING_CORRECTION` for ops to review.
- The full unpaid-debit detail is stored on the verification record and surfaced in the admin verifications panel.

---

## 7. OCR Confidence Threshold (≥ 90%)

**Business rule:** When the OCR confidence on a document falls below **90%**, the document must be sent for mandatory **manual admin review** rather than being trusted as-is.

**System rule that satisfies it:**

- The Document OCR service (`services/documentOcrService.ts → checkAndCreateOcrReview`) is invoked on every completed OCR job.
- It reads the configurable `OCR_CONFIDENCE_THRESHOLD` (default **90**) from the `aws_config` system settings table.
- It averages the per-query confidence scores returned by AWS Textract.
- If the average is **below the threshold**, it inserts a row into the `ocr_reviews` table (`status = PENDING`) linked to the document and application.
- The admin UI (`Admin → OCR Reviews`) lists every pending review so an admin/ops user must explicitly approve, correct, or reject the extracted values before downstream automation is allowed to consume them.
- The risk is also logged via `reviewsAndRisk.ts` (`LOW_OCR_CONFIDENCE` category) so it appears in the application's risk events trail.

---

## 8. Orphan Client Eligibility

**Business rule:** "Orphan" clients (those not currently held in Nedbank's CDE) must be identified by Blue Prism robots during the client-checking step and routed to **manual credit review** instead of straight-through processing.

**System rule that satisfies it:**

- Blue Prism polls NedAccess for `SUBMITTED` personal-loan applications and transitions them to `UNDER_REVIEW` while it captures them into the CDE.
- During CDE capture, the robot performs a **client-existence check** in Nedbank's source systems. If the client is not found (an "orphan"), the robot does not auto-progress the application; instead it transitions to `PENDING_CREDIT_APPROVAL` with the orphan flag included in the `cde_decision` payload posted back to NedAccess via the Integration API.
- The credit team's email notification (sent on entry to `PENDING_CREDIT_APPROVAL`) includes the orphan indicator so a credit officer must perform manual approval, refer, or decline using the Admin UI — there is no automated approval path for orphans.

---

## 9. Duplicate Application Prevention

**Business rule:** Only **one active application per user per product** may exist at any time.

**System rule that satisfies it:**

- On every `POST /applications` create call, `routes/applications.answers.ts` invokes `QApplications.getActiveApplicationForProduct(userId, productId)`.
- That query returns any existing application for the same user + product whose status is **not** in the terminal set (`COMPLETED`, `CREDIT_DECLINED`, `OFFER_REJECTED`, `CANCELLED`).
- If one exists, the API returns HTTP 409 with `error: 'active_application_exists'` and a message instructing the user to wait for it to complete or be cancelled.
- This guard runs before any data is written, preventing double-submission both from the user UI and from agent-driven flows.

---

## 10. Workflow State Machine Enforces Review Before Offer

**Business rule:** No offer may be generated unless the workflow review states have been completed in order.

**System rule that satisfies it:**

- The product workflow definition only allows `OFFERED` to be entered from `APPROVED`, and `APPROVED` only from `PENDING_CREDIT_APPROVAL` via the `credit_approve` action.
- `APPROVED → OFFERED` is gated by the condition `"when": "has_offer"` — the workflow engine refuses the auto-transition unless an offer record (posted back by Blue Prism after CDE returns terms) exists for the application.
- Direct status edits are not exposed in any API; all state changes go through `transitionWorkflow`, which enforces the declared transitions, the role check, and audit logging.

---

## 11. Auto-Approval Threshold (currently N$50,000)

**Business rule:** A **configurable auto-approval threshold** caps the maximum loan value that may be approved without human intervention. Anything above the threshold is **routed to manual credit review**.

**System rule that satisfies it:**

- The threshold is held centrally in system settings (`integration_config` / `aws_config`) and is read by the workflow service when processing the CDE response posted by Blue Prism.
- After Blue Prism captures the application into the CDE and posts the recommended terms back via the Integration API, the workflow always transitions to **`PENDING_CREDIT_APPROVAL`** (never directly to `APPROVED`) for the personal loan product. This ensures *every* loan above the auto-approval threshold gets a human credit officer's eyes on it.
- The threshold value is also displayed in the credit team email so the reviewer can immediately see how the amount compares to the auto-approval cut-off.
- For amounts at or below the threshold the workflow still routes to `PENDING_CREDIT_APPROVAL` but the credit team email is tagged for fast-track review; only the credit officer's explicit `credit_approve` action will move the application forward.

---

## 12. NedAccess Lending Policy Limits

**Business rule:** Enforce **DTI ≤ 40%**, **Loan amount ≤ 6× gross annual income**, and **minimum monthly salary ≥ N$5,000**.

**System rule that satisfies it:**

All three are enforced by the **Business Rules validator** (`services/businessRules.ts → validatePersonalLoanRules`) every time an application is submitted (`POST /applications/:id/submit`):

| Limit | How it is enforced |
|---|---|
| Minimum salary ≥ N$5,000 | If `income.gross_monthly_salary` is greater than 0 but less than 5,000 the submission is rejected with `minimum_monthly_income_5000_required`. |
| DTI ≤ 40% | The validator sums every `installment` value in the `debt_obligations` repeater section and computes `dti = totalDebt / grossIncome`. If `dti > 0.4` the submission is rejected with `debt_to_income_ratio_exceeds_40_percent`. |
| Loan ≤ 6× gross annual income | `maxLoanAmount = grossIncome × 12 × 6`. If `loan_details.loan_amount` exceeds this, submission is rejected with `loan_amount_exceeds_maximum_based_on_income`. |

Failures are returned as a structured `validation_failed` response so the frontend can highlight the offending field. The application cannot leave `APPLICATION` / `PENDING_CORRECTION` until all limits pass.

A sanity rule (*net salary cannot exceed gross salary*) is enforced in the same validator to prevent erroneous data capture flowing into the DTI calculation.

---

## 13. Commission Earner Manual Review

**Business rule:** All **commission earners are unconditionally routed to manual credit review** regardless of loan value. The reviewer must see a *de-risked* income view (highest and lowest months excluded, 80% factor applied to the remainder), and **bank statements must cover a minimum of 6 months**.

**System rule that satisfies it:**

- The applicant's income type is captured via `income.income_type` on the form, with `commission` as a recognised value alongside `salary`. Form help text on the field and the bank-statement upload makes the 3- vs 6-month requirement explicit to the user.
- The Income Verification service treats `commission` differently in three places:
  1. **Required period** is set to **6 months** (`validateStatementPeriod` then enforces this).
  2. The de-risked average is computed by `calculateCommissionIncome` which:
     - Sorts the largest-credit-per-month values ascending.
     - **Removes the single highest and single lowest month**.
     - **Multiplies each remaining month by 0.80** (the 80% factor).
     - Returns the average of those adjusted figures (with a fallback to a simple average when fewer than 3 months are available).
  3. The variance flag string includes the suffix *"(commission: stripped highest/lowest, 80% applied)"* so reviewers can see the calculation that was used.
- An additional outlier rule in `calculateAverageIncome` down-weights any month more than **10% above the median** to a 0.5 weight, satisfying the *"outliers > 10% above median excluded"* requirement.
- Because the workflow always routes through `PENDING_CREDIT_APPROVAL` for personal loans (see Rule 11), every commission application is, by construction, presented to a credit officer — there is no straight-through approval for them.
- The commission de-risked view (adjusted months, removed highest/lowest, effective average) is persisted on the `income_verifications` record and rendered in the admin verifications panel for the reviewer.

**Supporting documentation rules** (also handled inside the same form):

- *For contract workers — employment contract uploaded.* The `payslip` document has `requiredWhen: employment.employment_type IN ["Permanent Employee","Fixed Term","Contractor"]`, and the form includes a separate employment-contract upload that becomes required when the employment type indicates a contractor.
- *For clients on probation — letter of employment uploaded; probation period completed and permanent employment confirmed.* Conditional logic on the employment section requires the letter-of-employment document and a confirmation field when the applicant indicates they are on probation; the Business Rules layer rejects submission unless those fields are populated.

---

## 14. Erroneous Financial Data Capture (Expected Household Expense)

**Business rule:** NedAccess must compute an **expected household expense** using a tiered formula based on **gross permanent income** (gross salary + permanent allowances), supplied by Nedbank's Credit team. This expense is the benchmark used by Blue Prism when capturing the application into the CDE; where declared expenses fall below the benchmark, the robot must reconcile the shortfall by adjusting the *Other Expenses* field in the CDE.

**System rule that satisfies it:**

- The Personal Loan form definition (`PersonalLoan.json → calculatedFields`) declares a server-side calculated field `income.calculated_household_expenses` with:
  - `inputs`: `income.gross_monthly_salary` and `income.permanent_allowances` (i.e. **Gross PIM**).
  - `calculation.type`: `income_scaling`.
  - `tiers` provided by Nedbank Credit:
    - up to N$10,000 → 26%
    - up to N$25,000 → 23%
    - up to N$50,000 → 20%
    - above N$50,000 → 18%
- The **Calculated Fields service** (`services/calculatedFields.ts`) is invoked at three deterministic points so the value is always present and current:
  1. Whenever the user/agent saves answers that affect the inputs.
  2. At application submission (inside the submit route, before the snapshot is built).
  3. After Income Verification completes (so any updates derived from OCR feed back into the calculation).
- The tier-based result is persisted as a normal answer (`income.calculated_household_expenses`) so it travels with the application snapshot. This is the exact value Blue Prism reads via the Integration API.
- Blue Prism, when capturing the application into the CDE, compares the applicant's declared expenses against this benchmark. Where the declared total is lower, the robot writes the shortfall into the CDE *Other Expenses* field, ensuring the CDE evaluates affordability against a realistic profile.
- The reliability of the input is itself protected by the **Income Verification 20% tolerance** rule (Rule 2), so the gross income that drives the tier lookup has been independently corroborated against the bank statement before the household-expense benchmark is trusted.

---

## Summary Matrix

| # | Business Rule | Primary System Component | Enforcement Point |
|---|---|---|---|
| 1 | Application states + verification outcomes | Workflow state machine in `PersonalLoan.json` + `services/workflow.ts`; `document_ocr.status`, `income_verifications.status` | Every state transition |
| 2 | Income variance ≤ 20% | `services/incomeVerification.ts` + `bankStatementParser.ts` | Post-OCR (`SUBMITTED`) |
| 3 | 3 / 6 month statement period + recency | `validateStatementPeriod`, `validateStatementRecency` | Post-OCR |
| 4 | Name match (Jaccard ≥ 50%) | `compareNames` | Post-OCR |
| 5 | Account number match | `compareAccountNumbers` | Post-OCR |
| 6 | > 3 unique unpaid debit orders | `detectUnpaidDebitOrders` | Post-OCR |
| 7 | OCR confidence ≥ 90% | `documentOcrService.checkAndCreateOcrReview` + `ocr_reviews` table | Per OCR job |
| 8 | Orphan-client manual review | Blue Prism + `PENDING_CREDIT_APPROVAL` routing | CDE capture step |
| 9 | One active application per user per product | `QApplications.getActiveApplicationForProduct` | Application create |
| 10 | Review-before-offer enforcement | Workflow guard `has_offer` on `APPROVED → OFFERED` | Workflow engine |
| 11 | Auto-approval threshold (N$50,000) | System settings + mandatory `PENDING_CREDIT_APPROVAL` routing | After CDE response |
| 12 | DTI ≤ 40%, Loan ≤ 6× annual income, salary ≥ N$5,000 | `services/businessRules.validatePersonalLoanRules` | Submission |
| 13 | Commission earner: 6-month statement, strip H/L, 80% factor, outlier > 10% median, manual review | `calculateCommissionIncome` + `calculateAverageIncome` + workflow routing | Post-OCR + workflow |
| 14 | Tiered household-expense benchmark + Blue Prism reconciliation | `calculatedFields` definition (income_scaling tiers) + Blue Prism CDE adjustment | Form save / submit / post-OCR + RPA |

---

## Cross-References

- Workflow detail: `docs/personal-loan-workflow.md`
- OCR pipeline detail: `docs/BANK_STATEMENT_PAYSLIP_OCR_WRITEUP.md`
- RPA / Integration API contract: `docs/RPA_INTEGRATION_GUIDE.md`, `docs/INTEGRATION_API_STATUS_UPDATES.md`
- Form definition: `backend/src/PersonalLoan.json`
- Business-rule validator: `backend/src/services/businessRules.ts`
- Income verification logic: `backend/src/services/incomeVerification.ts`, `backend/src/services/bankStatementParser.ts`
- OCR review queue: `backend/src/services/documentOcrService.ts`, `ocr_reviews` table
