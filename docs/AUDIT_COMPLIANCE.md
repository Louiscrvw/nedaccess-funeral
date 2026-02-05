# Audit & Compliance Logging Guide

## Overview

This document outlines how NedAccess logging meets GDPR, POPIA, and banking compliance requirements.

---

## Legal Requirements

### GDPR (General Data Protection Regulation)

#### Article 15 - Right of Access

**Requirement**: Data controllers must provide subjects with information about how their data is processed, including "recipients or categories of recipients to whom the personal data have been disclosed."

**Implementation**:
- ✅ All document access logged to `audit_log`
- ✅ All KYC document views tracked
- ✅ All financial data access recorded
- ✅ Data access summaries available via `data_access_summary` table

**Compliance Query**:
```sql
-- Get all access to a user's data
SELECT 
  action,
  resource_type,
  created_at,
  ip
FROM audit_log
WHERE resource_id = @user_id
  OR actor_id = @user_id
ORDER BY created_at DESC
```

#### Article 30 - Records of Processing Activities

**Requirement**: Maintain records of processing activities

**Implementation**:
- ✅ `audit_log` table records all processing activities
- ✅ Includes: who (actor_id), what (action), when (created_at), where (ip), why (meta)

#### Article 32 - Security of Processing

**Requirement**: Implement appropriate technical measures including logging

**Implementation**:
- ✅ All authentication failures logged
- ✅ All authorization violations logged
- ✅ All security events tracked
- ✅ PII redacted from logs (prevents data breach via logs)

---

### POPIA (Protection of Personal Information Act - South Africa/Namibia)

#### Section 18 - Security Safeguards

**Requirement**: Implement appropriate safeguards including audit trails

**Implementation**:
- ✅ Complete audit trail in `audit_log`
- ✅ Security event monitoring
- ✅ Access control violations logged
- ✅ Failed authentication attempts tracked

#### Section 19 - Notification of Security Compromise

**Requirement**: Ability to identify when security breach occurs

**Implementation**:
- ✅ Real-time security event logging
- ✅ Alerting on suspicious patterns
- ✅ Failed access attempt tracking
- ✅ High error rate detection

---

### Banking Compliance (Namibia)

#### Record Retention

**Requirement**: Financial records retained for 7 years

**Implementation**:
- ✅ Separate `verifytoday_logs` database for long-term retention
- ✅ Application-related audit logs linked via `application_id`
- ⚠️ **Action Required**: Implement automated retention policy
  - Keep audit logs for 7 years
  - Archive after 2 years (move to cold storage)
  - Delete after 7 years (except ongoing investigations)

#### Audit Trail Requirements

**Must Track**:
- ✅ Who accessed financial data
- ✅ When access occurred
- ✅ What data was accessed
- ✅ Why access occurred (operation type)
- ✅ Where access came from (IP address)

---

## Logged Operations

### Create Operations

| Resource | Action | Logged |
|----------|--------|--------|
| Applications | `application.submit` | ✅ |
| Users | `user.register` | ✅ |
| Documents | `document.register` | ✅ |
| KYC Documents | `kyc.document.register` | ✅ |

### Read Operations (Compliance Critical)

| Resource | Action | Logged |
|----------|--------|--------|
| KYC Documents | `kyc.document.view` | ✅ |
| Application Documents | `document.view` | ✅ |
| OCR Results | `document.ocr.view` | ✅ |
| Income Verification | `income_verification.view` | ✅ |
| Application Lists | `admin.applications.list` | ⚠️ Optional |
| User Lists | `admin.users.list` | ⚠️ Optional |

### Update Operations

| Resource | Action | Logged |
|----------|--------|--------|
| Applications | `application.update` | ✅ |
| User Roles | `user.roles_updated` | ✅ |
| Passwords | `user.password.change` | ✅ |
| KYC Reviews | `kyc.review.*` | ✅ |
| Workflow Transitions | `application.{transition}` | ✅ |

### Delete Operations

