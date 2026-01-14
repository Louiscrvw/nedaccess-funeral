# SQL Migration Test Cases

**Purpose**: Verify all centralized SQL queries work correctly after migration  
**Environment**: Staging (`https://nedaccess.today-ww.net`)  
**Date**: 2026-01-13  
**Status**: Ready for Testing

## Pre-Testing Checklist

- [X] Backend deployed to staging
- [X] Database migrations run successfully
- [X] PM2 processes running (check `pm2 status`)
- [X] Health endpoint responding: `https://nedaccess.today-ww.net/api/healthz`
- [X] Test user credentials ready
- [X] Agent user credentials ready
- [X] Admin user credentials ready

## Test Environment Setup

### Test Users Needed
1. **Regular User** (self-service application)
2. **Agent User** (client management, agent applications)
3. **Admin User** (admin endpoints)
4. **OPS User** (operations endpoints)

### Testing Tools
- **Browser**: Chrome/Firefox (for UI testing)
- **API Client**: Postman, Thunder Client, or curl
- **Console**: Browser DevTools for API inspection

## Test Cases by Module

---

## 1. Authentication & User Management

### 1.1: User Login
**Endpoint**: `POST /api/auth/login`

**Test Cases**:
```javascript
// TC1.1.1: Valid login
POST /api/auth/login
Body: { "username": "testuser", "password": "password123" }
Expected: 200, { token, user: { id, email, roles } }

// TC1.1.2: Invalid credentials
POST /api/auth/login
Body: { "username": "testuser", "password": "wrong" }
Expected: 401, { error: "invalid_credentials" }

// TC1.1.3: Non-existent user
POST /api/auth/login
Body: { "username": "nonexistent", "password": "password123" }
Expected: 401, { error: "invalid_credentials" }
```

**Queries Used**:
- `QUsers.getUserByUsername()`
- `QUsers.getUserByEmail()`

**Verification**:
- ✅ Login successful with correct credentials
- ✅ Login fails with wrong credentials
- ✅ Session cookie set correctly

---

### 1.2: User Profile
**Endpoint**: `GET /api/users/me`

**Test Cases**:
```javascript
// TC1.2.1: Get logged-in user profile
GET /api/users/me
Headers: { Cookie: "session=..." }
Expected: 200, { id, email, username, roles, firstName, lastName }

// TC1.2.2: Unauthenticated request
GET /api/users/me
Expected: 401, { error: "unauthorized" }
```

**Queries Used**:
- `QUsers.getUserById()`

**Verification**:
- ✅ Profile data matches database
- ✅ All fields populated correctly

---

### 1.3: Update User Email
**Endpoint**: `PUT /api/profile/email`

**Test Cases**:
```javascript
// TC1.3.1: Update email successfully
PUT /api/profile/email
Body: { "email": "newemail@test.com" }
Expected: 200, { ok: true }

// TC1.3.2: Duplicate email
PUT /api/profile/email
Body: { "email": "existing@test.com" }
Expected: 409, { error: "email_already_exists" }

// TC1.3.3: Invalid email format
PUT /api/profile/email
Body: { "email": "invalid-email" }
Expected: 400, { error: "invalid_email" }
```

**Queries Used**:
- `QUsers.checkEmailExists()`
- `QUsers.updateUserEmail()`
- `QUsers.updateContactDetailsEmail()`

**Verification**:
- ✅ Email updated in database
- ✅ Duplicate emails rejected
- ✅ Audit log created

---

## 2. Agent Client Management

### 2.1: Create Client
**Endpoint**: `POST /api/agents/clients`

**Test Cases**:
```javascript
// TC2.1.1: Create new client with email
POST /api/agents/clients
Body: {
  "email": "newclient@test.com",
  "firstName": "John",
  "lastName": "Doe",
  "mobile": "+264812345678"
}
Expected: 201, { userId, created: true }

// TC2.1.2: Create client without email (mobile only)
POST /api/agents/clients
Body: {
  "firstName": "Jane",
  "lastName": "Smith",
  "mobile": "+264812345679"
}
Expected: 201, { userId, created: true }

// TC2.1.3: Duplicate email (should return existing user)
POST /api/agents/clients
Body: {
  "email": "existing@test.com",
  "firstName": "Test",
  "lastName": "User"
}
Expected: 200, { userId, created: false }

// TC2.1.4: Invalid data
POST /api/agents/clients
Body: { "firstName": "Test" } // Missing required fields
Expected: 400, { error: "invalid_body" }
```

