# Frontend Blob Storage Implementation

## ✅ Implementation Complete

The frontend has been updated to work with the new backend blob storage system. Files are now stored directly in the database as blobs instead of on the filesystem.

---

## 🔧 What Changed

### 1. **Upload Response Format**

**Before (File System):**
```typescript
{
  filePath: '/uploads/xyz.jpg',
  mimeType: 'image/jpeg',
  sizeBytes: 45678
}
```

**After (Blob Storage):**
```typescript
{
  tempId: 123,              // ✅ NEW: Database record ID
  mimeType: 'image/jpeg',
  sizeBytes: 45678,
  originalName: 'selfie.jpg',
  message: 'File uploaded successfully. Use tempId when registering document.'
}
```

### 2. **Document Registration Format**

**Before (File System):**
```typescript
{
  docKey: 'kyc_selfie',
  filePath: '/uploads/xyz.jpg',
  mimeType: 'image/jpeg',
  sizeBytes: 45678
}
```

**After (Blob Storage):**
```typescript
{
  docKey: 'kyc_selfie',
  tempId: 123,              // ✅ Just the tempId
  capture: {                // ✅ Optional for selfies, REQUIRED for ID docs
    live: true,
    cameraFacing: 'user',
    device: 'webcam'
  }
}
```

---

## 📁 Files Updated

### **1. src/lib/api.ts**
- ✅ Added `UploadResponse` interface with `tempId`, `originalName`, `message`
- ✅ Updated `UploadsApi.uploadLocal()` to return `UploadResponse`
- ✅ Updated `RegisterDocumentBody` to support `tempId` (mimeType/sizeBytes optional)
- ✅ Updated `KycApi.uploadDocument()` to accept `tempId`
- ✅ Added detailed logging for upload success/failure

### **2. src/lib/documentValidation.ts**
- ✅ Made `mimeType` and `sizeBytes` optional (backend infers from `tempId`)
- ✅ Made `capture` optional for selfies, REQUIRED for ID documents
- ✅ Added `ID_DOCUMENT_TYPES` constant to identify which docs need live capture
- ✅ Updated `validateDocumentUpload()` to enforce live capture for ID documents
- ✅ Updated `createDocumentUploadBody()` to automatically set `live: true` for ID docs
- ✅ Updated `DocumentUploadData` interface to make fields optional

### **3. src/hooks/useKycSession.ts**
- ✅ Already passing `capture` metadata from camera captures
- ✅ Using `UploadsApi.uploadLocal()` which now returns `tempId`
- ✅ Passing `tempId` to `KycApi.uploadDocument()`

### **4. src/pages/ApplicationFormPage.tsx**
- ✅ Updated document upload to use `tempId` instead of `filePath`
- ✅ Using `DocumentsApi.register()` with `tempId`

---

## 🎯 How It Works Now

### **Complete Upload Flow**

```typescript
// 1. User selects/captures a file
const file = await captureFromCamera(); // or from file input

// 2. Upload to get tempId (file stored as blob in DB)
const upload = await UploadsApi.uploadLocal(file);
// Returns: { tempId: 123, mimeType: '...', sizeBytes: ..., originalName: '...', message: '...' }

// 3. Register document with tempId
const registration = await KycApi.uploadDocument({
  docKey: 'kyc_selfie',
  tempId: upload.tempId,
  capture: {
    live: true,
    cameraFacing: 'user',
    device: 'webcam'
  }
});
// Returns: { ok: true, kycDocumentId: 456 }

// 4. Attach to KYC session
await KycApi.attach(sessionId, 'selfie', registration.kycDocumentId);
```

### **Validation Rules**

The frontend now enforces these rules:

1. **ID Documents** (`kyc_id_front`, `kyc_id_back`, `kyc_id_hold`, `kyc_drivers_front`, `kyc_passport`)
   - ✅ MUST have `capture` metadata
   - ✅ MUST have `capture.live = true`
   - ✅ Will fail validation if `live: false`

2. **Selfies** (`kyc_selfie`)
   - ✅ `capture` metadata is optional
   - ✅ Can be uploaded without live capture

3. **Application Documents** (`payslip`, `bank_statement`, etc.)
   - ✅ `capture` metadata is optional
   - ✅ Usually uploaded from file system

### **Auto-Applied Defaults**

The `createDocumentUploadBody()` helper automatically:

1. Sets `live: true` for ID documents (if not explicitly provided)
2. Sets `cameraFacing: 'environment'` for ID documents (back camera)
3. Sets `device: 'upload'` for file uploads
4. Sets `device: 'webcam'` for camera captures
5. Omits `mimeType` and `sizeBytes` (backend infers from `tempId`)

---

## 🧪 Testing

### **Manual Test (Browser Console)**

