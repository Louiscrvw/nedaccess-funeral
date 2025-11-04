## NedAccess Backend – Frontend Handoff Guide

This document gives a practical, end‑to‑end view of the backend so a frontend agent can immediately begin building the UI and API integrations.

### Base URL and Auth
- Base URL: `{{baseUrl}}` (local default: `http://localhost:3000`)
- Login to obtain httpOnly cookie `accessToken` or set a Bearer token.
  - POST `/auth/login` body: `{ email, password, authSource: 'local' | 'paytoday' }`
  - POST `/auth/register` body: `{ email, password, role }` (admin/ops require `ADMIN_REGISTRATION_TOKEN`).
    - Roles: `user`, `agent`, `admin`, `ops`
- Auth accepted in two ways on protected routes:
  - Cookie: httpOnly `accessToken` set by `/auth/login`.
  - Header: `Authorization: Bearer <token>`.
- Dev fallback (optional): headers `X-User-Id` and `X-User-Roles` if `AUTH_ALLOW_USER_IDS` is configured.

### Ownership and Roles
- Many routes are scoped by application and require the caller to be the owner or have an elevated role.
- Ownership guard: middleware ensures `req.user.id` matches the application `user_id`.
- Elevated role examples: `agent`, `ops`, `admin` (see endpoint notes below).
- **Agent Role**: Agents can act on behalf of any user for applications, KYC, and FATCA processes. They bypass KYC requirements and can complete forms for clients.

### Products and Forms
- GET `/forms/:productKey` → returns the active form JSON for a given product.
- Alias: GET `/products/:key/form` → same as above.

### Applications – Core Flow
1) Create an application (owned by the current user)
   - POST `/applications`
   - Body: `{ productKey: string }` or `{ productId: number }`
   - Response: `{ id, status: 'DRAFT' }`

2) Provide answers (scalar fields)
   - PATCH `/applications/:id/answers`
   - Body: `{ answers: Record<dotPath, value> }` (validated against form)
   - Response: `{ updated: string[] }`

3) Provide section payloads (group or repeater)
   - PUT `/applications/:id/section/:sectionKey`
   - Body: `{ data: object | object[] }`
   - Response: `{ ok: true, itemsCount }`

4) Register documents (metadata only)
   - POST `/applications/:id/documents`
   - Body (local): `{ docKey, filePath, mimeType, sizeBytes }`
   - Body (S3): `{ docKey, s3: { bucket, key }, mimeType, sizeBytes }`
   - Response: `{ ok: true }`
   - docKey values come from the form’s `documents` config (e.g., `payslip`, `bank_statement`, `address_proof`).

5) Analyze documents (OCR + parsing)
   - Payslip: POST `/applications/:id/payslip/analyze` body `{ applicationDocumentId }`
     - Response: `{ ok: true, extracted, confidence, mode }`
   - Bank statement: POST `/applications/:id/bank-statement/analyze` body `{ applicationDocumentId }`
     - Response: `{ ok: true, extracted, mode }`
   - Address proof: POST `/applications/:id/address-proof/analyze` body `{ applicationDocumentId }`
     - Response: `{ ok: true, extracted, mode }`
   - Mode: `queries` when S3 + Textract Queries is used, otherwise `regex` (local OCR + parser).
   - Field persistence: routes upsert normalized values to `application_answers` with keys from the form domain (see “Field keys” below).

6) Prefill from KYC (optional)
   - POST `/applications/:id/prefill-from-kyc`
   - Body: `{}` (uses latest KYC artifacts and product form to map values)
   - Response: mapping summary (keys populated).

7) Submit application
   - POST `/applications/:id/submit?force=false`
   - Runs validations and computes snapshot metrics.
   - Response: `{ status: 'SUBMITTED', snapshot }`. Returns `409` if already submitted (unless `force=true`).

### Document Ingestion – Local vs S3
- Local upload (pure Postman flow):
  - POST `/uploads` (multipart form-data; key: `file`) → returns `{ filePath, mimeType, sizeBytes }`.
  - Register: POST `/applications/:id/documents` with the local body above.

