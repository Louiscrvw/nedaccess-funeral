# GDPR/POPIA Compliance & Cookie Notification Implementation Plan

## Executive Summary

This plan addresses GDPR (EU) and POPIA (South Africa/Namibia) compliance requirements for the NedAccess platform. The system collects extensive PII including biometric data, financial information, and identity documents. Current gaps include missing cookie consent, incomplete data subject rights, and lack of explicit consent capture during registration.

**Estimated Complexity**: **High** (5-7 days of focused work)
**Risk Level**: **High** (regulatory compliance requirement)
**Priority**: **Critical** (legal requirement)

---

## Part 1: Current State Analysis

### 1.1 PII Data Inventory

**Identity Data:**
- Full name (first, middle, last)
- Date of birth
- National ID number / Passport number
- Gender/sex
- Nationality
- Marital status
- Place/country of birth
- Residence status
- Compliance flags (US citizen, multiple citizenships, tax obligations)

**Biometric Data (Special Category):**
- Facial photographs (selfies)
- ID document scans (front/back/hold)
- Face recognition templates (AWS Rekognition)
- Liveness detection results
- Biometric comparison scores

**Contact Data:**
- Email address
- Mobile phone number
- Residential address
- Postal address

**Financial Data:**
- Employment status and occupation
- Employer name
- Monthly income
- Source of funds
- Bank statements (OCR processed)
- Payslip documents (OCR processed)
- Bank account numbers

**Application Data:**
- Product applications (loans, insurance, etc.)
- Application answers and sections
- Supporting documents
- Workflow state and history

**Device/Technical Data:**
- IP address (logged in audit)
- Browser type and version
- Device identifiers
- Operating system

**Authentication Data:**
- Password hashes (bcrypt)
- JWT tokens (in httpOnly cookies)
- CSRF tokens
- Session metadata

### 1.2 Current Cookie Usage

**Essential Cookies (No Consent Required):**
- `accessToken` - httpOnly, secure, sameSite: lax, expires: 15 min
- `refreshToken` - httpOnly, secure, sameSite: lax, expires: 7 days
- `XSRF-TOKEN` - httpOnly: false, secure, sameSite: lax (CSRF protection)

**No Third-Party Cookies Found:**
- No Google Analytics
- No advertising/tracking pixels
- No social media widgets

**Current Status:**
- ❌ No cookie consent banner
- ❌ No cookie policy page
- ❌ No cookie preference management
- ✅ Cookies are properly secured (httpOnly, secure flags)

### 1.3 Current Consent Mechanisms

**Marketing Consent (Exists):**
- `allow_email` - Email marketing/notifications
- `allow_sms` - SMS notifications
- `allow_phone` - Phone call marketing
- `allow_direct_mail` - Physical mail
- Stored in `contact_details` table
- Can be updated via `/profile/contact` endpoint

**Privacy Policy Consent:**
- ❌ No explicit acceptance checkbox on registration
- ✅ Privacy policy page exists (`/privacy`)
- ❌ Not linked/required during registration flow
- ❌ No consent timestamp tracking

**Data Processing Consent:**
- ❌ No explicit consent for biometric processing
- ❌ No explicit consent for third-party data sharing (AWS)
- ❌ No explicit consent for OCR processing
- ❌ No consent for data retention periods

### 1.4 Data Subject Rights Status

| Right | Status | Implementation |
|-------|--------|----------------|
| **Right to Access** | ✅ Partial | `GET /profile/complete` exists, but no structured export |
| **Right to Rectification** | ✅ Implemented | Profile update endpoints exist |
| **Right to Erasure** | ❌ Missing | Only unverified user cleanup (24h), no user-initiated deletion |
| **Right to Portability** | ⚠️ Partial | JSON API responses exist, no structured export (JSON/CSV) |
| **Right to Object** | ✅ Implemented | Marketing consent flags exist |
| **Right to Restrict Processing** | ❌ Missing | No mechanism to pause processing |
| **Right to Withdraw Consent** | ⚠️ Partial | Can update marketing flags, but no withdrawal of core processing consent |

### 1.5 Data Retention Policies

**Current Retention:**
- Unverified users: 24 hours (auto-deleted)
- KYC validity: 90 days (configurable)
- Applications: Permanent (compliance requirement)
- Audit logs: Indefinite (compliance requirement)
- Documents: Permanent (audit trail)

