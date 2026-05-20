# NedAccess — Data Flow & Privacy Architecture

> Compiled from codebase analysis for diagram preparation and compliance review.  
> Questions answered in order as posed. Where something is **unknown from code alone** (i.e. requires infrastructure/DBA input), this is stated explicitly.

---

## 1. Data Flows Covered

All of the following exist and are implemented in the codebase:

| Flow | Status |
|---|---|
| User registration / onboarding | ✅ Fully implemented |
| KYC document upload & verification | ✅ Fully implemented (AWS Textract + Rekognition + Amplify Liveness) |
| Application form submission | ✅ Fully implemented |
| SFTP export to third parties | ✅ Fully implemented (Bull queue → CSV+ZIP → SFTP) |
| Nedbank Funeral Insurance API calls | ✅ Fully implemented |
| POPIA data subject rights (export, erasure) | ✅ Fully implemented |

### Key Data Flow Paths

```
Registration:
  Browser → Nginx (TLS) → Express /auth/register
    → users table (bcrypt hash, email, phone)
    → email_verification_tokens table
    → Notifications API (verification email)

KYC:
  Browser → Nginx (TLS) → Express /kyc/*
    → kyc_sessions table (session created)
    → kyc_documents table (file stored: local /storage OR S3)
    → AWS Textract (raw ID image bytes sent over HTTPS)
    → document_ocr table (extracted text/KV pairs)
    → identities table (parsed name, DOB, ID number)
    → AWS Rekognition (raw selfie + ID image bytes over HTTPS)
    → selfie_comparisons table (similarity scores, NOT raw images)
    → kyc_sessions.status = PASSED/FAILED/PENDING_REVIEW

  Liveness path:
  Browser → Nginx (TLS) → Express /kyc/liveness/start
    → liveness_verifications table (aws_session_id)
    → AWS STS (temporary credentials issued to frontend)
    → Browser → AWS Amplify Liveness (direct, NOT via Express)
    → AWS Rekognition Liveness (AWS-managed)
    → Express /kyc/liveness/result
    → liveness_verifications table updated

Application Form Submission:
  Browser → Nginx (TLS) → Express /applications/*
    → applications table (status, product, user FK)
    → application_answers table (field_key / field_value pairs)
    → application_section_answers table (section JSON blobs)
    → application_documents table (payslips, bank statements)
    → document_ocr table (Textract results via OCR job queue)
    → income_verifications table (bank statement analysis)
    → workflow_instances table (state machine)
  On approval/submit trigger:
    → Bull queue → sftpExportProcessor → ApplicationExportService
    → SftpService → CSV + ZIP assembled in OS tmpdir
    → Uploaded to configured SFTP server
    → tmpdir deleted immediately after upload

Nedbank Funeral API:
  Express → payloadTemplateResolver (merges DB data into template)
    → funeralInsuranceService → HTTPS POST to Nedbank QA/PROD endpoint
    → Response logged in external_api_call_logs (logs DB, PII masked)

POPIA Data Subject Rights:
  Browser → /data-subject-rights/export → dataExportService
    → Gathers: users, identities, contact_details, addresses,
               employment_details, kyc_sessions, applications,
               user_consents, audit_log entries
    → Written to OS tmpdir as JSON (24hr expiry)
    → User notified by email with download link

  Browser → /data-subject-rights/delete → dataDeletionService
    → softDeleteUser() (full transaction):
        users: email anonymised, phone NULLed, deleted_at set
        identities: id_number NULLed, names set to DELETED/USER
        contact_details: row deleted
        addresses: street/unit/building NULLed, city/region kept
        employment_details: employer/occupation/income NULLed
        kyc_documents: S3 objects deleted, DB rows deleted
        kyc_sessions: doc FK refs NULLed
        application_answers: PII field values NULLed
        user_consents: rows deleted
        revoked_tokens: all user tokens revoked immediately
    → user_deletion_history: original email/phone stored (for restore)
    → hardDeleteExpiredUsers(): runs on schedule, 180 days post
      soft-delete permanently deletes the users row
```

---

## 2. PII Data at Rest

### Where PII Sits

