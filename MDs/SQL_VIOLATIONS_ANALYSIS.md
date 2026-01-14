# SQL Violations Analysis & Categorization

**Generated**: 2026-01-12  
**Total Violations**: 237 inline queries across 27 route files

## Violation Summary by File (Descending Order)

| Rank | File | Count | Domain | Priority |
|------|------|-------|--------|----------|
| 1 | `integrations.ts` | 37 | Integration APIs | HIGH |
| 2 | `profile.ts` | 25 | User Profile | HIGH |
| 3 | `admin.forms.ts` | 20 | Form Management | HIGH |
| 4 | `documents.ts` | 17 | Document Management | MEDIUM |
| 5 | `agent-client-management.ts` | 16 | Agent Clients | MEDIUM |
| 6 | `agent-clients.ts` | 14 | Agent Clients | MEDIUM |
| 7 | `agents.ts` | 13 | Agent Applications | MEDIUM |
| 8 | `admin.emailCreds.ts` | 13 | Admin Config | LOW |
| 9 | `admin.ocrReviews.ts` | 12 | OCR Management | MEDIUM |
| 10 | `admin.reports.ts` | 12 | Reporting | LOW |
| 11 | `admin.apiKeys.ts` | 11 | Admin Config | LOW |
| 12 | `admin.awsCreds.ts` | 10 | Admin Config | LOW |
| 13 | `admin.sftpExports.ts` | 8 | SFTP Integration | LOW |
| 14 | `kyc.liveness.ts` | 8 | KYC Liveness | MEDIUM |
| 15 | `agent-forms.ts` | 8 | Agent Forms | MEDIUM |
| 16 | `agent-kyc.ts` | 7 | Agent KYC | MEDIUM |
| 17 | `forms.prefill.ts` | 7 | Form Prefill | MEDIUM |
| 18 | `admin.tempUploads.ts` | 6 | Temp Uploads | LOW |
| 19 | `admin.notifications.ts` | 6 | Notifications | LOW |
| 20 | `workflow.applications.ts` | 4 | Workflow | MEDIUM |
| 21 | `notifications.ts` | 2 | Notifications | LOW |
| 22 | `admin.awsConfig.ts` | 1 | Admin Config | LOW |
| 23 | `agent-addresses.ts` | 1 | Agent Addresses | LOW |
| 24 | `kyc.ts` | 1 | KYC | MEDIUM |
| 25 | `orchestration.ts` | 1 | Orchestration | MEDIUM |
| 26 | `uploads.ts` | 1 | Uploads | LOW |
| 27 | `certificates.ts` | 1 | Certificates | LOW |

## Categorization by Domain

### 1. **Integration APIs** (37 queries)
**Files**: `integrations.ts`  
**Query File Target**: `queries/integrations.ts` (NEW)  
**Description**: External API integration endpoints for application data export/import

**Queries Include**:
- Application data retrieval with answers, sections, documents
- User, identity, contact, address, employment lookups
- Application creation and updates
- Field and section answer management

### 2. **User Profile** (25 queries)
**Files**: `profile.ts`  
**Query File Target**: `queries/userProfiles.ts` (EXISTS - needs expansion)  
**Description**: User profile management, settings, verification

**Queries Include**:
- User and profile lookups
- Phone/email updates
- Email change verification
- Profile data retrieval (identity, contact, addresses, employment)
- Password verification

### 3. **Form Management** (28 queries)
**Files**: `admin.forms.ts` (20), `agent-forms.ts` (8)  
**Query File Target**: `queries/forms.ts` (EXISTS - needs expansion)  
**Description**: Form definition and product management

**Queries Include**:
- Product CRUD operations
- Form version management
- Form activation/deactivation
- Form schema retrieval and updates

### 4. **Agent Client Management** (31 queries)
**Files**: `agent-client-management.ts` (16), `agent-clients.ts` (14), `agent-addresses.ts` (1)  
**Query File Target**: `queries/agentClients.ts` (NEW)  
**Description**: Agent client onboarding, search, linking

