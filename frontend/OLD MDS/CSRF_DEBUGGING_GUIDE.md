# CSRF Token Debugging Guide

## What is the Issue?

The backend is rejecting requests with a **403 CSRF Token Validation Failed** error. This happens when:
- The CSRF token cookie is missing
- The CSRF token header is not being sent
- The CSRF token has expired or is invalid

## Backend Logs Showing CSRF Error

```
[CSRF] Token validation failed for POST /kyc/sessions from 102.208.216.177
{"ts":"2025-10-11T17:24:37.686Z","phase":"end","method":"POST","path":"/kyc/sessions","status":403}
```

## What We Fixed

### 1. **CSRF Token Auto-Detection**
The frontend now automatically:
- Reads CSRF tokens from cookies (`XSRF-TOKEN`, `csrf-token`, `_csrf`)
- Adds the token to request headers (`X-CSRF-Token`, `X-XSRF-TOKEN`)
- Logs when CSRF tokens are missing

### 2. **Better Error Detection**
- CSRF errors are now clearly identified in console
- They don't trigger automatic redirects to login
- Detailed debugging information is shown

### 3. **Debug Panel**
A floating debug button (bug icon) appears at bottom-right:
- Shows all persisted errors including CSRF failures
- Exports logs for debugging
- Available in development mode

### 4. **CSRF Token Refresh**
The login process now:
- Attempts to fetch CSRF token before login
- Retries if the token is missing

## How to Debug CSRF Issues

### Step 1: Open Browser Console
1. Open Developer Tools (F12)
2. Go to Console tab
3. Try the KYC action that's failing

### Step 2: Look for CSRF Warnings
You should see colorful error messages like:

```
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🛡️ CSRF TOKEN ERROR - CHECK DETAILS BELOW
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

### Step 3: Check Cookies
In Developer Tools:
1. Go to **Application** tab (Chrome) or **Storage** tab (Firefox)
2. Look under **Cookies**
3. Check for cookies named:
   - `XSRF-TOKEN`
   - `csrf-token`
   - `_csrf`

### Step 4: Check Network Requests
1. Go to **Network** tab
2. Try the failing action
3. Click on the failed request
4. Check **Request Headers** for:
   - `X-CSRF-Token`
   - `X-XSRF-TOKEN`

### Step 5: Use Debug Panel
1. Click the floating bug icon (bottom-right)
2. View all errors with details
3. Export logs if needed

## Solutions

### Solution 1: Login Again
The simplest fix - login again to get a fresh CSRF token:
1. Logout
2. Clear browser cookies for the site
3. Login again
4. Try the KYC action

### Solution 2: Backend CSRF Configuration

Check the backend CSRF middleware configuration. The backend needs to:

#### A. Set CSRF cookie on login
```javascript
// Example using csurf middleware
app.post('/auth/login', (req, res) => {
  // After successful login
  res.cookie('XSRF-TOKEN', req.csrfToken(), {
    httpOnly: false, // IMPORTANT: Must be false so JS can read it
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax'
  });
  // ... rest of login logic
});
```

#### B. Create CSRF token endpoint
```javascript
// Optional: Dedicated endpoint to get CSRF token
app.get('/auth/csrf', (req, res) => {
  res.json({ csrfToken: req.csrfToken() });
});
```

#### C. CSRF middleware configuration
```javascript
const csrf = require('csurf');

// Configure CSRF protection
app.use(csrf({
  cookie: {
    key: 'XSRF-TOKEN',
    httpOnly: false, // IMPORTANT: Must be false for frontend
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax'
  }
}));