- S3 flow (Textract Queries capable):
  - POST `/uploads/presign` → returns `{ bucket, key }`.
  - Upload the file to S3 via AWS CLI or a signed URL (CLI in current impl).
  - Register: POST `/applications/:id/documents` with the S3 body above.
  - If `USE_TEXTRACT_QUERIES=true` and the document’s `file_path` is an S3 ref, analysis uses AWS Textract Queries.
  - If `DELETE_SOURCE_AFTER_ANALYSIS=true`, the backend deletes the S3 object after a successful analysis.

### KYC Sessions
There are two flows; user-scoped is the default.

1) User-scoped KYC (recommended)
   - Register documents (live camera required for ID/passport):
     - POST `/kyc/documents`
       - Body (local):
         ```json
         {
           "docKey": "kyc_selfie" | "kyc_id_front" | "kyc_id_back" | "kyc_id_hold" | "kyc_passport",
           "filePath": "C:\\path\\to\\file.jpg",
           "mimeType": "image/jpeg",
           "sizeBytes": 123456,
           "capture": { "live": true, "cameraFacing": "user" | "environment", "device": "Device / Browser" }
         }
         ```
       - Body (S3): same fields but provide `s3: { bucket, key }`
       - Response: `{ ok: true, kycDocumentId }`
   - Create session:
     - POST `/kyc/sessions` (no body)
     - Response: `{ id, status: 'CREATED', userId, expiresAt }`
   - Set document type (ID card / Driver's licence / Passport):
     - POST `/kyc/sessions/:id/type`
       - Body: `{ documentType: 'ID_CARD'|'DRIVER_LICENCE'|'PASSPORT' }`
       - Returns `{ ok: true, documentType }`
   - Attach docs:
     - POST `/kyc/sessions/:id/attach`
       - Body: `{ role, kycDocumentId }`
       - Roles:
         - Always: `selfie`
         - ID card: `id_front`, `id_back`, `id_hold` (selfie holding ID)
         - Driver's licence: `drivers_front` (mapped internally), `id_hold` (selfie holding licence)
         - Passport: `passport` (details page, mapped internally), `id_hold` (selfie holding passport)
   - Run KYC (attempt-limited per user/day):
     - POST `/kyc/sessions/:id/run`
       - Enforces required documents based on `document_type` before processing
       - If missing, returns `400 { error: 'required_documents_missing', missing: string[] }`
       - If attempts exceeded, returns `429 { error: 'attempt_limit_reached', limit }`
   - Result:
     - GET `/kyc/sessions/:id/result`
       - Includes `comparisons` with items like `compared_to: 'id_front' | 'liveness_reference' | 'id_front_bestframe'`, `similarity`, `threshold`, `passed`
   - Certificate (after PASSED):
     - POST `/kyc/sessions/:id/certificate`

2) (Legacy) Application-scoped KYC (deprecated)
   - Create with `applicationId` in body (still supported).
   - Attach with `applicationDocumentId`.
   - Run/read as above.

Policy checks:
- Application flows requiring KYC now check the latest PASSED KYC by the application owner (user), not per-application.

### FATCA Self-Certification
FATCA (Foreign Account Tax Compliance Act) self-certification is required as part of the KYC process. Agents can complete FATCA forms on behalf of clients.

#### FATCA Endpoints
- GET `/fatca/lookups` → Returns renunciation reasons (R1-R8) and TIN unavailable reasons (A-D)
  - Response: `{ renunciationReasons: [...], tinUnavailableReasons: [...] }`

- GET `/fatca/:userId` → Get FATCA data for specific user
  - Auth: Owner or agent access only
  - Response: `{ fatcaData: { id, userId, isUsCitizenOrPersonOrNational, hasTaxObligationsOutsideNamibia, bornInUsOrEverUsNational, hasRenouncedUsCitizenship, providedCertificateOfLossOfNationality, renunciationReasonCode, providedW9, providedW8Ben, providedW8Eci, declaredAt, residencies: [...] } }`

