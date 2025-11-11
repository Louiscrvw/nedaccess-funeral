# Agent KYC Duplicate ID Number - Root Cause Analysis

## Problem Statement

When agents run KYC verification for a client with an ID number that already exists in the system, the backend returns HTTP 200 OK with `status: "ERROR"` in the response body, but the frontend incorrectly displays "KYC Verified" success message.

## Error Details

**Backend Response:**
```json
{
  "userId": "23",
  "kycSessionId": 0,
  "status": "ERROR",
  "errors": {
    "message": "Error: Cannot insert duplicate key row in object 'dbo.identities' with unique index 'idx_identities_id_number'. The duplicate key value is (92051600163)."
  }
}
```

**HTTP Status:** 200 OK (should be 409 Conflict)  
**Frontend Behavior:** Shows success message and advances to completion step

---

## Complete Agent KYC Flow

### 1. Document Upload
**File:** `frontend/src/pages/AgentKycWizardPage.tsx` (line 428)
- Agent uploads ID front and back photos via `AgentApi.uploadKycDocument()`
- Backend stores as BLOB in `kyc_documents` table with `doc_key='temp_upload'`
- Returns `tempId` for each document

### 2. Identity Data Collection
**File:** `frontend/src/pages/AgentKycWizardPage.tsx` (Step 2)
- Agent manually enters client identity details:
  - First name, last name, middle name
  - Date of birth, sex, nationality
  - **ID number** (the field causing the duplicate error)
  - Address, employment, etc.

### 3. KYC Submission
**File:** `frontend/src/pages/AgentKycWizardPage.tsx` (line 516-579)
- Frontend calls `AgentApi.runKyc()` → `POST /agents/kyc/run`
- Sends all identity data + document `tempId`s

### 4. Backend Processing
**File:** `backend/src/routes/agent-kyc.ts` (line 96-167)

**Route Handler Flow:**
1. Validates request body with Zod schema (line 97-98)
2. Verifies client belongs to agent (line 107-113)
3. Verifies temp uploads exist (line 116-124)
4. **Calls** `AgentKycService.runForClient()` (line 133-142)
5. **Returns result** directly without checking status (line 162)

**Critical Issue:** Line 162 returns `res.json(result)` without checking if `result.status === 'ERROR'`

### 5. AgentKycService.runForClient()
**File:** `backend/src/services/agentKycService.ts` (line 106-319)

**Success Path (lines 125-306):**
1. Update temp uploads to actual document keys (lines 136-153)
2. Create KYC session (line 156)
3. Attach documents to session (lines 161-168)
4. Mark session as agent verified (line 171)
5. **Call** `upsertIdentity()` **(line 174)** ← **ERROR OCCURS HERE**
6. Update KYC profile (line 181)
7. Update user KYC status (line 184)
8. Send email (lines 187-223)
9. Audit log (lines 226-251)
10. Generate certificate (lines 254-288)
11. Return success response (lines 290-306)

**Error Path (lines 308-318):**
```typescript
} catch (error) {
  console.error('Error in AgentKycService.runForClient:', error);
  return {
    userId: clientUserId,
    kycSessionId: 0,  // ← Zero indicates error
    status: 'ERROR',   // ← ERROR status in body
    errors: {
      message: error instanceof Error ? error.message : 'Unknown error'
    }
  };
}
```

**Critical Issue:** Returns error as a regular response object instead of throwing an exception

### 6. Identity Insertion
**File:** `backend/src/services/agentKycService.ts` (line 325-485)

Calls: `backend/src/services/identityService.ts` → `createOrUpdateIdentity()` (line 391)

**File:** `backend/src/services/identityService.ts` (line 34-159)

**Logic Flow:**
1. Check if identity exists **by user_id** (lines 52-55)
2. If exists: UPDATE (lines 57-111)
3. If not exists: INSERT (lines 113-152) ← **DUPLICATE KEY ERROR HERE**

**Critical Issue:** Only checks for existing identity by `user_id`, not by `id_number`

### 7. Database Constraint
**File:** `backend/src/entities/ops/Identity.ts` (line 49-51)

```typescript
@Index('idx_identities_id_number', { unique: true, where: 'id_number IS NOT NULL' })
@Column({ name: 'id_number', type: 'nvarchar', length: 64, nullable: true })
idNumber!: string | null;
```

**Constraint:** Unique index on `id_number` field

**Business Logic Gap:** The system enforces one identity per ID number globally, but doesn't check before INSERT

### 8. Frontend Response Handling
**File:** `frontend/src/pages/AgentKycWizardPage.tsx` (line 581-602)

```typescript
const data = response.data;
setKycResult(data);

showSuccess('KYC Verified', `${selectedClient.firstName} ${selectedClient.lastName}'s identity has been verified successfully!`);

