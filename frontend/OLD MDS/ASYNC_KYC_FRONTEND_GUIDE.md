# Async KYC Frontend Implementation Guide

This guide provides detailed instructions for implementing the frontend changes required to support asynchronous KYC processing with polling.

## Overview

The KYC verification process has been changed from synchronous to asynchronous:
- **Before**: POST `/kyc/sessions/:id/run` returned `200 OK` with the complete result
- **After**: POST `/kyc/sessions/:id/run` returns `202 Accepted` and you must poll GET `/kyc/sessions/:id/status` for the result

## API Changes

### 1. Submit KYC Verification (POST `/api/kyc/sessions/:id/run`)

**Request:** Same as before
```http
POST /api/kyc/sessions/14/run
Authorization: Bearer {token}
```

**Response:** Changed from `200 OK` to `202 Accepted`
```json
{
  "message": "KYC verification queued for processing",
  "kycSessionId": 14,
  "jobId": "12345",
  "status": "PROCESSING"
}
```

### 2. Check KYC Status (GET `/api/kyc/sessions/:id/status`) - NEW ENDPOINT

**Request:**
```http
GET /api/kyc/sessions/14/status
Authorization: Bearer {token}
```

**Response (Processing):**
```json
{
  "status": "PROCESSING",
  "completed": false,
  "message": "Verification in progress"
}
```

**Response (Completed):**
```json
{
  "status": "PASSED", // or "FAILED" or "PENDING_REVIEW"
  "processedAt": "2025-10-25T12:30:45Z",
  "completed": true,
  "result": {
    "identity": { /* identity data */ },
    "comparisons": [ /* face comparison results */ ]
  }
}
```

## Implementation Steps

### Step 1: Update KYC Submission Handler

Update your KYC submission component to handle the `202 Accepted` response:

```typescript
// src/pages/KYC.tsx or wherever your KYC submission logic lives

async function submitKyc() {
  try {
    setStatus('submitting');
    setError(null);
    
    const response = await fetch(`/api/kyc/sessions/${sessionId}/run`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      }
    });
    
    if (response.status === 202) {
      // Accepted - verification queued
      const data = await response.json();
      setJobId(data.jobId);
      setKycSessionId(data.kycSessionId);
      setStatus('processing');
      
      // Start polling for status
      startPolling(data.kycSessionId);
    } else if (response.status === 400) {
      // Bad request (missing documents, etc.)
      const error = await response.json();
      setStatus('error');
      setError(error.error || 'Invalid request');
    } else if (response.status === 409) {
      // Session expired or conflict
      const error = await response.json();
      setStatus('error');
      setError(error.error === 'expired' 
        ? 'Session expired. Please create a new verification session.' 
        : 'Conflict with existing verification');
    } else if (response.status === 429) {
      // Rate limited
      const error = await response.json();
      setStatus('error');
      setError(`Too many attempts. Please try again later.`);
    } else {
      // Other errors
      setStatus('error');
      setError('Verification submission failed');
    }
  } catch (err) {
    console.error('Submit KYC error:', err);
    setStatus('error');
    setError('Network error. Please check your connection and try again.');
  }
}
```

### Step 2: Implement Polling Mechanism

Create a polling function to check verification status:

```typescript
// Polling configuration
const POLL_INTERVAL = 3000; // 3 seconds
const MAX_POLL_DURATION = 300000; // 5 minutes
const MAX_POLL_ATTEMPTS = Math.floor(MAX_POLL_DURATION / POLL_INTERVAL);

let pollingIntervalId: NodeJS.Timeout | null = null;
let pollCount = 0;

function startPolling(sessionId: number) {
  const startTime = Date.now();
  pollCount = 0;
  
  const poll = async () => {
    try {
      pollCount++;
      console.log(`Polling attempt ${pollCount}/${MAX_POLL_ATTEMPTS}`);
      
      const response = await fetch(`/api/kyc/sessions/${sessionId}/status`, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      
      const data = await response.json();
      
      if (data.completed) {
        // Verification completed
        stopPolling();
        
        setStatus(data.status.toLowerCase()); // 'passed', 'failed', 'pending_review'
        setResult(data.result);
        setProcessedAt(data.processedAt);
        
        // Handle different outcomes
        if (data.status === 'PASSED') {
          showSuccessNotification('Identity verified successfully!');
          onVerificationComplete?.(data.result);
        } else if (data.status === 'FAILED') {
          showErrorNotification('Verification failed. Check your email for details.');
        } else if (data.status === 'PENDING_REVIEW') {
          showInfoNotification('Your verification is under manual review. We\'ll notify you when complete.');
        }
      } else {
        // Still processing - update UI
        setStatus(data.status.toLowerCase());
        setMessage(data.message || 'Processing...');
      }
      
      // Safety: stop after max duration
      const elapsed = Date.now() - startTime;
      if (elapsed > MAX_POLL_DURATION) {
        stopPolling();
        setStatus('timeout');
        setError('Verification is taking longer than expected. You\'ll receive an email when it completes.');
        showWarningNotification('Verification in progress. Check your email for results.');
      }
      
    } catch (err) {
      console.error('Polling error:', err);
      // Don't stop polling on transient network errors
      // Only stop if we've exceeded max attempts
      if (pollCount >= MAX_POLL_ATTEMPTS) {
        stopPolling();
        setStatus('error');
        setError('Unable to check verification status. Please refresh the page.');
      }
    }
  };
  
  // Poll immediately, then every 3 seconds
  poll();
  pollingIntervalId = setInterval(poll, POLL_INTERVAL);
}

function stopPolling() {
  if (pollingIntervalId) {
    clearInterval(pollingIntervalId);
    pollingIntervalId = null;
  }
  pollCount = 0;
}
```

### Step 3: Update UI Components

Create UI states for the async flow:

```tsx
// Status display component
function KYCStatusDisplay({ status, message }: { status: string; message?: string }) {
  if (status === 'submitting') {
    return (
      <div className="kyc-status submitting">
        <Spinner size="small" />
        <p>Submitting verification...</p>
      </div>
    );
  }
  
  if (status === 'processing') {
    return (
      <div className="kyc-status processing">
        <Spinner />
        <h3>Verifying Your Identity</h3>
        <p>This may take a few moments. Please don't close this page.</p>
        <ProgressBar indeterminate />
        {message && <p className="status-message">{message}</p>}
      </div>
    );
  }
  
  if (status === 'passed') {
    return (
      <div className="kyc-status success">
        <CheckCircleIcon size={64} color="green" />
        <h3>Verification Successful!</h3>
        <p>Your identity has been verified. You'll receive a confirmation email shortly.</p>
        <Button onClick={onContinue}>Continue</Button>
      </div>
    );
  }
  
  if (status === 'failed') {
    return (
      <div className="kyc-status error">
        <XCircleIcon size={64} color="red" />
        <h3>Verification Failed</h3>
        <p>We couldn't verify your identity. Please check your email for more details.</p>
        <Button onClick={onRetry}>Try Again</Button>
      </div>
    );
  }
  
  if (status === 'pending_review') {
    return (
      <div className="kyc-status pending">
        <ClockIcon size={64} color="orange" />
        <h3>Under Manual Review</h3>
        <p>Your verification requires manual review by our team. You'll receive an email when it's complete.</p>
      </div>
    );
  }
  
  if (status === 'timeout') {
    return (
      <div className="kyc-status warning">
        <AlertIcon size={64} color="orange" />
        <h3>Verification In Progress</h3>
        <p>Your verification is taking longer than expected, but it's still processing.</p>
        <p>You'll receive an email when it's complete. You can safely leave this page.</p>
        <Button onClick={onClose}>Close</Button>
      </div>
    );
  }
  
  if (status === 'error') {
    return (
      <div className="kyc-status error">
        <AlertTriangleIcon size={64} color="red" />
        <h3>Error</h3>
        <p>{message || 'An error occurred during verification.'}</p>
        <Button onClick={onRetry}>Try Again</Button>
      </div>
    );
  }
  
  return null;
}
```