| Database | Tables with PII | PII Fields |
|---|---|---|
| `nedaccess` (OPS) | `users` | email, cell_phone, password_hash |
| | `identities` | id_number, first_name, last_name, middle_name, DOB, sex, nationality |
| | `contact_details` | mobile_number, email, comms consent flags |
| | `addresses` | full address (street, suburb, city, postal code) |
| | `employment_details` | employer_name, occupation, monthly income |
| | `application_answers` | ALL form answers (income, beneficiary IDs, bank account numbers, etc.) |
| | `kyc_documents` | file_path (pointer to S3 or local disk — ID scans, selfies) |
| | `sftp_configurations` | SFTP password / private_key (AES-256-GCM encrypted via `sealSecret`) |
| `nedaccess_logs` (LOGS) | `audit_log` | actor_id, IP address, action, meta (PII-scrubbed by sanitizeMeta) |
| | `external_api_call_logs` | request/response bodies (PII masked by piiMasking.ts before write) |

### Encryption at Rest — Known from Code

| Layer | What the Code Confirms |
|---|---|
| **SQL Server TDE** | **Unknown from code.** The TypeORM connection uses `encrypt: true, trustServerCertificate: true`. This enforces TLS on the wire to SQL Server but does **not** tell us whether TDE is enabled at the SQL Server level. This requires DBA/infrastructure confirmation. |
| **SFTP credentials** | AES-256-GCM encrypted via `secrets.ts` (`sealSecret`/`openSecret`). Key derived from `SECRETS_ENC_KEY` env var using SHA-256. Stored as ciphertext in `sftp_configurations.password` / `private_key`. |
| **File path encryption** | `FILE_PATH_ENC_KEY` is configurable but usage in storage layer is optional and environment-dependent. Needs verification per deployment. |
| **S3 objects (KYC docs)** | Uploaded with `PutObjectCommand` — **no `ServerSideEncryption` parameter is set in the upload call** (`s3Lifecycle.ts`). Whether SSE-S3 or SSE-KMS is active depends on the S3 bucket's default encryption policy (set in AWS console), not in code. Requires AWS console verification. |
| **Local disk storage** | If `STORAGE_ROOT` is used (non-S3 mode), KYC document files sit unencrypted on the application server's filesystem. OS-level disk encryption (BitLocker / LUKS) is a KrugerNet infrastructure question. |

### SQL Server Instance Location — Unknown from Code

The code connects to `OPS_DB_HOST` and `LOGS_DB_HOST` environment variables. Whether these are:
- On the same KrugerNet machine as the Express process, or
- On dedicated/separate database servers

...is an infrastructure question that cannot be determined from the codebase.

---

## 3. PII in Transit — TLS

### What the Code Confirms

| Hop | TLS Status from Code |
|---|---|
| **Browser → Nginx** | TLS/HTTPS terminated at Nginx (inferred from production URL `https://nedaccess.today.com.na` and `CSRF_COOKIE_SECURE: true` in production). Express itself has `USE_HTTPS` / `SSL_KEY_PATH` / `SSL_CERT_PATH` env vars configured, but in production Nginx acts as the TLS terminator. |
| **Nginx → Express** | Plain HTTP (localhost proxy). Traffic does not leave the machine. |
| **Express → SQL Server (OPS)** | TLS enforced: `encrypt: true` in TypeORM config for both `typeorm.ops.ts` and `typeorm.logs.ts`. `trustServerCertificate: true` means the SQL Server cert is NOT verified (self-signed is accepted). |
| **Express → AWS Textract** | AWS SDK uses HTTPS by default. No override of the endpoint or protocol detected. Raw ID document image bytes are sent over TLS. |
| **Express → AWS Rekognition** | Same — AWS SDK HTTPS by default. Raw selfie + ID image bytes sent over TLS. |
| **Browser → AWS Amplify Liveness (direct)** | AWS Amplify enforces HTTPS. STS temporary credentials are issued with a short TTL (15 min, configurable `LIVENESS_CREDS_TTL_MIN`). |
| **Express → Nedbank API** | HTTPS — Nedbank's endpoint is an external HTTPS URL stored in `api_configurations`. |
| **Express → SFTP server** | SFTP over SSH (encrypted transport by protocol). Password or private key, both supported. |
| **Express → Notifications API (email)** | HTTPS — the Notifications API URL is stored in `notification_providers` table. |

### Gap: SQL Server Certificate Verification

`trustServerCertificate: true` means the Express process will connect even if the SQL Server's TLS certificate is self-signed or expired. In a KrugerNet internal network this is likely acceptable but is worth noting for compliance documentation.

---

## 4. AWS — Where PII Lands

### S3

