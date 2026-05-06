# NedAccess Documentation Index

Complete index of all documentation for the NedAccess platform.

For the high-level system design start at **[`/DESIGN.md`](../DESIGN.md)** (repo root).

---

## Platform Overview

| Document | Description |
|----------|-------------|
| [`../DESIGN.md`](../DESIGN.md) | **Master design document** — architecture, data model, API surface, flows, environments |
| [`../README.md`](../README.md) | Monorepo quick-start, common commands, contributing guide |
| [`ARCHITECTURE.md`](./ARCHITECTURE.md) | Detailed platform architecture with ASCII diagrams |

---

## Backend

| Document | Description |
|----------|-------------|
| [`backend/README.md`](./backend/README.md) | Backend workspace setup, API docs, environment config |
| [`DATABASE_QUERY_ARCHITECTURE.md`](./DATABASE_QUERY_ARCHITECTURE.md) | Centralised SQL query pattern, `runQuery` / `withTransaction` |
| [`orchestration-framework.md`](./orchestration-framework.md) | Orchestration framework for API-driven product flows |
| [`EMAIL_TEMPLATES.md`](./EMAIL_TEMPLATES.md) | Handlebars email template system |

---

## Frontend

| Document | Description |
|----------|-------------|
| [`frontend/README.md`](./frontend/README.md) | Frontend workspace setup, theming, environment |

### Frontend Guides

| Document | Description |
|----------|-------------|
| [`frontend-guides/form-definitions.md`](./frontend-guides/form-definitions.md) | Complete dynamic form JSON schema reference |
| [`frontend-guides/form-template.md`](./frontend-guides/form-template.md) | PDF/print template system |
| [`frontend-guides/conditional-logic-implementation.md`](./frontend-guides/conditional-logic-implementation.md) | Form conditional visibility/validation engine |
| [`frontend-guides/conditional-logic-testing.md`](./frontend-guides/conditional-logic-testing.md) | Testing conditional logic in forms |
| [`frontend-guides/document-upload.md`](./frontend-guides/document-upload.md) | Document upload flow and Axios integration |
| [`frontend-guides/dropdown-implementation.md`](./frontend-guides/dropdown-implementation.md) | Centralised dropdown lookup system |
| [`frontend-guides/frontend-prefill.md`](./frontend-guides/frontend-prefill.md) | KYC-derived form prefill system |
| [`frontend-guides/prefill-debug.md`](./frontend-guides/prefill-debug.md) | Debugging prefill timing and ordering issues |
| [`frontend-guides/kyc-profile.md`](./frontend-guides/kyc-profile.md) | KYC profile data entities and UI mapping |
| [`frontend-guides/agent-kyc-flow.md`](./frontend-guides/agent-kyc-flow.md) | Agent-assisted KYC flow requirements |

---

## Authentication & Permissions

| Document | Description |
|----------|-------------|
| [`../AUTHENTICATION_DEEP_DIVE.md`](../AUTHENTICATION_DEEP_DIVE.md) | Complete auth flow: local, PayToday, JWT, refresh, CSRF |
| [`PERMISSIONS_SYSTEM.md`](./PERMISSIONS_SYSTEM.md) | Granular DB-driven permission system design |
| [`PERMISSIONS_API.md`](./PERMISSIONS_API.md) | Permission management REST API reference |
| [`PERMISSIONS_OWNERSHIP.md`](./PERMISSIONS_OWNERSHIP.md) | Ownership middleware and resource-level access |
| [`PERMISSIONS_EXAMPLES.md`](./PERMISSIONS_EXAMPLES.md) | Permission usage cookbook (routes, services, tests) |
| [`PERMISSIONS_MIGRATION_GUIDE.md`](./PERMISSIONS_MIGRATION_GUIDE.md) | Migrating from `requireRole` to `requirePermission` |
| [`admin/PERMISSION_MANAGEMENT_GUIDE.md`](./admin/PERMISSION_MANAGEMENT_GUIDE.md) | Admin UI guide for managing roles and permissions |

---

## KYC & Biometrics

| Document | Description |
|----------|-------------|
| [`BIOMETRIC_VERIFICATION_OVERVIEW.md`](./BIOMETRIC_VERIFICATION_OVERVIEW.md) | Liveness + face compare architecture and STS flow |
| [`AWS_INTEGRATIONS_DETAILED.md`](./AWS_INTEGRATIONS_DETAILED.md) | Deep-dive: Rekognition, Textract, S3 APIs |
| [`AWS_REKOGNITION_SERVICES.md`](./AWS_REKOGNITION_SERVICES.md) | Rekognition service calls and confidence thresholds |
| [`AWS_IAM_LIVENESS_SETUP.md`](./AWS_IAM_LIVENESS_SETUP.md) | IAM role and policy setup for liveness STS |
| [`BANK_STATEMENT_PAYSLIP_OCR_WRITEUP.md`](./BANK_STATEMENT_PAYSLIP_OCR_WRITEUP.md) | Textract OCR pipeline for financial documents |
| [`DEPLOYMENT_LIVENESS.md`](./DEPLOYMENT_LIVENESS.md) | Liveness feature rollout checklist |

