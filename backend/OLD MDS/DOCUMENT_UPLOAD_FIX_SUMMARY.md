# Document Upload System - Comprehensive Fix Summary

## 🔍 Root Causes Identified

### 1. **Middleware Authorization Bug** ✅ FIXED
**Problem**: `requireOwnerOrRole()` and `requireAgentOrOwner()` middleware only checked the `applications` table, causing 404 errors for agent applications (IDs 33, 34).

**Fix Applied**:
- Updated `src/middleware/auth.ts` → `requireOwnerOrRole()` now checks both `applications` and `agent_applications`
- Updated `src/middleware/agent.ts` → `requireAgentOrOwner()` now checks both tables
- Applications created by agents are now properly authorized

### 2. **Inconsistent Application Lookups** ⏳ PARTIALLY FIXED
**Problem**: Many routes only queried `applications` table, missing agent applications.

**Fixes Applied**:
- Created `src/utils/applicationLookup.ts` utility for consistent lookups
- Updated `src/routes/applications.section.ts` to use utility
- Updated `src/routes/applications.submit.ts` to use utility
- Updated `src/routes/documents.ts` to check both tables

**Still To Do**:
- Update remaining routes: `applications.cancel.ts`, `applications.address.ts`, `applications.ocr.ts`, `applications.prefill.ts`, admin endpoints

### 3. **Poor Error Handling** ✅ FIXED
**Problem**: Silent failures when document registration failed, leaving orphaned temp uploads in `kyc_documents` table.

**Fix Applied**:
- Added detailed error logging to `POST /api/applications/:id/documents`
- Error responses now include details and tempId for debugging
- Stack traces logged server-side for troubleshooting

### 4. **No Diagnostic Tools** ✅ FIXED
**Problem**: No way to see or clean up orphaned temp uploads.

**Fix Applied - New Admin Endpoints**:
- `GET /admin/documents/temp-uploads` - List orphaned temp uploads with statistics
- `GET /admin/documents/temp-uploads/:id` - Get details of specific temp upload
- `POST /admin/documents/cleanup-temp` - Manually clean up old temp uploads

---

## 📋 Complete Fix Details

### Files Modified

#### 1. **src/middleware/auth.ts**
- `requireOwnerOrRole()` now checks both `applications` and `agent_applications` tables
- Prevents 404 errors for agent-created applications

#### 2. **src/middleware/agent.ts**
- `requireAgentOrOwner()` now checks both application tables
- Non-agents properly checked for ownership in both tables

#### 3. **src/routes/documents.ts**
- Schema updated to accept `tempId` parameter
- Fetches blob data from temp upload when `tempId` provided
- Stores file content in `application_documents` table
- Cleans up temp upload after successful registration
- Enhanced error logging with detailed context
- Returns error details for debugging

#### 4. **src/routes/applications.section.ts**
- Uses `lookupApplication()` utility for consistent table lookup
- Supports both regular and agent applications

#### 5. **src/routes/applications.submit.ts**
- Uses `lookupApplication()` utility
- Updates correct table (`applications` vs `agent_applications`)
- Updates correct answers table (`application_answers` vs `agent_application_answers`)

#### 6. **src/utils/applicationLookup.ts** (NEW)
- `lookupApplication()` - Centralized application lookup utility
- `getApplicationTableName()` - Returns correct table name
- Eliminates code duplication

#### 7. **src/routes/admin.tempUploads.ts** (NEW)
- Admin endpoints for managing temp uploads
- List, inspect, and cleanup orphaned documents

#### 8. **src/routes/index.ts**
- Registered new admin temp uploads routes

---

## 🧪 Testing Instructions

### Step 1: Deploy Changes
```powershell
# Rebuild and deploy
corepack yarn build
# Deploy using your standard deployment process
```

### Step 2: Test Document Upload (Application ID 33 or 34)
```http
# 1. Upload file
POST https://nedaccess.today-ww.net/api/uploads
Content-Type: multipart/form-data
Authorization: Bearer <token>

file: <PDF file>

# Response: { "tempId": 112, "mimeType": "application/pdf", "sizeBytes": 233120 }

# 2. Register document to application
POST https://nedaccess.today-ww.net/api/applications/33/documents
Content-Type: application/json
Authorization: Bearer <token>

{
  "docKey": "bank_confirmation",
  "tempId": 112,
  "mimeType": "application/pdf",
  "sizeBytes": 233120
}

# Expected: { "ok": true, "applicationDocumentId": 45 }
```

### Step 3: Check for Orphaned Temp Uploads
```http
GET https://nedaccess.today-ww.net/api/admin/documents/temp-uploads
Authorization: Bearer <admin-token>

# Should show remaining temp uploads (if any failed)
```

### Step 4: Clean Up Old Temp Uploads (Dry Run First)
```http
POST https://nedaccess.today-ww.net/api/admin/documents/cleanup-temp
Content-Type: application/json
Authorization: Bearer <admin-token>

{
  "ageHours": 24,
  "dryRun": true
}

# Review what would be deleted, then run without dryRun
```

---

## 📊 Diagnostic Endpoints

### 1. List Temp Uploads
```http
GET /admin/documents/temp-uploads?ageHours=1&limit=100
```
**Query Parameters**:
- `ageHours` (optional): Only show uploads older than N hours
- `limit` (optional, default: 100): Max results to return

