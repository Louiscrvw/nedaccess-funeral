# NedAccess — Application Architecture

This document describes the full high-level architecture of the NedAccess platform: what it is, how it is structured, how data flows, and what every major subsystem does.

---

## 1. What is NedAccess?

NedAccess is a **financial services onboarding and verification platform** built for Nedbank Namibia. It allows:

- **End users** to apply for financial products (Funeral Cover, Personal Loan, Vehicle Finance), complete KYC, upload documents, sign agreements, and track their applications.
- **Agents/brokers** to onboard and manage clients on behalf of those clients, conduct KYC, and submit applications.
- **Administrators / Operations staff** to review applications, manage configurations, monitor API integrations, and run exports.

---

## 2. Deployment Topology

```
Internet
    │
    ▼
Nginx (reverse proxy)
    ├─ / → Frontend SPA (static files)
    └─ /api → Backend (Express)
                ├─ :4000  production  (PM2: backend-production)
                └─ :4001  staging     (PM2: backend-staging)

Same Linux server hosts both environments.
Each environment has its own:
  - Node.js process (PM2)
  - .env file (separate credentials)
  - SQL Server database (separate OPS + LOGS databases)
  - /var/www/backend-{env}/current  (deploy target)
```

### PM2 Processes per Environment

| Process name | Script | Purpose |
|---|---|---|
| `backend-{env}` | `dist/server.js` | Main API server |
| `ocr-worker-{env}` | `dist/workers/textractWorker.js` | AWS Textract OCR job processor |
| `textract-polling-worker-{env}` | `dist/workers/textractPollingWorker.js` | Polls async Textract jobs |
| `kyc-worker-{env}` | `dist/workers/kycWorker.js` | Processes KYC job queue |

---

## 3. Technology Stack

### Backend
| Layer | Technology |
|---|---|
| Runtime | Node.js (TypeScript, compiled to `dist/`) |
| Framework | Express.js |
| ORM | TypeORM (MSSQL driver) |
| Queue | Bull (Redis-backed) |
| Deployment | PM2 |
| Build | TypeScript compiler (`tsc`) |

### Frontend
| Layer | Technology |
|---|---|
| Framework | React 18 (Vite bundler) |
| UI Library | Material UI (MUI v5) |
| Routing | React Router v6 |
| State / Fetching | TanStack Query (React Query) |
| Forms | Controlled components + custom form engine |

### Databases
| Database | Engine | Purpose |
|---|---|---|
| `nedaccess` (OPS) | SQL Server (MSSQL) | All application data, users, KYC, config |
| `nedaccess_logs` (LOGS) | SQL Server (MSSQL) | External API call logs (kept separate to isolate volume) |

### External Services
| Service | Provider | Purpose |
|---|---|---|
| Document OCR | AWS Textract | Extract text from payslips, bank statements, IDs |
| Face liveness | AWS Rekognition | Selfie liveness detection during KYC |
| Face comparison | AWS Rekognition | Match selfie to ID photo |
| File storage | AWS S3 | Store uploaded documents and liveness images |
| Email | Configurable (SMTP / SendGrid / Custom API) | Notifications, OTP, verification emails |
| SFTP | Configurable per product | Export application data to 3rd-party systems |
| Nedbank API | Nedbank API Gateway (IBM) | Funeral insurance quotes, policy issuance |

---

## 4. Backend Architecture

### 4.1 Entry Point (`server.ts`)

```
server.ts (bootstrap)
    │
    ├─ validateSecurityConfig()         — JWT secret strength check
    ├─ AppDataSource.initialize()       — connect OPS database
    ├─ LogsDataSource.initialize()      — connect LOGS database
    ├─ registerAllOrchestrators()       — load form orchestration rules
    ├─ getSystemSetting('nedbank_api_environment')
    │       └─ funeralInsuranceService.loadConfig('QA'|'PRODUCTION')
    ├─ scheduleCleanup()               — unverified user cleanup (hourly)
    ├─ scheduleKycAndTokenCleanup()    — KYC session cleanup (daily)
    ├─ validateTextractBucket()        — S3 bucket validation (async)
    ├─ SFTP workers (if SFTP_ENABLED)
    │       ├─ sftpRetryWorker.start() — retry failed exports (every 1 min)
    │       └─ sftpScheduleWorker.start() — scheduled exports
    └─ app.listen(port, host)
```

