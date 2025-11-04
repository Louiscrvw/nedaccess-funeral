# 🧪 KYC Testing Guide

**Quick guide to test your KYC implementation**

---

## 🚀 **Quick Test (5 minutes)**

### **1. Open the KYC Page**
```
Navigate to: http://nedaccess.today-ww.net/kyc
(or http://102.218.213.61/kyc)
```

### **2. Open Browser DevTools**
```
Press F12 (Windows/Linux) or Cmd+Option+I (Mac)
Go to Network tab
Filter: "profile"
```

### **3. Check Initial Load**

**Expected API Calls:**
- `GET /api/profile` - Should return 200 OK
- `GET /api/forms/kyc_onboarding` - Should return 200 OK

**Check Response:**
```json
{
  "id": 123,
  "email": "user@example.com",
  "cellPhone": "+264811234567",
  "profile": { ... },
  "kyc": { ... }  // May be null if no KYC data yet
}
```

### **4. Test AWS Verification**

1. Click "Start AWS Verification"
2. Dialog should open
3. Follow KYC flow (ID + selfie capture)
4. After completion, check Network tab:
   - Should see another `GET /api/profile` call
   - Response should have `kyc` data populated

### **5. Test Form Save**

1. Navigate to form sections
2. Edit any field (e.g., first name)
3. Click "Save KYC"
4. Check Network tab:
   - Should see `PUT /api/profile` call
   - Request body should have:
     ```json
     {
       "cellphone_number": "+264...",
       "kycAnswers": {
         "personal_details.first_name": "John"
       }
     }
     ```
5. Response should be `200 OK` with `{ "ok": true }`

### **6. Test Data Persistence**

1. Refresh the page (F5)
2. Navigate back to KYC form
3. Verify your changes are still there

---

## 🔍 **Detailed Testing**

### **Test Case 1: First-Time User (No KYC Data)**

**Steps:**
1. Register new user
2. Navigate to /kyc page
3. Verify "Start AWS Verification" button shows
4. Verify no form data is displayed yet

**Expected:**
- ✅ Page loads without errors
- ✅ Verification button is visible
- ✅ No prefilled form data

---

### **Test Case 2: AWS Verification Flow**

**Steps:**
1. Click "Start AWS Verification"
2. Upload ID front photo
3. Upload ID back photo
4. Take selfie photo
5. Complete verification

**Expected:**
- ✅ Dialog opens
- ✅ Each step completes successfully
- ✅ After completion, dialog closes
- ✅ Success message appears
- ✅ "Continue to Form" button appears
- ✅ Form is prefilled with extracted data

**Check in DevTools:**
```
Network → XHR/Fetch
Look for:
- POST /api/kyc/documents (3x - for each document)
- POST /api/kyc/sessions
- POST /api/kyc/sessions/:id/attach (3x)
- POST /api/kyc/sessions/:id/run
- GET /api/kyc/sessions/:id/result (polling)
- GET /api/profile (refresh after verification)
```

---

### **Test Case 3: Edit and Save KYC Form**

**Steps:**
1. Click "Continue to Form"
2. Review prefilled data
3. Edit "First Name" field
4. Edit "Cellphone Number"
5. Click "Save KYC"

**Expected:**
- ✅ Form shows prefilled data
- ✅ Fields are editable
- ✅ Save button works
- ✅ Success message appears
- ✅ Data persists after save

**Check Network Request:**
```
PUT /api/profile

Request Body:
{
  "cellphone_number": "+264811234567",
  "kycAnswers": {
    "personal_details.first_name": "Updated Name"
  }
}

Response:
{
  "ok": true
}
```

---

### **Test Case 4: Section Navigation**

**Steps:**
1. Navigate through all form sections
2. Click "Next" to move forward
3. Click "Back" to move backward
4. Verify data persists when navigating

**Expected:**
- ✅ All sections load correctly
- ✅ Navigation buttons work
- ✅ Data is retained when switching sections
- ✅ Progress indicator updates

---

### **Test Case 5: Partial Save**

**Steps:**
1. Fill out only first section
2. Click "Save KYC"
3. Leave other sections empty

**Expected:**
- ✅ Partial save is accepted
- ✅ Only filled fields are saved
- ✅ Empty fields remain empty
- ✅ No error for incomplete form

---

### **Test Case 6: Error Handling**

**Steps:**
1. Disconnect network (DevTools → Network → Offline)
2. Try to save form
3. Reconnect network
4. Try again