**Queries Used**:
- `QUsers.checkEmailExists()`
- `QUsers.getUserByPhone()`
- `QUsers.getUserByIdNumber()`
- `QUsers.insertUserForAgent()`
- `QUsers.linkUserToAgent()`

**Verification**:
- ✅ New user created in database
- ✅ User linked to agent (`onboarded_by_agent_id`)
- ✅ Duplicate detection works
- ✅ Audit log created

---

### 2.2: Search for Client
**Endpoint**: `GET /api/agents/clients/search`

**Test Cases**:
```javascript
// TC2.2.1: Search by email
GET /api/agents/clients/search?email=test@test.com
Expected: 200, { exists: true, user: {...}, identity: {...} }

// TC2.2.2: Search by phone
GET /api/agents/clients/search?phone=+264812345678
Expected: 200, { exists: true, user: {...} }

// TC2.2.3: Search by ID number
GET /api/agents/clients/search?id_number=12345678&id_type=NATIONAL_ID
Expected: 200, { exists: true, user: {...}, identity: {...} }

// TC2.2.4: Non-existent user
GET /api/agents/clients/search?email=nonexistent@test.com
Expected: 200, { exists: false, user: null }

// TC2.2.5: Missing search params
GET /api/agents/clients/search
Expected: 400, { error: "email_phone_or_id_number_required" }
```

**Queries Used**:
- `QUsers.getUserForAgentClientManagement()`
- `QIdentities.getIdentityDetailsByUserId()`
- `QEmploymentDetails.getEmploymentDetailsByUserId()`
- `QAddresses.getAddressesByUserId()`

**Verification**:
- ✅ User found by all search methods
- ✅ Identity data returned correctly
- ✅ Employment data returned correctly
- ✅ Address data returned correctly

---

### 2.3: List Agent Clients
**Endpoint**: `GET /api/agents/clients`

**Test Cases**:
```javascript
// TC2.3.1: List all clients
GET /api/agents/clients
Expected: 200, { clients: [{id, email, kycStatus, ...}] }

// TC2.3.2: Search clients
GET /api/agents/clients?search=john
Expected: 200, { clients: [{...}] } // Filtered results

// TC2.3.3: Empty list
GET /api/agents/clients
Expected: 200, { clients: [] } // New agent with no clients
```

**Queries Used**:
- `QUsers.getAgentClientsFull()`

**Verification**:
- ✅ Only agent's clients returned
- ✅ Search filters work
- ✅ KYC status included
- ✅ Results sorted correctly

---

### 2.4: Get Client Details
**Endpoint**: `GET /api/agents/clients/:userId`

**Test Cases**:
```javascript
// TC2.4.1: Get own client details
GET /api/agents/clients/123
Expected: 200, { client: {...} }

// TC2.4.2: Get another agent's client
GET /api/agents/clients/456 // Belongs to different agent
Expected: 404, { error: "client_not_found" }

// TC2.4.3: Non-existent client
GET /api/agents/clients/99999
Expected: 404, { error: "client_not_found" }
```

**Queries Used**:
- `QUsers.getClientDetailsById()`
- `QUsers.verifyClientBelongsToAgent()`

**Verification**:
- ✅ Client details returned
- ✅ Agent ownership enforced
- ✅ All fields populated

---

### 2.5: Update Client Identity
**Endpoint**: `PUT /api/agents/clients/:userId/identity`

