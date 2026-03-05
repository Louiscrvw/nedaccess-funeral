# NNLA Funeral Cover — Full Functionality Write-Up

## 1. Product Overview

**Product Key:** `funeral_cover`
**Form Version:** 5
**Audience:** Agent-only (`userside: false`) — customers cannot access or fill the form directly. An agent fills the form on behalf of the client.
**Icon:** MUI `Favorite`

> **Note:** Two funeral cover products exist in the system:
> - `funeral_cover` — NNLA manual/CSV-based product (this document)
> - `funeral_cover_tcs` — Future Nedbank API-integrated product with an orchestrator for direct policy issuance; not yet fully deployed

---

## 2. Application Form Structure

The form has **13 sections**, several of which are conditional repeaters.

### Section 1: Plan Selection (`plan_selection`)

The agent selects one or more plan types (multiple can be active simultaneously):

| Field | Type | Condition |
|---|---|---|
| `individual_plan` | boolean (Option A) | — |
| `family_plan` | boolean (Option B) | — |
| `parents_plan` | boolean (Option C) | — |
| `extended_plan` | boolean (Option D) | — |
| `individual_cover` | dropdown `cover_amounts` | visible/required when `individual_plan = true` |
| `family_cover` | dropdown `cover_amounts` | visible/required when `family_plan = true` |
| `staff_application` | dropdown yes/no | always required |

**Cover Amount Options (standard plans):** N$5,000 / 10,000 / 15,000 / 20,000 / 30,000 / 40,000 *(2 policies)* / 50,000 *(2 policies)* / 60,000 *(2 policies)* / 75,000 *(3 policies)*

---

### Section 2: Financial Needs Analysis (`financial_needs`)

Three mandatory disclosure fields, all yes/no dropdowns:

| Field | Description |
|---|---|
| `product_explained` | Was the product explained to the client? |
| `have_dependents` | Does the client have dependants? |
| `can_afford` | Can the client afford the premium? |

---

### Section 3: Dependants Details (`dependants`) — Repeater

Visible when `declarations.have_dependents == "yes"`. Per entry:

| Field | Type | Validation |
|---|---|---|
| `first_name` | text | required, max 50 |
| `surname` | text | required, max 50 |
| `id_number` | text | required, 11-digit Namibian ID |
| `date_of_birth` | date | required |
| `relationship` | dropdown `dependant_relationships` | required |

---

### Section 4: Family Plan Members (`family_members`)

Visible when `family_plan = true`:

- `include_spouse` (boolean) → expands spouse fields: `initials`, `first_name`, `surname`, `id_passport` (pattern `^[0-9]{11}$`), `date_of_birth`
- `has_children` (boolean) → triggers the children repeater (Section 5)

---

### Section 5: Children Details (`children`) — Repeater (0–9 items)

Visible when `family_plan = true AND has_children = true`. Per child:

| Field | Type | Validation |
|---|---|---|
| `first_name` | text | required, max 50 |
| `surname` | text | required, max 50 |
| `id_number` | text | pattern `^[0-9]{11}$\|^[0-9]{13}$` (ID or birth cert) |
| `date_of_birth` | date | required, must be under 21 |
| `gender` | dropdown `gender` | required |

---

### Section 6: Parents Plan Details (`parents_details`)

Visible when `parents_plan = true`:

- `overall_cover_amount` (dropdown, required)
- Four parent groups — **Father, Mother, Father-in-Law, Mother-in-Law** — each with:
  - `include_*` (boolean)
  - `*_first_name`, `*_surname`
  - `*_id_number` (11-digit)
  - `*_date_of_birth`
  - `*_age_band` (dropdown `parent_age_bands`)

---

### Section 7: Extended Family Members (`extended_members`) — Repeater (1–4 items)

Visible when `extended_plan = true`. Per member:

| Field | Type | Notes |
|---|---|---|
| `first_name`, `surname` | text | required, max 50 |
| `id_number` | text | 11-digit, required |
| `date_of_birth` | date | required |
| `relationship` | dropdown `extended_family_relationships` | required |
| `gender` | dropdown | required |
| `cover_amount` | dropdown `cover_amounts_extended` | required |

