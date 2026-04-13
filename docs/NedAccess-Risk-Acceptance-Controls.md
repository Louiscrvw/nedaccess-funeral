# NedAccess Platform — Automated Risk Controls & Checks

This document outlines all automated validations, checks, and risk controls implemented on the NedAccess customer onboarding and application processing platform.

---

## 1. Identity Verification (KYC)

### 1.1 Face Liveness Detection

- **Technology:** AWS Rekognition Face Liveness
- **Purpose:** Verifies the applicant is a live person (not a photo, video, or mask)
- **Pass criteria:** Liveness confidence >= 80% (configurable via `LIVENESS_CONFIDENCE_THRESHOLD`)
- **On fail:** KYC session marked as `FAILED`

### 1.2 Face Matching (Biometric Comparison)

- **Technology:** AWS Rekognition CompareFaces
- **Purpose:** Compares the applicant's selfie against their ID document photo
- **Comparisons performed:**
  - Selfie vs ID front
  - Selfie vs ID hold (person holding their ID)
  - Liveness reference image vs ID front
  - Liveness reference image vs ID hold
- **Pass criteria:** Face similarity >= 85% (`FACE_MATCH_THRESHOLD`)
- **Consistency check:** If max-min similarity across comparisons exceeds 30 percentage points, flagged as inconsistent
- **Aggregate pass:** At least 2 comparisons must pass, and no inconsistency detected

### 1.3 ID Document OCR & Validation

