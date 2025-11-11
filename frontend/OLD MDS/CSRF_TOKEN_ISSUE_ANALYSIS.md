# CSRF Token Issue - Root Cause Analysis & Solutions

**Date:** October 28, 2025  
**Issue:** Agent KYC client creation fails with `csrf_token_invalid` error  
**Affected Endpoint:** `POST /agents/clients`

---

## Problem Summary

When attempting to create a client via the Agent KYC Wizard (`POST /agents/clients`), the request fails with:

```json
{
  "error": "csrf_token_invalid",
  "message": "Invalid or missing CSRF token. Please refresh and try again."
}
```

**Key Observations:**
1. ✅ User is authenticated (User ID: 5, logged in successfully)
2. ✅ CSRF token refresh endpoint works (`GET /auth/csrf-token` returns 200 OK)
3. ✅ CSRF token is found in cookies after refresh
4. ❌ **But**: Original request retry STILL fails with `csrf_token_invalid`

This suggests the CSRF token mechanism itself is working, but there's a **configuration mismatch** between frontend and backend.

---

## Root Cause Analysis

### Evidence from Logs

```
[09:58:40.394] WARN: CSRF error detected, attempting to refresh CSRF token
[09:58:40.459] INFO: Response: GET /auth/csrf-token {status: 200, statusText: 'OK'}
[09:58:40.460] INFO: ✅ CSRF token refreshed successfully {hasToken: true}
[09:58:40.460] INFO: CSRF token refreshed, retrying original request
[09:58:40.523] ERROR: POST /agents/clients 403 (Forbidden)
                Error Data: {error: 'csrf_token_invalid'}
```

**Analysis:**
- Token refresh succeeds → Token is readable from cookies (not httpOnly)
- Retry immediately fails → Token is not accepted by backend

### Possible Causes

1. **Header Name Mismatch**
   - Frontend sends: `X-CSRF-Token`, `X-XSRF-TOKEN`, `csrf-token`
   - Backend expects: Different header name? (Check backend middleware config)

2. **Token Rotation on Each Request**
   - Backend generates new CSRF token on EVERY request
   - The refreshed token gets invalidated before retry completes
   - This is a backend configuration issue

3. **Cookie Domain Mismatch**
   - CSRF cookie domain: `?`
   - Frontend domain: `nedaccess.today-ww.net`
   - May not match or be too restrictive

4. **Backend CSRF Middleware Misconfiguration**
   - Cookie might be set incorrectly
   - CSRF validation logic might be broken
   - Agent endpoints might not be configured to accept CSRF tokens

5. **Cookie Not Set Correctly**
   - Cookie should be: `httpOnly: false` (so JavaScript can read it)
   - Cookie domain should match frontend
   - SameSite policy might be blocking it

---

## Frontend Changes Made

### 1. Fixed CSRF Error Detection

**File:** `src/lib/api.ts`

Added `csrf_token_invalid` to the list of recognized CSRF error codes:

```typescript
const isCsrfError = status === 403 && (
  errorData?.error === 'csrf_invalid' || 
  errorData?.error === 'csrf_token_invalid' ||  // ← ADDED
  errorData?.error === 'invalid_csrf_token' ||
  errorData?.message?.toLowerCase().includes('csrf')
);
```

### 2. Send CSRF Token in Multiple Header Formats

**File:** `src/lib/api.ts`

Send token in all common header name formats for compatibility:

```typescript
if (csrfToken) {
  config.headers['X-CSRF-Token'] = csrfToken;
  config.headers['X-XSRF-TOKEN'] = csrfToken;
  config.headers['csrf-token'] = csrfToken;
}
```

### 3. Enhanced Diagnostics

Added detailed error logging when CSRF refresh fails:

```typescript
console.error('POSSIBLE CAUSES:');
console.error('1. Backend CSRF cookie is httpOnly (cannot be read by JavaScript)');
console.error('2. Backend is rotating CSRF tokens on each request');
console.error('3. Cookie domain mismatch between frontend and backend');
console.error('4. Backend CSRF middleware is not configured correctly');
```

---

## Required Backend Fixes

### ⚠️ **CRITICAL: Backend Team Action Required**

The backend MUST be configured to:

### 1. Set CSRF Cookie Correctly

```javascript
// Example: Express.js with csurf middleware
app.use(cookieParser());
app.use(csrf({ 
  cookie: {
    httpOnly: false,  // ❗ CRITICAL - Must be false for JS to read
    secure: true,     // HTTPS only
    sameSite: 'lax',  // Allow cross-origin from same site
    domain: '.today-ww.net',  // Match frontend domain
    path: '/',
  }
}));

// On successful login or CSRF refresh, explicitly set the cookie:
res.cookie('XSRF-TOKEN', req.csrfToken(), {
  httpOnly: false,  // ❗ CRITICAL
  secure: true,
  sameSite: 'lax',
  domain: '.today-ww.net',
  path: '/',
});
```

### 2. Accept CSRF Token from Headers

Backend should check these headers (in order of preference):

```javascript
function getCsrfTokenFromRequest(req) {
  return (
    req.headers['x-csrf-token'] ||
    req.headers['x-xsrf-token'] ||
    req.headers['csrf-token'] ||
    req.cookies['XSRF-TOKEN']
  );
}
```