### 4.2 Express Middleware Stack (`app.ts`)

```
Request
    │
    ├─ correlationIdMiddleware    — assign X-Correlation-ID to every request
    ├─ requestLogger              — log all requests
    ├─ Helmet                     — security headers (CSP, HSTS, noSniff, etc.)
    ├─ CORS                       — whitelist configured origins
    ├─ Rate limiter               — 300 req/min per IP (whitelisted corporate IPs skip)
    ├─ express.json (50mb limit)
    ├─ cookieParser
    ├─ conditionalCsrfProtection  — CSRF (exempts API-key requests + public endpoints)
    ├─ checkMaintenanceMode       — returns 503 for non-admins during maintenance
    │
    ├─ /healthz                   — liveness probe
    ├─ /readyz                    — readiness probe (checks DB + S3)
    ├─ /healthz/detailed          — full dependency health check
    ├─ /auth/csrf-token           — CSRF token endpoint
    │
    └─ routes (all application routes)
            │
            └─ errorHandler       — final error middleware
```

### 4.3 Route Groups

| Mount | Router file | Description |
|---|---|---|
| `/auth` | `auth.ts` | Register, login, logout, OTP, password reset, JWT refresh |
| `/forms` | `forms.ts`, `forms.prefill.ts` | Product form definitions, pre-fill from KYC |
| `/products` | `products.ts` | Product catalogue |
| `/applications` | `applications.*.ts` | Answers, sections, submit, cancel, documents, OCR, metadata, offers, signatures |
| `/kyc` | `kyc.ts`, `kyc.liveness.ts`, `kyc.identity.ts` | KYC sessions, document upload, liveness, identity extraction |
| `/kyc-mobile` | `kyc.mobileHandoff.ts` | Mobile handoff tokens for KYC on mobile devices |
| `/funeral` | `funeral.ts` | Nedbank Funeral Insurance API proxy |
| `/integrations` | `integrations.ts` | Machine-to-machine consolidated read endpoint |
| `/lookups` | `lookups.ts` | Dropdown values |
| `/uploads` | `uploads.ts` | Temp file upload and S3 presigned URL generation |
| `/documents` | `documents.ts` | Document download, viewer |
| `/downloads` | `downloads.ts` | Signed download tokens |
| `/certificates` | `certificates.ts` | KYC certificates |
| `/orchestrate` | `orchestration.ts` | Form orchestrator calls (API-driven form sections) |
| `/agents` | `agents.ts`, `agent-*.ts` | Agent management, agent KYC wizard, client management |
| `/profile` | `profile.ts` | User profile settings |
| `/notifications` | `notifications.ts` | User notification reads |
| `/admin` | `admin.ts` + `admin.*.ts` | All admin/ops routes (see Section 4.4) |

### 4.4 Admin Routes

| Route prefix | Description |
|---|---|
| `/admin/applications/submitted` | Review submitted applications |
| `/admin/users` | User management |
| `/admin/system-settings` | Feature flags and global settings |
| `/admin/api-configurations` | Manage external API credentials |
| `/admin/funeral-api-test` | Test any Nedbank API endpoint |
| `/admin/funeral-payload-templates` | Manage JSON payload templates |
| `/admin/external-api-logs` | View Nedbank API call logs |
| `/admin/forms` | Manage product form definitions |
| `/admin/sftp-exports` | SFTP export jobs and configurations |
| `/admin/income-verifications` | Income verification reviews |
| `/admin/kyc-reviews` | KYC manual review queue |
| `/admin/ocr-reviews` | OCR extraction review queue |
| `/admin/reports` | Performance reports |
| `/admin/dashboard` | Operations dashboard |
| `/admin/notifications` | Send admin notifications |
| `/admin/notifications-config` | Notification provider configuration |
| `/admin/aws-config` | AWS service configuration |
| `/admin/email-creds` | Email provider credentials |
| `/admin/api-keys` | API key management |
| `/admin/agent-profiles` | Agent profile field configuration |
| `/admin/security-events` | Security event log |

