# Frontend Document Upload Integration Guide

## Overview

This guide explains how to integrate document uploads for both regular and agent-assisted applications in the NedAccess frontend. The backend supports a two-step upload process for optimal performance and security.

---

## Document Upload Flow

### Step 1: Upload File to Temporary Storage
**Endpoint**: `POST /api/uploads`  
**Content-Type**: `multipart/form-data`  
**Returns**: Temporary upload ID

### Step 2: Register Document to Application
**Endpoint**: `POST /api/applications/:id/documents`  
**Content-Type**: `application/json`  
**Returns**: Application document ID

---

## Implementation

### Basic Upload Example

```typescript
async function uploadDocument(
  applicationId: number,
  file: File,
  docKey: string,
  token: string
): Promise<{ success: boolean; documentId: number }> {
  try {
    // Step 1: Upload file to temporary storage
    const formData = new FormData();
    formData.append('file', file);
    
    const uploadResponse = await fetch('/api/uploads', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`
      },
      body: formData
    });
    
    if (!uploadResponse.ok) {
      const error = await uploadResponse.json();
      throw new Error(error.error || 'Upload failed');
    }
    
    const uploadData = await uploadResponse.json();
    const { tempId, mimeType, sizeBytes } = uploadData;
    
    // Step 2: Register document to application
    const registerResponse = await fetch(`/api/applications/${applicationId}/documents`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({
        docKey,
        tempId,
        mimeType,
        sizeBytes
      })
    });
    
    if (!registerResponse.ok) {
      const error = await registerResponse.json();
      throw new Error(error.error || 'Registration failed');
    }
    
    const registerData = await registerResponse.json();
    return { 
      success: true, 
      documentId: registerData.applicationDocumentId 
    };
    
  } catch (error) {
    console.error('Document upload failed:', error);
    throw error;
  }
}
```

### With Progress Tracking

```typescript
interface UploadProgress {
  stage: 'uploading' | 'registering' | 'complete' | 'error';
  progress: number;
  message: string;
}

