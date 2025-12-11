# Document Upload Security Hardening Plan

**Created**: December 3, 2025  
**Status**: Pending Implementation  
**Priority**: HIGH - Address before production PenTest  

---

## Executive Summary

The document upload system has critical security vulnerabilities that will likely be flagged during penetration testing. The main issues are:

1. **No antivirus scanning** - Malware can be uploaded undetected
2. **No magic byte validation** - MIME type whitelist can be bypassed
3. **No filename sanitization** - Path traversal and XSS risks
4. **Missing security headers** - Browser may execute malicious content

---

## Current Security Measures

| Measure | Status | Location |
|---------|--------|----------|
| File size limits | ✅ Working | `uploads.ts` - multer `limits.fileSize` |
| MIME type whitelist | ✅ Working | `documents.ts` - checks `docDef.accept` |
| Max size per doc type | ✅ Working | `documents.ts` - checks `docDef.maxSizeMB` |
| Rate limiting | ✅ Working | `uploads.ts` - 40 req/min |
| Blob storage | ✅ Working | Files stored in DB, not filesystem |
| OCR validation | ✅ Working | KYC documents validated via Textract |

---

## Vulnerabilities Detail

### 1. No Antivirus Scanning (CRITICAL)

**Location**: `backend/src/services/av.ts`

**Current Code**:
```typescript
// Very simple AV stub. Replace with ClamAV integration later.
export async function scanFile(_filePath: string): Promise<AvResult> {
  // TODO: Wire to ClamAV daemon and return actual result
  return 'CLEAN';
}
```

**In uploads.ts**:
```typescript
// For now, we'll skip AV scanning on memory buffer (would need adjustment)
// const av = await scanFile(filePath);
```

**Risk**: 
- Malware, ransomware, or viruses can be uploaded
- EICAR test file (standard AV test) will not be detected
- Infected files could spread when downloaded by staff

**PenTest Scenario**:
1. Upload EICAR test file with `.pdf` extension
2. Expected: Blocked with "virus detected" error
3. Actual: File accepted and stored

---

### 2. No Magic Byte Validation (HIGH)

**Location**: `backend/src/routes/uploads.ts`

**Current Code**:
```typescript
const mimeType = req.file.mimetype; // Trusts client-provided MIME type
```

**Risk**:
- Attacker sets `Content-Type: application/pdf` but uploads executable
- PHP files, shell scripts, or HTML with XSS can bypass whitelist
- Polyglot files (valid image header + malicious payload)

**PenTest Scenario**:
1. Create file: `malicious.php` containing `<?php system($_GET['cmd']); ?>`
2. Upload with `Content-Type: application/pdf`
3. Expected: Rejected - actual content is not PDF
4. Actual: Accepted because MIME type matches whitelist

**Magic Byte Signatures to Check**:
| MIME Type | Magic Bytes (Hex) | ASCII |
|-----------|-------------------|-------|
| `application/pdf` | `25 50 44 46` | `%PDF` |
| `image/jpeg` | `FF D8 FF` | - |
| `image/png` | `89 50 4E 47 0D 0A 1A 0A` | `.PNG....` |
| `image/gif` | `47 49 46 38` | `GIF8` |
| `image/webp` | `52 49 46 46 ?? ?? ?? ?? 57 45 42 50` | `RIFF....WEBP` |

---

### 3. No Filename Sanitization (MEDIUM)

**Location**: `backend/src/routes/uploads.ts`

**Current Code**:
```typescript
const originalName = req.file.originalname; // Stored as-is in database
```

**Risk**:
- Path traversal: `../../../etc/passwd.pdf`
- XSS when displayed: `<script>alert(1)</script>.pdf`
- Null byte injection: `file.pdf%00.exe`
- Reserved characters causing issues on Windows: `CON`, `PRN`, `AUX`