**Test Cases**:
```javascript
// TC2.5.1: Update identity fields
PUT /api/agents/clients/123/identity
Body: {
  "first_name": "John",
  "last_name": "Doe",
  "date_of_birth": "1990-01-01",
  "nationality": "Namibian"
}
Expected: 200, { ok: true }

// TC2.5.2: Update another agent's client
PUT /api/agents/clients/456/identity
Body: { "first_name": "Test" }
Expected: 404, { error: "client_not_found" }

// TC2.5.3: Invalid data
PUT /api/agents/clients/123/identity
Body: { "sex": "Invalid" } // Must be M/F/Other
Expected: 400, { error: "invalid_body" }
```

**Queries Used**:
- `QUsers.verifyClientBelongsToAgent()`
- `QIdentities.createOrUpdateIdentity()` (via service)

**Verification**:
- ✅ Identity updated in database
- ✅ Agent ownership enforced
- ✅ Audit log created

---

## 3. Applications

### 3.1: Create Application
**Endpoint**: `POST /api/applications`

**Test Cases**:
```javascript
// TC3.1.1: User creates application
POST /api/applications
Body: {
  "productKey": "personal_loan_v1",
  "userId": "current_user_id"
}
Expected: 201, { applicationId, status: "draft" }

// TC3.1.2: Agent creates application for client
POST /api/applications
Body: {
  "productKey": "funeral_cover_v1",
  "userId": "client_id"
}
Expected: 201, { applicationId }

// TC3.1.3: Invalid product
POST /api/applications
Body: { "productKey": "nonexistent" }
Expected: 400 or 404
```

**Queries Used**:
- `QApplications.insertApplication()`
- `QProducts.getProductByKey()`

**Verification**:
- ✅ Application created in database
- ✅ Status set to "draft"
- ✅ User linked correctly
- ✅ Audit log created

---

### 3.2: Get Application
**Endpoint**: `GET /api/applications/:id`

**Test Cases**:
```javascript
// TC3.2.1: User gets own application
GET /api/applications/123
Expected: 200, { id, productKey, status, createdAt, ... }

// TC3.2.2: Agent gets client application
GET /api/applications/123
Expected: 200, { ... }

// TC3.2.3: Unauthorized access
GET /api/applications/456 // Different user's app
Expected: 403, { error: "forbidden" }

// TC3.2.4: Non-existent application
GET /api/applications/99999
Expected: 404, { error: "not_found" }
```

**Queries Used**:
- `QApplications.getApplicationById()`
- `QApplications.getApplicationByIdWithClientInfo()`

**Verification**:
- ✅ Application data correct
- ✅ Ownership enforced
- ✅ All fields present

---

### 3.3: Update Application Answers
**Endpoint**: `PATCH /api/applications/:id/answers`

**Test Cases**:
```javascript
// TC3.3.1: Update single answer
PATCH /api/applications/123/answers
Body: {
  "answers": {
    "applicant_first_name": "John"
  }
}
Expected: 200, { ok: true }

// TC3.3.2: Update multiple answers
PATCH /api/applications/123/answers
Body: {
  "answers": {
    "applicant_first_name": "John",
    "applicant_last_name": "Doe",
    "applicant_dob": "1990-01-01"
  }
}
Expected: 200, { ok: true }

// TC3.3.3: Unauthorized update
PATCH /api/applications/456/answers
Body: { "answers": {...} }
Expected: 403, { error: "forbidden" }
```

**Queries Used**:
- `QApplicationAnswers.getPreviousAnswerValue()`
- `QApplicationAnswers.upsertAnswer()`

**Verification**:
- ✅ Answers saved to database
- ✅ Previous values logged for audit
- ✅ Timestamps updated

---

### 3.4: Update Section Answers
**Endpoint**: `PUT /api/applications/:id/sections/:sectionKey`

**Test Cases**:
```javascript
// TC3.4.1: Update section with repeater data
PUT /api/applications/123/sections/beneficiaries
Body: {
  "answers": [
    { "name": "John Doe", "relationship": "Spouse", "percentage": 50 },
    { "name": "Jane Doe", "relationship": "Child", "percentage": 50 }
  ]
}
Expected: 200, { ok: true }

// TC3.4.2: Update empty section
PUT /api/applications/123/sections/dependents
Body: { "answers": [] }
Expected: 200, { ok: true }

// TC3.4.3: Unauthorized update
PUT /api/applications/456/sections/beneficiaries
Body: { "answers": [...] }
Expected: 403, { error: "forbidden" }
```