| Resource | Action | Logged |
|----------|--------|--------|
| Account Deletion | `data_subject_rights.account_deleted` | ✅ |
| KYC Documents (soft) | `kyc.document.deleted` | ⚠️ Via account deletion |

---

## Data Subject Rights (GDPR Chapter 3)

### Article 15 - Right of Access

**Endpoint**: `POST /data-subject-rights/export`

**What's Exported**:
- User profile data
- Application history
- KYC session metadata (no biometric data)
- Consent history
- Audit trail (user's own actions)

**Logged**:
```typescript
await audit({
  actorId: userId,
  action: 'data_subject_rights.export_requested',
  resourceType: 'user',
  resourceId: userId,
  ip: req.ip,
  meta: { exportId },
});
```

### Article 17 - Right to Erasure

**Endpoint**: `DELETE /data-subject-rights/account`

**What's Deleted**:
- Personal information (anonymized)
- Contact details
- Biometric data
- KYC documents

**What's Retained** (anonymized):
- Application records (7-year retention)
- Audit trail (anonymized actor_id)
- Workflow history

**Logged**:
```typescript
await audit({
  actorId: userId,
  action: 'data_subject_rights.account_deleted',
  resourceType: 'user',
  resourceId: userId,
  ip: req.ip,
  meta: { deletionType: 'soft_delete', anonymized: true },
});
```

---

## Data Access Summary (Compliance Reporting)

### Table: `data_access_summary`

**Purpose**: Aggregate daily access statistics for compliance reports

**Schema**:
```sql
CREATE TABLE data_access_summary (
  id BIGINT PRIMARY KEY,
  user_id BIGINT,
  resource_type NVARCHAR(50),  -- 'kyc_document', 'application', 'ocr_result'
  access_date DATE,
  view_count INT,
  download_count INT,
  last_accessed_at DATETIME2
)
```

**Usage**:
```typescript
// Record access (called automatically in routes)
await recordDataAccess(userId, 'kyc_document', 'view');

// Get compliance report for user
const report = await getDataAccessReport(userId, dateFrom, dateTo);
```

**Report Output**:
```json
[
  {
    "resourceType": "kyc_document",
    "totalViews": 12,
    "totalDownloads": 3,
    "lastAccess": "2026-01-29T15:30:00Z"
  },
  {
    "resourceType": "application",
    "totalViews": 45,
    "totalDownloads": 0,
    "lastAccess": "2026-01-28T11:20:00Z"
  }
]
```

---

## Audit Log Schema

### Main Audit Log

**Database**: `verifytoday_logs`
**Table**: `audit_log`

**Columns**:
- `id` - Primary key
- `actor_id` - User who performed action (VARCHAR 64)
- `action` - Action performed (VARCHAR 64)
- `resource_type` - Type of resource (VARCHAR 64)
- `resource_id` - Specific resource ID (VARCHAR 64)
- `application_id` - Related application (BIGINT, nullable)
- `ip` - Client IP address (VARCHAR 64, nullable)
- `meta` - Additional context (JSON, sanitized)
- `created_at` - Timestamp (indexed)

**Indexes**:
- Primary key on `id`
- Index on `created_at` (for time-based queries)
- Index on `application_id` (for application audit trails)
- Index on `actor_id` (for user activity reports)

### Document Access Log

**Database**: `nedaccess` (OPS)
**Table**: `document_access_logs`

**Purpose**: Detailed document access tracking

**Columns**:
- `id` - Primary key
- `document_type` - 'kyc_document' | 'application_document'
- `document_id` - Document ID
- `user_id` - Accessor
- `api_key_id` - If accessed via API
- `access_method` - 'view' | 'download'
- `ip_address` - Client IP
- `user_agent` - Browser/client info
- `status` - 'success' | 'denied' | 'not_found'
- `error_message` - If failed
- `disposition` - 'inline' | 'attachment'
- `created_at` - Timestamp

---

## Compliance Queries

### Data Access Report (GDPR Article 15)

```sql
-- Who accessed this user's data?
SELECT 
  al.actor_id,
  u.email as accessor_email,
  al.action,
  al.resource_type,
  al.created_at,
  al.ip
FROM audit_log al
LEFT JOIN users u ON u.id = TRY_CAST(al.actor_id AS BIGINT)
WHERE al.resource_id = @user_id
  OR (al.meta LIKE '%"user_id":"' + @user_id + '"%')
ORDER BY al.created_at DESC
```

### User Activity Report

```sql
-- What did this user do?
SELECT 
  action,
  resource_type,
  resource_id,
  created_at,
  ip,
  meta
FROM audit_log
WHERE actor_id = @user_id
  AND created_at BETWEEN @date_from AND @date_to
ORDER BY created_at DESC
```

### Document Access Report

```sql
-- Document access history
SELECT 
  dal.document_type,
  dal.document_id,
  dal.access_method,
  dal.created_at,
  dal.ip_address,
  u.email as accessor_email
FROM document_access_logs dal
INNER JOIN users u ON dal.user_id = u.id
WHERE dal.user_id = @user_id
  AND dal.created_at BETWEEN @date_from AND @date_to
ORDER BY dal.created_at DESC
```

### Security Incident Report

```sql
-- Security events for user
SELECT 
  action,
  created_at,
  ip,
  meta
FROM audit_log
WHERE actor_id = @user_id
  AND (
    action LIKE 'auth.%' 
    OR action LIKE 'authz.%' 
    OR action LIKE 'account.%'
  )
  AND created_at BETWEEN @date_from AND @date_to
ORDER BY created_at DESC
```

---

## PII Sanitization

### Automatic Redaction

The audit service (`backend/src/services/audit.ts`) automatically redacts PII from the `meta` field before storage:

**Redacted**:
- Email addresses
- Phone numbers
- ID numbers
- Names (first, last, full)
- Addresses
- Dates of birth

**Preserved**:
- Resource IDs (userId, applicationId, documentId)
- Status codes
- Counts and totals
- Duration metrics
- Document keys (safe identifiers)

**Example**:
```typescript
// Input meta
{
  email: 'user@example.com',      // ← Redacted
  firstName: 'John',              // ← Redacted
  count: 5,                       // ✓ Kept
  status: 'SUBMITTED',            // ✓ Kept
  applicationId: 123              // ✓ Kept
}

// Stored meta
{
  count: 5,
  status: 'SUBMITTED',
  applicationId: 123
}
```

---

## Compliance Checklist

### Before Go-Live

- [ ] Run migration to create `data_access_summary` table
- [ ] Verify all document access routes log to audit
- [ ] Test data export includes audit trail
- [ ] Test account deletion preserves audit logs (anonymized)
- [ ] Set up log retention policies
- [ ] Configure alerting for security events
- [ ] Train support team on audit log queries

### Monthly Review

- [ ] Review failed login patterns
- [ ] Check for privilege escalation attempts
- [ ] Verify audit log growth rate (storage planning)
- [ ] Test compliance queries
- [ ] Review and update PII redaction rules

### Quarterly Audit

- [ ] Full compliance audit of logging
- [ ] Test data subject access requests
- [ ] Verify retention policies enforced
- [ ] Review security incident logs
- [ ] Update documentation

---

## Log Retention Policy

### Audit Logs (`audit_log`)

**Retention**: 7 years (financial compliance)

**Policy**:
1. Active storage: Last 2 years
2. Archive storage: 2-7 years (compressed, cold storage)
3. Delete: After 7 years (unless legal hold)

**Implementation**:
```sql
-- Archive old logs (run quarterly)
INSERT INTO audit_log_archive
SELECT * FROM audit_log
WHERE created_at < DATEADD(year, -2, GETUTCDATE())

-- Delete archived logs from main table
DELETE FROM audit_log
WHERE created_at < DATEADD(year, -2, GETUTCDATE())

-- Delete expired archive logs
DELETE FROM audit_log_archive
WHERE created_at < DATEADD(year, -7, GETUTCDATE())
```

### Document Access Logs

**Retention**: 1 year (GDPR minimum)

**Policy**:
- Delete after 1 year
- Exception: Ongoing investigations

### Data Access Summary

**Retention**: 1 year

**Policy**:
- Used for compliance reports
- Cleanup via `cleanupOldAccessSummary(365)`

---

## Data Subject Rights Implementation

### Right of Access (GDPR Article 15)

**Endpoint**: `POST /data-subject-rights/export`

**Exported Data Includes**:
```json
{
  "user": { /* User profile */ },
  "identity": { /* Identity details */ },
  "addresses": [ /* Address history */ ],
  "employment": { /* Employment info */ },
  "contactDetails": { /* Contact info */ },
  "applications": [ /* Application history */ ],
  "kycSessions": [ /* KYC metadata only */ ],
  "consents": [ /* Consent history */ ],
  "auditTrail": [ /* User's own actions */ ]
}
```

**Audit Log Created**:
```typescript
{
  actorId: userId,
  action: 'data_subject_rights.export_requested',
  resourceType: 'user',
  resourceId: userId,
  ip: req.ip,
  meta: {
    exportId: 'export_...',
    fileSize: 45678,
    expiresAt: '2026-01-30T12:00:00Z'
  }
}
```

### Right to Erasure (GDPR Article 17)

**Endpoint**: `DELETE /data-subject-rights/account`

**What Happens**:
1. **Deleted** (PII removed):
   - Personal information (`first_name`, `last_name`, etc. → NULL)
   - Contact details (email → `deleted_user_[id]@deleted.local`)
   - Biometric data (KYC documents, selfies)
   - Login credentials

2. **Retained** (anonymized):
   - Application records (user_id retained, linked to anonymized user)
   - Audit trail (actor_id preserved as anonymized user ID)
   - Workflow history

**Audit Log Created**:
```typescript
{
  actorId: userId,  // Before anonymization
  action: 'data_subject_rights.account_deleted',
  resourceType: 'user',
  resourceId: userId,
  ip: req.ip,
  meta: {
    deletionType: 'soft_delete',
    anonymized: true
  }
}
```

**Post-Deletion State**:
```sql
-- Users table after deletion
{
  id: 123,                                    // ✓ Preserved
  email: 'deleted_user_123@deleted.local',    // Anonymized
  first_name: NULL,                           // Deleted
  last_name: NULL,                            // Deleted
  cell_phone: NULL,                           // Deleted
  id_number: NULL,                            // Deleted
  deleted_at: '2026-01-29T10:00:00Z'          // Marked
}

-- Audit logs preserved
{
  actor_id: '123',  // Links to anonymized user
  action: 'application.submit',
  // ... other fields preserved
}
```

---

## Compliance Reporting

### Generate User Data Access Report

**API**: `GET /admin/data-access-reports/:userId`

**Response**:
```json
{
  "userId": "123",
  "dateRange": {
    "from": "2026-01-01",
    "to": "2026-01-31"
  },
  "summary": [
    {
      "resourceType": "kyc_document",
      "totalViews": 8,
      "totalDownloads": 2,
      "lastAccess": "2026-01-29T15:30:00Z"
    }
  ],
  "detailedAccess": [
    {
      "date": "2026-01-29",
      "action": "kyc.document.view",
      "resourceId": "456",
      "ip": "192.168.1.1"
    }
  ]
}
```

### Generate Security Incident Report

**API**: `GET /admin/security-events/summary`

**Response**:
```json
{
  "period": {
    "from": "2026-01-01",
    "to": "2026-01-31"
  },
  "summary": [
    {
      "eventType": "auth.login.failed",
      "count": 234,
      "uniqueUsers": 45,
      "lastOccurrence": "2026-01-29T23:45:00Z"
    },
    {
      "eventType": "authz.forbidden",
      "count": 12,
      "uniqueUsers": 4,
      "lastOccurrence": "2026-01-28T16:20:00Z"
    }
  ]
}
```

---

## Forensic Analysis

### Investigate Security Incident

**Scenario**: Suspicious login activity reported

**Steps**:

1. **Find all events for user**:
```sql
SELECT * FROM audit_log
WHERE actor_id = @user_id
  AND created_at BETWEEN @incident_start AND @incident_end
ORDER BY created_at DESC
```

2. **Find all events from IP**:
```sql
SELECT * FROM audit_log
WHERE ip = @suspicious_ip
  AND created_at BETWEEN @incident_start AND @incident_end
ORDER BY created_at DESC
```

3. **Correlate with request IDs**:
```sql
SELECT * FROM audit_log
WHERE meta LIKE '%"requestId":"' + @correlation_id + '"%'
```

4. **Check document access**:
```sql
SELECT * FROM document_access_logs
WHERE user_id = @user_id
  AND created_at BETWEEN @incident_start AND @incident_end
```

### Investigate Data Breach

**Scenario**: Unauthorized data access suspected

**Steps**:

1. **Find all document access**:
```sql
SELECT 
  dal.*,
  u.email as accessor_email,
  u.roles
FROM document_access_logs dal
INNER JOIN users u ON dal.user_id = u.id
WHERE dal.document_id IN (@suspicious_document_ids)
  AND dal.created_at BETWEEN @incident_start AND @incident_end
```

2. **Check audit trail**:
```sql
SELECT 
  al.*,
  u.email as actor_email
FROM audit_log al
LEFT JOIN users u ON u.id = TRY_CAST(al.actor_id AS BIGINT)
WHERE (al.action = 'kyc.document.view' OR al.action = 'document.view')
  AND al.resource_id IN (@suspicious_document_ids)
```

3. **Identify pattern**:
- Unusual access times?
- Unusual IP addresses?
- Bulk downloads?
- Unauthorized role access?

---

## Best Practices

### DO:
✅ Log all sensitive data access (compliance requirement)
✅ Include requestId in all logs (correlation)
✅ Use structured logging (machine-parseable)
✅ Redact PII from logs (privacy by design)
✅ Log security events immediately (real-time detection)
✅ Preserve audit logs even after account deletion

### DON'T:
❌ Log full user objects (PII exposure)
❌ Log passwords/tokens/secrets (security risk)
❌ Skip logging for "read" operations (compliance gap)
❌ Delete audit logs prematurely (legal requirement)
❌ Log to console in production (use structured logger)

---

## Incident Response Procedures

### Data Breach (Unauthorized Access)

1. **Immediate** (0-1 hour):
   - Query audit logs for affected resources
   - Identify scope of breach (what data, how many users)
   - Revoke compromised credentials/tokens
   - Lock affected accounts

2. **Short-term** (1-24 hours):
   - Notify affected users (GDPR Article 34)
   - Report to data protection authority (if >high risk)
   - Generate compliance report
   - Preserve logs (legal hold)

3. **Long-term** (24+ hours):
   - Root cause analysis
   - Implement additional safeguards
   - Update logging (if gaps found)
   - Employee training

### Suspicious Activity

1. Review audit logs for pattern
2. Check if legitimate user behavior
3. If suspicious:
   - Lock account temporarily
   - Send security alert to user
   - Require password reset
   - Investigate further

---

## Compliance Certification

### Annual Audit Requirements

**Provide**:
1. Audit log schema documentation
2. Sample audit log entries
3. Data access summary reports
4. Security event statistics
5. PII redaction proof
6. Retention policy documentation
7. Incident response procedures

**Demonstrate**:
- All sensitive data access is logged
- Logs are tamper-proof (append-only table)
- PII is sanitized
- Retention policies are enforced
- Data subject rights are supported

---

## Related Documentation

- [Logging Standards](./LOGGING_STANDARDS.md)
- [Security Events Catalog](./SECURITY_EVENTS.md)
- [Log Analysis Guide](./LOG_ANALYSIS.md)
- [RPA Integration Guide](./RPA_INTEGRATION_GUIDE.md)