**PenTest Scenario**:
1. Upload file named `../../config/.env`
2. Expected: Filename sanitized to `config_.env`
3. Actual: Filename stored verbatim

---

### 4. Missing Content Security Headers (MEDIUM)

**Location**: Document download endpoints

**Risk**:
- Browser may interpret uploaded HTML/SVG as executable
- XSS via uploaded SVG files with embedded JavaScript
- PDF JavaScript execution in browser

**Required Headers**:
```http
Content-Disposition: attachment; filename="document.pdf"
X-Content-Type-Options: nosniff
Content-Security-Policy: default-src 'none'
X-Frame-Options: DENY
```

---

## Implementation Plan

### Phase 1: Magic Byte Validation (Priority: HIGHEST)

**Time Estimate**: 1-2 hours

**New File**: `backend/src/services/fileTypeValidator.ts`

```typescript
import { fileTypeFromBuffer } from 'file-type';

// Allowed MIME types and their valid magic byte signatures
const ALLOWED_TYPES: Record<string, string[]> = {
  'application/pdf': ['application/pdf'],
  'image/jpeg': ['image/jpeg'],
  'image/png': ['image/png'],
  'image/gif': ['image/gif'],
  'image/webp': ['image/webp'],
};

export interface FileValidationResult {
  isValid: boolean;
  claimedMime: string;
  actualMime: string | null;
  error?: string;
}

/**
 * Validate that file content matches claimed MIME type
 */
export async function validateFileType(
  buffer: Buffer,
  claimedMime: string
): Promise<FileValidationResult> {
  // Detect actual file type from magic bytes
  const detected = await fileTypeFromBuffer(buffer);
  const actualMime = detected?.mime || null;

  // Special case: PDF detection
  if (claimedMime === 'application/pdf') {
    const header = buffer.slice(0, 4).toString('ascii');
    if (header !== '%PDF') {
      return {
        isValid: false,
        claimedMime,
        actualMime,
        error: 'File content does not match PDF format',
      };
    }
    return { isValid: true, claimedMime, actualMime: 'application/pdf' };
  }

  // Check if actual type matches claimed type
  if (!actualMime) {
    return {
      isValid: false,
      claimedMime,
      actualMime: null,
      error: 'Unable to detect file type',
    };
  }

  const allowedActual = ALLOWED_TYPES[claimedMime];
  if (!allowedActual || !allowedActual.includes(actualMime)) {
    return {
      isValid: false,
      claimedMime,
      actualMime,
      error: `MIME type mismatch: claimed ${claimedMime}, actual ${actualMime}`,
    };
  }

  return { isValid: true, claimedMime, actualMime };
}

/**
 * Check for dangerous file signatures that should never be uploaded
 */
export function containsDangerousContent(buffer: Buffer): {
  isDangerous: boolean;
  reason?: string;
} {
  const header = buffer.slice(0, 100).toString('utf8', 0, 100);
  
  // Check for script tags (SVG XSS)
  if (/<script/i.test(header)) {
    return { isDangerous: true, reason: 'Contains script tag' };
  }
  
  // Check for PHP
  if (/<\?php/i.test(header)) {
    return { isDangerous: true, reason: 'Contains PHP code' };
  }
  
  // Check for shell script
  if (header.startsWith('#!/')) {
    return { isDangerous: true, reason: 'Shell script detected' };
  }
  
  // Check for Windows executable
  if (buffer[0] === 0x4D && buffer[1] === 0x5A) { // MZ header
    return { isDangerous: true, reason: 'Windows executable detected' };
  }
  
  // Check for ELF (Linux executable)
  if (buffer[0] === 0x7F && buffer.slice(1, 4).toString() === 'ELF') {
    return { isDangerous: true, reason: 'Linux executable detected' };
  }
  
  return { isDangerous: false };
}
```

**Modify**: `backend/src/routes/uploads.ts`