### Step 4: Cleanup on Component Unmount

Prevent memory leaks by cleaning up polling:

```typescript
useEffect(() => {
  // Cleanup function
  return () => {
    stopPolling();
  };
}, []);

// Also cleanup when user navigates away
useEffect(() => {
  const handleBeforeUnload = (e: BeforeUnloadEvent) => {
    if (status === 'processing') {
      // Warn user if they try to leave while processing
      e.preventDefault();
      e.returnValue = 'Verification is in progress. You can leave, but you\'ll need to check your email for the result.';
    }
  };
  
  window.addEventListener('beforeunload', handleBeforeUnload);
  
  return () => {
    window.removeEventListener('beforeunload', handleBeforeUnload);
  };
}, [status]);
```

### Step 5: Handle Edge Cases

```typescript
// Resume polling if page is refreshed during processing
useEffect(() => {
  const checkAndResume = async () => {
    if (sessionId && !status) {
      try {
        const response = await fetch(`/api/kyc/sessions/${sessionId}/status`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        
        const data = await response.json();
        
        if (data.status === 'PROCESSING') {
          // Resume polling
          setStatus('processing');
          startPolling(sessionId);
        } else if (data.completed) {
          // Show final result
          setStatus(data.status.toLowerCase());
          setResult(data.result);
        }
      } catch (err) {
        console.error('Failed to check session status:', err);
      }
    }
  };
  
  checkAndResume();
}, [sessionId]);
```

## Styling Suggestions

```css
.kyc-status {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 48px 24px;
  text-align: center;
  min-height: 400px;
}

.kyc-status h3 {
  margin: 24px 0 12px;
  font-size: 24px;
  font-weight: 600;
}

.kyc-status p {
  margin: 8px 0;
  color: #64748b;
  max-width: 500px;
}

.kyc-status.processing {
  background: linear-gradient(135deg, #f0f9ff 0%, #e0f2fe 100%);
}

.kyc-status.success {
  background: linear-gradient(135deg, #f0fdf4 0%, #dcfce7 100%);
}

.kyc-status.error {
  background: linear-gradient(135deg, #fef2f2 0%, #fee2e2 100%);
}

.kyc-status.pending {
  background: linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%);
}

.status-message {
  font-size: 14px;
  color: #475569;
  margin-top: 16px;
}

/* Spinner animation */
@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

.spinner {
  width: 48px;
  height: 48px;
  border: 4px solid #e2e8f0;
  border-top-color: #3b82f6;
  border-radius: 50%;
  animation: spin 1s linear infinite;
}
```

## Testing Checklist

- [ ] Submit KYC and see processing UI immediately
- [ ] Polling starts automatically after submission
- [ ] UI updates when verification completes (success)
- [ ] UI updates when verification fails
- [ ] UI updates for pending review status
- [ ] Timeout handling works after 5 minutes
- [ ] Polling stops when component unmounts
- [ ] Polling stops when verification completes
- [ ] Network errors during polling don't break the UI
- [ ] Refreshing page during processing resumes polling
- [ ] Email notifications arrive for both success and failure
- [ ] Multiple concurrent verifications work correctly
- [ ] Mobile responsive layout works

## Common Issues and Solutions

### Issue: Polling continues after component unmounts
**Solution**: Ensure `stopPolling()` is called in the cleanup function of your useEffect

### Issue: Multiple polling loops running
**Solution**: Always call `stopPolling()` before calling `startPolling()` again

### Issue: User receives email but UI still shows processing
**Solution**: Reduce `POLL_INTERVAL` to 2-3 seconds for faster UI updates

### Issue: Polling fails with 401 Unauthorized
**Solution**: Ensure token is still valid or implement token refresh logic

### Issue: UI freezes during processing
**Solution**: Ensure polling runs asynchronously and doesn't block the main thread

## Support

For issues or questions, contact the backend team or refer to the backend implementation in:
- `src/config/queue.ts` - Queue configuration
- `src/services/kycJobProcessor.ts` - Job processing logic
- `src/routes/kyc.ts` - API endpoints