async function uploadDocumentWithProgress(
  applicationId: number,
  file: File,
  docKey: string,
  token: string,
  onProgress: (progress: UploadProgress) => void
): Promise<number> {
  try {
    // Step 1: Upload file
    onProgress({ stage: 'uploading', progress: 0, message: 'Uploading file...' });
    
    const formData = new FormData();
    formData.append('file', file);
    
    const uploadResponse = await fetch('/api/uploads', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}` },
      body: formData
    });
    
    if (!uploadResponse.ok) {
      throw new Error('Upload failed');
    }
    
    const { tempId, mimeType, sizeBytes } = await uploadResponse.json();
    
    onProgress({ stage: 'uploading', progress: 100, message: 'File uploaded' });
    
    // Step 2: Register document
    onProgress({ stage: 'registering', progress: 0, message: 'Registering document...' });
    
    const registerResponse = await fetch(`/api/applications/${applicationId}/documents`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ docKey, tempId, mimeType, sizeBytes })
    });
    
    if (!registerResponse.ok) {
      const error = await registerResponse.json();
      throw new Error(error.details || error.error || 'Registration failed');
    }
    
    const { applicationDocumentId } = await registerResponse.json();
    
    onProgress({ stage: 'complete', progress: 100, message: 'Upload complete' });
    
    return applicationDocumentId;
    
  } catch (error) {
    onProgress({ 
      stage: 'error', 
      progress: 0, 
      message: error instanceof Error ? error.message : 'Upload failed' 
    });
    throw error;
  }
}
```

### With Retry Logic

```typescript
async function uploadDocumentWithRetry(
  applicationId: number,
  file: File,
  docKey: string,
  token: string,
  maxRetries: number = 3
): Promise<number> {
  let lastError: Error | null = null;
  
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      console.log(`Upload attempt ${attempt}/${maxRetries}`);
      
      // Step 1: Upload file
      const formData = new FormData();
      formData.append('file', file);
      
      const uploadResponse = await fetch('/api/uploads', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` },
        body: formData
      });
      
      if (!uploadResponse.ok) {
        throw new Error(`Upload failed: ${uploadResponse.status}`);
      }
      
      const { tempId, mimeType, sizeBytes } = await uploadResponse.json();
      
      // Step 2: Register document
      const registerResponse = await fetch(`/api/applications/${applicationId}/documents`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ docKey, tempId, mimeType, sizeBytes })
      });
      
      if (!registerResponse.ok) {
        const error = await registerResponse.json();
        throw new Error(error.details || error.error);
      }
      
      const { applicationDocumentId } = await registerResponse.json();
      
      console.log(`Upload successful on attempt ${attempt}`);
      return applicationDocumentId;
      
    } catch (error) {
      lastError = error instanceof Error ? error : new Error('Upload failed');
      console.warn(`Attempt ${attempt} failed:`, lastError.message);
      
      if (attempt < maxRetries) {
        // Exponential backoff
        const delay = Math.min(1000 * Math.pow(2, attempt - 1), 10000);
        console.log(`Retrying in ${delay}ms...`);
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }
  }
  
  throw lastError || new Error('Upload failed after retries');
}
```

---

## Error Handling

### Error Codes and User-Friendly Messages

```typescript
const ERROR_MESSAGES: Record<string, string> = {
  // Upload errors
  'file_required': 'Please select a file to upload',
  'upload_failed': 'File upload failed. Please try again.',
  
  // Registration errors
  'temp_upload_not_found': 'File upload expired. Please upload the file again.',
  'application_not_found': 'Application not found. Please refresh the page.',
  'unknown_document_key': 'Invalid document type for this form.',
  'invalid_mime': 'This file type is not supported. Please upload a PDF, JPEG, or PNG file.',
  'too_large': 'File is too large. Maximum size is 10 MB.',
  'form_documents_not_configured': 'Document upload is not available for this form.',
  
  // Authorization errors
  'unauthorized': 'Please log in to upload documents.',
  'forbidden': 'You do not have permission to upload documents to this application.',
  
  // Rate limit errors
  'rate_limit_exceeded': 'Too many upload attempts. Please wait a moment and try again.'
};

function getUserFriendlyError(error: any): string {
  const errorCode = error?.error || error?.message;
  return ERROR_MESSAGES[errorCode] || 'An unexpected error occurred. Please try again.';
}
```

### Error Handling Example

```typescript
async function handleDocumentUpload(
  applicationId: number,
  file: File,
  docKey: string
) {
  try {
    const token = getAuthToken(); // Your auth token retrieval
    const documentId = await uploadDocumentWithRetry(
      applicationId,
      file,
      docKey,
      token
    );
    
    // Show success message
    showSuccessToast('Document uploaded successfully');
    return documentId;
    
  } catch (error: any) {
    const userMessage = getUserFriendlyError(error);
    showErrorToast(userMessage);
    
    // Log detailed error for debugging
    console.error('Document upload error:', {
      applicationId,
      docKey,
      fileName: file.name,
      fileSize: file.size,
      error: error.message || error
    });
    
    throw error;
  }
}
```

---

## Document Retrieval

### List Documents for an Application

```typescript
async function listDocuments(
  applicationId: number,
  token: string
): Promise<Array<{
  id: number;
  doc_key: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
}>> {
  const response = await fetch(`/api/applications/${applicationId}/documents`, {
    headers: { 'Authorization': `Bearer ${token}` }
  });
  
  if (!response.ok) {
    throw new Error('Failed to fetch documents');
  }
  
  const data = await response.json();
  return data.items || [];
}
```

### Download/View Document

```typescript
function getDocumentUrl(applicationId: number, documentId: number): string {
  return `/api/applications/${applicationId}/documents/${documentId}/content`;
}