```typescript
import { validateFileType, containsDangerousContent } from '../services/fileTypeValidator';

router.post('/uploads', requireAuth, uploadsLimiter, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'file_required' });
    
    const fileBuffer = req.file.buffer;
    const mimeType = req.file.mimetype;
    
    // NEW: Validate magic bytes match claimed MIME type
    const typeValidation = await validateFileType(fileBuffer, mimeType);
    if (!typeValidation.isValid) {
      console.warn('[UPLOAD_SECURITY] MIME mismatch:', typeValidation);
      return res.status(400).json({ 
        error: 'invalid_file_type',
        message: typeValidation.error,
        claimed: typeValidation.claimedMime,
        actual: typeValidation.actualMime
      });
    }
    
    // NEW: Check for dangerous content
    const dangerCheck = containsDangerousContent(fileBuffer);
    if (dangerCheck.isDangerous) {
      console.warn('[UPLOAD_SECURITY] Dangerous content:', dangerCheck.reason);
      return res.status(400).json({ 
        error: 'dangerous_content',
        message: 'File contains potentially malicious content'
      });
    }
    
    // ... rest of upload logic
  }
});
```

---

### Phase 2: Filename Sanitization (Priority: HIGH)

**Time Estimate**: 30 minutes

**New File**: `backend/src/utils/filenameSanitizer.ts`

```typescript
/**
 * Sanitize uploaded filename to prevent security issues
 */
export function sanitizeFilename(filename: string): string {
  if (!filename) return 'unnamed_file';
  
  let sanitized = filename
    // Remove path separators (path traversal)
    .replace(/[\/\\]/g, '_')
    // Remove null bytes
    .replace(/\x00/g, '')
    // Remove other dangerous characters
    .replace(/[<>:"|?*\x00-\x1F]/g, '_')
    // Collapse multiple dots (prevent ../)
    .replace(/\.{2,}/g, '.')
    // Remove leading dots (hidden files)
    .replace(/^\.+/, '')
    // Remove leading/trailing whitespace
    .trim();
  
  // Check for Windows reserved names
  const RESERVED_NAMES = [
    'CON', 'PRN', 'AUX', 'NUL',
    'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
    'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9'
  ];
  
  const nameWithoutExt = sanitized.split('.')[0]?.toUpperCase() || '';
  if (RESERVED_NAMES.includes(nameWithoutExt)) {
    sanitized = '_' + sanitized;
  }
  
  // Enforce maximum length (255 is typical filesystem limit)
  if (sanitized.length > 255) {
    const ext = sanitized.split('.').pop() || '';
    const nameLength = 255 - ext.length - 1;
    sanitized = sanitized.slice(0, nameLength) + '.' + ext;
  }
  
  // Ensure we have something
  if (!sanitized || sanitized === '.') {
    sanitized = 'unnamed_file';
  }
  
  return sanitized;
}

/**
 * Generate a safe download filename for Content-Disposition header
 */
export function safeDownloadFilename(filename: string): string {
  const sanitized = sanitizeFilename(filename);
  // RFC 5987 encoding for non-ASCII characters
  return encodeURIComponent(sanitized).replace(/['()]/g, escape);
}
```

---

### Phase 3: ClamAV Integration (Priority: CRITICAL)

**Time Estimate**: 2-4 hours (includes server setup)

**Dependencies**:
```bash
yarn add clamscan
```

**Server Setup** (Ubuntu):
```bash
# Install ClamAV
sudo apt update
sudo apt install clamav clamav-daemon -y

# Update virus definitions
sudo systemctl stop clamav-freshclam
sudo freshclam
sudo systemctl start clamav-freshclam

# Start and enable daemon
sudo systemctl enable clamav-daemon
sudo systemctl start clamav-daemon

# Verify socket exists
ls -la /var/run/clamav/clamd.ctl
```

**Modify**: `backend/src/services/av.ts`