---

## 5. Authentication & Session Management

```
POST /auth/login
    │
    ├─ Validate email/password (bcrypt)
    ├─ Issue JWT access token (short TTL, e.g. 15 min)
    ├─ Issue JWT refresh token (long TTL, e.g. 7 days)
    ├─ Set httpOnly cookie: accessToken
    └─ Return: { user, csrfToken }

Subsequent requests:
    │
    ├─ requireAuth middleware reads httpOnly cookie (or Authorization header)
    ├─ Verifies JWT (supports key rotation via JWT_SECRET_PREVIOUS)
    └─ Attaches req.user = { id, email, roles }
```

### Roles
| Role | Access |
|---|---|
| `user` | Own applications, KYC, documents |
| `agent` | Client management, agent KYC wizard, client applications |
| `ops` | Read-only admin portal access |
| `admin` | Full admin portal access |

### CSRF Protection
State-changing requests require `X-CSRF-Token` header. The token is fetched from `GET /auth/csrf-token` on app init. API-key authenticated requests are exempt.

### Token Revocation
Logout writes the token to a `revoked_tokens` table. `requireAuth` checks this table before accepting a session.

---

## 6. KYC (Know Your Customer) Flow

KYC is **user-scoped** — a user does it once and the result is valid for a configurable period (default 90 days). Applications check whether the user has a current valid KYC.

```
User uploads ID document + selfie
    │
    ├─ POST /uploads  →  tempFile or S3 presigned
    ├─ POST /kyc/documents (register)
    ├─ POST /kyc/sessions (create session)
    ├─ POST /kyc/sessions/:id/attach (front, back, selfie)
    └─ POST /kyc/sessions/:id/run
            │
            ├─ AWS Textract: extract text from ID front/back
            │       └─ Parser: namibiaId / namibiaDriver
            │
            ├─ Validate extracted fields (name, DOB, ID number, gender)
            ├─ Compare extracted vs declared identity (100% match required)
            │
            ├─ AWS Rekognition: face comparison (selfie vs ID photo)
            │       └─ Threshold: configurable (default ~70%)
            │
            ├─ Duplicate identity check (no two users with same ID number)
            ├─ Recent failed attempts check (prevent brute-force)
            │
            ├─ PASS → identity persisted, certificate generated
            └─ FAIL → risk event logged, manual review may be flagged
```

### KYC Mobile Handoff
Agents can generate a mobile handoff token so the client can complete KYC on their own phone, then the session result returns to the agent's application.

---

## 7. Application / Product Form Flow

```
User selects product
    │
    ├─ GET /products → product list
    ├─ GET /forms/:productKey → form JSON schema (from DB or filesystem)
    │
    ├─ POST /applications → creates DRAFT
    │
    ├─ User fills sections:
    │   ├─ PATCH /applications/:id/answers  (key-value pairs)
    │   └─ PUT /applications/:id/section/:key  (repeater sections like dependants)
    │
    ├─ Document uploads (payslip, bank statement, address proof):
    │   ├─ POST /uploads → tempFilePath
    │   ├─ POST /applications/:id/documents
    │   └─ POST /applications/:id/payslip/analyze  (Textract)
    │
    ├─ Signature capture:
    │   └─ PUT /applications/:id/section/declaration  (stores signature data URI)
    │
    ├─ POST /applications/:id/submit
    │       ├─ Runs businessRules validation
    │       ├─ Validates required fields/docs
    │       ├─ Creates workflow instance (initial state: SUBMITTED)
    │       └─ Triggers email notifications
    │
    └─ Application enters Workflow (see Section 8)
```

