# 🧪 CSRF Fix Testing Guide

The backend has been updated and the frontend is ready. Let's verify everything works!

## 🎯 Quick Test (2 minutes)

### Step 1: Open the Site
1. Go to http://nedaccess.today-ww.net
2. Press **F12** to open Developer Tools
3. Go to **Console** tab

### Step 2: Test CSRF Token Endpoint
Run this in console:
```javascript
testCsrfFetch()
```

**Expected Output:**
```
🧪 TESTING CSRF TOKEN FETCH
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

📋 BEFORE: Checking existing cookies...
  Cookies: NONE (or existing cookies)

🔄 FETCHING: Calling GET /auth/csrf-token...
✅ Response Status: 200 OK

📋 AFTER: Checking cookies again...
  Cookies: XSRF-TOKEN=abc123xyz...

✅ Found XSRF-TOKEN: abc123xyz...

🎉 SUCCESS! CSRF token is now available!
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

### Step 3: Verify Cookie in DevTools
1. Go to **Application** tab (Chrome) or **Storage** tab (Firefox)
2. Expand **Cookies** → Click on `http://nedaccess.today-ww.net`
3. Look for **XSRF-TOKEN** cookie
4. Check that **HttpOnly** is **unchecked** ✓

### Step 4: Try KYC Verification
1. Keep Console open
2. Click **"Verify with National ID"** button
3. Watch the console output

**Expected Output:**
```
[INFO] [KYC] Document type selected {documentType: 'id'}
[DEBUG] [API] Added CSRF token to request {method: 'post', url: '/kyc/sessions', csrfToken: 'abc123...'}
[INFO] [API] Request: POST /kyc/sessions
[INFO] [API] Response: POST /kyc/sessions {status: 200}
✅ SUCCESS!
```

**If it fails, you'll see:**
```
[WARN] [API] CSRF token not found in cookies
🛡️ CSRF TOKEN ERROR
```

---

## 🔍 Detailed Diagnostics

### Check Everything
Run this in console:
```javascript
diagnoseCsrf()
```

**What to look for:**
- ✅ "📋 ALL COOKIES" should show cookies (not empty)
- ✅ "🔐 CSRF TOKEN CHECK" should show "✅ Found: XSRF-TOKEN"
- ✅ "💾 LOCAL STORAGE" should show accessToken EXISTS

---

## 📊 What Changed

### Backend Changes (Already Done)
1. ✅ Created `GET /auth/csrf-token` endpoint
2. ✅ Sets `XSRF-TOKEN` cookie with `httpOnly: false`
3. ✅ Allows CORS with credentials

### Frontend Changes (Just Deployed)
1. ✅ Reads `XSRF-TOKEN` from `document.cookie`
2. ✅ Adds `X-CSRF-Token` header to POST/PUT/DELETE
3. ✅ Calls `GET /auth/csrf-token` on login
4. ✅ Better error logging and diagnostics

---

## ✅ Success Checklist

- [ ] `testCsrfFetch()` shows SUCCESS
- [ ] XSRF-TOKEN cookie visible in Application tab
- [ ] XSRF-TOKEN has HttpOnly **unchecked**
- [ ] KYC verification works (no 403 error)
- [ ] Console shows "Added CSRF token to request"
- [ ] Backend logs show no CSRF validation failures

---

## 🚨 Troubleshooting

### Problem: testCsrfFetch() shows "NO CSRF TOKEN FOUND"

**Check:**
1. Backend is running and accessible
2. GET /auth/csrf-token endpoint exists
3. Cookie domain matches (should be `nedaccess.today-ww.net`)

**Try:**
```bash
# Test backend directly
curl -v http://nedaccess.today-ww.net/api/auth/csrf-token \
  -H "X-Requested-With: XMLHttpRequest" \
  2>&1 | grep -i "set-cookie"
```

Expected:
```
< Set-Cookie: XSRF-TOKEN=abc123...; Path=/; SameSite=Lax
```

### Problem: Cookie exists but HttpOnly is checked

**Issue:** Backend still setting `httpOnly: true`

**Fix:** Backend needs to change to `httpOnly: false`

### Problem: Cookie domain mismatch

**Symptoms:** Cookie shows in DevTools but `document.cookie` is empty

**Fix:** Backend should set `domain: undefined` or `domain: '.today-ww.net'`

---

## 🎓 Understanding the Flow

### Login Flow:
1. User clicks Login
2. Frontend calls `GET /auth/csrf-token` (optional, for safety)
3. Backend sets `XSRF-TOKEN` cookie (`httpOnly: false`)
4. Frontend reads cookie via `document.cookie`
5. User is logged in

### API Request Flow:
1. User clicks "Verify with National ID"
2. Frontend reads `XSRF-TOKEN` from `document.cookie`
3. Frontend adds `X-CSRF-Token: <token>` header
4. Backend validates token
5. Request succeeds! ✅

---

## 📝 Console Commands Reference

### Test CSRF Token Fetch
```javascript
testCsrfFetch()
```

### Full Diagnostic
```javascript
diagnoseCsrf()
```

### Check Cookies Manually
```javascript
console.log('All cookies:', document.cookie);
```

### Check localStorage
```javascript
console.log('Auth token:', localStorage.getItem('accessToken'));
```

### View Error History
```javascript
logger.getPersistedErrors()
```

---

## 🎉 Success Indicators

When everything is working:

1. **Console Output:**
   ```
   ✅ CSRF token fetched successfully
   [DEBUG] Added CSRF token to request
   ```

2. **No More Backend Errors:**
   ```
   [CSRF] Token validation failed  ← Should NOT appear anymore
   ```

3. **KYC Works:**
   - Click "Verify with National ID"
   - No redirect to login
   - Camera/upload flow starts

4. **Network Tab:**
   - Request Headers show: `X-CSRF-Token: abc123...`
   - Response Status: `200 OK` (not 403)

---

## 🔧 Quick Fixes

### If Still Getting 403:

**Option 1: Logout and Login Again**
```javascript
// In console
localStorage.clear();
window.location.href = '/login';
```

**Option 2: Manually Fetch Token**
```javascript
// In console
await fetch('/api/auth/csrf-token', {credentials: 'include'});
console.log('Token:', document.cookie);
```

**Option 3: Clear Cookies**
1. DevTools → Application → Cookies
2. Right-click → Clear
3. Refresh page
4. Login again

---

## 📞 Need Help?

If tests still fail:

1. Run `testCsrfFetch()` and share output
2. Run `diagnoseCsrf()` and share output
3. Check backend logs for errors
4. Screenshot of Application → Cookies tab
5. Screenshot of Network tab (Headers section)

---

## ✨ All Done!

If all tests pass, the CSRF issue is **completely fixed**! 

You can now:
- ✅ Use KYC verification
- ✅ Create applications
- ✅ Upload documents
- ✅ All POST/PUT/DELETE operations work

The frontend and backend are now properly integrated! 🚀