async function downloadDocument(
  applicationId: number,
  documentId: number,
  filename: string,
  token: string
) {
  const url = getDocumentUrl(applicationId, documentId);
  
  const response = await fetch(url, {
    headers: { 'Authorization': `Bearer ${token}` }
  });
  
  if (!response.ok) {
    throw new Error('Failed to download document');
  }
  
  const blob = await response.blob();
  
  // Trigger browser download
  const downloadUrl = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = downloadUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(downloadUrl);
}

// For inline preview (PDF, images)
function previewDocument(applicationId: number, documentId: number, token: string) {
  const url = getDocumentUrl(applicationId, documentId);
  window.open(`${url}?token=${token}`, '_blank');
}
```

---

## React Component Example

```typescript
import React, { useState } from 'react';

interface DocumentUploadProps {
  applicationId: number;
  docKey: string;
  label: string;
  accept?: string;
  maxSizeMB?: number;
  required?: boolean;
}

export const DocumentUpload: React.FC<DocumentUploadProps> = ({
  applicationId,
  docKey,
  label,
  accept = 'application/pdf,image/jpeg,image/png',
  maxSizeMB = 10,
  required = false
}) => {
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [documentId, setDocumentId] = useState<number | null>(null);
  
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;
    
    // Validate file size
    const maxSizeBytes = maxSizeMB * 1024 * 1024;
    if (selectedFile.size > maxSizeBytes) {
      setError(`File too large. Maximum size is ${maxSizeMB} MB.`);
      return;
    }
    
    setFile(selectedFile);
    setError(null);
  };
  
  const handleUpload = async () => {
    if (!file) return;
    
    setUploading(true);
    setError(null);
    
    try {
      const token = localStorage.getItem('authToken') || '';
      
      const docId = await uploadDocumentWithProgress(
        applicationId,
        file,
        docKey,
        token,
        (prog) => setProgress(prog)
      );
      
      setDocumentId(docId);
      
    } catch (err: any) {
      setError(getUserFriendlyError(err));
    } finally {
      setUploading(false);
    }
  };
  
  return (
    <div className="document-upload">
      <label htmlFor={`upload-${docKey}`}>
        {label} {required && <span className="required">*</span>}
      </label>
      
      <input
        id={`upload-${docKey}`}
        type="file"
        accept={accept}
        onChange={handleFileChange}
        disabled={uploading || !!documentId}
      />
      
      {file && !documentId && (
        <button 
          onClick={handleUpload} 
          disabled={uploading}
        >
          {uploading ? 'Uploading...' : 'Upload'}
        </button>
      )}
      
      {progress && (
        <div className="progress">
          <div className="progress-bar" style={{ width: `${progress.progress}%` }} />
          <span>{progress.message}</span>
        </div>
      )}
      
      {error && (
        <div className="error">{error}</div>
      )}
      
      {documentId && (
        <div className="success">
          ✓ Document uploaded successfully
        </div>
      )}
    </div>
  );
};
```

---

## Agent vs Regular Applications

The document upload API works identically for both agent-assisted and regular applications. The backend automatically determines the application type and routes to the correct tables.

**No frontend changes required** - the same API calls work for both:
- Regular user applications (stored in `applications` table)
- Agent-assisted applications (stored in `agent_applications` table)

The middleware (`requireOwnerOrRole()`) handles authorization for both types automatically.

---

## File Validation

### Client-Side Validation

```typescript
interface FileValidation {
  maxSizeMB: number;
  acceptedTypes: string[];
  acceptedExtensions: string[];
}

function validateFile(
  file: File,
  validation: FileValidation
): { valid: boolean; error?: string } {
  // Check file size
  const maxSizeBytes = validation.maxSizeMB * 1024 * 1024;
  if (file.size > maxSizeBytes) {
    return {
      valid: false,
      error: `File too large. Maximum size is ${validation.maxSizeMB} MB.`
    };
  }
  
  // Check MIME type
  if (!validation.acceptedTypes.includes(file.type)) {
    return {
      valid: false,
      error: `Invalid file type. Accepted: ${validation.acceptedExtensions.join(', ')}`
    };
  }
  
  // Check file extension
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (extension && !validation.acceptedExtensions.includes(`.${extension}`)) {
    return {
      valid: false,
      error: `Invalid file extension. Accepted: ${validation.acceptedExtensions.join(', ')}`
    };
  }
  
  return { valid: true };
}