### Form Schema (JSON)
Forms are defined as JSON files (stored in DB `form_definitions` table, filesystem as fallback). Each product has:

| Product | Form file |
|---|---|
| Funeral Cover TCS | `Funeral Cover_TCS.json` |
| Funeral Cover Fixed | `FuneralFixed.json` |
| Funeral Cover (combined) | `Funeral Cover.json` |
| Personal Loan | `PersonalLoan.json` |
| Vehicle Finance | `VehicleFinance.json` |

Form fields support: `visibleWhen`, `requiredWhen`, `optionsCategories`, `repeater` sections, API-driven dropdowns.

---

## 8. Workflow Engine

Applications move through states defined in the product form's `workflow` section.

```
DRAFT → SUBMITTED → PENDING_REVIEW → APPROVED / REJECTED
                                   → PENDING_CORRECTION → (back to SUBMITTED)
```

- States are stored in `workflow_instances` table.
- Transitions are validated server-side against allowed roles and conditions.
- Admins use the `WorkflowActions` component to move applications between states.
- `max_correction_cycles` (configurable in `system_settings`) limits how many times an application can go back for correction.

---

## 9. Document & OCR Pipeline

```
Document uploaded (S3 or local temp storage)
    │
    ├─ POST /applications/:id/payslip/analyze
    │       │
    │       ├─ If USE_TEXTRACT_QUERIES=true:
    │       │   └─ AWS Textract (Queries mode) → structured extraction
    │       └─ Otherwise:
    │           └─ Local regex parser → field extraction
    │
    ├─ Extracted fields saved to application_answers
    │       (employment.*, income.*, payslip.*, bank.*, address.*)
    │
    ├─ OCR result stored in document_ocr table
    │
    └─ Admin OCR review queue: /admin/ocr-reviews
            └─ Ops can correct extracted values manually
```

### Async Textract (large documents)
For documents too large for synchronous Textract:
- `textractWorker.js` (Bull queue) submits to async Textract and polls for completion
- `textractPollingWorker.js` polls AWS for job completion and processes results

---

## 10. Funeral Insurance — Nedbank API Integration

See `NEDBANK_API_ARCHITECTURE.md` for full detail. Summary:

```
Frontend (useFuneralApi hook)
    │
    ├─ GET /funeral/product-config
    ├─ POST /funeral/products/:id/coveramountranges
    ├─ POST /funeral/products/dependentlists  (validate dependants)
    ├─ POST /funeral/quote/:productCode       (generate quote)
    ├─ POST /funeral/issue/:productCode       (issue policy)
    └─ ... (12 operations total)

    ↕ (proxy)

FuneralInsuranceService (singleton)
    ├─ Loads credentials from api_configurations table
    ├─ Environment controlled by nedbank_api_environment system_setting
    ├─ Resolves payload templates (DB → in-memory cache → Mustache-like {{}}  resolver)
    └─ Logs every call to external_api_call_logs (PII masked)
```

---

## 11. SFTP Export

Applications (especially Funeral Cover) are exported to 3rd-party systems via SFTP.

```
Export triggered (manual or scheduled)
    │
    ├─ applicationExportService → transforms application data to CSV/structured format
    ├─ SftpService → SSH2 connection to configured SFTP server
    │       └─ Config per product from sftp_configurations table
    │           (host, port, username, encrypted password/private key, root path)
    │
    ├─ Upload file to SFTP server
    ├─ Record in sftp_exports table (success / failure)
    │
    └─ If failed:
            └─ sftpRetryWorker → retries on configurable schedule
```

### SFTP Schedules
`sftpScheduleWorker` polls `sftp_export_schedules` table to trigger automatic exports on a cron-like schedule.

---

## 12. Email / Notification System