**Extended Cover Amount Options:** N$5,000 / 10,000 / 15,000 / 20,000 / 40,000 *(2 policies)* / 60,000 *(3 policies)* / 75,000 *(4 policies)*

---

### Section 8: Beneficiary Details (`beneficiary`)

Always visible; all fields required:

| Field | Type |
|---|---|
| `relationship` | dropdown `beneficiary_relationships` |
| `id_number` | text, 11-digit |
| `surname` | text |
| `first_name` | text |
| `cell` | text |

---

### Section 9: Payment Options (`payment`)

All fields required:

| Field | Type |
|---|---|
| `account_holder` | text |
| `source_of_funds` | text |
| `bank` | dropdown `bank_name` |
| `branch` | dropdown `bank_branch` (dependent on bank) |
| `account_number` | text |
| `account_type` | dropdown `account_types` |
| `deduction_date` | dropdown `deduction_dates` |

---

### Section 10: Premium Summary (`premium_summary`) — Read-Only

Computed fields populated by the client-side calculator:

- `individual_premium`, `family_premium`
- `parents_premium`, `parents_premium_breakdown`
- `extended_premium`, `extended_premium_breakdown`
- `total_monthly_premium` *(required — must be calculated before submission)*

---

### Section 11: Policy Split Preview & Generated Policies

- `policy_split_preview` — shows total policy count and breakdown *(read-only preview)*
- `generated_policies` repeater — actual policy records:
  - `policy_number` (text, required)
  - `cover_amount` (numeric, read-only)
  - `plan_type` (text, read-only)
  - `policy_status` (dropdown `policy_status`)

---

### Section 12: Declaration (`declaration`)

| Field | Type | Notes |
|---|---|---|
| `correspondence` | dropdown | — |
| `confirm` | boolean | required |
| `date` | date | required |
| `signature` | signature pad (500×150) | `userside: true` — client signs |
| `signature_date` | date | read-only, auto-populated |

---

### Section 13: Consultant Details (`consultant`)

Pre-filled from agent profile:

| Field | Type | Notes |
|---|---|---|
| `consultant_name` | text | pre-filled |
| `staff_code` | text | pre-filled |
| `phone` | text | pre-filled |
| `email` | text | pre-filled |
| `namfisa_registered` | dropdown yes/no | required |
| `namfisa_license` | text | visible/required when `namfisa_registered = yes` |
| `consultant_signature` | signature pad (500×150) | required |
| `date` | date | required |

### Required Document

- `banking_details` — Proof of Banking Details (file upload, required)

---

## 3. Premium Calculation

**File:** `frontend/src/lib/funeralPremiumCalculator.ts`

Real-time client-side calculator (mirrored by backend service). Updates automatically as plan selections and cover amounts change.

**Policy Limits:**
- Max total cover per life: **N$75,000**
- Max per policy — standard plans: **N$30,000**
- Max per policy — extended plan: **N$20,000**

**Premium Rates:**

| Plan | Cover (N$) | Monthly Premium |
|---|---|---|
| Individual | 5,000–30,000 | N$19.50–117.00 |
| Family | 5,000–30,000 | N$26.00–156.00 |
| Parents (under 64) | 5,000–30,000 | N$27.50–165.00/parent |
| Parents (64–74) | 5,000–30,000 | N$63.50–381.00/parent |
| Extended (under 19) | 5,000–20,000 | N$18.00–78.00/member |
| Extended (20–64) | 5,000–20,000 | N$35.00–140.00/member |
| Extended (65–74) | 5,000–20,000 | N$64.00–256.00/member |

When cover exceeds the per-policy maximum it is **automatically split into multiple policies** (e.g., N$40,000 → 2×N$20,000). The `policy_split_preview` section shows the agent the expected policy count before finalisation.

---

## 4. Application Workflow

```
APPLICATION  →(submit)→  SUBMITTED  →(complete)→  COMPLETED
 (agent edits)           (ops/admin review)         (terminal)
```

