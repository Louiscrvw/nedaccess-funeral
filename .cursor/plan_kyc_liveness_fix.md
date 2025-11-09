# Fix KYC Liveness Loop Issue

## Overview
Fix the issue where `/api/kyc/liveness/start` is called 90+ times after ID upload, preventing KYC completion.

## Root Causes Identified
1. React 18 StrictMode causing double component mounting in development
2. No guard against rapid re-initialization in AmplifyLivenessCheck
3. Error handlers potentially causing component remounts
4. No backend request deduplication

## Implementation Plan

### Phase 1: Add Diagnostic Logging
**Backend Changes:**
- File: `backend/src/routes/kyc.liveness.ts`
  - Add request counter per user
  - Log timestamp, user ID, time between requests
  - Log AWS SDK responses/errors with details

**Frontend Changes:**
- File: `frontend/src/components/kyc/AmplifyLivenessCheck.tsx`
  - Log component mount/unmount
  - Log every `initializeSession()` call
  - Log state changes
- File: `frontend/src/lib/livenessApi.ts`
  - Log API calls with timestamps

### Phase 2: Implement Frontend Guards

**Fix 1: Component Mount Guard**
- File: `frontend/src/components/kyc/AmplifyLivenessCheck.tsx`
- Add `useRef` to prevent double initialization from StrictMode
- Ensure `useEffect` only runs once

**Fix 2: Time-Based Throttling**
- File: `frontend/src/components/kyc/AmplifyLivenessCheck.tsx`
- Add 5-second minimum interval between initialization attempts
- Use `useRef` to track last attempt time

**Fix 3: Conditional StrictMode**
- File: `frontend/src/main.tsx`
- Only enable StrictMode in development
- Use `import.meta.env.DEV` to conditionally wrap app

### Phase 3: Implement Backend Safeguards

**Fix 4: Request Deduplication**
- File: `backend/src/routes/kyc.liveness.ts`
- Track in-flight requests per user
- Return existing promise if request is less than 10 seconds old
- Prevent duplicate AWS SDK calls

**Fix 5: Enhanced Error Logging**
- File: `backend/src/routes/kyc.liveness.ts`
- Log detailed error information
- Include AWS error codes and messages
- Add request context

### Phase 4: Testing

**Test Scenarios:**
1. Development with StrictMode - verify single initialization
2. Production build - verify no double mounting
3. Error scenarios - verify no retry loops
4. Network delay - verify throttling works
5. Complete KYC flow - end-to-end test

**Success Metrics:**
- ✅ Maximum 1-2 calls per session (1 initial + 1 possible retry)
- ✅ No cascade errors
- ✅ Predictable component lifecycle
- ✅ Users can complete KYC

### Phase 5: Deployment

**Order:**
1. Deploy backend (logging + deduplication) to staging
2. Test with current frontend
3. Analyze logs to confirm fixes
4. Deploy frontend (all guards) to staging
5. Complete end-to-end test
6. Deploy to production
7. Monitor for 24 hours

### Emergency Rollback Plan
If issues persist:
1. Enable `BYPASS_LIVELINESS=true` flag
2. Allow manual KYC review
3. Investigate AWS SDK/network issues
4. Consider alternative liveness provider

## Files to Modify

### Backend
1. `backend/src/routes/kyc.liveness.ts` - Add logging, deduplication
2. `backend/src/services/faceLiveness.ts` - Enhanced error logging (optional)

### Frontend
1. `frontend/src/components/kyc/AmplifyLivenessCheck.tsx` - Mount guard, throttling
2. `frontend/src/components/kyc/KycFlow.tsx` - Error handling improvements
3. `frontend/src/lib/livenessApi.ts` - API call logging
4. `frontend/src/main.tsx` - Conditional StrictMode

## Estimated Timeline
- Phase 1 (Logging): 30 minutes
- Phase 2 (Frontend Guards): 45 minutes
- Phase 3 (Backend Safeguards): 30 minutes
- Phase 4 (Testing): 30 minutes
- Phase 5 (Deployment): 30 minutes

**Total: 2.5 - 3 hours**

## Priority: CRITICAL
This blocks user KYC verification and must be fixed immediately.