```
Event occurs (application submitted, review completed, etc.)
    │
    └─ notificationsService
            │
            ├─ Render email template (emailTemplates.ts → HTML)
            ├─ Send via configured provider:
            │   ├─ SMTP (Nodemailer)
            │   ├─ SendGrid (API)
            │   └─ Custom HTTP provider
            │
            └─ Store notification in notifications table
                    └─ User can read via GET /notifications
```

Email provider configuration is stored in `notification_providers` table (managed via admin portal).

---

## 13. Frontend Architecture

### Tech Providers (wrapping every page)
```
ThemeProvider (MUI theme)
    └─ QueryClientProvider (TanStack Query)
            └─ NotificationProvider
                    └─ LoadingProvider
                            └─ Router pages
                                    + GlobalLoadingScreen
                                    + NotificationToast
                                    + SessionWarning
                                    + CookieConsentBanner
                                    + StagingBanner
                                    + DebugPanel
```

### Route Structure

| Path | Component | Role |
|---|---|---|
| `/` | LandingPage | public |
| `/login` | LoginPage | public |
| `/register` | RegisterPage | public |
| `/verify-email` | VerifyEmailPage | public |
| `/dashboard` | DashboardPage | user |
| `/products` | ProductsPage | user |
| `/applications/new/:productKey` | UnifiedApplicationFormPage | user |
| `/applications/:id` | SubmittedApplicationDetailPage | user |
| `/kyc` | KycVerifyPage | user |
| `/vault` | VaultPage | user |
| `/profile` | ProfileSettingsPage | user |
| `/agent/dashboard` | AgentDashboardPage | agent |
| `/agent/clients/:id` | AgentClientDetailPage | agent |
| `/agent/kyc` | AgentKycWizardPage | agent |
| `/admin/applications` | SubmittedApplicationsPage | admin/ops |
| `/admin/applications/:id` | ApplicationReviewPage | admin/ops |
| `/admin/users` | UsersPage | admin/ops |
| `/admin/system-settings` | SystemSettingsPage | admin |
| `/admin/api-integrations` | ApiIntegrationsPage | admin |
| `/admin/product-config` | ProductConfigurationPage | admin |
| `/admin/sftp-exports` | SftpExportsPage | admin |
| `/admin/reports` | ReportsPage | admin/ops |
| `/admin/operations` | OperationsDashboard | admin/ops |

### Key Frontend Hooks

| Hook | Purpose |
|---|---|
| `useFuneralApi` | All Nedbank Funeral API calls + dependant validation |
| `useKycSession` | Full KYC session lifecycle |
| `useKycProfile` | User's current KYC status and identity |
| `useWorkflow` | Application workflow state and transitions |
| `useFormVisibility` | `visibleWhen` / `requiredWhen` evaluation |
| `useFormPrefill` | Pre-fill form fields from KYC data |
| `useOcrStatus` | Poll OCR job status |
| `useOrchestration` | API-driven form section orchestration |
| `useFeatureFlags` | Read feature flags from `/feature-flags` |

### Form Engine (`UnifiedApplicationFormPage`)
- Renders product form JSON schema dynamically
- `EnhancedFieldRenderer` handles all field types: text, number, date, dropdown, capture (camera), signature, repeater
- `RepeaterEditor` manages arrays of objects (dependants, beneficiaries)
- `visibleWhen` / `requiredWhen` conditions evaluated client-side via `useFormVisibility`
- Sections lazy-evaluated; answers patched to backend with minimal diffs

---

## 14. Security Architecture