// Usage
const pdfValidation: FileValidation = {
  maxSizeMB: 10,
  acceptedTypes: ['application/pdf'],
  acceptedExtensions: ['.pdf']
};

const imageValidation: FileValidation = {
  maxSizeMB: 5,
  acceptedTypes: ['image/jpeg', 'image/png', 'image/jpg'],
  acceptedExtensions: ['.jpg', '.jpeg', '.png']
};
```

---

## Best Practices

### 1. Always Validate Files Client-Side
- Check file size before upload
- Verify file type matches accepted types
- Show clear error messages to users

### 2. Implement Progress Indicators
- Show upload progress for better UX
- Distinguish between upload and registration stages
- Display clear completion/error states

### 3. Handle Network Failures Gracefully
- Implement retry logic with exponential backoff
- Allow users to retry failed uploads
- Preserve form state during retries

### 4. Clean Up on Unmount
- Cancel ongoing uploads when component unmounts
- Clear temporary files and state

### 5. Provide Clear Feedback
- Show file name and size after selection
- Display upload progress
- Confirm successful uploads
- Show user-friendly error messages

### 6. Security Considerations
- Always include authentication token
- Never expose tempId to other users
- Validate file types server-side (already implemented)

---

## Troubleshooting

### Issue: "temp_upload_not_found" Error
**Cause**: Temporary upload expired (older than 24 hours) or was already used  
**Solution**: Re-upload the file

### Issue: "application_not_found" Error
**Cause**: Application ID doesn't exist or user lacks access  
**Solution**: Verify application ID and user permissions

### Issue: Upload succeeds but registration fails
**Cause**: Network issue between upload and registration  
**Solution**: Implement retry logic for registration step

### Issue: File upload appears stuck
**Cause**: Large file or slow network  
**Solution**: Add timeout and show progress indicator

---

## Testing Checklist

- [ ] Upload document to regular application
- [ ] Upload document to agent-assisted application
- [ ] Upload multiple documents to same application
- [ ] Verify file size validation works
- [ ] Verify file type validation works
- [ ] Test with slow network (Chrome DevTools throttling)
- [ ] Test upload retry logic
- [ ] Test error handling for each error code
- [ ] Verify documents can be listed after upload
- [ ] Verify documents can be downloaded/viewed

---

## API Reference Summary

### POST /api/uploads
Upload file to temporary storage

**Request**: `multipart/form-data`
- `file`: File to upload

**Response**:
```json
{
  "tempId": 123,
  "mimeType": "application/pdf",
  "sizeBytes": 83218,
  "originalName": "document.pdf",
  "message": "File uploaded successfully..."
}
```

### POST /api/applications/:id/documents
Register uploaded file to application

**Request**: `application/json`
```json
{
  "docKey": "proof_of_address",
  "tempId": 123,
  "mimeType": "application/pdf",
  "sizeBytes": 83218
}
```

**Response**:
```json
{
  "ok": true,
  "applicationDocumentId": 456
}
```

### GET /api/applications/:id/documents
List documents for application

**Response**:
```json
{
  "items": [
    {
      "id": 456,
      "doc_key": "proof_of_address",
      "mime_type": "application/pdf",
      "size_bytes": 83218,
      "created_at": "2025-01-15T10:30:00Z"
    }
  ]
}
```

### GET /api/applications/:appId/documents/:docId/content
Download/view document content

**Response**: Binary file content with appropriate Content-Type header

---

## Support

For backend API issues or questions, refer to:
- `DOCUMENT_UPLOAD_FIX_SUMMARY.md` - Complete backend fix documentation
- API logs - Check for `[DOCUMENT_UPLOAD]` entries
- Admin diagnostic endpoints - `/admin/documents/temp-uploads`