### Step 1: Agent Creates Application

- Route: `POST /applications`
- Agent selects product `funeral_cover`
- Application created in state `DRAFT`; workflow instance initialised in state `APPLICATION`

### Step 2: Agent Fills the Form

- **Frontend:** `UnifiedApplicationFormPage.tsx` — section-by-section stepper
- Section/field visibility evaluated client-side via `useFormVisibility` hook and `evaluateCondition()` from `formConditions.ts`
- Premium updates in real time as selections change
- **Auto-saves:**
  - Scalar answers: `PATCH /applications/:id/answers`
  - Repeater/section data: `PUT /applications/:id/section/:sectionKey`
  - Documents: `POST /applications/:id/documents`
- Agent can leave and return; progress is preserved

### Step 3: Submission

**Route:** `POST /applications/:id/submit`
**Middleware chain:** `requireAuth → verifyApplicationStatus → skipKycForAgents → requireProfileComplete`

Submission process:
1. Validates application is in `DRAFT` / `APPLICATION` / `PENDING_CORRECTION`
2. Fetches form definition and collects all current answers
3. Runs `evaluateRequirements()` — form-level field validation (required fields, patterns, etc.)
4. Runs `validateBusinessRules('funeral_cover', data)` — see Section 7
5. Builds a `summary_snapshot` (JSON snapshot of all answers at time of submission)
6. Opens a **database transaction:**
   - Updates application status → `SUBMITTED`
   - Persists `status = "SUBMITTED"` as an answer key
   - Updates all `generated_policies[].policy_status` from `"draft"` → `"submitted"` atomically
   - Transitions workflow: `APPLICATION → SUBMITTED`
7. Commits transaction
8. Fires audit log: `application.submit`
9. Calls `generateSignatureDocuments()` — post-commit
10. Async: `attemptAutoTransition()` — checks if any auto-transition applies
11. Async: `queueSftpExport(applicationId)` — queues for SFTP delivery to external system

### Step 4: Ops/Admin Review (SUBMITTED state)

- Application visible in `SubmittedApplicationsPage`
- Available actions:
  - `GET /admin/applications/:id/full` — view full application details
  - `GET /admin/applications/:id/export/funeral-cover-csv` — export as CSV
  - `GET /admin/applications/:id/download/package` — download ZIP (CSV + all docs)
  - `POST /applications/:id/workflow/transition` — transition to `COMPLETED`

### Step 5: Completion

- Workflow transitions to `COMPLETED` (terminal — no further edits possible)
- Form fully locked

---

## 5. KYC Integration

**Route:** `backend/src/routes/agent-kyc.ts`
**Service:** `backend/src/services/agentKycService.ts`
**Frontend:** `AgentKycWizardPage.tsx`

KYC is **user-scoped** (tied to the client user account, not a specific application). A valid KYC session remains valid for approximately 90 days.

### KYC Flow

**Endpoint:** `POST /agents/kyc/run`

The agent captures in-person:

| Category | Fields |
|---|---|
| Identity | title, firstName, lastName, DOB, sex, nationality, idNumber, maritalStatus, qualificationLevel, residenceStatus |
| Documents | `ID_FRONT` and `ID_BACK` images (Namibian National ID only — `ID_CARD` type) |
| Compliance | hasMultipleCitizenships, hasTaxResidency, political exposure, source of funds |
| Address | postal and residential address fields |
| Employment | employer_name, occupation |

### KYC Data Storage

| Table | Contents |
|---|---|
| `identities` | Core identity data (name, ID number, DOB, gender, nationality, etc.) |
| `kyc_sessions` | Session status (`PASSED` / `FAILED`) |
| `kyc_documents` | Document references |
| `contact_details` | Email, mobile number |
| `addresses` | Postal and residential addresses |
| `employment_details` | Employer name, occupation |

### KYC and Submission

The `skipKycForAgents()` middleware is applied at submission — agents can bypass automated KYC checks. However, KYC data collected during the session is the **source of truth** for applicant fields in the CSV export (not form answers).

---

## 6. CSV Export

### Export Endpoints