**Gaps:**
- ❌ No documented retention policy visible to users
- ❌ No automated deletion after retention period
- ❌ No anonymization process for expired data
- ❌ No user notification before deletion

### 1.6 Third-Party Data Sharing

**AWS Services:**
- **Textract** - OCR processing of documents (bank statements, payslips, IDs)
- **Rekognition** - Facial recognition and liveness detection
- **S3** - Temporary document storage for async processing
- **Region**: Currently `us-east-1` (should be EU for GDPR: `eu-west-1` or `eu-central-1`)

**Data Shared:**
- Document images → AWS Textract
- Selfie photos → AWS Rekognition
- Biometric templates → AWS Rekognition

**Current Status:**
- ❌ No explicit consent for AWS data sharing
- ❌ No Data Processing Agreement (DPA) disclosure
- ❌ No information about data location (US vs EU)
- ⚠️ AWS region not EU-compliant for GDPR

---

## Part 2: Cookie Consent Implementation

### 2.1 Cookie Consent Banner Component

**Files to create:**
- `frontend/src/components/CookieConsentBanner.tsx`
- `frontend/src/hooks/useCookieConsent.ts`
- `frontend/src/lib/cookiePreferences.ts`

**Implementation:**

1. **Cookie Consent Banner** (`CookieConsentBanner.tsx`):
   - Show banner on first visit (check localStorage: `cookie_consent_given`)
   - Categorize cookies:
     - **Essential** (always on): `accessToken`, `refreshToken`, `XSRF-TOKEN`
     - **Functional** (optional): None currently
     - **Analytics** (optional): None currently
     - **Marketing** (optional): None currently
   - Buttons: "Accept All", "Reject All", "Customize"
   - Link to cookie policy page
   - Remember choice in localStorage + send to backend

2. **Cookie Preferences Hook** (`useCookieConsent.ts`):
   - Check if consent given
   - Store consent preferences
   - Sync with backend (store consent record)

3. **Backend Consent Storage**:
   - Create `user_consents` table:
     ```sql
     CREATE TABLE user_consents (
       id BIGINT IDENTITY(1,1) PRIMARY KEY,
       user_id BIGINT NOT NULL,
       consent_type NVARCHAR(50) NOT NULL, -- 'privacy_policy', 'cookie_essential', 'cookie_functional', 'data_processing', 'biometric', 'third_party_aws'
       consent_given BIT NOT NULL,
       consent_version NVARCHAR(20), -- e.g., '2025-01-29'
       consented_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
       withdrawn_at DATETIME2 NULL,
       ip_address NVARCHAR(45),
       user_agent NVARCHAR(500),
       FOREIGN KEY (user_id) REFERENCES users(id)
     );
     ```

**Effort**: 4 hours

### 2.2 Cookie Policy Page

**Files to create:**
- `frontend/src/pages/CookiePolicyPage.tsx`

**Content:**
- List all cookies used
- Purpose of each cookie
- Expiration times
- How to manage cookies
- Link to privacy policy

**Route:** `/cookie-policy`

**Effort**: 2 hours

### 2.3 Cookie Preference Management

**Files to create:**
- `frontend/src/pages/CookiePreferencesPage.tsx` (or add to ProfileSettingsPage)

**Features:**
- Show current cookie preferences
- Allow users to update preferences
- Explain impact of disabling cookies (e.g., "Essential cookies required for login")

**Effort**: 2 hours

---

## Part 3: Privacy Policy Consent

### 3.1 Registration Flow Updates

**Files to modify:**
- `frontend/src/pages/RegisterPage.tsx`
- `backend/src/routes/auth.ts`

**Changes:**

1. **Add consent checkbox** to registration form:
   ```tsx
   <FormControlLabel
     control={<Checkbox required />}
     label={
       <>
         I agree to the{' '}
         <Link component={RouterLink} to="/privacy" target="_blank">
           Privacy Policy
         </Link>
         {' '}and consent to the processing of my personal data.
       </>
     }
   />
   ```

2. **Backend validation**: Require `privacyPolicyAccepted: true` in registration body

3. **Store consent**: Create consent record in `user_consents` table with:
   - `consent_type: 'privacy_policy'`
   - `consent_version: '2025-01-29'` (from PrivacyPolicyPage effective date)
   - `consent_given: true`
   - `consented_at: NOW()`
   - `ip_address`, `user_agent`

**Effort**: 2 hours