### 3. DO NOT Rotate Tokens During Active Sessions

```javascript
// BAD: Rotating token on every request
app.use((req, res, next) => {
  res.cookie('XSRF-TOKEN', generateNewToken()); // ❌ DON'T DO THIS
  next();
});

// GOOD: Token persists for session duration
app.post('/auth/csrf-token', (req, res) => {
  const token = req.csrfToken(); // Generate once per session
  res.cookie('XSRF-TOKEN', token, { httpOnly: false, ... });
  res.json({ csrfToken: token });
});
```

### 4. Verify Cookie Domain Configuration

```javascript
// Check current domain
console.log('Request domain:', req.hostname);
console.log('Cookie domain:', '.today-ww.net');

// Domain must match or be a parent domain
// Example:
// ✅ Request: nedaccess.today-ww.net, Cookie: .today-ww.net
// ❌ Request: nedaccess.today-ww.net, Cookie: .example.com
```

### 5. Enable CORS with Credentials

```javascript
app.use(cors({
  origin: 'https://nedaccess.today-ww.net',
  credentials: true,  // ❗ Required for cookies
  exposedHeaders: ['Set-Cookie'],
}));
```

---

## Verification Steps

### Step 1: Check CSRF Cookie in Browser

1. Open DevTools → Application → Cookies
2. Look for cookie named `XSRF-TOKEN` or `csrf-token`
3. Verify:
   - ✅ HttpOnly: **False** (checkbox unchecked)
   - ✅ Secure: True
   - ✅ SameSite: Lax or Strict
   - ✅ Domain: `.today-ww.net` or `nedaccess.today-ww.net`
   - ✅ Path: `/`

### Step 2: Check Network Request Headers

1. Open DevTools → Network
2. Find failed `POST /agents/clients` request
3. Check Request Headers for:
   ```
   X-CSRF-Token: <token-value>
   X-XSRF-TOKEN: <token-value>
   csrf-token: <token-value>
   Cookie: XSRF-TOKEN=<token-value>; accessToken=<jwt>
   ```

### Step 3: Run Frontend Diagnostic

Open browser console and run:

```javascript
diagnoseCsrf()
```

This will show:
- All cookies
- CSRF token presence
- Domain configuration
- Recommendations

### Step 4: Test Backend CSRF Endpoint

```bash
# Test CSRF token endpoint
curl -X GET https://nedaccess.today-ww.net/api/auth/csrf-token \
  -H "Cookie: accessToken=<your-jwt>" \
  -v

# Check response for Set-Cookie header:
# Should see: Set-Cookie: XSRF-TOKEN=...; HttpOnly=false; ...
```

---

## Alternative Solutions

### Option A: Disable CSRF for Agent Endpoints (Temporary)

If agent endpoints use strong JWT authentication, CSRF might be redundant:

```javascript
// Backend: Exempt agent endpoints from CSRF
app.use((req, res, next) => {
  if (req.path.startsWith('/agents/')) {
    return next();  // Skip CSRF for agent routes
  }
  csrf()(req, res, next);
});
```

### Option B: Use Bearer Token Authentication

Switch agent endpoints to use Bearer token instead of cookies:

```typescript
// Frontend: Add Bearer token for agent requests
export const AgentApi = {
  createClient: (body) => {
    const token = getAccessTokenFromLocalStorage();
    return api.post('/agents/clients', body, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
  }
};
```

Backend would need to accept Bearer tokens.

### Option C: Session-Based CSRF (No Cookie Read)

If CSRF cookie MUST be httpOnly, use session-based CSRF where token is in session storage:

```javascript
// Backend: Return CSRF token in response body
app.post('/auth/login', (req, res) => {
  const csrfToken = req.csrfToken();
  req.session.csrfToken = csrfToken;
  res.json({ 
    user: { ... },
    csrfToken: csrfToken  // Return in body
  });
});

// Frontend: Store in memory and send in headers
const csrfToken = loginResponse.data.csrfToken;
api.defaults.headers.common['X-CSRF-Token'] = csrfToken;
```

---

## Testing Checklist

After backend changes, verify:

- [ ] `GET /auth/csrf-token` returns 200 OK
- [ ] `XSRF-TOKEN` cookie is set with `httpOnly: false`
- [ ] Cookie domain matches frontend domain
- [ ] `POST /agents/clients` succeeds with CSRF token
- [ ] Token doesn't rotate on each request
- [ ] Retry after CSRF refresh succeeds
- [ ] No infinite CSRF refresh loops

---

## Contact

**Frontend:** CSRF token handling implemented correctly  
**Backend:** Needs configuration fixes as outlined above

**Next Steps:**
1. Backend team verifies CSRF cookie configuration
2. Backend team checks CSRF middleware setup
3. Test with updated configuration
4. If issue persists, consider Alternative Solutions

---

## Quick Debug Commands

Run these in browser console:

```javascript
// Check all cookies
document.cookie

// Check CSRF token specifically
document.cookie.split(';').find(c => c.includes('XSRF'))

// Run diagnostic
diagnoseCsrf()

// Test CSRF fetch
testCsrfFetch()
```

---

**Status:** 🔴 **Blocked by Backend Configuration**

The frontend is correctly configured and ready. The issue is in the backend CSRF setup.