- **Technology:** AWS Textract (AnalyzeID + AnalyzeDocument)
- **Purpose:** Extracts identity data from ID front and back images
- **Data extracted:** Surname, given names, ID number, date of birth, gender, nationality
- **Validation rules:**
  - ID number must be present (length 8–16 characters)
  - Applicant age must be >= 16 years
  - Passport MRZ checksum validation (for passport submissions)
  - Document type detection (ID card, passport, driver's licence)
- **Confidence thresholds:**
  - ID front: minimum 70%
  - ID back: minimum 50%
  - Selfie: minimum 60%
  - ID hold: minimum 55%
- **Required patterns:** ID front must contain "SURNAME" and "FIRST NAME" text; ID back must contain "DATE OF BIRTH" and "GENDER"

### 1.4 Identity Data Cross-Validation

- **Purpose:** Compares OCR-extracted identity data against user-declared data
- **Fields compared:** ID number, date of birth, gender, first name, last name
- **Match criteria:** 100% exact match required on all compared fields (after normalization)
- **On mismatch:** KYC session fails; validation failure email sent to applicant

### 1.5 Duplicate Identity Detection

- **Purpose:** Checks if the same ID number is already linked to another user account
- **On match:** KYC session fails with `id_already_linked` error

### 1.6 Failed Attempt Monitoring

- **Purpose:** Tracks consecutive failed KYC attempts
- **Threshold:** >= 3 failed sessions in 24 hours triggers a risk flag
- **Daily limit:** Maximum 20 KYC session attempts per rolling 24-hour period

### 1.7 KYC Certificate

- **Purpose:** Generates a PDF KYC verification certificate upon successful verification
- **Validity:** 90 days (`KYC_VALIDITY_DAYS`)

### 1.8 Agent KYC (Manual Path)

- **Purpose:** Allows authorized agents to capture identity data on behalf of clients
- **Key difference:** No automated biometric or OCR verification — relies on agent attestation
- **Controls:** Agent identity recorded, documents attached, full audit trail maintained

---

## 2. Document Processing & OCR

### 2.1 Bank Statement Analysis

- **Technology:** AWS Textract (Queries + Tables)
- **Data extracted:** Bank name, account holder name, account number, all transactions (credits/debits)
- **Derived data:**
  - Monthly credits grouped by month
  - Largest credit per month (salary proxy)
  - Weighted average income (outliers > 10% above median weighted at 0.5)
  - Commission income calculation (drops highest/lowest months, applies 80% to remainder)
- **Validation checks:**
  - Statement must cover >= 3 months (salary) or 6 months (commission)
  - Latest transaction must be within the last 3 calendar months
  - Account holder name compared to identity (Jaccard similarity >= 50%)
  - Account number compared to declared bank details

### 2.2 Payslip Processing

- **Technology:** AWS Textract (Queries)
- **Data extracted:** Employer name, gross salary, net salary, deductions, allowances
- **Trigger state:** `UNDER_REVIEW` (Personal Loan) or `SUBMITTED` (Vehicle Finance)

### 2.3 Proof of Address

- **Technology:** AWS Textract (AnalyzeDocument — Forms & Tables)
- **Validation:** Document must be no older than 90 days (`ADDRESS_MAX_AGE_DAYS`)
- **Trigger state:** `SUBMITTED`

### 2.4 OCR Confidence Review

- **Threshold:** Average query confidence < 90% (`OCR_CONFIDENCE_THRESHOLD`) triggers mandatory manual admin review
- **Admin actions:** Approve, Reject, or Correct the extracted data

---

## 3. Income Verification

### 3.1 Automated Income Verification

- **Purpose:** Compares declared income against bank statement-derived income
- **Tolerance:** Variance must be within 20% (`INCOME_VERIFICATION_TOLERANCE_PERCENT`)
- **Checks performed:**
  - Declared net salary vs bank statement average credits
  - Identity name vs account holder name
  - Declared account number vs statement account number
  - Unpaid debit order detection (> 3 unique failed debit patterns triggers a flag)
- **On flag:** Application may auto-transition to `PENDING_CORRECTION`; verification flagged email sent

### 3.2 Calculated Household Expenses

- **Purpose:** Auto-calculates estimated household expenses based on gross permanent income
- **Formula (tiered):**

| Gross PIM (Salary + Permanent Allowances) | Rate |
|---|---|
| Up to N$10,000 | 26% |
| Up to N$25,000 | 23% |
| Up to N$50,000 | 20% |
| Over N$50,000 | 18% |

- **Input:** Gross monthly salary + permanent allowances only (excludes variable/non-recurring income)

---

## 4. Application Form Validation

### 4.1 Field-Level Validation

- All required fields must be completed (conditional on visibility rules)
- Agent-only fields (`userside: false`) excluded from user validation
- Repeater sections respect `required` and `minItems` properties
- `visibleWhen` / `requiredWhen` conditional logic evaluated per field

### 4.2 Document Validation

- Required documents must be uploaded
- MIME type validation against allowed types
- File size validation against `maxSizeMB` limit
- Proof of address: age <= 90 days
- Bank statement: coverage >= 89 days

### 4.3 Business Rules (at submission)

- Age: must be 18–120 years
- Gross monthly salary: must be >= N$5,000 (when provided)
- Net salary must be <= gross salary
- Debt-to-income ratio: must be <= 40%
- Loan amount: must be <= 6x gross annual income

### 4.4 Duplicate Application Prevention

- One active application per user per product (terminal states excluded)
- One draft per agent+client+product combination
- Double-submit prevention (idempotency)

---

## 5. Consent Management

### 5.1 Consents Captured

- **Privacy policy acceptance** — at registration
- **Cookie consent** — essential cookies
- **Third-party AWS consent** — biometric/cloud processing
- **Biometric consent** — required before KYC processing
- **Credit bureau consent** — required at loan application submission
- **Information consent** — required at loan application submission

### 5.2 Consent Controls

- All consents recorded with version, timestamp, IP address, and user agent
- Users can withdraw consent via data subject rights API
- Withdrawal recorded with timestamp (original consent retained for audit)

---

## 6. Security Controls

### 6.1 Authentication

- JWT-based authentication with httpOnly cookies (access + refresh tokens)
- Absolute session timeout: 5 days
- Token revocation on logout/deletion
- Dual-key JWT rotation support (seamless key changeover)

### 6.2 Brute Force Protection

- **Account lockout:** 5 failed login attempts in 15 minutes triggers 15-minute lockout
- **Rate limiting:**
  - Global: 300 requests/minute/IP
  - Login: 10 attempts/minute/IP
  - Integration API: 100 requests/15 minutes
- **Anti-enumeration:** Registration returns identical response for existing vs new accounts

### 6.3 CSRF Protection

- Cookie-based CSRF tokens for state-changing requests
- Exempt for API key and Bearer token authenticated requests

### 6.4 Encryption at Rest

- **Secrets:** AES-256-GCM (`SECRETS_ENC_KEY`)
- **API configuration secrets:** AES-256-GCM (`CONFIG_ENCRYPTION_KEY`)
- **Document file paths:** Encrypted (`FILE_PATH_ENC_KEY`)

### 6.5 API Key Security

- SHA-256 hashed storage (keys never stored in plaintext)
- Timing-safe comparison to prevent timing attacks
- Scoped permissions per key
- Last-used tracking

---

## 7. Audit Trail

### 7.1 Compliance Audit Log

- All significant actions persisted to dedicated audit database
- Captured: actor ID, action, resource type/ID, IP address, metadata
- **PII sanitization:** Email, phone, ID numbers, names, addresses automatically stripped from stored metadata

### 7.2 Document Access Logging

- Every document view/download logged with user ID, method, success/denied status, API key ID

### 7.3 Security Event Logging

- Authentication failures, forbidden access attempts, rate limit violations, CSRF failures

### 7.4 Integration API Logging

- All API key requests logged with hashed IP, sanitized path, scope, status, timing

---

## 8. Data Protection (POPIA/GDPR)

### 8.1 Right to Access / Portability

- Data export API providing JSON export of all user data
- Includes: profile, consents, applications, KYC data

### 8.2 Right to Erasure

- Soft delete with full PII anonymization
- Scrubs: email, phone, identity details, addresses, employment, contact details
- Deletes: KYC documents from S3, user consents
- Revokes all active tokens
- Blocked if user has active (non-terminal) applications

### 8.3 Data Retention

- KYC sessions cleaned up after expiry
- Expired email verification tokens purged
- Data access summary maintained with retention cleanup

---

## 9. Workflow Controls

### 9.1 State Machine

- Product-specific workflow definitions (JSON-driven)
- Role-based editability per state (`editableBy`)
- Conditional transitions (`when` clauses, e.g., `has_offer` for auto-transition to OFFERED)
- Terminal states prevent further modification: `COMPLETED`, `CREDIT_DECLINED`, `OFFER_REJECTED`, `CANCELLED`

### 9.2 Risk Events (Manual)

- Admin API supports recording risk events: `WATCHLIST_MATCH`, `PEP_IDENTIFIED`, `DUPLICATE_IDENTITY`, `FAILED_ATTEMPTS`, `MANUAL_ESCALATION`
- PEP/sanctions screening events are recorded manually by operations staff

---

## 10. Controls Not Yet Automated

For completeness, the following processes are currently manual or external:

| Control | Current State |
|---|---|
| **Credit bureau checks** | Consent captured; no automated bureau API integration |
| **PEP/sanctions screening** | Data model exists; screening performed manually by operations |
| **Affordability assessment** | Calculated fields are informational; final credit decision is human |
| **Agent KYC** | Relies on agent attestation, not biometric verification |

---

*Document generated from NedAccess codebase analysis — April 2026*