**Queries Used**:
- `QApplicationSections.getPreviousSectionData()`
- `QApplicationSections.upsertSectionAnswer()`

**Verification**:
- ✅ Section data saved
- ✅ Previous values logged
- ✅ JSON structure correct

---

### 3.5: Submit Application
**Endpoint**: `POST /api/applications/:id/submit`

**Test Cases**:
```javascript
// TC3.5.1: Submit valid application
POST /api/applications/123/submit
Expected: 200, { ok: true, status: "submitted" }

// TC3.5.2: Submit incomplete application
POST /api/applications/123/submit
Expected: 400, { error: "validation_failed", missing: [...] }

// TC3.5.3: Submit already submitted application
POST /api/applications/123/submit
Expected: 400, { error: "already_submitted" }
```

**Queries Used**:
- `QApplications.getApplicationById()`
- `QApplications.updateApplicationStatus()`
- `QApplicationAnswers.getAnswersByApplicationId()`

**Verification**:
- ✅ Status updated to "submitted"
- ✅ Validation works
- ✅ Audit log created
- ✅ Notifications sent

---

## 4. Documents

### 4.1: Upload Document
**Endpoint**: `POST /api/applications/:id/documents`

**Test Cases**:
```javascript
// TC4.1.1: Upload valid document
POST /api/applications/123/documents
Body: FormData {
  file: [PDF file],
  documentType: "id_document"
}
Expected: 201, { documentId, filename, status: "uploaded" }

// TC4.1.2: Upload invalid file type
POST /api/applications/123/documents
Body: FormData { file: [.exe file] }
Expected: 400, { error: "invalid_file_type" }

// TC4.1.3: Upload too large file
POST /api/applications/123/documents
Body: FormData { file: [50MB file] }
Expected: 413, { error: "file_too_large" }
```

**Queries Used**:
- `QDocuments.insertApplicationDocumentWithContent()`
- `QDocuments.getDocumentsByApplicationId()`

**Verification**:
- ✅ File saved to storage
- ✅ Database record created
- ✅ Metadata correct

---

### 4.2: Get Document
**Endpoint**: `GET /api/documents/:documentId`

**Test Cases**:
```javascript
// TC4.2.1: Get own document
GET /api/documents/123
Expected: 200, { id, filename, fileSize, uploadedAt, ... }

// TC4.2.2: Get document with content
GET /api/documents/123?include_content=true
Expected: 200, [binary data]

// TC4.2.3: Unauthorized access
GET /api/documents/456 // Different user's document
Expected: 403, { error: "forbidden" }

// TC4.2.4: Non-existent document
GET /api/documents/99999
Expected: 404, { error: "not_found" }
```

**Queries Used**:
- `QDocuments.getDocumentById()`
- `QDocuments.getDocumentWithContent()`
- `QDocuments.checkApplicationDocumentExistsByIdAndAppId()`

**Verification**:
- ✅ Document metadata correct
- ✅ Content retrievable
- ✅ Ownership enforced

---

### 4.3: Delete Document
**Endpoint**: `DELETE /api/documents/:documentId`

**Test Cases**:
```javascript
// TC4.3.1: Delete own document
DELETE /api/documents/123
Expected: 200, { ok: true }

// TC4.3.2: Delete already deleted document
DELETE /api/documents/123
Expected: 404, { error: "not_found" }

// TC4.3.3: Unauthorized delete
DELETE /api/documents/456 // Different user's document
Expected: 403, { error: "forbidden" }
```

**Queries Used**:
- `QDocuments.deleteDocument()`
- `QDocuments.getDocumentById()`

**Verification**:
- ✅ Document marked as deleted
- ✅ File removed from storage
- ✅ Audit log created

---

## 5. KYC Sessions

### 5.1: Create KYC Session
**Endpoint**: `POST /api/kyc/sessions`

