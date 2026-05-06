# NedAccess — System Design Document

**Platform:** Customer onboarding, KYC verification, and financial product applications  
**Client:** Nedbank Namibia  
**Last Updated:** May 2026  
**Version:** 1.0

---

## Table of Contents

1. [System Overview](#1-system-overview)
2. [Architecture](#2-architecture)
3. [Tech Stack](#3-tech-stack)
4. [Data Model](#4-data-model)
5. [API Surface](#5-api-surface)
6. [Key User Flows](#6-key-user-flows)
7. [Background Workers & Queues](#7-background-workers--queues)
8. [External Integrations](#8-external-integrations)
9. [Security](#9-security)
10. [Environments & Configuration](#10-environments--configuration)
11. [Deployment & Operations](#11-deployment--operations)
12. [Further Reading](#12-further-reading)

---

## 1. System Overview

NedAccess is a digital financial services platform that allows customers to apply for Nedbank Namibia products (e.g. personal loans, funeral cover) entirely online. It combines customer onboarding, identity verification (KYC), dynamic form-based applications, document management, and automated workflow processing.

### User Roles

| Role | Description |
|------|-------------|
| **User (Customer)** | Self-service applicant: registers, completes KYC, submits product applications |
| **Agent** | Nedbank staff or intermediary who onboards clients, captures applications on their behalf, and manages their KYC |
| **Ops** | Operational staff: reviews applications, verifies documents, manages OCR and income verification outcomes |
| **Admin** | Platform administrator: manages system settings, credentials, permissions, reports, workflow, feature flags |

### Core Capabilities

- **KYC & Identity Verification** — liveness detection, face comparison, document OCR via AWS
- **Dynamic Form Applications** — JSON-schema-driven multi-step forms with conditional logic, prefill, and validation
- **Document Management** — upload, AWS Textract analysis, admin review
- **Workflow Engine** — product-specific state machines; applications progress through configurable states
- **Orchestration Framework** — API-driven product flows (e.g. Nedbank Funeral Cover) triggered via `/orchestrate/:key/:action`
- **Agent Portal** — agents manage client accounts, capture and submit applications, perform manual KYC
- **Admin Portal** — operations dashboards, SFTP exports, reports, permission management, security monitoring
- **GDPR/POPIA Compliance** — data subject rights requests, audit logging, consent management

---

## 2. Architecture

### High-Level Diagram

```
┌─────────────────────────────────────────────────────────────────────┐
│                            INTERNET                                 │
└────────────────────────────┬────────────────────────────────────────┘
                             │ HTTPS (443)
                             │
┌────────────────────────────▼───────────────────────────────────────┐
│                      NGINX REVERSE PROXY                           │
│  • SSL/TLS Termination (TLS 1.2+)                                  │
│  • Static File Serving  (frontend assets)                          │
│  • API Proxying         (/api/* → Backend :4001)                   │
│  • Rate Limiting        (60 req/min)                               │
│  • Security Headers     (HSTS, CSP, X-Frame-Options)               │
│  • Gzip Compression                                                │
└──────────────┬───────────────────────────┬─────────────────────────┘
               │                           │
    Static Assets (/)           API Requests (/api/*)
               │                           │
┌──────────────▼──────────┐  ┌─────────────▼───────────────────────┐
│   FRONTEND (React SPA)  │  │   BACKEND (Node.js API)             │
│  • React 19 / Vite 7    │  │  • Express 5 / TypeScript           │
│  • MUI 7                │  │  • PM2 Cluster (2 instances)        │
│  • React Router 7       │  │  • Port 4001                        │
│  • TanStack Query       │  │  • JWT Auth (httpOnly cookies)      │
│  • Zustand (auth state) │  │  • TypeORM (dual data sources)      │
│  • Port 3000 (serve)    │  │  • Winston logging                  │
└─────────────────────────┘  └──────────────┬──────────────────────┘
                                            │
                             ┌──────────────▼──────────────┐
                             │   MS SQL Server             │
                             │  OPS DB  (verifytoday)      │
                             │  LOGS DB (verifytoday_logs) │
                             │  Port 1433  /  TLS          │
                             └─────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────┐
│                      BACKGROUND WORKERS (PM2)                       │
│  ┌──────────────────────┐    ┌──────────────────────────────────┐   │
│  │  KYC Worker          │    │  Textract Worker                 │   │
│  │  • Face Liveness     │    │  • AWS Textract OCR              │   │
│  │  • Bull/Redis Queue  │    │  • Bull/Redis Queue              │   │
│  └──────────────────────┘    └──────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────┐
│                      EXTERNAL SERVICES                              │
│  AWS Rekognition    AWS Textract    AWS S3      AWS STS (Liveness)  │
│  Keycloak/PayToday  SendGrid        SFTP        Nedbank Funeral API │
└─────────────────────────────────────────────────────────────────────┘
```

### Monorepo Structure

```
nedaccess/
├── backend/                   # @nedaccess/backend  — Express API
│   ├── src/
│   │   ├── routes/            # HTTP route handlers (no inline SQL)
│   │   ├── queries/           # ALL SQL centralized here
│   │   ├── services/          # Business logic
│   │   ├── entities/
│   │   │   ├── ops/           # TypeORM entities — OPS database
│   │   │   └── logs/          # TypeORM entities — Logs database
│   │   ├── migrations/
│   │   │   ├── ops/           # Schema migrations — OPS database
│   │   │   └── logs/          # Schema migrations — Logs database
│   │   ├── workers/           # Bull queue workers (KYC, Textract)
│   │   ├── orchestrators/     # API-driven product flow handlers
│   │   ├── middleware/        # Auth, CSRF, logging, ownership
│   │   ├── config/            # env.ts (Zod-validated), TypeORM configs
│   │   └── scripts/           # One-off CLI scripts, seeds, diagnostics
│   └── deploy-staging.ps1
├── frontend/                  # @nedaccess/frontend — React SPA
│   ├── src/
│   │   ├── app/               # router.tsx, auth.tsx
│   │   ├── pages/             # user/, agent/, admin/ portal pages
│   │   ├── components/        # Shared UI + KYC components
│   │   ├── hooks/             # Custom React hooks
│   │   ├── contexts/          # React contexts
│   │   └── lib/               # API client (Axios), logger
│   └── deploy-staging.ps1
├── docs/                      # All documentation
└── DESIGN.md                  # ← This file
```

### Backend Layering

```
HTTP Request
    ↓
Middleware Stack
  (auth, CSRF, rate-limit, correlation ID, ownership)
    ↓
Route Handler  (src/routes/*.ts)
    ↓
Service Layer  (src/services/*.ts)   ← business logic
    ↓
Query Layer    (src/queries/*.ts)    ← ALL SQL lives here
    ↓
TypeORM / mssql driver
    ↓
MS SQL Server
```

> **Rule:** Route files must never contain inline SQL. All queries live in `src/queries/` and are imported by routes. See [`docs/DATABASE_QUERY_ARCHITECTURE.md`](./docs/DATABASE_QUERY_ARCHITECTURE.md).

---

## 3. Tech Stack

### Backend

| Concern | Technology |
|---------|-----------|
| Runtime | Node.js 20+ |
| Language | TypeScript (strict mode) |
| Framework | Express 5 |
| ORM / DB driver | TypeORM + `mssql` |
| Database | MS SQL Server (Azure SQL or on-prem) |
| Auth | JWT, httpOnly cookies, Keycloak ROPC (PayToday SSO) |
| Queues | Bull + Redis (`ioredis`) |
| Process manager | PM2 (cluster mode, 2 instances) |
| Validation | Zod |
| AWS SDK | S3, Textract, Rekognition, STS |
| Email | SendGrid (+ configurable via `EmailCredentials`) |
| PDF / Images | PDFKit, Sharp, Puppeteer |
| SFTP | `ssh2-sftp-client` |
| Tests | Vitest |
| API Docs | Swagger UI (`/docs`, dev only) |

### Frontend

| Concern | Technology |
|---------|-----------|
| Framework | React 19 + Vite 7 |
| Language | TypeScript |
| UI Library | Material-UI (MUI) 7 |
| Server state | TanStack Query v5 |
| Client state | Zustand |
| Routing | React Router 7 |
| Forms | React Hook Form + Zod |
| HTTP | Axios (cookie-based, CSRF header) |
| KYC / Liveness | AWS Amplify UI Liveness |
| 3D / Visual | Three.js / React Three Fiber |

### Infrastructure

| Concern | Technology |
|---------|-----------|
| Web server / proxy | Nginx |
| Server OS | Ubuntu |
| Process manager | PM2 |
| Deployment | PowerShell scripts + SCP/SSH |
| VPN | WireGuard (server access) |
| CI/CD | GitHub Actions (per workspace) |

---

## 4. Data Model

The platform uses **two MS SQL Server databases**:

| Database | TypeORM Config | Purpose |
|----------|---------------|---------|
| **OPS** (`verifytoday`) | `config/typeorm.ops.ts` | All application data |
| **Logs** (`verifytoday_logs`) | `config/typeorm.logs.ts` | Audit trail and API key logs |

### OPS Database — Entity Overview

#### Users & Identity

| Entity | Table | Key Fields |
|--------|-------|-----------|
| `User` | `users` | `id`, `email`, `roles` (comma-separated), `kyc_status` (NONE/PENDING/PASSED/FAILED), `paytoday_user_id`, `agent_number` |
| `UserProfile` | `user_profiles` | Name, address, employment, income fields |
| `Identity` | `identities` | Verified ID document details extracted from KYC |
| `Address` | `addresses` | Physical/postal addresses |
| `ContactDetail` | `contact_details` | Phone, email contacts |
| `EmploymentDetail` | `employment_details` | Employer, income, employment type |

#### KYC

| Entity | Table | Key Fields |
|--------|-------|-----------|
| `KycSession` | `kyc_sessions` | `user_id`, `kind` (KYC/LIVENESS), `status` (CREATED/PROCESSING/PASSED/FAILED/PENDING_REVIEW/EXPIRED), `verification_method` (AWS_AUTOMATED/AGENT_MANUAL), document references |
| `KycDocument` | `kyc_documents` | S3 reference, document type, OCR result |
| `KycReview` | `kyc_reviews` | Manual review decision and notes |
| `LivenessVerification` | `liveness_verifications` | AWS Liveness session result |
| `SelfieComparison` | `selfie_comparisons` | AWS Rekognition face compare result |
| `DocumentOcr` | `document_ocr` | Textract OCR result linked to application |

#### Applications & Workflow

| Entity | Table | Key Fields |
|--------|-------|-----------|
| `Product` | `products` | `key_slug` (unique), `name`, `target_audience`, `is_active` |
| `FormDefinition` | `form_definitions` | JSON schema for dynamic form rendering, linked to product |
| `Application` | `applications` | `user_id`, `product_id`, `application_type` (USER/AGENT), `created_by_agent_id`; **no status column** — state is in `workflow_instances` |
| `ApplicationAnswer` | `application_answers` | Individual field answers keyed by `section.field` |
| `ApplicationSectionAnswer` | `application_section_answers` | Section-level answer snapshots |
| `ApplicationDocument` | `application_documents` | Documents attached to an application |
| `ApplicationOcrReview` | `application_ocr_reviews` | Admin OCR review decisions |
| `WorkflowInstance` | `workflow_instances` | `product_key`, `application_id`, `current_state`, `context_json` |
| `WorkflowEvent` | `workflow_events` | State transition history for a `WorkflowInstance` |
| `IncomeVerification` | `income_verifications` | Bank statement / payslip income analysis result |

> **Important:** Application state is **not** a simple enum on the `applications` table. It lives in `workflow_instances.current_state`. Each product defines its own valid states in its workflow JSON file (e.g. `PersonalLoan.json`).

#### Agent & Access Control

| Entity | Table | Key Fields |
|--------|-------|-----------|
| `AgentClient` | `agent_clients` | Link between an agent user and a client user |
| `AgentFormDefinition` | `agent_form_definitions` | Agent-specific form variants |
| `UserProductAccess` | `user_product_access` | Per-user product access grants |
| `ApiKey` | `api_keys` | Integration API keys with hashed secret |

#### Configuration & Security

| Entity | Table | Key Fields |
|--------|-------|-----------|
| `SystemSetting` | `system_settings` | Key-value platform settings (feature flags, etc.) |
| `AwsCredentials` | `aws_credentials` | AWS key/secret per product/context |
| `AwsConfig` | `aws_config` | AWS service configuration (region, bucket, thresholds) |
| `EmailCredentials` | `email_credentials` | SMTP / SendGrid credentials |
| `SftpConfiguration` | `sftp_configurations` | SFTP export targets |
| `SftpExport` | `sftp_exports` | SFTP export run records |
| `RiskEvent` | `risk_events` | Security events (login failures, suspicious activity) |
| `CommonPassword` | `common_passwords` | Blocklist of weak passwords |
| `Notification` | `notifications` | Notification records |
| `NotificationDelivery` | `notification_deliveries` | Delivery attempts per channel |
| `SignatureTemplate` | `signature_templates` | E-signature block templates |
| `DropdownValue` | `dropdown_values` | Centralised lookup values synced from JSON |
| `ProductSetting` | `product_settings` | Per-product configurable settings |

### Logs Database — Entity Overview

| Entity | Table | Key Fields |
|--------|-------|-----------|
| `AuditLog` | `audit_logs` | `actor_id`, `action`, `resource_type`, `resource_id`, `application_id`, `ip`, `meta`, `created_at` |
| `ApiKeyRequestLog` | `api_key_request_logs` | Inbound API key request tracking |

---

## 5. API Surface

### Base URL

| Environment | URL |
|-------------|-----|
| Local (backend) | `http://localhost:4001` |
| Local (frontend dev) | `http://localhost:5173` |
| Staging | `https://nedaccess.today-ww.net/api` |
| Production | `https://nedaccess.today.com.na/api` |

### Route Domains

All routes are mounted under the main Express router in `backend/src/routes/index.ts`.

| Domain | Prefix | Key Responsibilities |
|--------|--------|---------------------|
| **Auth** | `/` | Login (local + PayToday), logout, register, OTP, refresh, password reset |
| **Profile** | `/` | User/agent profile CRUD, KYC status |
| **Lookups** | `/lookups` | Dropdown values, product listings |
| **Forms** | `/forms` | Form definitions by product; prefill |
| **Products** | `/products` | Product listings and settings |
| **Applications** | `/applications` | Create, answers, sections, submit, cancel, offer, signatures, metadata, update, prefill, payslip/bank/address analysis, OCR |
| **KYC** | `/` | Sessions, liveness, identity capture, mobile handoff, document upload |
| **Documents** | `/` | Upload, download, management |
| **Uploads** | `/` | Temp upload management |
| **Integrations** | `/integrations` | RPA / external system status updates |
| **Orchestration** | `/orchestrate` | API-driven product flows (`/:key/:action`) |
| **Funeral** | `/funeral` | Nedbank Funeral Cover API proxy (quotes, policies) |
| **Certificates** | `/certificates` | Policy certificate generation and download |
| **Downloads** | `/downloads` | Document/export download links |
| **Notifications** | `/` | User notifications (read, list) |
| **Data Subject Rights** | `/` | GDPR/POPIA subject access and deletion requests |
| **Feature Flags** | `/` | Runtime feature flag reads |
| **Public Verify** | `/` | Public certificate/policy verification (unauthenticated) |
| **Agents** | `/agents` | Agent management |
| **Agent Clients** | `/` | Agent–client relationship management |
| **Agent KYC** | `/` | Agent-assisted KYC flows |
| **Agent Forms** | `/` | Agent form variants |
| **Admin — General** | `/admin` | Applications list, search, review |
| **Admin — Forms** | `/admin` | Form definition management |
| **Admin — Agent Profiles** | `/admin` | Agent profile management |
| **Admin — OCR Reviews** | `/admin` | Document OCR review queue |
| **Admin — Income Verifications** | `/admin` | Income verification review |
| **Admin — Invoice Verifications** | `/admin` | Invoice verification review |
| **Admin — Dashboard** | `/admin` | Operational dashboard metrics |
| **Admin — Reports** | `/admin` | Data exports and reports |
| **Admin — SFTP Exports** | `/admin` | SFTP export scheduling and management |
| **Admin — Workflow** | `/admin/workflow` | Workflow state management, overrides |
| **Admin — Notifications** | `/admin` | Notification config and testing |
| **Admin — AWS Credentials** | `/admin` | AWS credential management |
| **Admin — Email Credentials** | `/admin` | Email provider management |
| **Admin — System Settings** | `/admin` | Feature flags, platform settings |
| **Admin — Security Events** | `/admin` | Risk/security event monitoring |
| **Admin — API Configurations** | `/admin` | External API config (Funeral API etc.) |
| **Admin — Funeral API Test** | `/admin` | Nedbank Funeral API test console |

### Utility Endpoints

| Endpoint | Description |
|----------|-------------|
| `GET /healthz` | Basic health check → `{"status":"ok"}` |
| `GET /healthz/detailed` | Detailed health (DB, Redis) — authenticated |
| `GET /healthz/aws` | AWS connectivity check — authenticated |
| `GET /readyz` | Readiness probe (skipped from rate limits) |
| `GET /docs` | Swagger UI (dev/staging only) |
| `GET /__routes` | Debug: list all registered routes |

---

## 6. Key User Flows

### 6.1 Customer Self-Service Onboarding

```
Register / Login
    ↓
Complete KYC
  → Upload selfie + ID document
  → AWS Rekognition face liveness check
  → AWS Textract OCR extracts ID data
  → Rekognition compares selfie to ID photo
  → Status: PASSED / FAILED / PENDING_REVIEW
    ↓
Browse Products
    ↓
Start Application
  → Dynamic multi-step form (JSON schema)
  → Prefill from KYC-verified identity data
  → Upload supporting documents (payslip, bank statement)
  → AWS Textract analyses uploaded documents
    ↓
Submit Application
  → WorkflowInstance created with initial state
  → Ops team reviews / RPA processes
    ↓
Outcome (approve / decline / offer)
  → Certificate / policy generated if applicable
  → User notified
```

### 6.2 Agent-Assisted Application

```
Agent logs in
    ↓
Search / create client account
    ↓
Perform manual KYC on client's behalf
  → Upload client ID documents
  → Mark as AGENT_MANUAL verified
    ↓
Start application for client
  → Same dynamic form flow as self-service
  → application_type = 'AGENT'
    ↓
Submit and track on agent dashboard
```

### 6.3 KYC Verification Detail

```
User selects "Start KYC"
    ↓
KycSession created (status: CREATED)
    ↓
Liveness Step
  → Frontend requests STS token from backend
  → AWS Amplify Liveness component streams to Rekognition
  → Result stored in LivenessVerification
    ↓
Document Upload
  → ID front, ID back, selfie-holding-ID images
  → Uploaded to AWS S3
    ↓
Processing (KYC Worker — Bull queue)
  → Textract OCR on ID documents → extracts name, DOB, ID number
  → Rekognition CompareFaces: selfie vs ID photo
  → Consistency checks (name match, age, expiry)
    ↓
KycSession status → PASSED / FAILED / PENDING_REVIEW
User.kyc_status updated
Identity record populated from OCR data
```

### 6.4 Workflow State Machine

Applications do not have a fixed status enum. Each product defines its own workflow in a JSON configuration file:

```
Product (key_slug: "personal_loan")
    ↓
WorkflowInstance created on submit
  current_state = "submitted"
    ↓
State transitions triggered by:
  - Ops actions (approve/decline/request-docs)
  - RPA integration webhooks (/integrations)
  - Orchestrator actions (/orchestrate/:key/:action)
  - Admin workflow overrides (/admin/workflow)
    ↓
WorkflowEvent logged on each transition
    ↓
Final states: "approved" | "declined" | "cancelled" | product-specific
```

### 6.5 Orchestration Framework (Funeral Cover)

For API-driven products (e.g. Nedbank Funeral Cover), the orchestration framework handles the entire interaction:

```
POST /orchestrate/nedbank_funeral/:action
    ↓
NedbankFuneralCoverOrchestrator.handle(action, context)
    ↓
Maps action → Nedbank Funeral API call
  (quote / policy-section-count / cover-amounts / submit-application)
    ↓
API response → persisted to application.api_metadata
    ↓
Frontend continues based on orchestrator response
```

---

## 7. Background Workers & Queues

All background processing uses **Bull** queues backed by **Redis**.

| Worker | PM2 App Name | Queue | Responsibility |
|--------|-------------|-------|---------------|
| KYC Worker | `kyc-worker-staging` | `kyc` | Processes KYC verification jobs: Textract + Rekognition calls, status updates |
| Textract Worker | `textract-worker-staging` | `textract` | Processes document OCR jobs: payslips, bank statements, invoices |

Workers run as separate PM2 processes. High restart counts on the Textract worker are expected (AWS rate limiting).

---

## 8. External Integrations

### AWS Services

| Service | Purpose | Config |
|---------|---------|--------|
| **S3** | Document and image storage | Bucket per environment, STS-scoped credentials |
| **Textract** | OCR for ID documents, payslips, bank statements | Async QUERIES API |
| **Rekognition** | Face liveness detection, face comparison (selfie vs ID) | Confidence thresholds configurable per-product in `AwsConfig` |
| **STS** | Short-lived credentials for frontend liveness component | IAM role assumed per session |

See [`docs/AWS_INTEGRATIONS_DETAILED.md`](./docs/AWS_INTEGRATIONS_DETAILED.md) and [`docs/BIOMETRIC_VERIFICATION_OVERVIEW.md`](./docs/BIOMETRIC_VERIFICATION_OVERVIEW.md).

### Authentication Providers

| Provider | Auth Flow | Used For |
|----------|-----------|---------|
| **Local** | Username/password + bcrypt, JWT | Default user and agent login |
| **PayToday (Keycloak)** | ROPC (Resource Owner Password Credentials) | Existing Nedbank PayToday users |

Both flows converge on a single `POST /auth/login` endpoint with an `authSource` field. See [`AUTHENTICATION_DEEP_DIVE.md`](./AUTHENTICATION_DEEP_DIVE.md).

### Email

SendGrid is the primary email provider. Credentials are stored in `EmailCredentials` and configurable via Admin UI. Handlebars templates are used for all transactional emails. See [`docs/EMAIL_TEMPLATES.md`](./docs/EMAIL_TEMPLATES.md).

### Nedbank Funeral API

Nedbank exposes a quote-and-bind insurance API. NedAccess acts as a proxy/orchestrator:

- API base URL and credentials stored in `system_settings` / Admin API Configuration
- The `NedbankFuneralCoverOrchestrator` maps frontend actions to API calls
- Admin can test API connectivity via the Funeral API test console (`/admin`)
- See [`docs/FUNERAL_COVER_QUOTE_FLOW_SCOPE.md`](./docs/FUNERAL_COVER_QUOTE_FLOW_SCOPE.md) and [`docs/nedaccess-funeral-insurance-api (1).md`](./docs/nedaccess-funeral-insurance-api%20(1).md)

### RPA Integration

Workflow state updates from external RPA systems come in via:

```
PATCH /integrations/applications/:id/status
```

This is a breaking v2 contract (workflow-aware). See [`docs/INTEGRATION_API_STATUS_UPDATES.md`](./docs/INTEGRATION_API_STATUS_UPDATES.md) and [`docs/RPA_INTEGRATION_GUIDE.md`](./docs/RPA_INTEGRATION_GUIDE.md).

### SFTP Exports

Completed application data is exported to configured SFTP targets on a schedule. Managed via Bull queues and Admin SFTP panel. Configurations stored in `SftpConfiguration`.

---

## 9. Security

NedAccess is built with a defence-in-depth security posture appropriate for a financial services platform operating under POPIA (South Africa/Namibia) and relevant banking regulations.

### Authentication & Session

- JWT tokens issued on login, stored in **httpOnly** cookies (not localStorage)
- Separate refresh token mechanism; session cap of 5 days (`sessionCreatedAt`)
- PayToday users authenticated via Keycloak ROPC; token exchange to NedAccess JWT
- CSRF protection: double-submit cookie pattern
- OTP for sensitive operations

### Authorisation

- Roles stored as comma-separated string on `users.roles`: `user`, `agent`, `ops`, `admin`
- Fine-grained **DB-driven permissions** layer on top of roles
- Ownership checks: users can only access their own applications/documents
- Agents can access their assigned clients' data
- API Keys for RPA integrations with scoped permissions

### Transport & Infrastructure

- TLS 1.2+ enforced at Nginx; HTTP → HTTPS redirect
- HSTS, CSP, X-Frame-Options headers via Helmet
- Rate limiting at both Nginx (60 req/min) and application layer (express-rate-limit)
- CORS with strict origin allowlist
- WireGuard VPN for server SSH access

### Data

- Passwords hashed with bcrypt; common password blocklist (`CommonPassword`)
- Parameterised queries throughout (no inline SQL in routes)
- AWS S3 documents scoped with STS credentials per session
- PII logged minimally; sensitive fields excluded from audit logs
- GDPR/POPIA: data subject access and deletion request flow implemented

### Compliance Documentation

Full security documentation lives in:
- [`docs/security/`](./docs/security/) — 9-chapter security encyclopedia
- [`docs/security-blueprint/`](./docs/security-blueprint/) — threat model, PCI-DSS alignment, implementation checklist
- [`docs/SECURITY_ARCHITECTURE.md`](./docs/SECURITY_ARCHITECTURE.md)
- [`docs/AUDIT_COMPLIANCE.md`](./docs/AUDIT_COMPLIANCE.md)
- [`docs/GDPR_POPIA_COMPLIANCE_PLAN.md`](./docs/GDPR_POPIA_COMPLIANCE_PLAN.md)
- [`docs/NedAccess-Risk-Acceptance-Controls.md`](./docs/NedAccess-Risk-Acceptance-Controls.md)

---

## 10. Environments & Configuration

### Environments

| Environment | Frontend URL | API URL | Server |
|-------------|-------------|---------|--------|
| **Local (dev)** | `http://localhost:5173` | `http://localhost:4001` | Developer machine |
| **Staging** | `https://nedaccess.today-ww.net` | `https://nedaccess.today-ww.net/api` | `102.218.213.61` (VPN) |
| **Production** | `https://nedaccess.today.com.na` | `https://nedaccess.today.com.na/api` | `102.218.213.62` |

### Key Environment Variables

All backend environment variables are validated at startup by a **Zod schema** in `backend/src/config/env.ts`. Missing or invalid values cause a hard startup failure.

| Category | Key Variables |
|----------|--------------|
| **Server** | `PORT`, `NODE_ENV`, `FRONTEND_ORIGIN` |
| **OPS Database** | `OPS_DB_HOST`, `OPS_DB_NAME`, `OPS_DB_USER`, `OPS_DB_PASSWORD` |
| **Logs Database** | `LOGS_DB_HOST`, `LOGS_DB_NAME`, `LOGS_DB_USER`, `LOGS_DB_PASSWORD` |
| **Auth** | `JWT_SECRET`, `JWT_REFRESH_SECRET` |
| **AWS** | `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`, `AWS_S3_BUCKET` |
| **Redis** | `REDIS_HOST`, `REDIS_PORT` |
| **Email** | `SENDGRID_API_KEY` (or DB-stored credentials) |
| **PayToday / Keycloak** | `KEYCLOAK_URL`, `KEYCLOAK_REALM`, `KEYCLOAK_CLIENT_ID` |
| **Feature Flags** | `ENABLE_USER_PORTAL`, `ENABLE_LIVENESS`, etc. |

For a full template see `backend-prod.env.template` (root of repo).

---

## 11. Deployment & Operations

### Server Layout (per environment)

```
/var/www/backend-staging/
├── releases/
│   ├── 20260501120000/    ← timestamped release dirs
│   ├── 20260502093000/
│   └── 20260506141500/    ← current (via symlink)
├── current -> releases/20260506141500/
├── uploads/               ← incoming tarballs
└── shared/                ← shared .env (not in tarball)

/var/www/frontend-staging/
└── (same pattern)

/var/www/frontend-staging-static/
└── dist/                  ← served directly by Nginx
```

### PM2 Processes

| PM2 App Name | Type | Port |
|-------------|------|------|
| `backend-staging` | API server (cluster × 2) | 4001 |
| `frontend-staging` | Static file server | 3000 |
| `kyc-worker-staging` | Background worker | — |
| `textract-worker-staging` | Background worker | — |

### Deployment Commands

```powershell
# Deploy backend to staging
cd backend
.\deploy-staging.ps1

# Deploy frontend to staging
cd frontend
.\deploy-staging.ps1
```

Steps: build locally → package tarball → SCP upload → remote extract → symlink → `yarn install` → run migrations → `yarn sync:dropdowns` → PM2 restart → health check.

Keep last 15 releases for rollback. See [`docs/DEPLOYMENT_PATTERN.md`](./docs/DEPLOYMENT_PATTERN.md) and [`docs/deployment/STAGING_DEPLOYMENT_SETUP_GUIDE.md`](./docs/deployment/STAGING_DEPLOYMENT_SETUP_GUIDE.md).

### Health Check

```bash
# Staging
curl https://nedaccess.today-ww.net/api/healthz
# → {"status":"ok"}
```

### Rollback

```bash
cd /var/www/backend-staging
ls -lt releases/
rm -f current
ln -s releases/PREVIOUS_TIMESTAMP current
pm2 restart backend-staging
```

---

## 12. Further Reading

The `docs/` directory contains deep-dive documentation for each area of the platform. Key references:

### Architecture & Backend

| Document | Description |
|----------|-------------|
| [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) | Full platform architecture with detailed ASCII diagrams (1900+ lines) |
| [`docs/DATABASE_QUERY_ARCHITECTURE.md`](./docs/DATABASE_QUERY_ARCHITECTURE.md) | Centralised SQL query pattern, `runQuery` API |
| [`docs/orchestration-framework.md`](./docs/orchestration-framework.md) | Orchestration framework for API-driven product flows |
| [`docs/backend/README.md`](./docs/backend/README.md) | Backend workspace setup and configuration |
| [`AUTHENTICATION_DEEP_DIVE.md`](./AUTHENTICATION_DEEP_DIVE.md) | Complete authentication flow documentation |

### Security & Compliance

| Document | Description |
|----------|-------------|
| [`docs/SECURITY_ARCHITECTURE.md`](./docs/SECURITY_ARCHITECTURE.md) | Security layer overview and threat matrix |
| [`docs/security/`](./docs/security/) | 9-chapter security encyclopedia (01-authentication through 09-monitoring) |
| [`docs/security-blueprint/`](./docs/security-blueprint/) | Threat model, PCI-DSS alignment, implementation checklist |
| [`docs/PERMISSIONS_SYSTEM.md`](./docs/PERMISSIONS_SYSTEM.md) | Granular permission system design |
| [`docs/AUDIT_COMPLIANCE.md`](./docs/AUDIT_COMPLIANCE.md) | GDPR/POPIA audit logging mapping |
| [`docs/GDPR_POPIA_COMPLIANCE_PLAN.md`](./docs/GDPR_POPIA_COMPLIANCE_PLAN.md) | Privacy compliance plan |

### KYC & AWS

| Document | Description |
|----------|-------------|
| [`docs/BIOMETRIC_VERIFICATION_OVERVIEW.md`](./docs/BIOMETRIC_VERIFICATION_OVERVIEW.md) | Liveness + face compare architecture |
| [`docs/AWS_INTEGRATIONS_DETAILED.md`](./docs/AWS_INTEGRATIONS_DETAILED.md) | Deep-dive: Rekognition, Textract, S3 |
| [`docs/AWS_IAM_LIVENESS_SETUP.md`](./docs/AWS_IAM_LIVENESS_SETUP.md) | IAM setup for liveness STS |
| [`docs/BANK_STATEMENT_PAYSLIP_OCR_WRITEUP.md`](./docs/BANK_STATEMENT_PAYSLIP_OCR_WRITEUP.md) | Textract OCR pipeline for financial documents |

### Products & Workflows

| Document | Description |
|----------|-------------|
| [`docs/personal-loan-workflow.md`](./docs/personal-loan-workflow.md) | Personal loan workflow state machine |
| [`docs/personal-loan-system-rules.md`](./docs/personal-loan-system-rules.md) | Business rules for personal loan processing |
| [`docs/RPA_INTEGRATION_GUIDE.md`](./docs/RPA_INTEGRATION_GUIDE.md) | RPA integration contract and sequences |
| [`docs/FUNERAL_COVER_QUOTE_FLOW_SCOPE.md`](./docs/FUNERAL_COVER_QUOTE_FLOW_SCOPE.md) | Funeral cover product flow design |
| [`docs/FUNERAL_COVER_POLICY_GENERATION_FLOW.md`](./docs/FUNERAL_COVER_POLICY_GENERATION_FLOW.md) | Policy generation implementation |

### Frontend

| Document | Description |
|----------|-------------|
| [`docs/frontend/README.md`](./docs/frontend/README.md) | Frontend workspace setup |
| [`docs/frontend-guides/form-definitions.md`](./docs/frontend-guides/form-definitions.md) | Dynamic form JSON schema reference |
| [`docs/frontend-guides/frontend-prefill.md`](./docs/frontend-guides/frontend-prefill.md) | KYC prefill system |
| [`docs/frontend-guides/kyc-profile.md`](./docs/frontend-guides/kyc-profile.md) | KYC profile data mapping |
| [`docs/frontend-guides/document-upload.md`](./docs/frontend-guides/document-upload.md) | Document upload flow |

### Logging & Observability

| Document | Description |
|----------|-------------|
| [`docs/LOGGING_ARCHITECTURE.md`](./docs/LOGGING_ARCHITECTURE.md) | Logging layers and database audit tables |
| [`docs/LOGGING_STANDARDS.md`](./docs/LOGGING_STANDARDS.md) | When and how to log |
| [`docs/LOG_ANALYSIS.md`](./docs/LOG_ANALYSIS.md) | How to query and analyse logs on staging |

### Deployment

| Document | Description |
|----------|-------------|
| [`docs/DEPLOYMENT_PATTERN.md`](./docs/DEPLOYMENT_PATTERN.md) | Reusable PS+SSH+PM2 deployment pattern |
| [`docs/deployment/STAGING_DEPLOYMENT_SETUP_GUIDE.md`](./docs/deployment/STAGING_DEPLOYMENT_SETUP_GUIDE.md) | Full staging server setup guide |

---

*For questions about this document or the platform architecture, contact the development team.*