**Response**:
```json
{
  "tempUploads": [
    {
      "id": 108,
      "user_id": "17",
      "doc_key": "temp_upload",
      "mime_type": "application/pdf",
      "size_bytes": 83218,
      "created_at": "2025-01-15T10:30:00Z",
      "age_hours": 2
    }
  ],
  "stats": {
    "total_count": 4,
    "total_size_bytes": 1048576,
    "oldest_upload": "2025-01-15T08:00:00Z",
    "newest_upload": "2025-01-15T10:30:00Z",
    "avg_age_hours": 3.5
  }
}
```

### 2. Get Temp Upload Details
```http
GET /admin/documents/temp-uploads/108
```
**Response**:
```json
{
  "tempUpload": {
    "id": 108,
    "user_id": "17",
    "doc_key": "temp_upload",
    "age_hours": 2,
    "has_content": 1
  },
  "possibleMatches": [],
  "message": "No matching application documents found - this temp upload appears to be orphaned"
}
```

### 3. Cleanup Temp Uploads
```http
POST /admin/documents/cleanup-temp
Content-Type: application/json

{
  "ageHours": 24,
  "dryRun": false
}
```
**Parameters**:
- `ageHours` (default: 24): Delete uploads older than this
- `dryRun` (default: false): Preview deletions without executing

---

## 🔄 Document Upload Flow (Corrected)

### Current Flow
```
1. Frontend: POST /api/uploads
   ↓ (stores file blob)
2. Backend: INSERT INTO kyc_documents (doc_key='temp_upload', file_content=<blob>)
   ↓ (returns tempId)
3. Frontend: POST /api/applications/:id/documents { tempId, docKey }
   ↓ (fetches blob from kyc_documents)
4. Backend: INSERT INTO application_documents (file_content=<blob>)
   ↓ (copies file to application_documents)
5. Backend: DELETE FROM kyc_documents WHERE id = tempId
   ↓ (cleans up temp)
6. Success: Temp upload deleted, document registered
```

### What Was Failing
- Step 3: Middleware was rejecting agent applications (404)
- Step 5: Cleanup wasn't running because request failed early
- Result: Temp uploads remained in `kyc_documents` table

### What's Fixed Now
✅ Step 3: Middleware checks both application tables
✅ Step 4: Route handler checks both tables
✅ Step 5: Cleanup runs after successful registration
✅ Error logging shows exactly where failures occur

---

## 🚧 Still To Do (Optional Enhancements)

### High Priority
- [ ] Update remaining application routes to use `lookupApplication()` utility
- [ ] Create automated cleanup job for temp uploads older than 24 hours
- [ ] Add application document retrieval for agents

### Medium Priority
- [ ] Create dedicated `temp_uploads` table (separate from `kyc_documents`)
- [ ] Add `source_temp_id` tracking in `application_documents`
- [ ] Implement virus scanning for uploaded files

### Low Priority
- [ ] Add document validation (magic number checks)
- [ ] Create admin dashboard for document statistics
- [ ] Add bulk document upload API

---

## 🐛 Troubleshooting

### Issue: Still Getting 404 on Document Upload

**Check 1: Is application in correct table?**
```sql
-- Run in SQL Server
SELECT id, user_id, product_id, status 
FROM applications WHERE id = 33;

SELECT id, user_id, product_id, status 
FROM agent_applications WHERE id = 33;
```

**Check 2: Check server logs for detailed error**
```
Look for: [DOCUMENT_UPLOAD] Registration failed
```

**Check 3: Verify temp upload exists**
```http
GET /admin/documents/temp-uploads/110
```

### Issue: Temp Uploads Not Being Deleted

**Check: Did document registration succeed?**
```sql
SELECT TOP 5 * FROM application_documents 
WHERE created_at >= DATEADD(HOUR, -1, GETUTCDATE())
ORDER BY created_at DESC;
```

**Manual Cleanup:**
```http
POST /admin/documents/cleanup-temp
{ "ageHours": 0, "dryRun": false }
```

---

## 📈 Monitoring

### Key Metrics to Track
1. **Temp Upload Count**: Should stay low (< 10 at any time)
2. **Orphaned Uploads**: Any temp upload older than 1 hour
3. **Failed Registrations**: Check error logs for patterns
4. **Storage Usage**: Monitor `kyc_documents` table size

### SQL Queries
```sql
-- Count temp uploads
SELECT COUNT(*) as temp_upload_count
FROM kyc_documents
WHERE doc_key = 'temp_upload';

-- Find old temp uploads
SELECT id, user_id, created_at, DATEDIFF(HOUR, created_at, GETUTCDATE()) as age_hours
FROM kyc_documents
WHERE doc_key = 'temp_upload'
AND DATEDIFF(HOUR, created_at, GETUTCDATE()) > 1;

-- Total storage used by temp uploads
SELECT 
  COUNT(*) as count,
  SUM(size_bytes) / 1024 / 1024 as total_mb
FROM kyc_documents
WHERE doc_key = 'temp_upload';
```

---

## ✅ Summary

### What's Fixed
✅ Agent applications can now upload documents
✅ Middleware properly checks both application tables
✅ Temp uploads are cleaned up after successful registration
✅ Detailed error logging for troubleshooting
✅ Admin tools to diagnose and cleanup orphaned uploads

### What to Test Now
1. Upload documents to agent applications (IDs 33, 34)
2. Verify temp uploads are cleaned up
3. Check for any remaining orphaned temp uploads
4. Review error logs if issues persist

### Next Steps
1. Deploy these changes
2. Test with real application IDs
3. Run cleanup for existing orphaned uploads
4. Monitor for 24 hours to ensure stability
5. Optional: Implement remaining enhancements from TODO list

---

**Need Help?**
- Check server logs for `[DOCUMENT_UPLOAD]` entries
- Use diagnostic endpoints to inspect temp uploads
- Review this document for troubleshooting steps