**Test Cases**:
```javascript
// TC5.1.1: Create new session
POST /api/kyc/sessions
Body: { "userId": "current_user_id" }
Expected: 201, { sessionId, status: "pending" }

// TC5.1.2: Create session as agent for client
POST /api/kyc/sessions
Body: { "userId": "client_id" }
Expected: 201, { sessionId }

// TC5.1.3: Create duplicate session
POST /api/kyc/sessions
Body: { "userId": "current_user_id" }
Expected: 409, { error: "session_already_exists" }
```

**Queries Used**:
- `QKycSessions.insertKycSession()`
- `QKycSessions.getActiveSessionByUserId()`

**Verification**:
- ✅ Session created
- ✅ Status set to "pending"
- ✅ Tokens generated

---

### 5.2: Get KYC Session
**Endpoint**: `GET /api/kyc/sessions/:sessionId`

**Test Cases**:
```javascript
// TC5.2.1: Get own session
GET /api/kyc/sessions/abc-123
Expected: 200, { id, status, createdAt, expiresAt, ... }

// TC5.2.2: Get expired session
GET /api/kyc/sessions/expired-session-id
Expected: 410, { error: "session_expired" }

// TC5.2.3: Unauthorized access
GET /api/kyc/sessions/other-user-session
Expected: 403, { error: "forbidden" }
```

**Queries Used**:
- `QKycSessions.getKycSessionById()`

**Verification**:
- ✅ Session data correct
- ✅ Expiry enforced
- ✅ Ownership enforced

---

## 6. Products & Forms

### 6.1: List Products
**Endpoint**: `GET /api/products`

**Test Cases**:
```javascript
// TC6.1.1: Get all products
GET /api/products
Expected: 200, { products: [{key, name, version, ...}] }

// TC6.1.2: Get products with filters
GET /api/products?category=loans
Expected: 200, { products: [...] } // Filtered

// TC6.1.3: Get products as agent
GET /api/products?role=agent
Expected: 200, { products: [...] } // Agent-specific products
```

**Queries Used**:
- `QProducts.listProducts()`
- `QProducts.getProductByKey()`

**Verification**:
- ✅ All products returned
- ✅ Filters work
- ✅ Agent products included

---

### 6.2: Get Form Definition
**Endpoint**: `GET /api/forms/:formId`

**Test Cases**:
```javascript
// TC6.2.1: Get form by ID
GET /api/forms/personal_loan_v1
Expected: 200, { id, name, sections: [...] }

// TC6.2.2: Get form for application
GET /api/forms/by-application/123
Expected: 200, { id, name, sections: [...] }

// TC6.2.3: Non-existent form
GET /api/forms/nonexistent
Expected: 404, { error: "form_not_found" }
```

**Queries Used**:
- `QForms.getFormById()`
- `QForms.getFormByApplicationId()`

**Verification**:
- ✅ Form structure correct
- ✅ Sections included
- ✅ Fields populated

---

## 7. Integrations & External Systems

### 7.1: SFTP Export Status
**Endpoint**: `GET /api/admin/sftp/exports`

**Test Cases**:
```javascript
// TC7.1.1: List recent exports
GET /api/admin/sftp/exports
Expected: 200, { exports: [{id, status, createdAt, ...}] }

// TC7.1.2: Filter by status
GET /api/admin/sftp/exports?status=success
Expected: 200, { exports: [...] }

// TC7.1.3: Unauthorized access (non-admin)
GET /api/admin/sftp/exports
Expected: 403, { error: "forbidden" }
```

**Queries Used**:
- `QSftpExports.listExports()`
- `QSftpExports.getExportById()`

**Verification**:
- ✅ Export records listed
- ✅ Status filters work
- ✅ Admin access enforced

---

### 7.2: AWS Config
**Endpoint**: `GET /api/admin/aws-config`

**Test Cases**:
```javascript
// TC7.2.1: Get AWS config (admin)
GET /api/admin/aws-config
Expected: 200, { region, s3Bucket, ... }

// TC7.2.2: Unauthorized access
GET /api/admin/aws-config
Expected: 403, { error: "forbidden" }
```

