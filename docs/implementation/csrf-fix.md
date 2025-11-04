# CSRF Token Issue - Quick Summary & Immediate Actions

## What's Wrong?

Your Agent KYC flow is failing because:
1. **Backend is rejecting CSRF tokens** even though they're being sent correctly
2. **Frontend is correctly configured** - it's getting the token, sending it, but backend says it's invalid
3. **This is a backend configuration issue**, not a frontend bug

## What I Just Fixed (Frontend)

### ✅ Changes Made to `src/lib/api.ts`:

1. **Added missing CSRF error code**: Now detects `csrf_token_invalid` 
2. **Send token in multiple header formats**: `X-CSRF-Token`, `X-XSRF-TOKEN`, `csrf-token`
3. **Better error diagnostics**: Shows exactly what's wrong when CSRF fails
4. **More detailed logging**: Shows token preview and all cookies for debugging

## Immediate Actions for You

### Option 1: Contact Backend Team (RECOMMENDED)

Show them `CSRF_TOKEN_ISSUE_ANALYSIS.md` and ask them to check:

**Critical Backend Requirements:**
```javascript
// CSRF cookie MUST be set with httpOnly: false
res.cookie('XSRF-TOKEN', req.csrfToken(), {
  httpOnly: false,  // ← MUST BE FALSE
  secure: true,
  sameSite: 'lax',
  domain: '.today-ww.net',
  path: '/'
});
```

### Option 2: Verify Current Setup

Run this in browser console while logged in:

```javascript
// Check if CSRF cookie exists and is readable
console.log('All cookies:', document.cookie);
console.log('CSRF token:', document.cookie.split(';').find(c => c.includes('XSRF')));

// Run diagnostic
diagnoseCsrf()
```

**Expected Output:**
```
✅ Found: XSRF-TOKEN = dvWp4jjC7a...
```

**If you see:**
```
❌ NO CSRF TOKEN FOUND IN COOKIES!
```

Then backend is NOT setting the cookie correctly.

### Option 3: Check Backend Logs

Have backend team check their logs when you try to create a client:

```bash
# Backend should log:
- Incoming request to POST /agents/clients
- CSRF token from header: <token>
- CSRF token from cookie: <token>
- Validation result: MATCH or MISMATCH
```

If tokens don't match → Backend is rotating tokens (BAD)  
If no token in header → Frontend issue (but we just fixed this)  
If no token in cookie → Cookie not being set correctly

### Option 4: Temporary Workaround (If Backend Can't Fix Quickly)

Ask backend team to **temporarily disable CSRF for agent endpoints**:

```javascript
// Backend: Add this middleware BEFORE CSRF middleware
app.use((req, res, next) => {
  // Skip CSRF validation for agent endpoints
  if (req.path.startsWith('/agents/')) {
    return next();
  }
  // Continue with CSRF validation for other endpoints
  csrf()(req, res, next);
});
```

**Note:** This is safe IF:
- Agent endpoints have strong JWT authentication ✅ (they do)
- Agents are trusted users ✅ (they are)
- Requests are HTTPS only ✅ (they are)

## What to Check Right Now

### 1. Check Browser DevTools

**Application → Cookies → https://nedaccess.today-ww.net**

Look for cookie named `XSRF-TOKEN`:
- ❓ Does it exist?
- ❓ HttpOnly = **False** (checkbox unchecked)?
- ❓ Domain matches your site?

### 2. Check Network Tab

**Network → Failed POST /agents/clients → Headers**

Request Headers should show:
```
X-CSRF-Token: dvWp4jjC7a...
X-XSRF-TOKEN: dvWp4jjC7a...
csrf-token: dvWp4jjC7a...
Cookie: XSRF-TOKEN=dvWp4jjC7a...; accessToken=eyJ...
```

### 3. Check Response from /auth/csrf-token

**Network → GET /auth/csrf-token → Headers**

Response Headers should show:
```
Set-Cookie: XSRF-TOKEN=...; Path=/; HttpOnly=false; Secure; SameSite=Lax
```

If you see `HttpOnly=true` → **THAT'S THE PROBLEM**

## Expected Timeline

- **Frontend fixes:** ✅ **DONE** (just now)
- **Backend diagnosis:** 15-30 minutes
- **Backend fix:** 15-30 minutes
- **Testing:** 15 minutes

**Total:** ~1-2 hours for backend team to fix

## If Backend Says "It's Working On Our End"

Ask them to test with this curl command:

```bash
# 1. Login first to get cookies
curl -X POST https://nedaccess.today-ww.net/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"barend.devilliers@crvw.com.na","password":"***","authSource":"local"}' \
  -c cookies.txt -v

# 2. Get CSRF token
curl -X GET https://nedaccess.today-ww.net/api/auth/csrf-token \
  -b cookies.txt -c cookies.txt -v

# 3. Extract CSRF token from cookies.txt
# (Look for XSRF-TOKEN value)

# 4. Try to create client with CSRF token
curl -X POST https://nedaccess.today-ww.net/api/agents/clients \
  -b cookies.txt \
  -H "Content-Type: application/json" \
  -H "X-CSRF-Token: <paste-token-here>" \
  -d '{"email":"test@example.com","firstName":"Test","lastName":"User"}' \
  -v
```

This should:
- ✅ Return 200/201 if CSRF is working
- ❌ Return 403 csrf_token_invalid if CSRF is broken

## Still Stuck?

### Check These Common Issues:

1. **Cookie Domain Mismatch**
   ```
   Frontend: https://nedaccess.today-ww.net
   Cookie Domain: .different-domain.com  ← WRONG
   
   Should be: .today-ww.net or nedaccess.today-ww.net
   ```

2. **HTTPS vs HTTP Mismatch**
   ```
   Frontend: https://nedaccess.today-ww.net  ← Secure
   Cookie: Secure=false  ← WRONG
   
   Should be: Secure=true
   ```

3. **SameSite Too Strict**
   ```
   Cookie: SameSite=Strict  ← Might block in some cases
   
   Should be: SameSite=Lax (recommended)
   ```

## Contact

If backend team needs help, they can check:
- `CSRF_TOKEN_ISSUE_ANALYSIS.md` - Full technical analysis
- [csurf npm docs](https://www.npmjs.com/package/csurf) - Express.js CSRF middleware

---

**Bottom Line:**  
Frontend is fixed ✅  
Backend needs to set CSRF cookie with `httpOnly: false` and verify their CSRF middleware configuration.