- POST `/fatca` → Create/update FATCA self certification
  - Body:
    ```json
    {
      "userId": "user123",  // Optional for agents
      "kycSessionId": 456,  // Optional
      "isUsCitizenOrPersonOrNational": false,
      "hasTaxObligationsOutsideNamibia": false,
      "bornInUsOrEverUsNational": false,
      "hasRenouncedUsCitizenship": null,
      "providedCertificateOfLossOfNationality": null,
      "renunciationReasonCode": null,
      "providedW9": false,
      "providedW8Ben": false,
      "providedW8Eci": false,
      "residencies": [
        {
          "countryIso2": "US",
          "usTin": "123-45-6789",
          "tinUnavailableReasonCode": null
        }
      ]
    }
    ```
  - Response: `{ success: true, fatcaSelfCertId, message }`

- PUT `/fatca/:id` → Update existing FATCA self certification
  - Auth: Agent or owner access only
  - Body: Same as POST `/fatca`
  - Response: `{ success: true, message }`

#### FATCA Business Rules
- If US citizen/person/national, must have tax obligations outside Namibia
- If renounced citizenship, must provide Certificate of Loss of Nationality or reason code
- If US person/born in US, must provide at least one W-form (W9, W8-BEN, or W8-ECI)
- Must provide US TIN or unavailable reason code for US tax residency

#### Agent FATCA Flow
1. Agent selects client user
2. GET `/fatca/lookups` to populate dropdowns
3. GET `/fatca/:userId` to check existing data
4. POST `/fatca` with `userId` field to create/update FATCA for client
5. Form validation enforces FATCA business rules

### Lookups
- GET `/lookups/:category?q=` → returns dropdown values for the given category (requires auth).

### Integrations (Backoffice/Read‑only)
- GET `/integrations/applications/:id/details`
  - Auth: integration token with scope `integration:applications:read` OR `ops/admin` role via dev headers.
  - Response includes: `application`, `answers`, `sections`, `documents`, `kyc.session`, `kyc.identity`, `kyc.comparisons`, `snapshot`.

### Agent Client Management & KYC Orchestration
Agents can create clients, run KYC on their behalf, and manage applications without requiring individual KYC sessions.

#### Agent Client Management
- **POST `/agents/clients`** → Create or upsert client (idempotent)
  - Body: `{ email, firstName, lastName, mobile?, metadata? }`
  - Response: `{ userId, created: boolean, email, firstName, lastName }`
  - Creates user with `role=user`, `created_by_agent=true`, auto-verified
  - Idempotent: returns existing user if email already exists

- **GET `/agents/clients`** → List agent's clients with KYC status
  - Response: `{ clients: [{ id, email, cell_phone, kyc_status, kyc_passed_at, kyc_valid_until, created_by_agent, created_at }] }`

- **GET `/agents/clients/:userId`** → Get specific client details
  - Response: `{ client: { id, email, cell_phone, kyc_status, kyc_passed_at, kyc_valid_until, last_kyc_session_id, created_by_agent } }`

#### Agent KYC Orchestration
- **POST `/agents/kyc/upload`** → Upload document for KYC
  - Body: `{ clientUserId, role, fileData, fileName, mimeType }`
  - Response: `{ filePath, fileName, mimeType, sizeBytes, role }`

- **POST `/agents/kyc/run`** → Run complete KYC flow for client
  - Body: `{ clientUserId, documentType, documents: [{ role, filePath, mimeType, sizeBytes }] }`
  - Response: `{ userId, kycSessionId, status: 'PASSED'|'FAILED'|'ERROR', result?, errors? }`
  - Automatically creates KYC session, processes documents, updates user KYC status

- **GET `/agents/kyc/status/:userId`** → Get KYC status for client
  - Response: `{ status, passedAt, validUntil, sessionId, isValid, userId }`

#### Agent Application Management
- **GET `/agent-applications`** → List agent's applications
- **POST `/agent-applications`** → Create application for client
  - Body: `{ clientId, productId, answers }`
  - Response: `{ id, clientId, productId, status: 'DRAFT' }`
- **GET `/agent-applications/:id`** → Get application details with answers
- **PUT `/agent-applications/:id`** → Update application
  - Body: `{ answers?, status?, notes? }`