---

## Products & Workflows

### Personal Loan

| Document | Description |
|----------|-------------|
| [`personal-loan-workflow.md`](./personal-loan-workflow.md) | Workflow state machine with swimlane diagram |
| [`personal-loan-system-rules.md`](./personal-loan-system-rules.md) | Business rules: workflow, OCR, income verification |
| [`RPA_INTEGRATION_GUIDE.md`](./RPA_INTEGRATION_GUIDE.md) | RPA integration contract and sequence diagrams |
| [`RPA_TESTING_INSTRUCTIONS.md`](./RPA_TESTING_INSTRUCTIONS.md) | How to run RPA integration flow tests |
| [`uat-personal-loan-test-pack.md`](./uat-personal-loan-test-pack.md) | UAT test cases for the personal loan product |
| [`INTEGRATION_API_STATUS_UPDATES.md`](./INTEGRATION_API_STATUS_UPDATES.md) | Breaking v2 workflow-aware status update API |

### Funeral Cover

| Document | Description |
|----------|-------------|
| [`FUNERAL_COVER_QUOTE_FLOW_SCOPE.md`](./FUNERAL_COVER_QUOTE_FLOW_SCOPE.md) | Quote-first agent flow and product split design |
| [`FUNERAL_COVER_POLICY_GENERATION_FLOW.md`](./FUNERAL_COVER_POLICY_GENERATION_FLOW.md) | Policy generation flow implementation |
| [`FUNERAL_COVER_TEST_PACK.md`](./FUNERAL_COVER_TEST_PACK.md) | Premium tables and QA test cases |
| [`nedaccess-funeral-insurance-api (1).md`](<./nedaccess-funeral-insurance-api (1).md>) | Nedbank Funeral Insurance API specification |
| [`../FUNERAL_API_TIMING_ANSwers.md`](../FUNERAL_API_TIMING_ANSwers.md) | Integration timing Q&A with Nedbank |

---

## Security & Compliance

| Document | Description |
|----------|-------------|
| [`SECURITY_ARCHITECTURE.md`](./SECURITY_ARCHITECTURE.md) | Security layer overview and threat matrix |
| [`SECURITY_REQUEST_FLOW.md`](./SECURITY_REQUEST_FLOW.md) | Request walkthrough: browser → handler → DB checkpoints |
| [`SECURITY_EVENTS.md`](./SECURITY_EVENTS.md) | Security event catalogue (LOGIN_FAILED, etc.) |
| [`AUDIT_COMPLIANCE.md`](./AUDIT_COMPLIANCE.md) | GDPR/POPIA articles mapped to audit implementations |
| [`GDPR_POPIA_COMPLIANCE_PLAN.md`](./GDPR_POPIA_COMPLIANCE_PLAN.md) | Privacy compliance plan and PII inventory |
| [`NedAccess-Risk-Acceptance-Controls.md`](./NedAccess-Risk-Acceptance-Controls.md) | Automated risk acceptance thresholds |
| [`ECOMMERCE_RBAC.md`](./ECOMMERCE_RBAC.md) | Multi-tenant RBAC reference model |

### Security Deep-Dive Series (`security/`)

| Document | Description |
|----------|-------------|
| [`security/README.md`](./security/README.md) | Index for the 9-chapter security series |
| [`security/01-authentication.md`](./security/01-authentication.md) | Auth: local, PayToday, JWT, OTP, passwords |
| [`security/02-authorization.md`](./security/02-authorization.md) | RBAC, ownership, workflow, API keys |
| [`security/03-data-protection.md`](./security/03-data-protection.md) | Encryption, TLS, key handling |
| [`security/04-api-security.md`](./security/04-api-security.md) | Injection, XSS, CSRF, rate limits |
| [`security/05-input-validation.md`](./security/05-input-validation.md) | Zod validation, form sanitisation |
| [`security/06-upload-security.md`](./security/06-upload-security.md) | Upload pipelines, MIME/magic-byte checks |
| [`security/07-headers-cors.md`](./security/07-headers-cors.md) | Helmet, CORS, CSP |
| [`security/08-infrastructure.md`](./security/08-infrastructure.md) | VPN, nginx, PM2, database TLS |
| [`security/09-monitoring-audit.md`](./security/09-monitoring-audit.md) | Monitoring, audit correlation, retention |
| [`security/document-upload-security.md`](./security/document-upload-security.md) | Document upload endpoint security matrix |

### Security Blueprint Series (`security-blueprint/`)

