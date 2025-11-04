# Blob Storage Testing Guide

## ✅ Deployment Complete

**Frontend deployed to:** http://nedaccess.today-ww.net  
**Backend API:** http://nedaccess.today-ww.net/api

The frontend has been updated to work with the new blob storage system where files are stored directly in the database as blobs instead of on the filesystem.

---

## 🧪 Testing the Upload Flow

### **Test 1: Selfie Upload (No Live Capture Required)**

1. **Navigate to KYC Page**
   ```
   http://nedaccess.today-ww.net/kyc
   ```

2. **Start KYC Process**
   - Click "Verify with National ID"
   - Accept consent
   - Choose "National ID"

3. **Upload Selfie**
   - Click "Continue" to selfie step
   - Upload an image or capture from webcam
   - **Expected:** Upload succeeds without requiring `live: true`

4. **Check Browser Console**
   ```
   📤 STARTING FILE UPLOAD
   File name: selfie.jpg
   File size: 45678 bytes
   File type: image/jpeg
   
   ✅ UPLOAD SUCCESS
   Response: { tempId: 123, mimeType: "image/jpeg", sizeBytes: 45678, ... }
   ```

### **Test 2: ID Document Upload (Live Capture Required)**

1. **Continue to ID Front Capture**
   - The app should automatically set `live: true` for ID documents

2. **Upload ID Front**
   - Use webcam capture or upload file
   - **Expected:** Upload succeeds with `capture.live: true`

3. **Check Browser Console**
   ```
   Document body: {
     docKey: "kyc_id_front",
     tempId: 124,
     capture: {
       live: true,
       cameraFacing: "environment",
       device: "webcam"
     }
   }
   ```

### **Test 3: Complete KYC Flow**

1. **Upload All Documents**
   - ID Front
   - ID Back  
   - Selfie
   - Selfie with ID

2. **Submit for Verification**
   - Click "Submit for Verification"
   - Wait for processing

3. **Check Result**
   - **Expected:** KYC passes or fails with detailed error messages
   - All documents should be stored as blobs in database

---

## 🔍 Debugging

### **Check Upload Logs (Frontend)**

Open browser console and look for:

```javascript
// Upload started
📤 STARTING FILE UPLOAD
File name: selfie.jpg
File size: 45678 bytes
File type: image/jpeg
Cookies: XSRF-TOKEN=...
CSRF Token: AbcDef123...

// Upload success
✅ UPLOAD SUCCESS
Response: {
  tempId: 123,
  mimeType: "image/jpeg", 
  sizeBytes: 45678,
  originalName: "selfie.jpg",
  message: "File uploaded successfully..."
}

// Upload failed
❌ UPLOAD FAILED
Status Code: 500
Error Response: { error: "...", message: "..." }
```

### **Check Backend Logs**

SSH into server and check PM2 logs:

```bash
pm2 logs backend-staging
```

Look for:

```
📥 UPLOAD REQUEST RECEIVED
Method: POST
Content-Type: multipart/form-data
CSRF Token: AbcDef123...
User ID: 45

📁 FILE DETAILS:
  Size: 45678
  Type: image/jpeg
  Name: selfie.jpg

✅ Blob inserted: tempId=123
```

### **Check Database**

```sql
-- Check temp uploads
SELECT id as tempId, user_id, doc_key, mime_type, size_bytes, created_at
FROM kyc_documents
WHERE doc_key = 'temp_upload'
ORDER BY created_at DESC
LIMIT 10;

-- Check registered documents
SELECT id, user_id, doc_key, mime_type, size_bytes, 
       LENGTH(file_content) as blob_size,
       created_at
FROM kyc_documents
WHERE doc_key != 'temp_upload'
ORDER BY created_at DESC
LIMIT 10;
```

---

## 🚨 Common Issues

### **Issue 1: Upload Returns 500 Error**

**Symptoms:**
```
❌ UPLOAD FAILED
Status Code: 500
Error: "upload_failed"
```

**Debug:**
1. Check backend logs: `pm2 logs backend-staging`
2. Verify database has `file_content LONGBLOB` column
3. Check if multer is configured: `upload.single('file')`

**Fix:**
```sql
-- Add blob column if missing
ALTER TABLE kyc_documents 
ADD COLUMN file_content LONGBLOB;
```

### **Issue 2: CSRF Token Invalid (403)**

**Symptoms:**
```
Status Code: 403
Error: "csrf_token_invalid"
```

**Debug:**
1. Check cookies: `document.cookie` (should show `XSRF-TOKEN`)
2. Call CSRF endpoint: `await AuthApi.refreshCsrf()`
3. Check backend CSRF validation

**Fix:**
```javascript
// In browser console
await AuthApi.refreshCsrf();
// Wait a moment
document.cookie  // Should show XSRF-TOKEN cookie
```

### **Issue 3: ID Document Without Live Capture**

**Symptoms:**
```
Error: "live_capture_required"
```

**Expected:** ID documents MUST have `capture.live = true`

**Fix:** The frontend now automatically sets `live: true` for ID documents. If you see this error, check:
1. Document key is correctly identified as ID document
2. Capture metadata is being passed correctly

### **Issue 4: Expired tempId (404)**

**Symptoms:**
```
Status Code: 404
Error: "temp_upload_not_found"
```

**Cause:** Temp uploads expire after 24 hours or were already registered

**Fix:** Upload the file again. Don't store `tempId` for later use.

---

## ✅ Success Criteria

The implementation is working correctly if:

1. ✅ Files upload and return `tempId` (not `filePath`)
2. ✅ Selfies can be uploaded without `live: true`
3. ✅ ID documents automatically get `capture.live: true`
4. ✅ Documents are stored as blobs in database
5. ✅ Complete KYC flow works end-to-end
6. ✅ No CSRF token errors
7. ✅ Uploaded documents can be retrieved via `/kyc/documents/:id/content`

---

## 📊 Testing Checklist

- [ ] Selfie upload works
- [ ] ID front upload works
- [ ] ID back upload works
- [ ] Selfie with ID upload works
- [ ] Complete KYC submission works
- [ ] Documents stored as blobs in database
- [ ] No CSRF errors
- [ ] No 500 server errors
- [ ] Browser console shows correct upload flow
- [ ] Backend logs show successful blob insertion
- [ ] Database has `file_content` populated

---

## 🎯 Next Steps

If any tests fail:

1. **Check backend logs first:** `pm2 logs backend-staging`
2. **Check frontend console:** Look for detailed error messages
3. **Verify database schema:** Ensure `file_content LONGBLOB` exists
4. **Test with curl:** Isolate frontend vs backend issues
5. **Check CSRF token:** Ensure it's being set and sent correctly

---

## 📞 Support

**Backend Team:** Check `pm2 logs backend-staging` for error details  
**Frontend Team:** Check browser console for detailed upload debugging  
**Database Team:** Verify `kyc_documents` table has `file_content LONGBLOB` column

---

## 📝 Additional Documentation

- `FRONTEND_BLOB_STORAGE_IMPLEMENTATION.md` - Detailed technical implementation
- `BACKEND_UPLOAD_API_SPEC.md` - Backend API specification (if created)
- `KYC_TESTING_GUIDE.md` - Complete KYC flow testing guide

---

**Status:** ✅ Ready for testing  
**Deployed:** Yes (http://nedaccess.today-ww.net)  
**Last Updated:** 2025-10-11 19:56:09