**Queries Include**:
- Client search (by email, phone, ID number)
- User creation and linking
- Client listing with KYC status
- Identity, employment, address retrieval for clients

### 5. **Agent Applications** (21 queries)
**Files**: `agents.ts` (13), `agent-kyc.ts` (7), `orchestration.ts` (1)  
**Query File Target**: `queries/agentApplications.ts` (NEW - or expand agentKyc.ts)  
**Description**: Agent application creation and management

**Queries Include**:
- Client verification
- Application creation
- Application details retrieval
- Form prefill from client data
- KYC document management

### 6. **Document Management** (18 queries)
**Files**: `documents.ts` (17), `uploads.ts` (1)  
**Query File Target**: `queries/documents.ts` (EXISTS - needs expansion)  
**Description**: Document upload, validation, OCR triggering

**Queries Include**:
- Temporary upload management
- Application document CRUD
- OCR record creation and linking
- Document existence checks

### 7. **OCR & Reviews** (12 queries)
**Files**: `admin.ocrReviews.ts` (12)  
**Query File Target**: `queries/ocrReviews.ts` (EXISTS - needs expansion)  
**Description**: OCR review queue and management

**Queries Include**:
- Review listing with pagination
- OCR document retrieval
- Review status updates
- Statistics and metrics

### 8. **KYC & Liveness** (9 queries)
**Files**: `kyc.liveness.ts` (8), `kyc.ts` (1)  
**Query File Target**: `queries/kycSessions.ts` (EXISTS - needs expansion)  
**Description**: KYC liveness verification and session management

**Queries Include**:
- Liveness session creation
- Session status updates
- Result storage
- Session retrieval

### 9. **Admin Configuration** (38 queries)
**Files**: 
- `admin.apiKeys.ts` (11)
- `admin.awsCreds.ts` (10)
- `admin.emailCreds.ts` (13)
- `admin.sftpExports.ts` (8)
- `admin.awsConfig.ts` (1)
- `admin.tempUploads.ts` (6)

**Query File Target**: `queries/adminConfig.ts` (NEW)  
**Description**: System configuration management

**Queries Include**:
- API key CRUD
- AWS credentials management
- Email credentials management
- SFTP configuration and exports
- Temporary upload cleanup

### 10. **Notifications** (8 queries)
**Files**: `admin.notifications.ts` (6), `notifications.ts` (2)  
**Query File Target**: `queries/notifications.ts` (NEW)  
**Description**: Notification creation and delivery

**Queries Include**:
- Notification creation
- Delivery tracking
- Notification listing
- Status updates

### 11. **Reports** (12 queries)
**Files**: `admin.reports.ts` (12)  
**Query File Target**: `queries/reports.ts` (NEW)  
**Description**: Analytics and reporting

**Queries Include**:
- Application statistics
- User statistics
- KYC completion stats
- Document analysis
- Paginated report data

### 12. **Form Prefill** (7 queries)
**Files**: `forms.prefill.ts` (7)  
**Query File Target**: `queries/formPrefill.ts` (NEW)  
**Description**: Auto-populate forms from KYC data

**Queries Include**:
- Client verification
- User data retrieval
- Identity, contact, address, employment lookups

### 13. **Workflow** (4 queries)
**Files**: `workflow.applications.ts` (4)  
**Query File Target**: `queries/workflow.ts` (EXISTS - verify if complete)  
**Description**: Workflow instance management

**Queries Include**:
- Product key lookup
- Workflow instance retrieval

### 14. **Certificates** (1 query)
**Files**: `certificates.ts` (1)  
**Query File Target**: `queries/certificates.ts` (EXISTS - verify if complete)  
**Description**: Certificate management

## New Query Files Required

Based on this analysis, these NEW query files need to be created:

1. **`queries/integrations.ts`** - Integration API queries (37 queries)
2. **`queries/agentClients.ts`** - Agent client management (31 queries)
3. **`queries/agentApplications.ts`** - Agent applications (21 queries)
4. **`queries/adminConfig.ts`** - Admin configuration (38 queries)
5. **`queries/notifications.ts`** - Notifications (8 queries)
6. **`queries/reports.ts`** - Reporting and analytics (12 queries)
7. **`queries/formPrefill.ts`** - Form prefill logic (7 queries)

## Existing Query Files to Expand

These files exist but need additional functions:

1. **`queries/documents.ts`** - Add 18 document management queries
2. **`queries/forms.ts`** - Add 28 form management queries
3. **`queries/userProfiles.ts`** - Add 25 profile management queries
4. **`queries/kycSessions.ts`** - Add 9 KYC/liveness queries
5. **`queries/ocrReviews.ts`** - Add 12 OCR review queries
6. **`queries/certificates.ts`** - Add 1 certificate query
7. **`queries/workflow.ts`** - Verify and add 4 workflow queries

## Migration Roadmap

### Phase 1: Low-Hanging Fruit (Low-Risk, Small Files)
**Files**: `certificates.ts` (1), `kyc.ts` (1), `uploads.ts` (1), `orchestration.ts` (1), `notifications.ts` (2), `agent-addresses.ts` (1), `admin.awsConfig.ts` (1)  
**Total**: 8 queries across 7 files  
**Risk**: LOW  
**Time Estimate**: 1-2 hours

### Phase 2: Medium-Complexity Files
**Files**: `workflow.applications.ts` (4), `admin.notifications.ts` (6), `admin.tempUploads.ts` (6), `forms.prefill.ts` (7), `agent-kyc.ts` (7), `kyc.liveness.ts` (8)  
**Total**: 38 queries across 6 files  
**Risk**: MEDIUM  
**Time Estimate**: 4-6 hours

### Phase 3: Agent & Document Management
**Files**: `agent-forms.ts` (8), `admin.ocrReviews.ts` (12), `admin.reports.ts` (12), `agents.ts` (13), `agent-clients.ts` (14), `agent-client-management.ts` (16), `documents.ts` (17)  
**Total**: 92 queries across 7 files  
**Risk**: MEDIUM-HIGH  
**Time Estimate**: 12-15 hours

### Phase 4: High-Volume Critical Files
**Files**: `admin.forms.ts` (20), `profile.ts` (25), `integrations.ts` (37)  
**Total**: 82 queries across 3 files  
**Risk**: HIGH  
**Time Estimate**: 10-15 hours

### Phase 5: Admin Configuration
**Files**: `admin.sftpExports.ts` (8), `admin.awsCreds.ts` (10), `admin.apiKeys.ts` (11), `admin.emailCreds.ts` (13)  
**Total**: 42 queries across 4 files  
**Risk**: LOW (isolated config endpoints)  
**Time Estimate**: 6-8 hours

## Quick Stats

- **Total Route Files**: 27 files
- **Total Inline Queries**: 237 queries
- **Average Queries per File**: 8.8 queries
- **Largest File**: `integrations.ts` (37 queries, 15.6% of all violations)
- **Top 3 Files**: 82 queries (34.6% of all violations)
- **Top 10 Files**: 175 queries (73.8% of all violations)

## Recommended Approach

**Strategy**: Tackle in phases, starting with low-risk files to establish migration patterns, then progressively move to higher-risk files.

**Testing After Each Phase**:
1. Run `yarn check:queries` to verify violations eliminated
2. Run `yarn tsc --noEmit` to catch type errors
3. Manual testing of affected API endpoints
4. Deploy to staging and verify functionality

**Estimated Total Time**: 33-46 hours (4-6 days for full-time developer)

## Next Steps

1. ✅ Root rule file restored (COMPLETED)
2. ✅ Violations report generated (COMPLETED)
3. ✅ Categorization analysis complete (THIS DOCUMENT)
4. ⏭️ Identify specific query files needed
5. ⏭️ Begin Phase 1 migration (low-risk files)