| Document | Description |
|----------|-------------|
| [`security-blueprint/README.md`](./security-blueprint/README.md) | Defence-in-depth blueprint overview |
| [`security-blueprint/01-security-mandate.md`](./security-blueprint/01-security-mandate.md) | POPIA/banking mandate, security posture definitions |
| [`security-blueprint/02-ecommerce-threat-model.md`](./security-blueprint/02-ecommerce-threat-model.md) | Threat model with NedAccess mitigation mapping |
| [`security-blueprint/03-feature-mapping.md`](./security-blueprint/03-feature-mapping.md) | Feature-to-security-pattern mapping |
| [`security-blueprint/04-implementation-roadmap.md`](./security-blueprint/04-implementation-roadmap.md) | Phased security implementation gates |
| [`security-blueprint/05-pci-dss-compliance.md`](./security-blueprint/05-pci-dss-compliance.md) | PCI-DSS v4 alignment |
| [`security-blueprint/06-implementation-checklist.md`](./security-blueprint/06-implementation-checklist.md) | Sign-off checklist |

---

## Logging & Observability

| Document | Description |
|----------|-------------|
| [`LOGGING_ARCHITECTURE.md`](./LOGGING_ARCHITECTURE.md) | Logging layers: stdout, request log, DB audit tables |
| [`LOGGING_STANDARDS.md`](./LOGGING_STANDARDS.md) | When and how to use each log level |
| [`LOG_ANALYSIS.md`](./LOG_ANALYSIS.md) | Querying logs on staging: PM2 logs and DB audit tables |

---

## Deployment & Infrastructure

| Document | Description |
|----------|-------------|
| [`deployment/README.md`](./deployment/README.md) | Deployment overview |
| [`deployment/STAGING_DEPLOYMENT_SETUP_GUIDE.md`](./deployment/STAGING_DEPLOYMENT_SETUP_GUIDE.md) | Full staging server setup guide |
| [`DEPLOYMENT_PATTERN.md`](./DEPLOYMENT_PATTERN.md) | Reusable PS+SSH+PM2+tgz deployment pattern |

---

## Database & Migrations

| Document | Description |
|----------|-------------|
| [`DATABASE_DESIGN.md`](./DATABASE_DESIGN.md) | **Full database design** — all tables, columns, relationships, indexes, design decisions |
| [`DATABASE_QUERY_ARCHITECTURE.md`](./DATABASE_QUERY_ARCHITECTURE.md) | SQL centralisation policy and `runQuery` patterns |
| [`SQL_MIGRATION_TEST_CASES.md`](./SQL_MIGRATION_TEST_CASES.md) | Regression test matrix after SQL centralisation |

---

## Planning & Design Records

| Document | Description |
|----------|-------------|
| [`APPLICATION_FORM_CONSOLIDATION_PLAN.md`](./APPLICATION_FORM_CONSOLIDATION_PLAN.md) | Plan to unify agent vs user application wizards |

---

## Implementation Notes (`implementation/`)

These are incident/progress records. They reflect decisions made at a point in time and may not represent current behaviour.

| Document | Description |
|----------|-------------|
| [`implementation/implementation-complete.md`](./implementation/implementation-complete.md) | Document-upload route unification phase summary |
| [`implementation/document-upload-fix.md`](./implementation/document-upload-fix.md) | Root cause analysis for document upload regression |
| [`implementation/document-upload-frontend.md`](./implementation/document-upload-frontend.md) | Agent wizard upload UI additions |
| [`implementation/document-upload-implementation.md`](./implementation/document-upload-implementation.md) | Backend route list and storage modes |
| [`implementation/dropdown-audit.md`](./implementation/dropdown-audit.md) | Dropdown standardisation audit snapshot |
| [`implementation/field-key-format.md`](./implementation/field-key-format.md) | `section.field` key format incident and fix |
| [`implementation/kyc-prefill.md`](./implementation/kyc-prefill.md) | KYC prefill hook acceptance checklist |
| [`implementation/agent-kyc-flow.md`](./implementation/agent-kyc-flow.md) | Agent KYC flow requirements (see also frontend-guides version) |
| [`implementation/csrf-fix.md`](./implementation/csrf-fix.md) | CSRF failure diagnosis on agent KYC POST |
| [`implementation/csrf-token-analysis.md`](./implementation/csrf-token-analysis.md) | CSRF token issue analysis and layered mitigations |

---

## Documentation Standards

- Filenames: lowercase with hyphens
- Include code examples where applicable
- Cross-reference related docs with relative links
- Add `Last Updated` date to time-sensitive content
- Place frontend guides in `frontend-guides/`
- Place implementation records in `implementation/`
- Place infrastructure docs in `deployment/`
- Update this index when adding new documents

---

*See [`../DESIGN.md`](../DESIGN.md) for the authoritative system design overview.*