| Bucket | Purpose | PII Content | Lifecycle |
|---|---|---|---|
| `AWS_TEXTRACT_S3_BUCKET` | Temporary staging for Textract async processing | Raw payslip / bank statement scans | Tagged `AutoCleanup=true`, 7-day expiry tag set on upload. Deleted explicitly after Textract completes (`cleanupProcessedDocument()`). `AWS_TEXTRACT_CLEANUP_ENABLED` env flag (defaults `true`). |
| `LIVENESS_S3_BUCKET` | AWS Amplify Liveness reference frames | Biometric (face) data | AWS-managed by Rekognition Face Liveness. Not explicitly deleted by application code — deletion is AWS's responsibility for this service. |
| KYC documents (longterm) | Persistent KYC doc storage | ID scans, selfies | S3 path stored in `kyc_documents.file_path`. Explicitly deleted during `softDeleteUser()` via `DeleteObjectCommand`. |

**Bucket Policies / Encryption:** No bucket policy or `ServerSideEncryption` parameter is set in the upload calls in the application code. Whether SSE-S3 or SSE-KMS is enforced at the bucket level must be confirmed in the AWS console. IAM-only access (no public bucket ACLs) should be confirmed similarly.

### Textract

- Receives raw document bytes (payslips, bank statements, ID scans) over HTTPS.
- Documents are sent in **synchronous mode** (Bytes inline) for smaller files, and via S3 key for async jobs.
- Textract returns structured text / key-value pairs; raw Textract JSON stored in `document_ocr.kv_pairs`.
- AWS processes data under its Data Processing Agreement; no data is retained by AWS Textract beyond request processing.

### Rekognition

- Receives raw image bytes (selfie photos, ID card images) for `CompareFaces` and `DetectFaces` calls.
- **After each call, image bytes are zeroed in memory** (`bytes.fill(0)` — see `rekognition.ts`).
- Results (similarity score, confidence) stored in `selfie_comparisons`; raw images are **not** stored in the database.
- AWS processes data under its DPA; Rekognition does not persist images unless Rekognition Collections are used (not used here for document KYC).

---

## 5. SFTP Exports

### What PII Is in the Export

The SFTP export format depends on the product. For **Funeral Cover TCS / Funeral Fixed** products, the export uses a fixed 131-column CSV schema:

| Column Group | Fields Included |
|---|---|
| Identity (28 cols) | title, first/middle/last name, DOB, sex, nationality, place/country of birth, residence status, marital status, spouse details (name, ID, DOB), qualification, citizenship flags, ID type, **ID number**, CIS number, passport details |
| Residential address (12 cols) | unit, building, street no/name, address lines 1–2, suburb, city, region, postal code, country |
| Postal address (12 cols) | Same fields as residential |
| Employment (14 cols) | status, income sources, occupation, designation, employer name, income frequency, **total monthly income**, community of property flag, source-of-funds flags |
| Answers — flat (32 cols) | Cover plan, self cover amount, beneficiary details (name, DOB, **ID number**, relationship), **bank account number**, bank name, branch, account type, deduction date, premium amounts, T&C acceptance |
| Answers — section-scoped (33 cols) | Dependant details (name, DOB, relationship, cover amount), extended cover options |

**This is a highly sensitive export — it contains full identity, financial, and biometric-adjacent data.**

For **generic products**, the export includes: `application_id`, `status`, `client_email`, `client_phone`, `submitted_at`, and all form answer fields.

### SFTP Connection Security