**Queries Used**:
- `QAwsConfig.getAwsConfig()`

**Verification**:
- ✅ Config returned
- ✅ Secrets masked
- ✅ Admin only

---

## 8. Notifications

### 8.1: List Notifications
**Endpoint**: `GET /api/notifications`

**Test Cases**:
```javascript
// TC8.1.1: Get unread notifications
GET /api/notifications?unread=true
Expected: 200, { notifications: [{id, message, read, ...}] }

// TC8.1.2: Get all notifications
GET /api/notifications
Expected: 200, { notifications: [...] }

// TC8.1.3: Empty notifications
GET /api/notifications
Expected: 200, { notifications: [] }
```

**Queries Used**:
- `QNotifications.getNotificationsByUserId()`
- `QNotifications.getUnreadCount()`

**Verification**:
- ✅ Notifications listed
- ✅ Read status correct
- ✅ Sorted by date

---

### 8.2: Mark as Read
**Endpoint**: `PUT /api/notifications/:id/read`

**Test Cases**:
```javascript
// TC8.2.1: Mark notification as read
PUT /api/notifications/123/read
Expected: 200, { ok: true }

// TC8.2.2: Mark already read notification
PUT /api/notifications/123/read
Expected: 200, { ok: true }

// TC8.2.3: Unauthorized access
PUT /api/notifications/456/read // Different user's notification
Expected: 403, { error: "forbidden" }
```

**Queries Used**:
- `QNotifications.markAsRead()`

**Verification**:
- ✅ Notification marked read
- ✅ Timestamp updated

---

## 9. Admin Operations

### 9.1: List All Applications (Admin)
**Endpoint**: `GET /api/admin/applications`

**Test Cases**:
```javascript
// TC9.1.1: Get all applications
GET /api/admin/applications
Expected: 200, { applications: [...], total: 100 }

// TC9.1.2: Filter by status
GET /api/admin/applications?status=submitted
Expected: 200, { applications: [...] }

// TC9.1.3: Search by user
GET /api/admin/applications?userId=123
Expected: 200, { applications: [...] }

// TC9.1.4: Unauthorized access (non-admin)
GET /api/admin/applications
Expected: 403, { error: "forbidden" }
```

**Queries Used**:
- `QApplications.listAllApplications()`
- `QApplications.countApplications()`

**Verification**:
- ✅ All applications visible to admin
- ✅ Filters work
- ✅ Pagination works
- ✅ Admin access enforced

---

### 9.2: Update Application Status (Admin)
**Endpoint**: `PUT /api/admin/applications/:id/status`

**Test Cases**:
```javascript
// TC9.2.1: Update to approved
PUT /api/admin/applications/123/status
Body: { "status": "approved" }
Expected: 200, { ok: true }

// TC9.2.2: Update to rejected
PUT /api/admin/applications/123/status
Body: { "status": "rejected", "reason": "Incomplete documents" }
Expected: 200, { ok: true }

// TC9.2.3: Invalid status
PUT /api/admin/applications/123/status
Body: { "status": "invalid_status" }
Expected: 400, { error: "invalid_status" }
```

**Queries Used**:
- `QApplications.updateApplicationStatus()`

**Verification**:
- ✅ Status updated
- ✅ Audit log created
- ✅ Notification sent to user

---

## Performance Tests

### P1: Bulk Application Listing
**Scenario**: Admin lists 1000+ applications

**Test**:
```javascript
GET /api/admin/applications?limit=100&offset=0
```

**Expected**:
- Response time < 500ms
- Proper pagination
- No memory leaks

---

### P2: Concurrent Document Uploads
**Scenario**: 10 users upload documents simultaneously

**Test**: Upload 10 documents concurrently

**Expected**:
- All uploads succeed
- No database locks
- Files saved correctly

---

### P3: Complex Query (Application with Relations)
**Scenario**: Get application with all related data

**Test**:
```javascript
GET /api/applications/123?include=user,documents,answers,sections
```

**Expected**:
- Response time < 300ms
- All relations loaded
- No N+1 query issues

