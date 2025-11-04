# Document Upload Implementation Summary

This document provides a summary of the document upload implementation across the NedAccess platform.

## Overview

The document upload system supports multiple workflows:
1. **Temporary Upload** - Upload file to temporary storage
2. **Registration** - Register document metadata with application
3. **Storage** - Permanent storage in database or S3

## Implementation Status

### Backend

**Routes:**
- `POST /uploads` - Multipart file upload to temporary storage
- `POST /uploads/presign` - Generate S3 presigned URL for client-side upload
- `POST /applications/:id/documents` - Register document with application
- `POST /kyc/documents` - Register KYC document

**Storage Options:**
- **Local** - Files stored in `storage/uploads/`
- **S3** - Files uploaded to AWS S3 bucket
- **Blob** - File content stored directly in database (`file_content` column)

**Recent Fixes:**
- Added support for `tempId` to move files from temporary to permanent storage
- Fixed middleware authorization for agent applications
- Centralized application lookup across both `applications` and `agent_applications` tables
- Added cleanup for orphaned temporary uploads

### Frontend

**Integration:**
- File upload with progress tracking
- Error handling for validation failures
- Support for multiple document types per application
- Retry logic for failed uploads

**API Flow:**
1. Upload file: `POST /uploads` → get `{ filePath, mimeType, sizeBytes }` or `tempId`
2. Register: `POST /applications/:id/documents` with file metadata
3. Display success/error feedback

## Configuration

**Environment Variables:**
- `STORAGE_ROOT` - Local storage directory (default: `storage`)
- `AWS_S3_BUCKET` - S3 bucket for document storage
- `FILE_MAX_MB` - Maximum file size in megabytes

**Supported MIME Types:**
- `image/*` - Images (JPEG, PNG, etc.)
- `application/pdf` - PDF documents
- `application/msword` - MS Word documents
- `application/vnd.openxmlformats-officedocument.*` - Office documents

## Related Documentation

- [Document Upload Fix Summary](./document-upload-fix.md) - Recent fixes and improvements
- [Frontend Document Upload Guide](../frontend-guides/document-upload.md) - Integration guide for frontend developers
- [Backend README](../backend/README.md#documents) - API documentation

## Future Enhancements

- Dedicated `temp_uploads` table for better tracking
- Scheduled cleanup job for orphaned uploads (>24 hours old)
- Document versioning and revision history
- Virus scanning integration
- Image optimization and thumbnails