**Expected:**
- ✅ Error message appears when offline
- ✅ Success message after reconnecting
- ✅ Data is saved correctly

---

### **Test Case 7: Field Validation**

**Steps:**
1. Enter invalid phone number (e.g., "123")
2. Try to save
3. Enter valid phone number
4. Save again

**Expected:**
- ✅ Validation error appears
- ✅ Form highlights invalid field
- ✅ Save succeeds with valid data

---

## 🐛 **Troubleshooting**

### **Issue: API calls go to localhost instead of nedaccess.today-ww.net**

**Check:**
```bash
# Verify .env file
cat .env
# Should show: VITE_API_BASE_URL=http://nedaccess.today-ww.net/api

# Verify in browser console
console.log(import.meta.env.VITE_API_BASE_URL)
```

**Fix:**
```bash
# Rebuild and redeploy
powershell -ExecutionPolicy Bypass -File .\deploy-staging-simple.ps1
```

---

### **Issue: 401 Unauthorized**

**Check:**
```javascript
// In browser console
localStorage.getItem('accessToken')
// Should return a token string
```

**Fix:**
- Log out and log back in
- Check token expiration
- Verify Authorization header in Network tab

---

### **Issue: 422 Profile Incomplete**

**Check Response:**
```json
{
  "error": "profile_incomplete",
  "missing": ["field1", "field2"]
}
```

**Fix:**
- This is expected for incomplete KYC
- Fill in missing fields
- Save again

---

### **Issue: Form not prefilling after verification**

**Check:**
1. Verify `GET /api/profile` returns data
2. Check `profile.kyc` is not null
3. Verify `refreshProfileAndForm()` is called

**Debug:**
```javascript
// In browser console after verification
const res = await fetch('/api/profile', {
  headers: {
    'Authorization': `Bearer ${localStorage.getItem('accessToken')}`
  }
});
const data = await res.json();
console.log('KYC Data:', data.kyc);
```

---

### **Issue: CORS Error**

**Symptom:**
```
Access to fetch at 'http://nedaccess.today-ww.net/api/profile' from origin 
'http://102.218.213.61' has been blocked by CORS policy
```

**Check:**
```bash
# SSH into server
ssh deployer@102.218.213.61

# Check nginx config
sudo cat /etc/nginx/sites-available/frontend-staging

# Verify CORS headers are present
curl -I -X OPTIONS http://localhost/api/profile
```

**Fix:**
Already configured in `nginx-frontend.conf` ✅

---

## ✅ **Success Criteria**

Your implementation is working correctly if:

- [x] KYC page loads without errors
- [x] AWS verification dialog opens and works
- [x] Form prefills after verification
- [x] All form sections are accessible
- [x] Save button works
- [x] Data persists after page refresh
- [x] Network requests go to correct API endpoints
- [x] Response codes are 200 OK
- [x] Error messages display correctly

---

## 📊 **Expected API Flow**

```
1. Page Load
   GET /api/profile                → 200 OK (user data + KYC)
   GET /api/forms/kyc_onboarding  → 200 OK (form schema)

2. AWS Verification
   POST /api/kyc/documents        → 200 OK (×3 for each doc)
   POST /api/kyc/sessions         → 200 OK (create session)
   POST /api/kyc/sessions/:id/attach → 200 OK (×3)
   POST /api/kyc/sessions/:id/run    → 200 OK (execute)
   GET /api/kyc/sessions/:id/result  → 200 OK (polling)
   GET /api/profile               → 200 OK (refresh)

3. Save Form
   PUT /api/profile               → 200 OK (save KYC data)
   GET /api/profile               → 200 OK (refresh)
```

---

## 🎯 **Performance Expectations**

- **Page Load:** < 2 seconds
- **Form Schema Load:** < 1 second
- **Profile Data Load:** < 1 second
- **Save Operation:** < 2 seconds
- **AWS Verification:** 10-30 seconds (depends on AWS)

---

## 📝 **Test Data**

### **Valid Test Data:**

```json
{
  "cellphone_number": "+264811234567",
  "kycAnswers": {
    "personal_details.first_name": "John",
    "personal_details.last_name": "Doe",
    "personal_details.nationality": "NAM",
    "employment.status": "EMPLOYED",
    "employment.employer": "Test Company",
    "residential.line1": "123 Main St",
    "residential.city": "Windhoek",
    "residential.postal_code": "9000"
  }
}
```

---

**Testing Date:** October 11, 2024  
**Environment:** Staging (nedaccess.today-ww.net)  
**Expected Result:** All tests pass ✅