logger.info('AGENT_KYC_WIZARD', 'KYC submitted successfully', { 
  userId: selectedClient.userId,
  kycSessionId: data.kycSessionId,
  status: data.status,  // ← Contains "ERROR" but not checked
  hasEmployment: hasEmploymentData
});

setActiveStep(4); // Move to completion step
```

**Critical Issue:** Frontend receives HTTP 200 OK and immediately shows success without checking `data.status` field

**Catch Block (line 594-601):** Only handles HTTP errors (4xx, 5xx), not application-level errors in 200 OK responses

---

## Root Causes

### 1. Backend: Incorrect HTTP Status Code
**Location:** `backend/src/routes/agent-kyc.ts` (line 162)

**Problem:** Returns HTTP 200 OK for all responses, even errors

**Why:** The service returns an error object with `status: 'ERROR'`, but the route handler doesn't check this field before sending the response

**Fix:** Check `result.status` and return appropriate HTTP status:
- `status: 'ERROR'` → 400 Bad Request or 409 Conflict
- `status: 'FAILED'` → 422 Unprocessable Entity
- `status: 'PASSED'` → 200 OK

### 2. Backend: No Duplicate ID Check
**Location:** `backend/src/services/identityService.ts` (line 52-55)

**Problem:** Only checks for existing identity by `user_id`, doesn't check if `id_number` is already in use by another user

**Why:** The business logic doesn't account for the scenario where the same person might have multiple accounts, or where an ID number is re-used (which should be prevented)

**Fix:** Add a check using the existing `isIdNumberInUse()` function (line 197) before INSERT

### 3. Backend: Error Handling Pattern
**Location:** `backend/src/services/agentKycService.ts` (line 308-318)

**Problem:** Catches all errors and returns them as normal response objects instead of throwing

**Why:** This pattern makes it impossible for the route handler to distinguish between success and failure without checking the response body

**Fix:** Either:
- Throw errors and let them be handled by error middleware
- OR document that callers must check `result.status` field

### 4. Frontend: Missing Status Check
**Location:** `frontend/src/pages/AgentKycWizardPage.tsx` (line 581-593)

**Problem:** Assumes HTTP 200 = success, doesn't check `response.data.status` field

**Why:** Common pattern to only check HTTP status, not response body fields

**Fix:** Add status check:
```typescript
const data = response.data;
if (data.status === 'ERROR') {
  throw new Error(data.errors?.message || 'KYC verification failed');
}
```

---

## Business Logic Questions

### Should Duplicate ID Numbers Be Allowed?

**Current Behavior:** UNIQUE constraint prevents duplicates globally

**Scenarios to Consider:**

1. **Same Person, Multiple Accounts:**
   - Legitimate: Person creates multiple accounts for different purposes
   - Current system: BLOCKED by unique constraint
   - **Question:** Is this a valid use case?

2. **Re-verification:**
   - User already has KYC, agent tries to re-verify
   - Current system: UPDATE existing identity (if same user_id)
   - Different user: BLOCKED by unique constraint
   - **Question:** Should agents be able to "take over" a KYC from another agent?

3. **Data Entry Errors:**
   - Agent enters wrong ID number that matches existing user
   - Current system: Fails with duplicate key error
   - **Question:** Should system detect and warn before submission?

4. **Historical Records:**
   - If unique constraint is kept, old identities cannot be preserved
   - **Question:** Is audit trail of identity changes required?

---

## Recommended Fixes

### Priority 1: Frontend Status Check (Immediate)

**File:** `frontend/src/pages/AgentKycWizardPage.tsx`

**Location:** After line 581

**Change:**
```typescript
const data = response.data;

// Check for error status in response body
if (data.status === 'ERROR') {
  const errorMsg = data.errors?.message || 'KYC verification failed';
  setError(errorMsg);
  showError('Verification Failed', errorMsg);
  logger.error('AGENT_KYC_WIZARD', 'KYC verification returned error', { 
    userId: selectedClient.userId,
    error: data.errors
  });
  setLoading(false);
  return;
}

setKycResult(data);
showSuccess('KYC Verified', `${selectedClient.firstName} ${selectedClient.lastName}'s identity has been verified successfully!`);
```

**Impact:** Prevents showing success message when backend returns error

---

### Priority 2: Backend HTTP Status Code (Important)

**File:** `backend/src/routes/agent-kyc.ts`

**Location:** Line 143-162

**Change:**
```typescript
const result = await AgentKycService.runForClient({
  agentId: String(agentId),
  clientUserId,
  documentType,
  kycDocuments,
  identityData: identity,
  contactData: contact,
  addressData: address,
  employmentData: employment
});

// Check result status and return appropriate HTTP code
if (result.status === 'ERROR') {
  // Check if it's a duplicate ID number error
  const isDuplicateId = result.errors?.message?.includes('duplicate key') && 
                         result.errors?.message?.includes('idx_identities_id_number');
  
  if (isDuplicateId) {
    return res.status(409).json({
      error: 'duplicate_id_number',
      message: 'This ID number is already registered in the system',
      details: result.errors
    });
  }
  
  // Other errors
  return res.status(400).json({
    error: 'kyc_verification_failed',
    message: result.errors?.message || 'KYC verification failed',
    details: result.errors
  });
}