// Add CSRF token to all responses
app.use((req, res, next) => {
  res.cookie('XSRF-TOKEN', req.csrfToken(), {
    httpOnly: false,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax'
  });
  next();
});
```

### Solution 3: CORS and Cookie Configuration

Ensure CORS allows credentials:

```javascript
// Backend CORS configuration
app.use(cors({
  origin: 'http://nedaccess.today-ww.net',
  credentials: true, // IMPORTANT: Allow cookies
  exposedHeaders: ['Set-Cookie']
}));
```

Frontend already configured correctly:
```typescript
// Already in src/lib/api.ts
export const api = axios.create({
  baseURL: apiBaseUrl,
  withCredentials: true, // ✅ Sends cookies
});
```

### Solution 4: Check Nginx Configuration

If using Nginx as reverse proxy:

```nginx
location /api/ {
    proxy_pass http://backend:4001/;
    proxy_set_header Cookie $http_cookie;  # Forward cookies
    proxy_pass_header Set-Cookie;          # Pass Set-Cookie headers
    # ... other config
}
```

## Testing the Fix

After deploying the updated frontend:

1. **Clear all cookies** for the site
2. **Login** to get fresh CSRF token
3. **Open console** and check for CSRF logs
4. **Try KYC verification**:
   - Click "National ID"
   - Watch console for CSRF warnings
   - Check if CSRF token is being sent

## Expected Console Output (Success)

When working correctly, you should see:

```
[INFO] [API] Added CSRF token to request { method: 'POST', url: '/kyc/sessions', csrfToken: 'abc123...' }
[INFO] [API] Response: POST /kyc/sessions { status: 200 }
```

## Expected Console Output (CSRF Missing)

If CSRF token is still missing:

```
[WARN] [API] CSRF token not found in cookies for state-changing request { method: 'POST', url: '/kyc/sessions' }
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🛡️ CSRF TOKEN ERROR - CHECK DETAILS BELOW
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

## Quick Checklist

- [ ] Frontend updated and deployed
- [ ] Cleared browser cookies
- [ ] Logged in fresh
- [ ] CSRF cookie present in browser
- [ ] CSRF header sent in requests
- [ ] Backend CSRF middleware configured
- [ ] Backend sets httpOnly: false on CSRF cookie
- [ ] CORS allows credentials
- [ ] Nginx forwards cookies

## Backend Changes Needed

**The backend MUST:**

1. ✅ Set CSRF cookie with `httpOnly: false`
2. ✅ Allow CORS with `credentials: true`
3. ✅ Set CSRF cookie on login response
4. ✅ Accept CSRF tokens in headers: `X-CSRF-Token` or `X-XSRF-TOKEN`

## Common Mistakes

### ❌ Wrong: httpOnly: true
```javascript
// This prevents JavaScript from reading the cookie
res.cookie('XSRF-TOKEN', token, { httpOnly: true }); // BAD
```

### ✅ Correct: httpOnly: false
```javascript
// This allows JavaScript to read and send the token
res.cookie('XSRF-TOKEN', token, { httpOnly: false }); // GOOD
```

### ❌ Wrong: CSRF cookie not set on login
```javascript
app.post('/auth/login', (req, res) => {
  // Missing CSRF cookie setup
  res.json({ user: user });
});
```

### ✅ Correct: CSRF cookie set on login
```javascript
app.post('/auth/login', (req, res) => {
  res.cookie('XSRF-TOKEN', req.csrfToken(), {
    httpOnly: false,
    secure: true,
    sameSite: 'lax'
  });
  res.json({ user: user });
});
```

## Need More Help?

1. Export logs using Debug Panel (bug icon)
2. Check Network tab in DevTools
3. Verify backend CSRF configuration
4. Test with curl:

```bash
# Test if backend sets CSRF cookie on login
curl -v -X POST https://nedaccess.today-ww.net:4001/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"test@example.com","password":"password","authSource":"local"}' \
  --cookie-jar cookies.txt

# Check cookies.txt for XSRF-TOKEN
cat cookies.txt
```

## Summary

The frontend now has:
- ✅ Automatic CSRF token detection and sending
- ✅ Clear error messages for CSRF failures
- ✅ Debug panel for troubleshooting
- ✅ 2-second delay before auth redirects
- ✅ Persisted error logs across page loads

Next steps:
1. Deploy updated frontend
2. Verify backend CSRF configuration
3. Test with fresh login