- Transport: SFTP over SSH (always encrypted).
- Authentication: password OR private key (operator's choice per `sftp_configurations` row).
- Credentials: stored AES-256-GCM encrypted in `sftp_configurations` table.
- Connection retries: configurable max attempts and interval (default 6 attempts, 10 min interval).
- Export files are assembled in a **randomised OS temp directory** and deleted immediately after upload.
- A ZIP of attached application documents is included alongside the CSV.

**Gap:** No additional at-rest encryption is applied to the CSV/ZIP files in the temp directory before upload. The files exist unencrypted in tmpdir for the duration of the upload operation (typically seconds).

---

## 6. Access Controls

### Application-Level Role System

| Role | Access |
|---|---|
| `user` | Own profile, own applications, own KYC |
| `agent` | Own profile + assigned client KYC + agent applications |
| `ops` | Read-only access to applications within authorised product scope (set in `user_product_access`) |
| `admin` | Full platform access |

### Network-Level Controls — Unknown from Code

The following **cannot be determined from the codebase** and require infrastructure confirmation:

- Whether the Express API port (default 3000) is firewalled to only accept connections from Nginx (localhost / 127.0.0.1).
- Whether SQL Server port 1433 is firewalled to only accept connections from the Express process IP.
- Whether the KrugerNet machines have network-level access controls (firewall rules, VPC/VLAN segmentation, etc.).

### What the Code Does Enforce

| Control | Implementation |
|---|---|
| JWT verification on all authenticated routes | `requireAuth` middleware, token revocation check on every request |
| Absolute session expiry | 5-day hard limit regardless of refresh activity |
| Account lockout | 5 failed logins → 15-minute lockout (configurable) |
| CSRF protection | `csurf` middleware; XSRF-TOKEN cookie; interceptor on all state-changing requests |
| Rate limiting | Per-route rate limiting on auth endpoints |
| Integration API token scoping | `INTEGRATION_TOKENS` env with per-token scope lists |
| OPS product scoping | `user_product_access` table; OPS users cannot see data outside their authorised products |
| Admin token for registration | `ADMIN_REGISTRATION_TOKEN` required to register admin accounts |

---

## 7. Audit and Breach Detection

### Audit Logging

| Mechanism | Location | What Is Logged |
|---|---|---|
| `audit_log` table (logs DB) | `nedaccess_logs` database | Actor, action, resource type/ID, application ID, IP, timestamp. PII is scrubbed from `meta` by `sanitizeMeta()` before write — email, phone, ID number, address fields are stripped by key-name regex and value heuristics. |
| `security_events` table | OPS database | Auth failures, lockouts, privilege escalation attempts, token events, OTP failures, rate limit breaches |
| `external_api_call_logs` table | logs DB | All Nedbank API calls with request/response bodies; PII masked by `piiMasking.ts` before storage |

### Security Events Tracked (from `securityLogger.ts`)

- `auth.login.failed` / `auth.login.success` / `auth.logout`
- `authz.unauthorized` / `authz.forbidden` / `authz.privilege_escalation`
- `account.locked` / `account.unlocked`
- `account.password_reset.*` / `account.password.changed`
- `token.revoked` / `token.expired` / `token.invalid` / `token.refresh.failed`
- `auth.otp.failed`
- `rate_limit.exceeded`
- `suspicious.multiple_failed_logins` (logged at ≥5 attempts in 15-min window)
- `suspicious.unusual_access` / `suspicious.enumeration`
- `data_subject_rights.account_deleted` / `data_subject_rights.export_requested`

### Gaps — Cannot Be Determined from Code

| Item | Status |
|---|---|
| **Database-level auditing** (SQL Server Audit / Extended Events) | Unknown — requires DBA confirmation |
| **Intrusion detection / IDS** | Unknown — requires infrastructure confirmation |
| **Log shipping / SIEM** | Unknown — the structured logger (`logger.ts`) outputs to stdout/file; whether those logs are shipped to a SIEM (Splunk, Elastic, etc.) is a deployment configuration question |
| **CloudWatch** | `AWS_CLOUDWATCH_ENABLED` env flag exists (default `false`). Not confirmed as enabled in production. |
| **Alerting on suspicious events** | No in-process alerting (e.g. PagerDuty, email on lockout) is wired in the code. Events are written to DB and logs only. |

---

## 8. POPIA Compliance

### Data Retention Policy — What the Code Implements

| Data Category | Retention Implemented |
|---|---|
| **Unverified users** (email not confirmed) | Auto-deleted after **24 hours** by `cleanupUnverifiedUsers()` (scheduled job) |
| **Old KYC sessions** (PASSED/FAILED/REJECTED) | Auto-deleted after **90 days** by `cleanupOldKycAndTokens()` (configurable `maxKycAgeDays`) |
| **Revoked/expired tokens** | Periodic cleanup via `revokedTokensCleanup` |
| **Soft-deleted users** | PII anonymised immediately on deletion; hard-deleted (row removed) after **180 days** by `hardDeleteExpiredUsers()` |
| **Data export files** | Expire after **24 hours**; stored in OS tmpdir |
| **SFTP temp files** | Deleted immediately after upload (within the same request) |
| **Textract S3 staging files** | 7-day S3 lifecycle tag; also explicitly deleted after OCR job completes |

**Gap:** No formal policy document is codified. The above are the actual retention periods implemented in the scheduled jobs. If POPIA requires a longer or different retention period for specific categories (e.g. completed loan applications), this is not reflected in automated cleanup.

### Right to Erasure / Account Deletion

A full POPIA-compliant erasure flow is implemented:

**`POST /data-subject-rights/delete`** → `softDeleteUser()`:

1. Blocks deletion if active applications exist.
2. Records original email/phone in `user_deletion_history` (for restoration).
3. Anonymises `users` row: email → `deleted_user_<id>@deleted.local`, phone → NULL.
4. Anonymises `identities`: id_number → NULL, names → DELETED/USER.
5. Deletes `contact_details` row entirely.
6. Anonymises `addresses`: street/unit/building → NULL (city/region kept for aggregate stats).
7. Anonymises `employment_details`: employer/occupation/income → NULL.
8. Deletes KYC documents from **both S3 and the database**.
9. NULLs document FK references on `kyc_sessions`.
10. NULLs PII-keyed values in `application_answers` (email, phone, name, id_number fields).
11. Deletes `user_consents` rows.
12. Revokes all active JWT tokens immediately.
13. Sends deletion confirmation email to user (before anonymisation).
14. Logs to `audit_log` with action `data_subject_rights.account_deleted`.

**`hardDeleteExpiredUsers()`** (scheduled, 180-day trigger): Permanently deletes the anonymised `users` row. `user_deletion_history` record is marked `hard_deleted_at` but the history row itself is retained for compliance audit purposes.

**Gaps in the erasure flow:**

| Item | Gap |
|---|---|
| `application_answers` | Only fields matching `%email%`, `%phone%`, `%name%`, `%id_number%` are NULLed. Other PII fields (bank account number, beneficiary details, income figures) remain in the answers table. |
| `audit_log` | Not purged on user deletion (intentional — kept for forensics). PII in `meta` is pre-scrubbed but `actor_id` and `resource_id` retain the numeric user ID. |
| `income_verifications` | Not touched by erasure. May contain `declared_name`, `extracted_name`, income figures. |
| `document_ocr` | Not touched by erasure. Contains raw Textract output from payslips/bank statements which may include PII. |
| `sftp_exports` | Export records (CSV filename, remote path) retained. Actual CSV files are on the third-party SFTP server — NedAccess cannot delete those. |

### Right to Data Portability

**`POST /data-subject-rights/export`** → `generateUserDataExport()`:

Exports to a single JSON file containing:
- User profile (users table)
- Identity data (identities)
- Contact details
- Addresses (all)
- Employment details
- KYC sessions (metadata, not documents)
- Applications (all, with answers)
- Consent history (user_consents)

File is written to OS tmpdir, available for 24 hours via authenticated download endpoint. After 24 hours, marked `EXPIRED`. Export is audited in `audit_log`.

### Consent Management

`user_consents` table tracks:
- Consent type (e.g. `privacy_policy`, `terms_of_service`, `aws_consent`)
- Version
- IP address and user-agent at time of consent
- `withdrawn_at` for opt-out tracking

Endpoints at `/data-subject-rights/consents` allow users to view, grant, and withdraw specific consents.

---

## Summary of Key Unknowns Requiring Infrastructure/DBA Input

| Question | What Needs Confirming |
|---|---|
| SQL Server TDE | Is TDE (Transparent Data Encryption) enabled on `nedaccess` and `nedaccess_logs` databases? |
| SQL Server location | Are the DB instances on the same KrugerNet machines or separate DB servers? |
| S3 bucket encryption | Are the S3 buckets configured with SSE-S3 or SSE-KMS default encryption? Are public ACLs blocked? |
| S3 liveness bucket | Who is responsible for deleting Rekognition Liveness reference images from S3? AWS or application? |
| Network firewalling | Is Express port 3000 firewalled to Nginx only? Is SQL Server port 1433 firewalled to Express only? |
| Local disk encryption | If `STORAGE_ROOT` (local disk) is used, is OS-level disk encryption active? |
| SQL Server cert validity | `trustServerCertificate: true` accepts self-signed/expired certs. Is the SQL Server cert valid and within expiry? |
| Log shipping / SIEM | Are application logs (stdout) shipped to a SIEM or monitoring platform? |
| DB-level auditing | Is SQL Server Audit or Extended Events configured? |
| CloudWatch | Is `AWS_CLOUDWATCH_ENABLED` set to `true` in production? |
| SFTP server at-rest encryption | Is the receiving SFTP server's storage encrypted at rest? |