#### Agent Form Definitions
- **GET `/agent-forms`** → List available form definitions for agents
- **GET `/agent-forms/:id`** → Get specific form definition with schema
- Forms include `targetAudience` field: `"user"`, `"agent"`, or `"both"`

#### Agent KYC Flow
1. **Create Client**: `POST /agents/clients` → Get `userId`
2. **Upload Documents**: `POST /agents/kyc/upload` for each required document
3. **Run KYC**: `POST /agents/kyc/run` → Automatically processes and updates user KYC status
4. **Create Application**: `POST /agent-applications` → KYC gate checks validity
5. **Submit Application**: Application proceeds without additional KYC (within validity period)

#### KYC Status & Validity
- **User KYC Fields**: `kyc_status` (NONE|PENDING|PASSED|FAILED), `kyc_passed_at`, `kyc_valid_until`, `last_kyc_session_id`
- **Validity Period**: Configurable via `KYC_VALIDITY_DAYS` (default: 90 days)
- **KYC Gates**: Applications check user KYC validity; agents can bypass
- **Auto-Update**: On KYC PASSED, user status automatically updated with validity period

### Admin endpoints (for portal UI)
- Applications: `GET /admin/applications/submitted`, `GET /admin/applications/:id/full`
- Forms: `POST /admin/forms/:product/upsert`
- Notifications: `POST /admin/notifications`, `POST /admin/notifications/bulk`, `GET /admin/notifications`, `GET /admin/notifications/:id/deliveries`
- User notifications: `GET /notifications`, `POST /notifications/:deliveryId/read`
- Reports: `GET /admin/reports/perf`, `GET /admin/reports/time-on-task`
- Downloads: `POST /admin/downloads/application-document`, `POST /admin/downloads/kyc-document` → browser opens `GET /downloads/:token`
- AWS creds: `POST/GET /admin/aws/credentials`, `POST /admin/aws/credentials/validate`, `POST /admin/aws/credentials/activate`, `DELETE /admin/aws/credentials/:name`

### Field Keys Persisted (examples)
- Payslip (`/payslip/analyze`):
  - `employment.employer`, `employment.employee_name`
  - `income.gross`, `income.net`, `income.pay_date`, `income.period`
  - `payslip.taxation`, `payslip.union_fees`, `payslip.pension_provident`, `payslip.medical_aid`, `payslip.assurance`, `payslip.payslip_admin_orders`, `payslip.garnishee_orders`, `payslip.other_deductions`, `payslip.housing_deductions`, `payslip.vehicle_deductions`, `payslip.non_current_month_deductions`
- Bank (`/bank-statement/analyze`):
  - `bank.bank_name`, `bank.account_number`, `bank.account_holder`, `bank.period_start`, `bank.period_end`
- Address (`/address-proof/analyze`):
  - `address.full_name`, `address.line`, `address.provider`, `address.issue_date`, `address.doc_type`

### Typical Responses and Errors
- Success: generally `200` with a JSON payload; some creations return `201`.
- Common error shapes: `{ error: 'invalid_request'|'unauthorized'|'forbidden'|'not_found'|... }` with appropriate HTTP status.
- Rate limiting: applied to sensitive endpoints (auth, uploads, creation). Handle `429` by retrying later.

### Environment Flags Impacting Frontend Flows
- `USE_TEXTRACT_QUERIES=true` → For S3 documents, analysis uses AWS Textract Queries; responses include `mode: "queries"`.
- `DELETE_SOURCE_AFTER_ANALYSIS=true` → S3 object removed after analysis.
- `LIVENESS_MODE=rekognition|heuristic` → Affects liveness endpoints semantics (placeholder vs AWS powered).

### Postman Collection
- File: `NedAccess.postman_collection.json` at repo root.
- Variables: `{{baseUrl}}`, `{{accessToken}}`, `{{productKey}}`, `{{applicationId}}`, etc.
- Names match exact method and path (e.g., `POST /applications`).

### Frontend Integration Checklist
1) Auth screens (register/login); persist minimal user state after login. Prefer cookie auth; optionally extract Bearer.
2) Product selection → fetch form via `/forms/:productKey`.
3) Create application and store `applicationId`.
4) Answers/sections UI bound to the form schema; send changes via PATCH/PUT endpoints.
5) Document upload UI:
   - Local dev: POST `/uploads` (multipart) → then register `/applications/:id/documents`.
   - S3 path: call `/uploads/presign` → client uploads → register.
