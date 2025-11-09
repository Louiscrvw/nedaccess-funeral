# KYC Liveness Loop Fix - Implementation Complete

## Summary

All code changes have been implemented to fix the issue where `/api/kyc/liveness/start` was being called 90+ times after ID upload.

## Changes Implemented

### Backend (`backend/src/routes/kyc.liveness.ts`)

1. **Request Tracking & Logging**
   - Added request counter per user
   - Timestamps for each request
   - Time between consecutive requests logged
   - Full diagnostic logging for every API call

2. **Request Deduplication**
   - In-flight request tracking (10-second window)
   - Returns existing promise if request is already processing
   - Prevents duplicate AWS SDK calls

3. **Enhanced Error Logging**
   - Detailed AWS SDK error information
   - Request context and timing
   - User-friendly error messages

### Frontend

#### `frontend/src/components/kyc/AmplifyLivenessCheck.tsx`

1. **Mount Guard**
   - `useRef` to prevent React 18 StrictMode double-mounting
   - Component lifecycle logging

2. **Throttling Mechanism**
   - 5-second minimum between initialization attempts
   - Prevents rapid retries

3. **Diagnostic Logging**
   - Component mount/unmount events
   - API call timing and responses
   - Stack traces for debugging

#### `frontend/src/main.tsx`

1. **Conditional StrictMode**
   - StrictMode only enabled in development
   - Production builds won't have double-mounting behavior

#### `frontend/src/lib/livenessApi.ts`

1. **API Call Logging**
   - Request/response timing
   - Success/failure logging
   - Error details

## Testing Instructions

### 1. Development Testing (with StrictMode)

```bash
# In frontend directory
yarn dev
```

**Expected Behavior:**
- Console logs show `[APP] StrictMode: ENABLED`
- Component mount logs show initialization only happens once despite double-mount
- Maximum 1 API call to `/kyc/liveness/start` per session

**Check:**
- Browser console for `[LIVENESS COMPONENT]` logs
- Browser Network tab for API calls
- Backend logs for request counting

### 2. Production Build Testing (without StrictMode)

```bash
# In frontend directory
yarn build
yarn preview
```

**Expected Behavior:**
- Console logs show `[APP] StrictMode: DISABLED`
- Component mounts once
- Single API call to `/kyc/liveness/start`

### 3. Error Scenario Testing

**Test rapid navigation:**
- Navigate to KYC page
- Quickly navigate away
- Return to KYC page
- Verify throttling prevents rapid API calls

**Test error recovery:**
- Simulate AWS error (if possible)
- Verify error is logged properly
- Verify retry doesn't cause loop

### 4. End-to-End KYC Flow

**Complete full flow:**
1. Start KYC verification
2. Upload ID front
3. Upload ID back
4. Complete liveness check
5. Complete selfie with ID
6. Submit

**Monitor:**
- Backend logs for request patterns
- Frontend console for component behavior
- Network tab for API call counts

## Deployment Instructions

### Phase 1: Backend Deployment

```powershell
# Deploy backend only
cd backend
.\deploy-staging.ps1
```

**Monitor After Deploy:**
```bash
# SSH to server and tail logs
ssh deployer@server
pm2 logs backend-staging --lines 100 | grep LIVENESS
```

**Expected Log Output:**
```
[LIVENESS] Request #1 from user 16 { userId: '16', requestNumber: 1, ... }
[LIVENESS] Calling AWS SDK for user 16
[LIVENESS] AWS SDK responded for user 16
[LIVENESS] Created new liveliness session: KYC=123, AWS=xyz, User=16
[LIVENESS] Successfully completed request for user 16
```

**If duplicate requests occur:**
```
[LIVENESS] Request #2 from user 16 { timeSinceLastMs: 150 }
[LIVENESS] Deduplicating request for user 16 (150ms since in-flight started)
[LIVENESS] Returning deduplicated result for user 16
```

### Phase 2: Frontend Deployment (After Backend Verification)

```powershell
# Deploy frontend
cd frontend
.\deploy-staging.ps1
```

**Monitor After Deploy:**
- Check browser console for component logs
- Verify single API call per KYC session
- Test with real user completing KYC

### Phase 3: 24-Hour Monitoring

**Metrics to Track:**
1. **Request Count**
   - Maximum 1-2 requests per user per session
   - Deduplication logs (should be minimal)

2. **KYC Completion Rate**
   - Users successfully complete verification
   - No timeout errors

3. **Error Rate**
   - AWS SDK errors (should be rare)
   - Throttling warnings (should be none in normal flow)

**Monitoring Queries:**
```bash
# Count liveness requests per user
pm2 logs backend-staging | grep "LIVENESS.*Request #" | awk '{print $8}' | sort | uniq -c

# Check for deduplication
pm2 logs backend-staging | grep "Deduplicating request"

# Check for throttling
pm2 logs frontend-staging | grep "Throttling initialization"
```

## Success Criteria

✅ Maximum 1-2 calls to `/kyc/liveness/start` per user per KYC session  
✅ Backend logs show request tracking and timing  
✅ Deduplication prevents rapid duplicate requests  
✅ Frontend throttling prevents rapid retries  
✅ Users complete KYC successfully  
✅ No component remounting loops  
✅ Production build has StrictMode disabled  

## Rollback Plan

If issues persist after deployment:

1. **Enable Bypass Flag** (Emergency)
   ```bash
   # Add to .env
   BYPASS_LIVELINESS=true
   ```
   This allows manual KYC review while investigating.

2. **Revert Frontend Only**
   ```bash
   # Rollback to previous release
   cd /var/www/frontend-staging
   rm current
   ln -s releases/PREVIOUS_RELEASE current
   pm2 restart frontend-staging
   ```

3. **Check AWS SDK Issues**
   - Verify AWS credentials
   - Check Rekognition service status
   - Review AWS SDK version

## Files Modified

### Backend
- `backend/src/routes/kyc.liveness.ts` - Logging, deduplication, error handling

### Frontend
- `frontend/src/components/kyc/AmplifyLivenessCheck.tsx` - Mount guard, throttling, logging
- `frontend/src/main.tsx` - Conditional StrictMode
- `frontend/src/lib/livenessApi.ts` - API call logging

## Next Steps

1. ✅ All code changes implemented
2. ⏳ Deploy backend to staging
3. ⏳ Monitor backend logs (15 minutes)
4. ⏳ Deploy frontend to staging
5. ⏳ Test complete KYC flow
6. ⏳ Monitor for 24 hours
7. ⏳ Deploy to production if successful

## Notes

- The fix implements **multiple defensive layers** to prevent the loop
- Even if one safeguard fails, others will catch the issue
- Comprehensive logging allows quick identification of any remaining issues
- StrictMode change only affects production builds (dev still has double-mounting for debugging)