```typescript
import NodeClam from 'clamscan';
import { env } from '../config/env';

export type AvResult = 'CLEAN' | 'INFECTED' | 'ERROR' | 'SKIPPED';

export interface AvScanResult {
  status: AvResult;
  viruses?: string[];
  error?: string;
}

let clamInstance: any = null;

async function getClamScanner() {
  if (clamInstance) return clamInstance;
  
  // Skip in development if ClamAV not available
  if (env.NODE_ENV === 'development' && !env.CLAMAV_ENABLED) {
    return null;
  }
  
  try {
    const ClamScan = new NodeClam();
    clamInstance = await ClamScan.init({
      removeInfected: false,
      quarantineInfected: false,
      scanLog: null,
      debugMode: false,
      clamdscan: {
        socket: env.CLAMAV_SOCKET || '/var/run/clamav/clamd.ctl',
        timeout: 60000,
        localFallback: true,
      },
      preference: 'clamdscan',
    });
    console.log('[AV] ClamAV initialized successfully');
    return clamInstance;
  } catch (err) {
    console.error('[AV] Failed to initialize ClamAV:', err);
    return null;
  }
}

/**
 * Scan a buffer for malware using ClamAV
 */
export async function scanBuffer(buffer: Buffer): Promise<AvScanResult> {
  const scanner = await getClamScanner();
  
  if (!scanner) {
    // ClamAV not available - log warning in production
    if (env.NODE_ENV === 'production') {
      console.warn('[AV] ClamAV not available in production!');
    }
    return { status: 'SKIPPED' };
  }
  
  try {
    // ClamScan expects a readable stream
    const { Readable } = await import('stream');
    const stream = Readable.from(buffer);
    
    const { isInfected, viruses } = await scanner.scanStream(stream);
    
    if (isInfected) {
      console.warn('[AV] Malware detected:', viruses);
      return { status: 'INFECTED', viruses };
    }
    
    return { status: 'CLEAN' };
  } catch (err) {
    console.error('[AV] Scan error:', err);
    return { 
      status: 'ERROR', 
      error: err instanceof Error ? err.message : 'Scan failed' 
    };
  }
}

/**
 * Scan a file path for malware
 */
export async function scanFile(filePath: string): Promise<AvScanResult> {
  const scanner = await getClamScanner();
  
  if (!scanner) {
    return { status: 'SKIPPED' };
  }
  
  try {
    const { isInfected, viruses } = await scanner.isInfected(filePath);
    
    if (isInfected) {
      console.warn('[AV] Malware detected in file:', filePath, viruses);
      return { status: 'INFECTED', viruses };
    }
    
    return { status: 'CLEAN' };
  } catch (err) {
    console.error('[AV] File scan error:', err);
    return { 
      status: 'ERROR', 
      error: err instanceof Error ? err.message : 'Scan failed' 
    };
  }
}
```

**Environment Variables** (add to `.env`):
```bash
# ClamAV Configuration
CLAMAV_ENABLED=true
CLAMAV_SOCKET=/var/run/clamav/clamd.ctl
```

**Update uploads.ts**:
```typescript
import { scanBuffer } from '../services/av';

// After magic byte validation, before storing:
const avResult = await scanBuffer(fileBuffer);
if (avResult.status === 'INFECTED') {
  console.warn('[UPLOAD_SECURITY] Malware detected:', avResult.viruses);
  return res.status(400).json({ 
    error: 'malware_detected',
    message: 'File appears to contain malware and cannot be uploaded'
  });
}
if (avResult.status === 'ERROR' && env.NODE_ENV === 'production') {
  // In production, fail closed - reject file if scan fails
  console.error('[UPLOAD_SECURITY] AV scan failed');
  return res.status(500).json({ error: 'av_scan_failed' });
}
```

---

### Phase 4: Security Headers (Priority: MEDIUM)

**Time Estimate**: 30 minutes

**Modify**: Document download endpoints