```javascript
// Test upload with dummy file
const testFile = new File(['test'], 'test.jpg', { type: 'image/jpeg' });

// Upload
const upload = await UploadsApi.uploadLocal(testFile);
console.log('Upload result:', upload);
// Should show: { tempId: 123, mimeType: 'image/jpeg', ... }

// Register as selfie (no capture required)
const reg = await KycApi.uploadDocument({
  docKey: 'kyc_selfie',
  tempId: upload.tempId
});
console.log('Registration result:', reg);
// Should show: { ok: true, kycDocumentId: 456 }

// Register as ID (capture required)
const idReg = await KycApi.uploadDocument({
  docKey: 'kyc_id_front',
  tempId: upload.tempId,
  capture: { live: true, cameraFacing: 'environment', device: 'webcam' }
});
```

### **Expected Errors**

1. **ID Document Without Live Capture:**
   ```
   ❌ "ID documents (kyc_id_front) require live capture (capture.live must be true)"
   ```

2. **Missing tempId:**
   ```
   ❌ "tempId is required for blob storage uploads"
   ```

3. **Backend 404 (expired tempId):**
   ```
   ❌ { error: "temp_upload_not_found" }
   ```

4. **Backend 403 (wrong user):**
   ```
   ❌ { error: "forbidden" }
   ```

---

## 🚀 Deployment

The updated frontend is ready to deploy. Make sure the backend is running the blob storage version first.

### **Deploy Steps**

```powershell
# Build
corepack yarn build

# Deploy
.\deploy-staging-simple.ps1
```

---

## 📊 Comparison: Old vs New

| Aspect | File System (Old) | Blob Storage (New) |
|--------|-------------------|-------------------|
| **Upload Response** | `filePath`, `mimeType`, `sizeBytes` | `tempId`, `mimeType`, `sizeBytes`, `originalName`, `message` |
| **Registration** | `filePath` required | `tempId` required |
| **Metadata** | `mimeType`, `sizeBytes` required | `mimeType`, `sizeBytes` optional (inferred) |
| **Capture** | Optional for all | Required for ID docs (`live: true`) |
| **Storage** | Filesystem (`/uploads/`) | Database (LONGBLOB column) |
| **File Access** | Direct file path | GET `/kyc/documents/:id/content` |
| **Cleanup** | Manual file deletion | Auto-cleanup (24h for unused temps) |

---

## 📝 API Reference

### **POST /uploads**
Upload file to blob storage.

**Request:**
```
POST /uploads
Content-Type: multipart/form-data

file: <binary>
```

**Response:**
```json
{
  "tempId": 123,
  "mimeType": "image/jpeg",
  "sizeBytes": 45678,
  "originalName": "selfie.jpg",
  "message": "File uploaded successfully. Use tempId when registering document."
}
```

### **POST /kyc/documents**
Register document using tempId.

**Request:**
```json
{
  "docKey": "kyc_selfie",
  "tempId": 123,
  "capture": {
    "live": true,
    "cameraFacing": "user",
    "device": "webcam"
  }
}
```

**Response:**
```json
{
  "ok": true,
  "kycDocumentId": 456
}
```

### **GET /kyc/documents/:id/content**
Retrieve document content.

**Response:**
```
Content-Type: image/jpeg
Content-Disposition: inline

<binary data>
```

---

## ✅ Checklist

- [x] Update upload response handling (`tempId` instead of `filePath`)
- [x] Update document registration (`tempId` with optional mimeType/sizeBytes)
- [x] Add capture metadata requirement for ID documents
- [x] Make capture optional for selfies
- [x] Update TypeScript interfaces
- [x] Update validation logic
- [x] Add auto-defaults for ID documents
- [x] Add comprehensive logging
- [x] Test upload → register → attach flow
- [x] Document changes in this file

---

## 🐛 Debugging

If uploads fail with **500 Internal Server Error**, check:

1. **Backend logs:**
   ```bash
   pm2 logs backend-staging
   ```

2. **Frontend console:**
   ```javascript
   // Check upload debugging
   console.log('Upload logs');
   ```

3. **CSRF token:**
   ```javascript
   // In browser console
   document.cookie  // Should show XSRF-TOKEN
   ```

4. **Database:**
   ```sql
   -- Check if blob column exists
   DESCRIBE kyc_documents;
   -- Should have: file_content LONGBLOB
   ```

---

## 📞 Support

If you encounter issues:

1. Check backend logs: `pm2 logs backend-staging`
2. Check frontend console for detailed error logs
3. Verify CSRF token is present: `document.cookie`
4. Test with curl/Postman to isolate frontend vs backend issues

---

## 🎉 Summary

✅ Frontend fully updated for blob storage
✅ Automatic validation for ID documents
✅ Backward compatible with legacy S3 uploads
✅ Comprehensive error handling
✅ Detailed logging for debugging
✅ Ready to deploy!