6) Analysis actions per document type; display extracted fields + `mode` and (for payslip) `confidence`.
7) KYC session UI: create, attach docs, run, show results; optionally issue and download certificate.
8) FATCA self-certification UI:
   - Fetch lookups via GET `/fatca/lookups`
   - Check existing data via GET `/fatca/:userId`
   - Create/update via POST `/fatca` with proper validation
   - Enforce FATCA business rules in UI
9) Submit flow: run validations and handle errors; show final metrics or snapshot summary if needed.
10) Agent portal UI:
    - **Client Management**: Create/select clients via POST `/agents/clients`
    - **KYC Orchestration**: Upload documents and run KYC via `/agents/kyc/*` endpoints
    - **Application Management**: Create applications for clients via POST `/agent-applications`
    - **KYC Status Tracking**: Monitor client KYC status and validity periods
    - **Form Access**: Use agent-specific form definitions with `targetAudience` filtering
    - **FATCA Completion**: Complete FATCA on behalf of clients
    - **Authorization**: Access all client data with proper agent authorization
11) Backoffice/integration read: use `/integrations/applications/:id/details` for a consolidated view.

### Agent KYC Orchestration Flow
The agent KYC orchestration system allows agents to create clients and run KYC on their behalf, eliminating the need for individual KYC sessions.

#### Complete Agent Workflow
1. **Client Creation**: Agent creates client via `POST /agents/clients`
   - Client is automatically created with `role=user`, `created_by_agent=true`
   - Email is auto-verified, no password required
   - Idempotent: returns existing user if email already exists

2. **KYC Process**: Agent runs KYC for client
   - Upload documents via `POST /agents/kyc/upload`
   - Run complete KYC via `POST /agents/kyc/run`
   - System automatically creates KYC session and processes documents
   - On PASSED: Updates user with `kyc_status='PASSED'` and sets validity period

3. **Application Management**: Agent creates applications for client
   - Create application via `POST /agent-applications`
   - KYC gate checks if client has valid KYC within validity period
   - If valid: proceeds with application submission
   - If invalid: prompts agent to run KYC first (or allows bypass)

4. **FATCA Completion**: Agent completes FATCA for client
   - Use existing FATCA endpoints with `userId` parameter
   - Agent can access all FATCA endpoints on behalf of clients

#### KYC Status Management
- **User KYC Fields**: Tracked in users table (`kyc_status`, `kyc_passed_at`, `kyc_valid_until`)
- **Validity Period**: Configurable via `KYC_VALIDITY_DAYS` environment variable
- **Status Check**: Use `GET /agents/kyc/status/:userId` to check client KYC status
- **Auto-Update**: KYC status automatically updated on successful verification

#### Agent Authorization
- **Role Requirements**: Agent endpoints require `agent`, `admin`, or `ops` role
- **Client Access**: Agents can only access clients they created (`created_by_agent=true`)
- **Bypass Privileges**: Agents can bypass KYC requirements for applications
- **Audit Trail**: All agent actions are logged with proper actor/target context

### Notes
- Ownership checks are strict: the logged-in user must own the target application id for most routes.
- **Agent Override**: Agents (`agent`, `admin`, `ops` roles) can access any user's data and bypass ownership checks.
- **KYC Bypass**: Agents can submit applications without requiring KYC completion for the client.
- **FATCA Integration**: FATCA self-certification is part of the KYC process and must be completed before application submission (unless user is agent).
- **Agent KYC Orchestration**: Agents can create clients and run KYC on their behalf, with automatic status tracking and validity periods.
- MIME and size validations occur on document registration; ensure UI enforces allowed types and limits per form.
- When in S3 mode, use AWS CLI (or a pre‑signed PUT URL if added later) to upload user files.
- **Form Visibility**: Some form fields are marked `userside: false` and only visible to agents in the UI.
- **Form Target Audience**: Forms include `targetAudience` field (`"user"`, `"agent"`, or `"both"`) to control visibility.