await audit({
  // ... audit logging ...
});

return res.json(result);
```

**Impact:** Frontend will correctly catch errors via standard HTTP error handling

---

### Priority 3: Check for Duplicate ID Number (Important)

**File:** `backend/src/services/identityService.ts`

**Location:** Before line 113 (INSERT block)

**Change:**
```typescript
} else {
  // Before inserting, check if ID number is already in use
  if (identityData.idNumber) {
    const isDuplicate = await isIdNumberInUse(identityData.idNumber, userId);
    if (isDuplicate) {
      throw new Error(`ID number ${identityData.idNumber} is already registered to another user`);
    }
  }
  
  // Insert new identity
  await qr.query(
    `INSERT INTO identities (...) VALUES (...)`,
    [...]
  );
}
```

**Impact:** Provides clear, early error message about duplicate ID numbers

---

### Priority 4: Better Error Type (Optional)

**File:** `backend/src/services/agentKycService.ts`

**Location:** Line 308-318 OR throughout the function

**Option A: Throw Errors**
```typescript
// Remove try-catch, let errors propagate
// Route handler will catch and return 500
```

**Option B: Custom Error Class**
```typescript
export class KycVerificationError extends Error {
  constructor(
    message: string,
    public code: string,
    public statusCode: number = 400
  ) {
    super(message);
    this.name = 'KycVerificationError';
  }
}

// In identity check
if (isDuplicate) {
  throw new KycVerificationError(
    `ID number ${idNumber} is already registered`,
    'duplicate_id_number',
    409
  );
}
```

**Impact:** More precise error handling and HTTP status codes

---

## Testing Recommendations

### Test Case 1: Duplicate ID Number
1. Create user A with ID number "92051600163"
2. Complete KYC for user A
3. Create user B (different email)
4. Agent attempts KYC for user B with same ID number "92051600163"
5. **Expected:** Error message "ID number already registered"
6. **Current:** Shows success but data not saved

### Test Case 2: Re-verification Same User
1. User A already has completed KYC
2. Agent initiates new KYC for user A
3. **Expected:** Updates existing identity record
4. **Current:** Works (UPDATE path)

### Test Case 3: Network Error
1. Disconnect network
2. Attempt KYC submission
3. **Expected:** Error message displayed
4. **Current:** Works (frontend catch block)

### Test Case 4: Validation Error
1. Submit with invalid data (e.g., future date of birth)
2. **Expected:** Validation error before submission
3. **Current:** Backend validation returns 400

---

## Implementation Priority

1. **Immediate (Frontend Fix):** Add `data.status` check in AgentKycWizardPage.tsx ✅
2. **Short-term (Backend HTTP Status):** Return proper HTTP codes in agent-kyc.ts ✅
3. **Short-term (Duplicate Check):** Add ID number duplicate check in identityService.ts ✅
4. **Medium-term (Error Architecture):** Refactor error handling pattern across services
5. **Long-term (Business Logic):** Decide on duplicate ID number policy and implement accordingly

---

## Additional Considerations

### Audit Trail
- Current: Audit log entry is created even when KYC fails (line 144-160 in agent-kyc.ts)
- **Recommendation:** Only audit successful KYC, or add `success: false` to failed audit logs

### User Experience
- Current: Agent sees success, then later discovers KYC wasn't saved
- **Recommendation:** Add real-time validation during ID number entry to check for duplicates

### Database Transaction
- Current: No transaction wrapping, partial state possible
- **Recommendation:** Wrap entire KYC process in a database transaction

### Monitoring
- Current: Error logged to console only
- **Recommendation:** Alert on duplicate ID errors (could indicate fraud or data quality issues)

---

## Files Changed Summary

### Frontend
- ✅ `frontend/src/pages/AgentKycWizardPage.tsx` - Add status check after API response

### Backend
- ✅ `backend/src/routes/agent-kyc.ts` - Return appropriate HTTP status codes
- ✅ `backend/src/services/identityService.ts` - Check for duplicate ID numbers before INSERT
- Optional: `backend/src/services/agentKycService.ts` - Refactor error handling pattern

---

## Conclusion

The issue is caused by a mismatch between:
1. Backend returning HTTP 200 OK with `status: 'ERROR'` in body
2. Frontend only checking HTTP status, not response body `status` field

The root cause is a database unique constraint violation on `id_number` that is caught but not properly propagated as an HTTP error.

The quickest fix is to add a frontend status check, but the proper fix requires both frontend and backend changes to handle errors consistently.

The business logic question of whether duplicate ID numbers should be allowed remains open and should be decided based on requirements.