| Endpoint | Access | Purpose |
|---|---|---|
| `GET /admin/applications/:id/export/funeral-cover-csv` | admin / ops | Single application → CSV |
| `GET /admin/applications/:id/download/package` | admin / ops | Single application → ZIP (CSV + all docs) |
| `GET /admin/applications/export/csv?product=funeral_cover&planType=standard\|extended` | admin / ops | Bulk export → CSV |

### Plan Type Split

The export is split by `planType` query parameter into two completely different schemas:

| `planType` | Covers |
|---|---|
| `standard` | Individual, Family, and Parents plans |
| `extended` | Extended Family plan only |

An application with `extended_plan = true` alongside another plan appears in the **extended** export only.

### One Row Per Policy

The bulk export produces **one row per generated policy**, not one row per application. An application with N$75,000 cover produces 3 rows.

---

### Standard CSV Format — 98 Columns

| Column Group | Source | Fields |
|---|---|---|
| Applicant (20 fields) | KYC `identities` + `contact_details` + `addresses` + `employment_details` | title, initials, first_name, last_name, id_number, DOB, gender, nationality, language *(hardcoded "ENGLISH")*, marital_status, mobile, email, 4× postal address fields, employer, occupation |
| Plan/Cover (4 fields) | form answers | plan_name, cover_amount_a, cover_amount_b, cover_amount_c |
| Spouse (4 fields) | form answers | initials, surname, first_name, id_number |
| Children (up to 9 × 4 = 36 fields) | form answers | per child: surname, first_name, id_number, DOB |
| Parents (16 fields) | form answers | per parent (×4): surname, first_name, id_number, age_band |
| Beneficiary (5 fields) | form answers | relationship, surname, first_name, id_number, DOB *(derived from ID number)* |
| Banking (6 fields) | form answers + `dropdown_values` lookup | bank_name, branch_name *(translated from code)*, branch_code, account_number, account_type, debit_date |
| Consultant (3 fields) | form answers | surname, first_name, staff_number |
| Premium/Payer (4 fields) | form answers | total_premium, premium_payer_name, premium_payer_id, source_of_funds |
| Policy (1 field) | `generated_policies` | policy_number |

---

### Extended CSV Format — 55 Columns

| Column Group | Source | Fields |
|---|---|---|
| Applicant (19 fields) | KYC tables | same as standard minus a few |
| Cover (1 field) | form answers | cover_amount |
| Extended Members (4 × 5 = 20 fields) | form answers | per member: relationship, surname, first_name, id_number, DOB |
| Banking (6 fields) | form answers + lookup | same as standard |
| Consultant (3 fields) | form answers | same as standard |
| Premium/Payer (4 fields) | form answers | same as standard |
| Metadata (2 fields) | — | date_captured, policy_number |

---

### Key Transformation Rules

- All text values converted to **UPPERCASE**
- PO Box normalized to `"P O BOX"` format
- `payment.branch` stores a branch **code** → translated to branch **name** at export time via `dropdown_values.bank_branch` lookup
- Beneficiary DOB derived from Namibian 11-digit ID number (format `YYMMDDXXXXX`)
- Initials derived from first name
- Language hardcoded to `"ENGLISH"`
- CSV file uses **UTF-8 BOM** (`\uFEFF`) for Excel compatibility

---

### Frontend Export UI

**Component:** `ExportCSVDropdown.tsx` (on Submitted Applications admin page)

For `funeral_cover` specifically, clicking export opens a dialog with:
- Plan type radio: **Standard** vs **Extended**
- Optional date range filter (from / to)

Calls `AdminApi.exportApplicationsCSV(productKey, agentId, fromDate, toDate, planType)`.

---

## 7. Business Rules (Submission Validation)

Applied via `validateFuneralCoverRules()` in `backend/src/services/businessRules.ts`:

| Rule | Detail |
|---|---|
| At least one plan selected | One of individual / family / parents / extended must be `true` |
| Individual cover required | If `individual_plan = true`, `individual_cover` must be set |
| Family cover required | If `family_plan = true`, `family_cover` must be set |
| Extended members required | If `extended_plan = true`, `extended_members` must be non-empty; each member must have `cover_amount`; at least one > 0 |
| Beneficiary required | Beneficiary section must be present in section answers |
| Age validation | If DOB provided, applicant must be 18–120 years old |

---

## 8. Database Tables

| Table | Purpose |
|---|---|
| `applications` | Core application records (id, user_id, product_id, status, summary_snapshot) |
| `application_answers` | Scalar field values (field_key → field_value JSON) |
| `application_section_answers` | Repeater/section data (section_key → section_data JSON) |
| `products` | Product catalogue |
| `form_definitions` | JSON form schemas per product version |
| `agent_form_definitions` | Agent-specific form schemas |
| `workflow_instances` | Current workflow state per application |
| `workflow_events` | Workflow transition audit trail |
| `identities` | KYC identity data (name, ID number, DOB, gender, nationality, etc.) |
| `contact_details` | Email, mobile number |
| `addresses` | Postal and residential addresses (`address_type = 'POSTAL'` / `'RESIDENTIAL'`) |
| `employment_details` | Employer name, occupation |
| `kyc_sessions` | KYC session status (PASSED / FAILED) |
| `kyc_documents` | KYC document records |
| `documents` | Application uploaded documents |
| `dropdown_values` | Lookup values including `bank_branch` code→name mapping |
| `lookups` | Form dropdown options |
| `audit_logs` | Full audit trail of all actions |

---

## 9. API Endpoint Reference

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `GET` | `/agent-forms` | agent / admin / ops | List form definitions |
| `GET` | `/agent-forms/:id` | agent / admin / ops | Get form definition |
| `POST` | `/applications` | auth | Create draft application |
| `PATCH` | `/applications/:id/answers` | auth | Save scalar field answers |
| `PUT` | `/applications/:id/section/:sectionKey` | auth | Save repeater/section data |
| `POST` | `/applications/:id/documents` | auth | Register uploaded document |
| `POST` | `/applications/:id/submit` | auth + KYC gate | Submit application |
| `GET` | `/applications/:id/workflow` | auth | Get current workflow state |
| `GET` | `/applications/:id/workflow/actions` | auth | Get available workflow actions |
| `POST` | `/applications/:id/workflow/transition` | auth | Transition workflow state |
| `GET` | `/admin/applications/:id/full` | admin / ops | Full application details |
| `GET` | `/admin/applications/:id/export/funeral-cover-csv` | admin / ops | Single app → CSV export |
| `GET` | `/admin/applications/:id/download/package` | admin / ops | Single app → ZIP (CSV + docs) |
| `GET` | `/admin/applications/export/csv?product=funeral_cover&planType=standard\|extended` | admin / ops | Bulk CSV export |
| `POST` | `/agents/kyc/run` | agent / admin / ops | Run agent KYC for client |

---

## 10. Key Architectural Notes

1. **KYC drives the CSV, not the form.** Applicant name, ID, DOB, gender, address, and employment in the exported CSV all come from the KYC identity tables — not from form answers. Form answers supply plan/cover/beneficiary/payment data.

2. **Two completely separate CSV schemas** exist — Standard (98 columns) and Extended (55 columns) — exported separately via the `planType` filter.

3. **Policy splitting is central to the data model.** Cover amounts above the per-policy cap are split into multiple policies stored in the `generated_policies` repeater. The bulk CSV export produces one row per policy.

4. **The declaration signature is customer-facing** (`userside: true`) despite the form being agent-only. The client physically signs the pad in the agent's presence.

5. **Branch lookup at export time.** The `payment.branch` field stores a branch code; the CSV export service translates this to a branch name using the `dropdown_values` table at export time.

6. **SFTP export is queued async** after submission via `queueSftpExport()`, delivering application data to an external system automatically after each successful submission.

7. **Two funeral cover products exist.** `funeral_cover` (this document — NNLA, manual CSV flow) and `funeral_cover_tcs` (future Nedbank API integration with direct policy issuance via `NedbankFuneralCoverOrchestrator`).