| Concern | Implementation |
|---|---|
| Authentication | JWT (httpOnly cookie), rotation support via `JWT_SECRET_PREVIOUS` |
| CSRF | Double-submit cookie pattern (`csurf`) |
| Rate limiting | express-rate-limit (300 req/min global; route-specific limits) |
| Security headers | Helmet (CSP, HSTS, X-Content-Type-Options, X-Frame-Options) |
| Secrets at rest | AES-256-GCM (API credentials); bcrypt (passwords); encrypted file paths |
| File path encryption | `FILE_PATH_ENC_KEY` encrypts stored file paths to prevent directory traversal |
| Token revocation | `revoked_tokens` table; checked on every request |
| Audit trail | `audit_events` table records all sensitive actions |
| CORS | Explicit origin whitelist; credentials: true |
| Input validation | `zod` schemas on all write endpoints |
| Maintenance mode | `system_settings.maintenance_mode` blocks all non-admin traffic |

---

## 15. System Settings & Feature Flags

All runtime toggles stored in the `system_settings` table and managed via **Admin → System Settings**.

| Setting key | Effect |
|---|---|
| `maintenance_mode` | Blocks all non-admin requests with 503 |
| `external_api_logging_enabled` | Logs every Nedbank API call to the logs DB |
| `nedbank_api_environment` | Controls which Nedbank credentials are loaded (`QA` / `PRODUCTION`) |
| `max_correction_cycles` | Max times an application can go back for correction |
| `kyc_default_email` | Default email for KYC notification fallback |
| `kyc_daily_attempt_limit` | Max KYC attempts per day per user |
| `loan_credit_bypass_threshold` | Credit score bypass threshold for loans |
| `workflow_client_emails` | Toggle client email notifications during workflow |
| `keycloak_*` / `paytoday_*` | Keycloak/PayToday SSO integration settings |

---

## 16. Database Overview (Key Tables)

### Users & Auth
| Table | Purpose |
|---|---|
| `users` | User accounts (email, password hash, roles, status) |
| `user_profiles` | KYC-enriched profile fields |
| `revoked_tokens` | Blacklisted JWT tokens |
| `otp_codes` | OTP records for email verification |
| `user_restoration_tokens` | Account restore links |

### KYC
| Table | Purpose |
|---|---|
| `kyc_sessions` | Session per user KYC attempt |
| `kyc_documents` | Uploaded ID/selfie documents |
| `identities` | Parsed identity data (ID number, name, DOB, gender) |
| `kyc_reviews` | Manual review queue items |
| `risk_events` | Security/fraud risk events |
| `selfie_comparisons` | Rekognition face comparison results |
| `document_ocr` | OCR extraction results per document |

### Applications
| Table | Purpose |
|---|---|
| `applications` | Application records (unified for user + agent) |
| `application_answers` | Key-value form answers |
| `application_section_answers` | Repeater section data (JSON rows) |
| `application_documents` | Document metadata per application |
| `workflow_instances` | Current state for each application |
| `workflow_events` | Full transition history |

### Products & Forms
| Table | Purpose |
|---|---|
| `products` | Product catalogue |
| `form_definitions` | Versioned form JSON schemas |
| `product_settings` | Per-product configuration |

### API & Integrations
| Table | Purpose |
|---|---|
| `api_configurations` | External API credentials per `(service, environment)` |
| `api_configuration_audit` | Change history for credentials |
| `api_payload_templates` | JSON payload templates for Nedbank API operations |
| `api_keys` | Machine-to-machine API keys |
| `system_settings` | Global feature flags and runtime settings |
| `external_api_call_logs` *(logs DB)* | Every Nedbank API request/response |

### Exports
| Table | Purpose |
|---|---|
| `sftp_configurations` | SFTP server credentials and paths |
| `sftp_exports` | Export job records (status, retry count) |
| `sftp_export_schedules` | Scheduled export triggers |

### Notifications & Audit
| Table | Purpose |
|---|---|
| `notifications` | User-facing notification records |
| `notification_providers` | Email provider configuration |
| `audit_events` | Admin/sensitive action audit log |
| `document_access_logs` | Document download log |

---

## 17. Data Flow Summary

