# How to Check CSRF Cookies - Step by Step

## Problem
Backend shows: `[CSRF] Token validation failed for POST /kyc/sessions`

This means the backend **is not receiving** the CSRF token in the request header.

## Root Cause Analysis

There are 3 possible causes:

### 1. Backend Not Setting CSRF Cookie (Most Likely)
- Backend doesn't set CSRF cookie on login
- Backend sets it with `httpOnly: true` (JavaScript can't read it)
- Backend sets it with wrong domain

### 2. Cookie Not Reaching Frontend
- CORS not allowing credentials
- Cookie domain mismatch
- Nginx not forwarding cookies

### 3. Frontend Not Sending Token
- Frontend can't read the cookie
- Frontend not adding header

---

## Step-by-Step Diagnosis

### STEP 1: Open Browser Console

1. Go to http://nedaccess.today-ww.net
2. Press **F12** to open DevTools
3. Go to **Console** tab
4. Type: `diagnoseCsrf()`
5. Press Enter

You should see a detailed diagnostic report.

### STEP 2: Check If Any Cookies Exist

Look at the diagnostic output under "📋 ALL COOKIES":

**If you see:**
```
❌ NO COOKIES FOUND!
```

**Then:** The backend is not setting ANY cookies, or they are all `httpOnly: true`.

**If you see cookies listed:**
```
  accessToken = abc123...
  ✓ other cookies
```

**Then:** Some cookies are being set, but check if CSRF is among them.

### STEP 3: Check CSRF Token Specifically

Look under "🔐 CSRF TOKEN CHECK":

**If you see:**
```
❌ Not found: XSRF-TOKEN
❌ Not found: csrf-token
❌ Not found: _csrf
```

**Then:** Backend is NOT setting CSRF cookie (or it's httpOnly).

### STEP 4: Check Network Request

1. Keep DevTools open
2. Go to **Network** tab
3. Click "Verify with National ID" button
4. Find `POST /kyc/sessions` request (it will be red/failed)
5. Click on it
6. Check **Request Headers** section

Look for:
- `X-CSRF-Token: ...` or
- `X-XSRF-TOKEN: ...`

**If missing:** Frontend couldn't find CSRF cookie to send.

### STEP 5: Check Login Response

1. Logout and login again (while Network tab is open)
2. Find `POST /auth/login` request
3. Click on it
4. Go to **Response Headers** tab
5. Look for `Set-Cookie` headers

**What you SHOULD see:**
```
Set-Cookie: XSRF-TOKEN=abc123xyz...; Path=/; SameSite=Lax
Set-Cookie: accessToken=def456...; Path=/; HttpOnly; Secure
```

**Critical check:**
- XSRF-TOKEN cookie should **NOT** have `HttpOnly` flag
- accessToken cookie **SHOULD** have `HttpOnly` flag

**If XSRF-TOKEN has HttpOnly:**
```
Set-Cookie: XSRF-TOKEN=...; HttpOnly    ❌ WRONG!
```

Then JavaScript cannot read it, and the backend needs to be fixed.

---

## Backend Fix Needed

Based on the logs, the backend needs to:

### 1. Set CSRF Cookie on Login

**File:** Backend auth controller (wherever login happens)

```javascript
// After successful login
app.post('/auth/login', async (req, res) => {
  // ... login logic ...
  
  // ✅ Set CSRF cookie (MUST be httpOnly: false)
  res.cookie('XSRF-TOKEN', req.csrfToken(), {
    httpOnly: false,  // ❗❗❗ CRITICAL: JavaScript needs to read this
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
  });
  
  // ✅ Set auth cookie (httpOnly: true for security)
  res.cookie('accessToken', token, {
    httpOnly: true,  // ✅ This one SHOULD be httpOnly
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
  });
  
  res.json({ user: userData });
});
```

### 2. Set CSRF Cookie on All Authenticated Requests

Add middleware to refresh CSRF token:

```javascript
// Middleware to ensure CSRF token is always available
app.use((req, res, next) => {
  if (req.csrfToken) {
    res.cookie('XSRF-TOKEN', req.csrfToken(), {
      httpOnly: false,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
    });
  }
  next();
});
```

### 3. CSRF Middleware Configuration

```javascript
const csrf = require('csurf');

// Configure CSRF protection
const csrfProtection = csrf({
  cookie: {
    key: '_csrf',
    httpOnly: true,  // Internal cookie can be httpOnly
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
  }
});

app.use(csrfProtection);

// Middleware to expose token to frontend
app.use((req, res, next) => {
  // Set token in a cookie that JavaScript CAN read
  res.cookie('XSRF-TOKEN', req.csrfToken(), {
    httpOnly: false,  // ❗ Frontend reads this
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
  });
  next();
});
```

### 4. Check CSRF Token in Headers

```javascript
// CSRF middleware should check these headers
const token = 
  req.headers['x-csrf-token'] || 
  req.headers['x-xsrf-token'] ||
  req.body._csrf;

if (!token || token !== expectedToken) {
  return res.status(403).json({ error: 'csrf_invalid' });
}
```

---

## Quick Test for Backend Dev

**Test if CSRF cookie is being set:**

```bash
curl -v -X POST https://nedaccess.today-ww.net:4001/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"your@email.com","password":"yourpassword","authSource":"local"}' \
  2>&1 | grep -i "set-cookie"
```

**Expected output:**
```
< Set-Cookie: XSRF-TOKEN=abc123...; Path=/; SameSite=Lax
< Set-Cookie: accessToken=def456...; Path=/; HttpOnly; Secure; SameSite=Lax
```

**Note:** XSRF-TOKEN should **NOT** have `HttpOnly` flag!

---

## Summary Checklist

### For Frontend Dev (You):
- [ ] Run `diagnoseCsrf()` in console
- [ ] Check Network tab for login response Set-Cookie headers
- [ ] Verify XSRF-TOKEN cookie exists and is readable
- [ ] Check if X-CSRF-Token header is being sent in requests
- [ ] Share screenshots with backend team

### For Backend Dev:
- [ ] Set CSRF cookie with `httpOnly: false`
- [ ] Set cookie on login response
- [ ] Ensure CORS allows credentials
- [ ] Check CSRF middleware accepts `X-CSRF-Token` header
- [ ] Verify cookie domain matches frontend domain

---

## What to Share with Backend Team

1. **Console output from `diagnoseCsrf()`**
2. **Screenshot of Network > POST /auth/login > Response Headers**
3. **Screenshot of DevTools > Application > Cookies**
4. **This message from logs:**
   ```
   [CSRF] Token validation failed for POST /kyc/sessions from 102.208.216.177
   ```

Tell them: **The XSRF-TOKEN cookie must be set with `httpOnly: false` so JavaScript can read it.**

---

## Temporary Workaround (Not Recommended)

If you need to test other functionality while waiting for backend fix:

**Option 1:** Backend temporarily disables CSRF for `/kyc/*` routes
**Option 2:** Backend accepts requests without CSRF in development mode

But the proper fix is to set the cookie correctly.