### 3.2 Privacy Policy Versioning

**Files to modify:**
- `frontend/src/pages/PrivacyPolicyPage.tsx`
- `backend/src/config/env.ts`

**Changes:**

1. **Add version tracking**:
   - Store effective date in component state
   - Add `PRIVACY_POLICY_VERSION` env var (e.g., `2025-01-29`)

2. **Re-consent mechanism**:
   - If policy version changes, require re-consent
   - Show banner: "Privacy Policy Updated - Please Review"
   - Block access until re-consented

**Effort**: 2 hours

---

## Part 4: Data Subject Rights Implementation

### 4.1 Right to Access - Data Export

**Files to create:**
- `backend/src/routes/dataSubjectRights.ts`
- `backend/src/services/dataExportService.ts`
- `frontend/src/pages/DataExportPage.tsx`

**Implementation:**

1. **Backend Export Service** (`dataExportService.ts`):
   - Generate comprehensive JSON export:
     - User profile (identity, contact, addresses, employment)
     - KYC sessions and documents metadata
     - Applications and answers
     - Consent history
     - Audit log entries (user's own actions)
   - Exclude sensitive: password hashes, internal IDs, admin notes
   - Format: JSON (structured) + optional CSV for applications

2. **Export Endpoint** (`POST /data-subject-rights/export`):
   - Generate export file
   - Store temporarily (24h expiry)
   - Return download link (signed URL)
   - Email user when ready

3. **Frontend Page** (`DataExportPage.tsx`):
   - Request export button
   - Show export history
   - Download link when ready

**Effort**: 6 hours

### 4.2 Right to Erasure - Account Deletion

**Files to create:**
- `backend/src/routes/dataSubjectRights.ts` (add deletion endpoint)
- `backend/src/services/dataDeletionService.ts`
- `frontend/src/pages/AccountDeletionPage.tsx`

**Implementation:**

1. **Deletion Service** (`dataDeletionService.ts`):
   - **Soft Delete Approach** (recommended):
     - Mark user as `deleted_at = NOW()`
     - Anonymize PII: `email → deleted_user_{id}@deleted.local`, `id_number → NULL`
     - Keep audit trail (anonymized)
     - Keep applications (anonymized, for compliance)
     - Delete biometric data (photos, face templates)
     - Delete KYC documents (file blobs)
     - Delete contact details
     - Keep workflow history (anonymized)
   
   - **Hard Delete Approach** (if legally allowed):
     - Use existing `deleteUserAndRelatedData()` from `unverifiedUserCleanup.ts`
     - Add checks for:
       - Active applications (block if any)
       - Legal holds (block if flagged)
       - Compliance retention (block if within retention period)

2. **Deletion Endpoint** (`POST /data-subject-rights/delete`):
   - Validate: no active applications, no legal holds
   - Require password confirmation
   - Send confirmation email
   - Process deletion (soft or hard based on policy)
   - Log deletion in audit

3. **Frontend Page** (`AccountDeletionPage.tsx`):
   - Warning about data deletion
   - List what will be deleted
   - List what will be retained (anonymized)
   - Password confirmation
   - Final confirmation checkbox
   - Submit deletion request

**Effort**: 8 hours

### 4.3 Right to Portability - Structured Export

**Enhancement to 4.1:**
- Add machine-readable formats:
  - JSON (complete)
  - CSV (applications only)
  - PDF (human-readable summary)

**Effort**: 2 hours (additional to 4.1)

### 4.4 Right to Restrict Processing

**Files to create:**
- `backend/src/routes/dataSubjectRights.ts` (add restriction endpoint)
- `backend/src/services/dataRestrictionService.ts`

**Implementation:**

1. **Restriction Flags** (add to `users` table):
   - `processing_restricted BIT DEFAULT 0`
   - `restriction_reason NVARCHAR(500)`
   - `restricted_at DATETIME2 NULL`

2. **Restriction Endpoint** (`POST /data-subject-rights/restrict`):
   - Set `processing_restricted = 1`
   - Block new applications
   - Pause automated processing (OCR, KYC)
   - Allow manual admin review

3. **Lift Restriction** (`POST /data-subject-rights/lift-restriction`):
   - Require admin approval or user request
   - Set `processing_restricted = 0`

**Effort**: 4 hours

---

## Part 5: Consent Management System

### 5.1 Consent Database Schema

**Migration to create:**
- `backend/src/migrations/ops/YYYYMMDDHHMMSS-CreateUserConsentsTable.ts`

**Schema:**
```sql
CREATE TABLE user_consents (
  id BIGINT IDENTITY(1,1) PRIMARY KEY,
  user_id BIGINT NOT NULL,
  consent_type NVARCHAR(50) NOT NULL, -- 'privacy_policy', 'cookie_essential', 'cookie_functional', 'data_processing', 'biometric', 'third_party_aws', 'marketing_email', 'marketing_sms', 'marketing_phone', 'marketing_direct_mail'
  consent_given BIT NOT NULL,
  consent_version NVARCHAR(20), -- Policy/terms version
  consented_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
  withdrawn_at DATETIME2 NULL,
  ip_address NVARCHAR(45),
  user_agent NVARCHAR(500),
  notes NVARCHAR(1000) NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_user_consents_user_id (user_id),
  INDEX idx_user_consents_type (consent_type),
  INDEX idx_user_consents_active (user_id, consent_type, withdrawn_at)
);
```

**Effort**: 1 hour

### 5.2 Consent Query Functions

**Files to create:**
- `backend/src/queries/userConsents.ts`

**Functions:**
- `getUserConsents(userId)` - Get all consents for user
- `getActiveConsent(userId, consentType)` - Get latest active consent
- `createConsent(userId, consentType, version, ip, userAgent)` - Record consent
- `withdrawConsent(userId, consentType)` - Withdraw consent
- `hasConsent(userId, consentType)` - Check if user has active consent

**Effort**: 2 hours

### 5.3 Consent Capture Points

**Update existing flows:**

1. **Registration** (`backend/src/routes/auth.ts`):
   - Capture `privacy_policy` consent
   - Capture `data_processing` consent (required for service)
   - Capture `cookie_essential` consent (required for login)

2. **KYC Flow** (`backend/src/routes/kyc.ts`):
   - Before biometric processing, check/require `biometric` consent
   - Before AWS processing, check/require `third_party_aws` consent
   - Show consent dialog if missing

3. **Document Upload** (`backend/src/routes/documents.ts`):
   - Before OCR processing, check/require `data_processing` consent
   - Inform about AWS Textract processing

4. **Profile Contact** (`backend/src/routes/profile.ts`):
   - Update marketing consents (`marketing_email`, `marketing_sms`, etc.)
   - Store in `user_consents` table (in addition to `contact_details`)

**Effort**: 4 hours

### 5.4 Consent Withdrawal

**Files to create:**
- `frontend/src/pages/ConsentManagementPage.tsx`
- `backend/src/routes/dataSubjectRights.ts` (add withdrawal endpoint)

**Features:**
- Show all active consents
- Allow withdrawal (with warnings)
- Explain consequences:
  - Withdrawing `data_processing` → Cannot use service
  - Withdrawing `biometric` → Cannot complete KYC
  - Withdrawing `marketing_*` → No marketing communications

**Effort**: 3 hours

---

## Part 6: Data Processing Consent

### 6.1 Biometric Processing Consent

**Files to modify:**
- `frontend/src/components/kyc/KycFlow.tsx`
- `backend/src/routes/kyc.ts`

**Changes:**

1. **Add consent step** before biometric capture:
   - Show consent dialog: "We use AWS Rekognition for facial recognition..."
   - Explain: Data processed in AWS, stored securely, used for verification only
   - Require explicit acceptance
   - Store consent: `consent_type: 'biometric'`

2. **Backend validation**: Check consent before processing biometrics

**Effort**: 3 hours

### 6.2 Third-Party Data Sharing Consent

**Files to modify:**
- `frontend/src/pages/RegisterPage.tsx` (or separate consent page)
- `backend/src/routes/auth.ts`

**Changes:**

1. **Add AWS consent** to registration or KYC flow:
   - Explain: "We use AWS (Amazon Web Services) for document processing and biometric verification"
   - Explain: Data may be processed in US/EU regions
   - Link to AWS privacy policy
   - Require acceptance for service use
   - Store consent: `consent_type: 'third_party_aws'`

2. **Update Privacy Policy**: Add explicit AWS disclosure section

**Effort**: 2 hours

### 6.3 OCR Processing Consent

**Files to modify:**
- `frontend/src/pages/UnifiedApplicationFormPage.tsx` (document upload)
- `backend/src/routes/documents.ts`

**Changes:**

1. **Inform users** before document upload:
   - "Documents will be processed using AWS Textract OCR"
   - "Extracted data will be used for application processing"
   - Implicit consent via upload action (or explicit checkbox)

**Effort**: 1 hour

---

## Part 7: Data Retention & Deletion Automation

### 7.1 Retention Policy Configuration

**Files to modify:**
- `backend/src/config/env.ts`

**Add retention config:**
```typescript
DATA_RETENTION_KYC_DAYS: z.coerce.number().int().positive().default(1825), // 5 years
DATA_RETENTION_APPLICATIONS_DAYS: z.coerce.number().int().positive().default(2555), // 7 years
DATA_RETENTION_AUDIT_DAYS: z.coerce.number().int().positive().default(2555), // 7 years
DATA_RETENTION_INACTIVE_USER_DAYS: z.coerce.number().int().positive().default(1095), // 3 years
```

**Effort**: 1 hour

### 7.2 Automated Deletion Worker

**Files to create:**
- `backend/src/workers/dataRetentionWorker.ts`
- `backend/src/services/dataRetentionService.ts`

**Implementation:**

1. **Retention Service** (`dataRetentionService.ts`):
   - Find expired data:
     - KYC sessions older than retention period
     - Inactive users (no login for X years)
     - Old audit logs (if policy allows)
   - Anonymize or delete based on policy
   - Send notification before deletion (30 days, 7 days)

2. **Worker** (`dataRetentionWorker.ts`):
   - Run daily via cron
   - Process expired records
   - Generate deletion report

**Effort**: 6 hours

### 7.3 User Notification Before Deletion

**Files to create:**
- `backend/src/services/dataRetentionNotificationService.ts`

**Implementation:**
- Email users 30 days before data deletion
- Email users 7 days before data deletion
- Provide option to extend retention (if policy allows)
- Provide option to download data before deletion

**Effort**: 3 hours

---

## Part 8: Privacy Policy Integration

### 8.1 Registration Flow Integration

**Files to modify:**
- `frontend/src/pages/RegisterPage.tsx`

**Changes:**
- Add privacy policy link and acceptance checkbox (required)
- Add terms of service link (if exists)
- Store consent on registration

**Effort**: 1 hour

### 8.2 Landing Page Integration

**Files to modify:**
- `frontend/src/pages/LandingPage.tsx`
- `frontend/src/components/AppFooter.tsx`

**Changes:**
- Add privacy policy link to footer
- Add cookie policy link to footer
- Ensure links visible on all pages

**Effort**: 1 hour

### 8.3 Privacy Policy Updates

**Files to modify:**
- `frontend/src/pages/PrivacyPolicyPage.tsx`

**Required additions:**
- Explicit AWS disclosure section
- Cookie policy section (or link to separate page)
- Data retention periods
- Data subject rights explanation
- How to exercise rights (contact info, links)
- Third-party data sharing details
- International data transfers (AWS regions)

**Effort**: 2 hours

---

## Part 9: AWS Region Compliance

### 9.1 EU Data Processing

**Files to modify:**
- `backend/src/config/env.ts`
- `backend/src/config/aws.ts`

**Changes:**

1. **Add EU region config**:
   ```typescript
   AWS_REGION_EU: z.string().default('eu-west-1'), // Ireland
   AWS_REGION_US: z.string().default('us-east-1'),
   USE_EU_REGION_FOR_EU_USERS: z.coerce.boolean().default(true),
   ```

2. **Region selection logic**:
   - Detect user location (IP geolocation or user preference)
   - Use EU region for EU users (GDPR requirement)
   - Use US region for non-EU users (or default)

3. **Update AWS clients**:
   - Textract: Use EU region for EU users
   - Rekognition: Use EU region for EU users
   - S3: Use EU region bucket for EU users

**Effort**: 4 hours

### 9.2 Data Processing Agreement Disclosure

**Files to modify:**
- `frontend/src/pages/PrivacyPolicyPage.tsx`

**Add section:**
- "We use AWS (Amazon Web Services) as a data processor"
- Link to AWS DPA: https://aws.amazon.com/compliance/gdpr-center/
- Explain data location and safeguards

**Effort**: 1 hour

---

## Part 10: Audit & Logging Enhancements

### 10.1 Consent Audit Trail

**Files to modify:**
- `backend/src/services/audit.ts`

**Enhancement:**
- Log all consent changes (given, withdrawn)
- Include consent type, version, IP, user agent
- Store in `audit_logs` table

**Effort**: 1 hour

### 10.2 Data Access Logging

**Files to modify:**
- `backend/src/services/audit.ts`

**Enhancement:**
- Log when user exports their data
- Log when user requests deletion
- Log when user restricts processing
- Include IP address and timestamp

**Effort**: 1 hour

---

## Part 11: Frontend Privacy Controls

### 11.1 Privacy Settings Page

**Files to create:**
- `frontend/src/pages/PrivacySettingsPage.tsx` (or add tab to ProfileSettingsPage)

**Sections:**
1. **Cookie Preferences**
   - Essential cookies (always on)
   - Functional cookies (if any)
   - Analytics cookies (if any)

2. **Marketing Preferences**
   - Email marketing
   - SMS notifications
   - Phone calls
   - Direct mail

3. **Data Processing Consents**
   - Biometric processing
   - OCR/document processing
   - Third-party data sharing (AWS)

4. **Data Subject Rights**
   - Export my data
   - Delete my account
   - Restrict processing

**Effort**: 4 hours

### 11.2 Consent History View

**Files to create:**
- Component: `frontend/src/components/privacy/ConsentHistory.tsx`

**Features:**
- Show all consent records
- Show consent/withdrawal dates
- Show consent versions
- Show IP addresses (for transparency)

**Effort**: 2 hours

---

## Part 12: Legal & Compliance Documentation

### 12.1 Data Processing Register

**Files to create:**
- `docs/DATA_PROCESSING_REGISTER.md`

**Content:**
- List all data processing activities
- Legal basis for each (consent, contract, legal obligation)
- Data categories processed
- Third-party processors (AWS)
- Data retention periods
- Security measures

**Effort**: 2 hours

### 12.2 Data Protection Impact Assessment (DPIA)

**Files to create:**
- `docs/DPIA.md`

**Content:**
- High-risk processing identified (biometric data)
- Risk assessment
- Mitigation measures
- Compliance measures

**Effort**: 3 hours (documentation)

---

## Summary of Changes

### Backend Changes (15+ files)

1. **New Tables:**
   - `user_consents` - Consent tracking
   - Migration for consent table

2. **New Services:**
   - `dataExportService.ts` - Generate user data exports
   - `dataDeletionService.ts` - Handle account deletion
   - `dataRestrictionService.ts` - Handle processing restrictions
   - `dataRetentionService.ts` - Automated retention enforcement
   - `dataRetentionNotificationService.ts` - Pre-deletion notifications

3. **New Routes:**
   - `routes/dataSubjectRights.ts` - Data subject rights endpoints
   - Update `routes/auth.ts` - Consent capture on registration
   - Update `routes/kyc.ts` - Biometric consent check
   - Update `routes/documents.ts` - OCR consent check
   - Update `routes/profile.ts` - Consent management

4. **New Queries:**
   - `queries/userConsents.ts` - Consent database operations

5. **Config Updates:**
   - `config/env.ts` - Retention periods, EU region config
   - `config/aws.ts` - EU region support

### Frontend Changes (10+ files)

1. **New Pages:**
   - `pages/CookiePolicyPage.tsx`
   - `pages/CookiePreferencesPage.tsx`
   - `pages/DataExportPage.tsx`
   - `pages/AccountDeletionPage.tsx`
   - `pages/PrivacySettingsPage.tsx` (or tab in ProfileSettingsPage)

2. **New Components:**
   - `components/CookieConsentBanner.tsx`
   - `components/privacy/ConsentHistory.tsx`

3. **New Hooks:**
   - `hooks/useCookieConsent.ts`

4. **Updates:**
   - `pages/RegisterPage.tsx` - Add privacy policy consent
   - `pages/PrivacyPolicyPage.tsx` - Add AWS disclosure, cookie info
   - `components/AppFooter.tsx` - Add privacy/cookie links
   - `components/kyc/KycFlow.tsx` - Add biometric consent step
   - `pages/UnifiedApplicationFormPage.tsx` - Add OCR consent

### Documentation (3 files)

1. `docs/DATA_PROCESSING_REGISTER.md`
2. `docs/DPIA.md`
3. Update `MDs/PENTEST_04_Data_Security_Privacy.md`

---

## Effort Breakdown

| Task | Estimated Time |
|------|----------------|
| Cookie consent banner & management | 8 hours |
| Cookie policy page | 2 hours |
| Privacy policy consent on registration | 2 hours |
| Consent database & queries | 3 hours |
| Data export (Right to Access) | 6 hours |
| Account deletion (Right to Erasure) | 8 hours |
| Processing restriction (Right to Restrict) | 4 hours |
| Consent capture in KYC/document flows | 4 hours |
| Consent withdrawal UI | 3 hours |
| Data retention automation | 9 hours |
| Privacy settings page | 4 hours |
| AWS EU region support | 4 hours |
| Privacy policy updates | 2 hours |
| Legal documentation (DPIA, register) | 5 hours |
| Testing & validation | 8 hours |
| **Total** | **64 hours (~8 days)** |

---

## Priority Implementation Order

### Phase 1: Critical (Week 1)
1. ✅ Cookie consent banner (legal requirement)
2. ✅ Privacy policy consent on registration
3. ✅ Consent database schema
4. ✅ Basic data export (Right to Access)

### Phase 2: High Priority (Week 2)
5. ✅ Account deletion (Right to Erasure)
6. ✅ Cookie policy page
7. ✅ Consent management UI
8. ✅ Biometric consent in KYC flow

### Phase 3: Important (Week 3)
9. ✅ Data retention automation
10. ✅ AWS EU region support
11. ✅ Privacy settings page
12. ✅ Processing restriction

### Phase 4: Documentation (Week 4)
13. ✅ Data Processing Register
14. ✅ DPIA document
15. ✅ Privacy policy updates

---

## Risk Mitigation

1. **Legal Review**: Have legal team review consent language and privacy policy
2. **User Communication**: Notify existing users about new consent requirements
3. **Gradual Rollout**: Implement cookie consent first, then data rights
4. **Testing**: Test all data export/deletion flows thoroughly
5. **Backup Strategy**: Ensure data exports work before enabling deletion
6. **Compliance Check**: Verify against GDPR Articles 6, 7, 13, 15, 17, 20, 21

---

## Key Compliance Requirements Met

### GDPR Articles:
- **Article 6** (Lawful basis): ✅ Consent captured and stored
- **Article 7** (Conditions for consent): ✅ Explicit, withdrawable consent
- **Article 13** (Information to be provided): ✅ Privacy policy + cookie policy
- **Article 15** (Right of access): ✅ Data export functionality
- **Article 17** (Right to erasure): ✅ Account deletion
- **Article 20** (Right to data portability): ✅ Structured export (JSON/CSV)
- **Article 21** (Right to object): ✅ Marketing consent management
- **Article 30** (Records of processing): ✅ Data Processing Register

### POPIA Requirements:
- **Section 18** (Consent): ✅ Explicit consent capture
- **Section 23** (Right of access): ✅ Data export
- **Section 24** (Right to correction): ✅ Profile update endpoints
- **Section 25** (Right to deletion): ✅ Account deletion
- **Section 26** (Objection to processing): ✅ Marketing consent flags

---

## Testing Checklist

- [ ] Cookie consent banner appears on first visit
- [ ] Cookie preferences can be updated
- [ ] Privacy policy consent required for registration
- [ ] Data export generates complete JSON/CSV
- [ ] Account deletion works (soft delete)
- [ ] Account deletion blocks if active applications
- [ ] Consent withdrawal updates database
- [ ] Biometric consent required before KYC
- [ ] AWS consent captured and stored
- [ ] Data retention worker runs correctly
- [ ] Pre-deletion notifications sent
- [ ] EU users' data processed in EU region
- [ ] All consent records audited
- [ ] Privacy policy links visible on all pages

---

## Future Enhancements

1. **Consent Analytics Dashboard** (Admin):
   - View consent rates
   - Track consent withdrawals
   - Monitor compliance

2. **Automated Compliance Reporting**:
   - Generate compliance reports
   - Track data subject requests
   - Monitor retention compliance

3. **Enhanced Anonymization**:
   - Better anonymization for deleted users
   - Pseudonymization for analytics
   - Data masking for test environments

4. **Multi-Language Support**:
   - Privacy policy in multiple languages
   - Consent dialogs in user's language
   - Cookie policy translations

5. **Consent API** (for integrations):
   - Allow third-party systems to check consent
   - Webhook for consent changes
   - API for consent management