```
┌─────────────────────────────────────────────────────────────────┐
│                         CLIENT BROWSER                         │
│   React SPA (Vite)  •  MUI  •  TanStack Query  •  React Router │
└────────────────────────────────┬────────────────────────────────┘
                                 │ HTTPS + httpOnly cookie
                                 ▼
┌─────────────────────────────────────────────────────────────────┐
│                         NGINX                                   │
│   /        → static files (dist/)                               │
│   /api/*   → proxy to Express                                   │
└────────────────────────────────┬────────────────────────────────┘
                                 │
                                 ▼
┌─────────────────────────────────────────────────────────────────┐
│                    EXPRESS API SERVER                           │
│                                                                 │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌───────────────┐  │
│  │   Auth   │  │   KYC    │  │   Apps   │  │    Admin      │  │
│  │  Routes  │  │  Routes  │  │  Routes  │  │    Routes     │  │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘  └───────┬───────┘  │
│       │              │              │                │          │
│       └──────────────┴──────────────┴────────────────┘          │
│                              │                                  │
│                    ┌─────────┼──────────┐                      │
│                    ▼         ▼          ▼                       │
│             Services     Queries    Workers                     │
│          (kyc, audit,  (SQL queries) (OCR, KYC,                 │
│           workflow,                  SFTP retry)                │
│           funeral,...)                                          │
└─────────┬────────────────────────────────┬──────────────────────┘
          │                                │
          ▼                                ▼
┌───────────────────┐            ┌──────────────────────────┐
│  SQL Server (OPS) │            │   External Services       │
│  nedaccess DB   │            │                          │
│                   │            │  ┌──────────────────────┐│
│  - users          │            │  │  AWS S3              ││
│  - applications   │            │  │  AWS Textract        ││
│  - kyc_sessions   │            │  │  AWS Rekognition     ││
│  - api_config     │            │  │  AWS STS             ││
│  - system_settings│            │  └──────────────────────┘│
│  - sftp_exports   │            │                          │
│  - ...            │            │  ┌──────────────────────┐│
└───────────────────┘            │  │  Nedbank API         ││
                                 │  │  (QA or PRODUCTION)  ││
┌───────────────────┐            │  └──────────────────────┘│
│ SQL Server (LOGS) │            │                          │
│ nedaccess_logs  │            │  ┌──────────────────────┐│
│                   │            │  │  SFTP servers        ││
│ - ext_api_logs    │            │  └──────────────────────┘│
└───────────────────┘            │                          │
                                 │  ┌──────────────────────┐│
                                 │  │  Email providers     ││
                                 │  │  (SMTP/SendGrid/API) ││
                                 │  └──────────────────────┘│
                                 └──────────────────────────┘
```

---

## 18. Key Design Decisions

| Decision | Rationale |
|---|---|
| Two databases (OPS + LOGS) | Isolate high-volume API log writes from main app data; can archive/truncate independently |
| TypeORM with manual SQL (`runQuery`) | TypeORM for entities and migrations; raw SQL for complex queries to avoid ORM overhead |
| Bull queue (Redis) for OCR | Async Textract can take seconds; queue avoids HTTP timeouts and enables retry |
| Separate PM2 workers for OCR | OCR workload doesn't block the main API server; can be scaled independently |
| Form schema in DB | Product forms can be updated without code deployment; version-controlled in `form_definitions` |
| System settings in DB | Runtime toggles (maintenance, feature flags, Nedbank env) changed via admin UI without restart |
| Payload templates in DB | Nedbank API request bodies changeable without deployment; 24h in-memory cache for performance |
| Agent + user applications unified | Single `applications` table for all application types; `application_type` column differentiates |
| SFTP with retry worker | 3rd-party SFTP is unreliable; background retry with configurable intervals prevents data loss |
| `nedbank_api_environment` per DB | Staging and production both run `NODE_ENV=production`; DB-level setting removes ambiguity |
| AES-256-GCM for secrets | API credentials and file paths never stored in plaintext in the database |
| JWT rotation support | `JWT_SECRET_PREVIOUS` lets you rotate secrets without invalidating existing user sessions |
