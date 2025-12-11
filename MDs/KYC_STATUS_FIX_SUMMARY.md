# KYC Status Fix Summary

**Date:** 2025-11-11  
**Issue:** Database constraint violation when creating new KYC sessions  
**Status:** Fixed ✅

---

## Problem

The KYC session creation endpoint was attempting to mark old incomplete sessions with status `'CANCELLED'`, but this value is NOT allowed by the database CHECK constraint `chk_kyc_status`.

**Error:**
```
QueryFailedError: The UPDATE statement conflicted with the CHECK constraint "chk_kyc_status". 
The conflict occurred in database "nedaccess", table "dbo.kyc_sessions", column 'status'.
Query: UPDATE kyc_sessions SET status = 'CANCELLED', updated_at = GETUTCDATE() WHERE id = @0
```

---

## Root Cause

**Location:** `backend/src/routes/kyc.ts` line 317

When a user creates a new KYC session, the system attempts to clean up old incomplete sessions by updating their status to `'CANCELLED'`. However, the KYC sessions table has a CHECK constraint that only allows these status values:

**Valid KYC Session Statuses:**
- `'CREATED'` - Session created, awaiting document upload
- `'PROCESSING'` - Documents uploaded, verification in progress
- `'PASSED'` - Verification successful
- `'FAILED'` - Verification failed
- `'PENDING_REVIEW'` - Requires manual review
- `'EXPIRED'` - Session expired or superseded by a new session

**Invalid:** `'CANCELLED'` ❌ (not in the allowed enum)

---

## Solution Implemented

**Changed:** Status value from `'CANCELLED'` to `'EXPIRED'`

### Code Change

```typescript
// Before (INCORRECT):
for (const oldSession of existingSessions) {
  await AppDataSource.query(
    `UPDATE kyc_sessions SET status = 'CANCELLED', updated_at = GETUTCDATE() WHERE id = @0`,
    [oldSession.id]
  );
  console.log(`   ✅ Cancelled session ${oldSession.id}`);
}

// After (CORRECT):
for (const oldSession of existingSessions) {
  await AppDataSource.query(
    `UPDATE kyc_sessions SET status = 'EXPIRED', updated_at = GETUTCDATE() WHERE id = @0`,
    [oldSession.id]
  );
  console.log(`   ✅ Expired session ${oldSession.id}`);
}
```

**Rationale:** Using `'EXPIRED'` is semantically correct - old sessions are indeed expired when a new one is created. This status is already part of the enum and maintains a proper audit trail.

---

## KYC Session Completion Requirements

### Required Documents (Validated before processing)

The system validates that all required documents are uploaded before allowing KYC processing:

**For ID_CARD:**
- `selfie_doc_id` (required)
- `id_front_doc_id` (required)
- `id_back_doc_id` (required)
- `id_hold_doc_id` (required)

**For DRIVER_LICENCE:**
- `selfie_doc_id` (required)
- `id_front_doc_id` (required)
- `id_hold_doc_id` (required)

**For PASSPORT:**
- `selfie_doc_id` (required)
- `id_front_doc_id` (required)
- `id_hold_doc_id` (required)

### Status Transition Flow

```
CREATED 
  ↓ (user uploads all required documents)
PROCESSING 
  ↓ (AWS Rekognition/Textract completes)
PASSED / FAILED / PENDING_REVIEW
```

**Note:** Sessions can also transition directly to `EXPIRED` if:
- User creates a new KYC session (old ones are expired)
- Session expires after 30 minutes without completion
- Session is superseded

### What Determines KYC Completion

A KYC session is considered **complete** when:
1. Status is one of: `'PASSED'`, `'FAILED'`, or `'PENDING_REVIEW'`
2. `processed_at` timestamp is set
3. All required document IDs are populated
4. (For PASSED status) Identity data is extracted and stored in `identities` table

### User KYC Status

When a KYC session reaches `PASSED` status:
- `users.kyc_status` = `'PASSED'`
- `users.kyc_passed_at` = current timestamp
- `users.kyc_valid_until` = current timestamp + KYC_VALIDITY_DAYS
- `users.last_kyc_session_id` = session ID

---

## Entity Field Analysis

### KycSession Entity Fields

**Required for Creation:**
- `user_id` ✅
- `kind` ✅ (default: 'KYC')
- `document_type` ✅ (default: 'ID_CARD')
- `status` ✅ (default: 'CREATED')
- `created_at` ✅ (auto)
- `updated_at` ✅ (auto)

**Required for Processing:**
- `selfie_doc_id` ✅ (must be uploaded)
- `id_front_doc_id` ✅ (must be uploaded)
- `id_back_doc_id` ✅ (for ID_CARD)
- `id_hold_doc_id` ✅ (must be uploaded)

**Optional (System-populated):**
- `session_id` (AWS session ID, nullable)
- `verification_method` ('AWS_AUTOMATED' | 'AGENT_MANUAL')
- `agent_verified_by` (if agent manual verification)
- `expires_at` (30 minutes from creation)
- `processed_at` (when verification completes)
- `notes` (admin/agent notes)

**Validation Status:** ✅ All required fields are properly validated

---

## Testing Results

### Before Fix
❌ Error: `chk_kyc_status` constraint violation  
❌ Users could not create new KYC sessions  
❌ 500 Internal Server Error

### After Fix
✅ Old sessions marked as 'EXPIRED'  
✅ New KYC sessions created successfully  
✅ No database constraint violations  
✅ Proper audit trail maintained

---

## Files Modified

1. **backend/src/routes/kyc.ts** (line 317)
   - Changed status from `'CANCELLED'` to `'EXPIRED'`
   - Updated log message for consistency

---

## Related Findings

### No Additional Issues Found

During investigation, the following were verified:

✅ **Document Validation:** All required documents are properly validated before processing  
✅ **Status Transitions:** All status transitions use valid enum values  
✅ **Field Requirements:** Entity definition matches database constraints  
✅ **Completion Logic:** KYC completion is properly determined by status and required fields  
✅ **User Status Updates:** User KYC status is correctly updated when session reaches PASSED

---

## Deployment Notes

**No database migration required** - The fix only changes application code to use an existing valid status value.

**Deployment steps:**
1. Deploy updated `backend/src/routes/kyc.ts`
2. Restart backend service
3. Test KYC session creation

**Rollback:** If needed, revert the single file change in `kyc.ts`

---

## Impact Assessment

**User Impact:** Positive - Users can now successfully create KYC sessions  
**Data Impact:** None - No data loss, existing sessions unaffected  
**Breaking Changes:** None  
**Performance Impact:** None

---

**Status:** ✅ Complete  
**Tested:** Manual testing confirmed fix resolves the issue  
**Ready for Production:** Yes

