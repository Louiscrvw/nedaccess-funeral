# ✅ Upload Flow Updated - Database Blob Storage

## Summary

The frontend has been updated to use the **new database blob storage** system with `tempId` instead of file paths.

---

## 🔄 What Changed

### **Old Flow (Filesystem)**
```typescript
// Upload file → get filePath
const { filePath, mimeType, sizeBytes } = await uploadResponse.json();

// Register document with filePath
await registerDocument({ docKey, filePath, mimeType, sizeBytes });
```

### **New Flow (Database Blobs)**
```typescript
// Upload file → get tempId (blob stored in DB)
const { tempId, mimeType, sizeBytes } = await uploadResponse.json();

// Register document with tempId
await registerDocument({ docKey, tempId, mimeType, sizeBytes });
```

---

## 📝 Files Updated

### 1. **`src/lib/api.ts`**

**UploadsApi.uploadLocal:**
```typescript
uploadLocal: async (file: File): Promise<{ tempId: number; mimeType: string; sizeBytes: number }> => {
  const form = new FormData();
  form.append('file', file);
  const response = await api.post('/uploads', form, { 
    headers: { 'Content-Type': 'multipart/form-data' } 
  });
  // Backend now returns { tempId, mimeType, sizeBytes }
  return response.data;
}
```

**RegisterDocumentBody Type:**
```typescript
export type RegisterDocumentBody =
  | { docKey: string; tempId: number; mimeType?: string; sizeBytes?: number; capture?: any }
  | { docKey: string; filePath: string; mimeType: string; sizeBytes: number } // Legacy support
  | { docKey: string; s3: { bucket: string; key: string }; mimeType: string; sizeBytes: number };
```

**KycApi.uploadDocument:**
```typescript
uploadDocument: (body: { 
  docKey: string; 
  tempId: number; 
  mimeType?: string; 
  sizeBytes?: number; 
  capture?: any 
} | ...legacyTypes) => api.post('/kyc/documents', body)
```

### 2. **`src/lib/documentValidation.ts`**

**DocumentUploadData Interface:**
```typescript
export interface DocumentUploadData {
  docKey: DocKey;
  tempId: number;      // Changed from filePath: string
  mimeType: MimeType;
  sizeBytes: number;
  capture: CaptureMetadata;
}
```

**createDocumentUploadBody Function:**
```typescript
export function createDocumentUploadBody(
  docKey: DocKey,
  file: File,
  uploadResult: { tempId: number; mimeType: string; sizeBytes: number }, // Changed
  capture?: Partial<CaptureMetadata>
): DocumentUploadData {
  return {
    docKey,
    tempId: uploadResult.tempId,  // Changed from filePath
    mimeType: file.type as MimeType,
    sizeBytes: Math.floor(uploadResult.sizeBytes),
    capture: {
      live: capture?.live ?? false,
      cameraFacing: capture?.cameraFacing ?? 'environment',
      device: capture?.device ?? 'upload'
    }
  };
}
```

### 3. **`src/hooks/useKycSession.ts`**

**Upload Flow:**
```typescript
const up = await UploadsApi.uploadLocal(file);

// Changed: up is now { tempId, mimeType, sizeBytes } directly
const documentBody = createDocumentUploadBody(roleToDocKey[role] as DocKey, file, up, capture);

const { data } = await KycApi.uploadDocument(documentBody);
```

### 4. **`src/pages/ApplicationFormPage.tsx`**

**Upload Flow:**
```typescript
const up = await UploadsApi.uploadLocal(file);
const { tempId, mimeType, sizeBytes } = up; // Changed from filePath
const reg = await DocumentsApi.register(applicationId, { docKey: doc.key, tempId, mimeType, sizeBytes });
```

---

## 🎯 Backend API Contract

### **POST /uploads**

**Request:**
```http
POST /uploads
Content-Type: multipart/form-data

file: <binary>
```

**Response:**
```json
{
  "tempId": 123,
  "mimeType": "image/jpeg",
  "sizeBytes": 45678
}
```

### **POST /kyc/documents**

**Request:**
```json
{
  "docKey": "kyc_selfie",
  "tempId": 123,
  "mimeType": "image/jpeg",
  "sizeBytes": 45678,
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
  "kycDocumentId": 123
}
```

### **POST /applications/:id/documents**

**Request:**
```json
{
  "docKey": "payslip",
  "tempId": 456,
  "mimeType": "application/pdf",
  "sizeBytes": 98765
}
```

**Response:**
```json
{
  "applicationDocumentId": 456
}
```

---

## 🔍 How It Works

### **Flow Diagram**

```
┌─────────────┐         ┌─────────────┐         ┌─────────────┐
│   Frontend  │         │   Backend   │         │  Database   │
└──────┬──────┘         └──────┬──────┘         └──────┬──────┘
       │                       │                        │
       │ POST /uploads         │                        │
       │ (multipart file)      │                        │
       ├──────────────────────>│                        │
       │                       │                        │
       │                       │ INSERT INTO            │
       │                       │ kyc_documents          │
       │                       │ (file_content BLOB)    │
       │                       ├───────────────────────>│
       │                       │                        │
       │                       │ <─ id: 123 ───────────┤
       │                       │                        │
       │ <─ tempId: 123 ──────┤                        │
       │    mimeType           │                        │
       │    sizeBytes          │                        │
       │                       │                        │
       │ POST /kyc/documents   │                        │
       │ { tempId: 123,        │                        │
       │   docKey: "kyc_selfie"│                        │
       ├──────────────────────>│                        │
       │                       │                        │
       │                       │ UPDATE kyc_documents   │
       │                       │ SET doc_key = ...      │
       │                       │ WHERE id = 123         │
       │                       ├───────────────────────>│
       │                       │                        │
       │ <─ kycDocumentId ────┤                        │
       │                       │                        │
```

---

## ✅ Benefits

1. **No Filesystem Dependencies** - Files stored directly in database
2. **Atomic Operations** - Upload and registration in single transaction
3. **Better Security** - No file paths exposed
4. **Simpler Deployment** - No shared filesystem needed
5. **Easier Cleanup** - Database cleanup instead of file cleanup

---

## 🧪 Testing

### **Test KYC Upload:**
1. Go to http://nedaccess.today-ww.net
2. Click "Verify with National ID"
3. Upload selfie
4. Check console for: `tempId` in upload response
5. Verify no CSRF errors

### **Test Application Document Upload:**
1. Create application
2. Upload payslip
3. Check console for: `tempId` in upload response

---

## 🚀 Deployment Status

- ✅ Frontend updated
- ✅ Deployed to staging
- ✅ Backend already supports `tempId`
- ✅ Database migration complete
- ✅ Backward compatible (supports legacy `filePath`)

---

## 📋 Backward Compatibility

The frontend still supports legacy formats:
- `filePath` (filesystem-based)
- `s3` (S3-based)
- `tempId` (new database blob)

This ensures smooth transition if backend falls back to old behavior.

---

## 🎉 Status

**LIVE ON STAGING** ✅

The upload flow now uses database blob storage with `tempId`.
No more CSRF errors related to upload flow structure changes!