---

## Error Scenarios

### E1: Database Connection Lost
**Scenario**: Database becomes unavailable

**Expected**:
- Error 503 returned
- Graceful error message
- No application crash

---

### E2: Malformed SQL Parameters
**Scenario**: Special characters in query parameters

**Test**:
```javascript
GET /api/users/search?name=Robert'); DROP TABLE users;--
```

**Expected**:
- No SQL injection
- Parameterized query used
- Safe error handling

---

### E3: Transaction Rollback
**Scenario**: Multi-step operation fails halfway

**Test**: Submit application with invalid document

**Expected**:
- Transaction rolled back
- No partial data saved
- Consistent database state

---

## Regression Tests

### R1: Previously Working Features
**Test**: Core features that existed before migration

- [ ] User login
- [ ] Application creation
- [ ] Document upload
- [ ] KYC flow
- [ ] Agent client creation

**Expected**: All still work identically

---

### R2: Edge Cases
**Test**: Unusual but valid scenarios

- [ ] User with no email (phone only)
- [ ] Application with no answers yet
- [ ] Empty repeater sections
- [ ] Very long text fields (max length)

**Expected**: All handled correctly

---

## Post-Testing Validation

### Database Checks
```sql
-- Verify no orphaned records
SELECT COUNT(*) FROM application_answers WHERE application_id NOT IN (SELECT id FROM applications);

-- Verify audit logs created
SELECT COUNT(*) FROM audit_logs WHERE created_at > '2026-01-13';

-- Verify no null violations
SELECT * FROM applications WHERE user_id IS NULL;
SELECT * FROM application_answers WHERE application_id IS NULL;
```

### PM2 Checks
```bash
# Check for crashes or restarts
ssh deployer@nedaccess.today-ww.net "pm2 status"

# Check error logs
ssh deployer@nedaccess.today-ww.net "pm2 logs backend-staging --err --lines 100"

# Check restart count (should be low)
ssh deployer@nedaccess.today-ww.net "pm2 describe backend-staging | grep 'restart count'"
```

### Health Checks
```bash
# Backend health
curl https://nedaccess.today-ww.net/api/healthz

# Database connectivity
curl https://nedaccess.today-ww.net/api/health/db
```

---

## Test Results Template

Use this template to record test results:

```
Date: ____________________
Tester: __________________
Environment: staging

| Test ID | Test Case | Status | Notes |
|---------|-----------|--------|-------|
| TC1.1.1 | Valid login | ✅ PASS | |
| TC1.1.2 | Invalid credentials | ✅ PASS | |
| ... | ... | ... | ... |

Summary:
- Total Tests: ___
- Passed: ___
- Failed: ___
- Blocked: ___

Critical Issues Found:
1. [Issue description]
2. [Issue description]

Non-Critical Issues:
1. [Issue description]

Performance Notes:
- [Observation]

Sign-off:
Tester: ________________ Date: ________
```

---

## Rollback Plan

If critical issues are found:

1. **Stop deployment**:
   ```bash
   ssh deployer@nedaccess.today-ww.net "pm2 stop backend-staging"
   ```

2. **Rollback to previous release**:
   ```bash
   ssh deployer@nedaccess.today-ww.net "cd /var/www/backend-staging && rm -f current && ln -s releases/PREVIOUS_TIMESTAMP current && pm2 restart backend-staging"
   ```

3. **Verify rollback**:
   ```bash
   curl https://nedaccess.today-ww.net/api/healthz
   ```

4. **Report issues**: Document all failures in GitHub issue

---

## Success Criteria

Migration is considered successful when:

- ✅ All test cases pass (100% pass rate)
- ✅ No performance degradation (< 10% slower)
- ✅ No data integrity issues
- ✅ No security vulnerabilities introduced
- ✅ Audit logs complete
- ✅ No unexpected errors in logs
- ✅ PM2 processes stable (< 3 restarts in 24 hours)

---

**Document Version**: 1.0  
**Last Updated**: 2026-01-13  
**Next Review**: After staging testing complete
