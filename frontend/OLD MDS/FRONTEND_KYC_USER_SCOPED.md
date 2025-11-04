## User‑Scoped KYC – Frontend Handoff

This document summarizes all changes needed for the frontend to adopt the new user‑scoped KYC model. KYC is now performed once per user and reused across applications until it expires.

### Key changes

- KYC is user‑scoped (owned by `user_id`), not application‑scoped.
- New endpoints to upload KYC documents and run KYC without an application.
- Application flows that require KYC now check the latest PASSED KYC by the application owner (user).
- Draft applications list returns richer product info; creating duplicate drafts per product is blocked.
- Logout endpoint clears the httpOnly session cookie.
- **Agent Support**: Agents can complete KYC and FATCA processes on behalf of clients.
- **FATCA Integration**: FATCA self-certification is now part of the KYC process.

### Endpoints (new/updated)

- POST `/kyc/documents` – Register KYC documents for the current user
  - Body (local file):
    ```json
    {
      "docKey": "kyc_selfie" | "kyc_id_front" | "kyc_id_back" | "kyc_id_hold" | "kyc_passport",
      "filePath": "C:\\path\\to\\file.jpg",
      "mimeType": "image/jpeg",
      "sizeBytes": 123456,
      "capture": { "live": true, "cameraFacing": "user" | "environment", "device": "Device / Browser" }
    }
    ```
  - Body (S3):
    ```json
    {
      "docKey": "kyc_id_front",
      "s3": { "bucket": "your-bucket", "key": "path/in/bucket.jpg" },
      "mimeType": "image/jpeg",
      "sizeBytes": 123456,
      "capture": { "live": true }
    }
    ```
  - Response: `{ "ok": true, "kycDocumentId": 123 }`

- POST `/kyc/sessions` – Create a user‑scoped KYC session
  - Body: none (omit `applicationId`)
  - Response: `{ id, status: "CREATED", userId, expiresAt }`

- POST `/kyc/sessions/:id/attach` – Attach uploaded docs to session (user‑scoped)
  - Body: `{ "role": "selfie"|"id_front"|"id_back"|"id_hold", "kycDocumentId": 123 }`
  - Response: `{ ok: true, role }`

- POST `/kyc/sessions/:id/run` – Execute KYC (attempt-limited)
  - Response (success):
    ```json
    {
      "parsed": {
        "surname": "DE VILLIERS",
        "firstNames": "JOHN PAUL",
        "idNumber": "920516 0016 3",
        "dob": "1992-05-16",
        "country": "NAMIBIA",
        "gender": "MALE"
      },
      "compare": { "similarity": 95.38, "passed": true }
    }
    ```
  - Response (validation fail): HTTP 422 with per‑doc details under `details` (`selfie`, `id_front`, etc.). Selfies pass when a single good‑quality face is detected (eyes open, brightness ≥ 35, sharpness ≥ 20), even with low OCR text. If attempts exceeded: HTTP 429 `{ error: 'attempt_limit_reached', limit }`.

- GET `/kyc/sessions/:id/result` – Read outcome (identity + face comparison history, face-match comparisons including best-frame vs ID)

- POST `/kyc/sessions/:id/certificate` – Generate PDF certificate (after PASSED)
  - Response: `{ filePath, mimeType: "application/pdf", sizeBytes }`

- POST `/auth/logout` – Clears `accessToken` httpOnly cookie; returns 204

### FATCA Self-Certification Endpoints

- GET `/fatca/lookups` – Get FATCA lookup data
  - Response: `{ renunciationReasons: [...], tinUnavailableReasons: [...] }`

- GET `/fatca/:userId` – Get FATCA data for specific user
  - Auth: Owner or agent access only
  - Response: `{ fatcaData: { id, userId, isUsCitizenOrPersonOrNational, hasTaxObligationsOutsideNamibia, bornInUsOrEverUsNational, hasRenouncedUsCitizenship, providedCertificateOfLossOfNationality, renunciationReasonCode, providedW9, providedW8Ben, providedW8Eci, declaredAt, residencies: [...] } }`

- POST `/fatca` – Create/update FATCA self certification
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

- PUT `/fatca/:id` – Update existing FATCA self certification
  - Auth: Agent or owner access only
  - Body: Same as POST `/fatca`
  - Response: `{ success: true, message }`

- GET `/applications?status=DRAFT` – Paginated drafts; GET `/applications/drafts` – convenience endpoint
  - Response items include:
    ```json
    {
      "id": 42,
      "product_id": 3,
      "status": "DRAFT",
      "created_at": "2025-09-01T13:22:45.000Z",
      "updated_at": "2025-09-01T13:50:12.000Z",
      "product_key": "personal_loan",
      "product_name": "Personal Loan Application",
      "product_short_description": "Short description here"
    }
    ```

- POST `/applications` – Creating a draft now blocks duplicates per product (409):
  ```json
  {
    "error": "draft_exists_for_product",
    "details": { "applicationId": 123, "productId": 3, "createdAt": "..." },
    "message": "A draft application for this product already exists. Continue the existing draft or submit it before creating another."
  }
  ```