```typescript
// In any endpoint that serves uploaded files:
function setSecurityHeaders(res: Response, filename: string) {
  // Force download instead of inline display
  res.setHeader(
    'Content-Disposition', 
    `attachment; filename="${safeDownloadFilename(filename)}"`
  );
  
  // Prevent MIME sniffing
  res.setHeader('X-Content-Type-Options', 'nosniff');
  
  // Strict CSP for document responses
  res.setHeader('Content-Security-Policy', "default-src 'none'");
  
  // Prevent framing
  res.setHeader('X-Frame-Options', 'DENY');
  
  // Cache control
  res.setHeader('Cache-Control', 'private, no-cache, no-store, must-revalidate');
}
```

---

## Testing Checklist

### Magic Byte Validation Tests

- [ ] Upload `.exe` file renamed to `.pdf` → Should be rejected
- [ ] Upload `.php` file with `Content-Type: application/pdf` → Should be rejected
- [ ] Upload valid PDF → Should be accepted
- [ ] Upload valid JPEG → Should be accepted
- [ ] Upload empty file → Should be rejected
- [ ] Upload HTML file as image → Should be rejected

### AV Scanning Tests

- [ ] Upload EICAR test file → Should be rejected as infected
- [ ] Upload clean PDF → Should be accepted
- [ ] Upload clean image → Should be accepted
- [ ] Verify AV logs in production

**EICAR Test String** (standard AV test):
```
X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*
```

### Filename Sanitization Tests

- [ ] Upload with `../../../etc/passwd` filename → Should be sanitized
- [ ] Upload with `<script>alert(1)</script>.pdf` → Should be sanitized
- [ ] Upload with `file%00.exe.pdf` → Should be sanitized
- [ ] Upload with `CON.pdf` → Should be prefixed
- [ ] Upload with very long filename (300+ chars) → Should be truncated

### Security Header Tests

- [ ] Download file and check `Content-Disposition` header
- [ ] Verify `X-Content-Type-Options: nosniff` present
- [ ] Verify `Content-Security-Policy` present
- [ ] Test SVG file doesn't execute JavaScript when downloaded

---

## Deployment Notes

### Staging Deployment

1. Install ClamAV on staging server:
   ```bash
   ssh deployer@nedaccess.today-ww.net
   sudo apt install clamav clamav-daemon -y
   sudo freshclam
   sudo systemctl enable clamav-daemon
   sudo systemctl start clamav-daemon
   ```

2. Add environment variables to staging `.env`

3. Deploy backend with new code

4. Test with EICAR file

### Production Deployment

1. Schedule ClamAV installation during maintenance window
2. Test all upload flows after deployment
3. Monitor for false positives in first 24 hours
4. Set up ClamAV signature auto-updates (freshclam)

---

## Rollback Plan

If issues arise after deployment:

1. Disable AV scanning via environment variable:
   ```bash
   CLAMAV_ENABLED=false
   ```

2. Magic byte validation can be disabled by commenting out the check in `uploads.ts`

3. Filename sanitization is safe and should not need rollback

---

## References

- [OWASP File Upload Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)
- [ClamAV Documentation](https://docs.clamav.net/)
- [file-type npm package](https://www.npmjs.com/package/file-type)
- [EICAR Test File](https://www.eicar.org/download-anti-malware-testfile/)

---

## Summary of Changes

| File | Action | Description |
|------|--------|-------------|
| `backend/src/services/fileTypeValidator.ts` | CREATE | Magic byte validation |
| `backend/src/utils/filenameSanitizer.ts` | CREATE | Filename sanitization |
| `backend/src/services/av.ts` | MODIFY | ClamAV integration |
| `backend/src/routes/uploads.ts` | MODIFY | Add all validations |
| `backend/src/routes/documents.ts` | MODIFY | Add security headers |
| `backend/.env` | MODIFY | Add CLAMAV_* variables |

**Estimated Total Time**: 4-6 hours (including server setup and testing)