### Frontend flow – KYC first, apply later

1) KYC Profile screen
   - Upload each document via POST `/kyc/documents`; store returned `kycDocumentId`s.
   - Create session via POST `/kyc/sessions` (no body).
   - Attach each doc via POST `/kyc/sessions/:id/attach` with `kycDocumentId`.
   - Run KYC via POST `/kyc/sessions/:id/run`.
   - Show results via GET `/kyc/sessions/:id/result`.
   - Optional: generate certificate via POST `/kyc/sessions/:id/certificate` once PASSED.
   - Handle 422 validation errors by surfacing `details` per document and allowing re‑upload/re‑attach.

2) FATCA Self-Certification screen
   - Fetch lookup data via GET `/fatca/lookups`.
   - Check existing FATCA data via GET `/fatca/:userId`.
   - Complete FATCA form with proper validation:
     - If US citizen/person/national, must have tax obligations outside Namibia
     - If renounced citizenship, must provide CLN or reason code
     - If US person/born in US, must provide at least one W-form
     - Must provide US TIN or unavailable reason code
   - Submit via POST `/fatca` (or PUT `/fatca/:id` for updates).

3) Applications
   - Use GET `/applications/drafts` or `?status=DRAFT` to show drafts (with product name/description).
   - Creating a new draft: handle 409 and redirect to the existing draft.
   - Application endpoints that require KYC now pass if the user has a recent PASSED KYC (90 days by default).
   - FATCA self-certification is required before application submission (unless user is agent).

### Auth & error handling

- Auth is via httpOnly `accessToken` cookie (preferred) or `Authorization: Bearer` header.
- POST `/auth/logout` clears the cookie.
- **Agent Access**: Agents (`agent`, `admin`, `ops` roles) can access any user's data and bypass ownership checks.
- **Agent KYC/FATCA**: Agents can complete KYC and FATCA processes on behalf of clients without requiring client authentication.
- Common errors:
  - 401 unauthorized: missing/invalid session
  - 403 forbidden: ownership/role checks
  - 404 not found: missing session/document
  - 422 validation: document validation failure with rich `details`
  - 409 conflict: duplicate draft exists

### Implementation notes

- KYC validation uses token‑based phrase detection to handle OCR outputs split into words.
- Selfies are validated primarily via Rekognition face quality; OCR is not required for selfies.
- Application KYC gate checks the latest PASSED user KYC; no per‑application KYC is needed.
- **Agent KYC Orchestration**: 
  - **Client Management**: Agents can create clients via POST `/agents/clients` (idempotent)
  - **KYC Process**: Agents can run complete KYC for clients via `/agents/kyc/*` endpoints
  - **Application Management**: Agents can create applications for clients via POST `/agent-applications`
  - **KYC Bypass**: Agents bypass KYC requirements when submitting applications
  - **FATCA Completion**: Agents can complete FATCA forms for clients by including `userId` in the request body
  - **Form Visibility**: Form fields marked `userside: false` are only visible to agents
  - **KYC Status Tracking**: Monitor client KYC status and validity periods via `/agents/kyc/status/:userId`
  - **Auto-Verification**: Clients created by agents are automatically email-verified
  - **Validity Period**: KYC validity is configurable via `KYC_VALIDITY_DAYS` (default: 90 days)

### Agent KYC Orchestration Flow
Agents can create clients and run KYC on their behalf, eliminating the need for individual KYC sessions.

#### Agent Client Creation
- **POST `/agents/clients`** → Create or upsert client
  - Body: `{ email, firstName, lastName, mobile?, metadata? }`
  - Response: `{ userId, created: boolean, email, firstName, lastName }`
  - Creates user with `role=user`, `created_by_agent=true`, auto-verified
  - Idempotent: returns existing user if email already exists

#### Agent KYC Process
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
- **POST `/agent-applications`** → Create application for client
  - Body: `{ clientId, productId, answers }`
  - Response: `{ id, clientId, productId, status: 'DRAFT' }`
- **GET `/agent-applications`** → List agent's applications
- **GET `/agent-applications/:id`** → Get application details with answers
- **PUT `/agent-applications/:id`** → Update application

#### Complete Agent Workflow
1. **Create Client**: `POST /agents/clients` → Get `userId`
2. **Upload Documents**: `POST /agents/kyc/upload` for each required document
3. **Run KYC**: `POST /agents/kyc/run` → Automatically processes and updates user KYC status
4. **Create Application**: `POST /agent-applications` → KYC gate checks validity
5. **Submit Application**: Application proceeds without additional KYC (within validity period)

### Admin/Backoffice references (for frontend portal)
- Submitted apps list: `GET /admin/applications/submitted`
- Full application view: `GET /admin/applications/:id/full`
- Issue temporary download link: `POST /admin/downloads/application-document` or `POST /admin/downloads/kyc-document` → open `GET /downloads/:token`
- Notifications: `POST /admin/notifications`, `POST /admin/notifications/bulk` (admin); user inbox `GET /notifications`, mark read `POST /notifications/:deliveryId/read`
- Reports: `GET /admin/reports/perf`, `GET /admin/reports/time-on-task`


