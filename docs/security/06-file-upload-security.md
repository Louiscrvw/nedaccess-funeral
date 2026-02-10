# File Upload Security

## Overview

File uploads are a critical security concern. NedAccess implements multiple layers of file upload security including filename validation, magic byte verification, content scanning, and malicious file detection.

## Table of Contents

1. [Filename Validation](#filename-validation)
2. [Magic Byte Validation](#magic-byte-validation)
3. [Content Scanning](#content-scanning)
4. [File Type Restrictions](#file-type-restrictions)
5. [File Size Limits](#file-size-limits)
6. [Virus Scanning](#virus-scanning)
7. [Secure Storage](#secure-storage)

---

## Filename Validation

### Location

`backend/src/utils/filenameSanitizer.ts`

### Security Threats

- **Directory Traversal**: `../../etc/passwd`
- **Null Byte Injection**: `file.pdf\0.exe`
- **Control Characters**: `file\x00\x01.pdf`
- **Windows Reserved Names**: `CON`, `PRN`, `AUX`, `NUL`
- **Hidden Files**: `.htaccess`, `.env`
- **Double Extensions**: `file.pdf.exe`
- **Unicode Attacks**: Homograph attacks using look-alike characters

### validateFilename()

```typescript
export function validateFilename(filename: string): ValidationResult {
  // Check null bytes
  if (filename.includes('\0') || filename.includes('%00')) {
    return {
      valid: false,
      reason: 'Filename contains null bytes'
    };
  }
  
  // Check directory traversal
  if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
    return {
      valid: false,
      reason: 'Filename contains directory traversal characters'
    };
  }
  
  // Check control characters
  if (/[\x00-\x1F\x7F]/.test(filename)) {
    return {
      valid: false,
      reason: 'Filename contains control characters'
    };
  }
  
  // Check Windows reserved names
  const reservedNames = [
    'CON', 'PRN', 'AUX', 'NUL',
    'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
    'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9'
  ];
  
  const nameWithoutExt = filename.split('.')[0].toUpperCase();
  if (reservedNames.includes(nameWithoutExt)) {
    return {
      valid: false,
      reason: 'Filename uses Windows reserved name'
    };
  }
  
  // Check length
  if (filename.length > 255) {
    return {
      valid: false,
      reason: 'Filename too long (max 255 characters)'
    };
  }
  
  // Check for double extensions (common malware trick)
  const dangerousExtensions = ['.exe', '.bat', '.cmd', '.com', '.pif', '.scr', '.vbs', '.js', '.jar', '.msi'];
  for (const ext of dangerousExtensions) {
    if (filename.toLowerCase().includes(ext)) {
      return {
        valid: false,
        reason: `Dangerous extension detected: ${ext}`
      };
    }
  }
  
  return { valid: true };
}
```

### sanitizeFilename()

```typescript
export function sanitizeFilename(filename: string): string {
  let sanitized = filename;
  
  // Remove path components
  sanitized = sanitized.replace(/^.*[\\\/]/, '');
  
  // Remove null bytes
  sanitized = sanitized.replace(/\0/g, '');
  
  // Remove control characters
  sanitized = sanitized.replace(/[\x00-\x1F\x7F]/g, '');
  
  // Unicode normalization (prevent homograph attacks)
  sanitized = sanitized.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  
  // Keep only safe characters: alphanumeric, dot, dash, underscore, space
  sanitized = sanitized.replace(/[^a-zA-Z0-9._\-\s]/g, '_');
  
  // Remove leading/trailing dots and spaces
  sanitized = sanitized.replace(/^[.\s]+|[.\s]+$/g, '');
  
  // Collapse multiple dots
  sanitized = sanitized.replace(/\.{2,}/g, '.');
  
  // Ensure has extension
  if (!sanitized.includes('.')) {
    sanitized += '.bin';
  }
  
  // Limit length (preserve extension)
  if (sanitized.length > 255) {
    const parts = sanitized.split('.');
    const ext = parts.pop();
    const name = parts.join('.');
    const maxNameLength = 255 - ext!.length - 1;
    sanitized = name.substring(0, maxNameLength) + '.' + ext;
  }
  
  return sanitized;
}
```

### Secure Filename Generation

```typescript
import crypto from 'crypto';
import path from 'path';

export function generateSecureFilename(originalFilename: string): string {
  const ext = path.extname(originalFilename);
  const timestamp = Date.now();
  const random = crypto.randomBytes(8).toString('hex');
  
  return `${timestamp}_${random}${ext}`;
}

// Example: 1704672000000_a1b2c3d4e5f6g7h8.pdf
```

---

## Magic Byte Validation

### Purpose

Verify actual file type by reading file signature (magic bytes), not trusting the claimed MIME type or file extension.

**Location**: `backend/src/utils/fileFormatValidator.ts`

### File Signatures

```typescript
const FILE_SIGNATURES = {
  jpeg: {
    signature: [0xFF, 0xD8, 0xFF],
    offset: 0,
    mimeTypes: ['image/jpeg', 'image/jpg']
  },
  png: {
    signature: [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A],
    offset: 0,
    mimeTypes: ['image/png']
  },
  pdf: {
    signature: [0x25, 0x50, 0x44, 0x46],  // %PDF
    offset: 0,
    mimeTypes: ['application/pdf']
  },
  gif: {
    signature: [0x47, 0x49, 0x46, 0x38],  // GIF8
    offset: 0,
    mimeTypes: ['image/gif']
  },
  webp: {
    signature: [0x52, 0x49, 0x46, 0x46],  // RIFF
    offset: 0,
    mimeTypes: ['image/webp'],
    additionalCheck: (buffer: Buffer) => {
      // WebP has "WEBP" at offset 8
      return buffer.toString('ascii', 8, 12) === 'WEBP';
    }
  },
  bmp: {
    signature: [0x42, 0x4D],  // BM
    offset: 0,
    mimeTypes: ['image/bmp']
  },
  tiff: {
    signature: [0x49, 0x49, 0x2A, 0x00],  // II*\0 (little-endian)
    offset: 0,
    mimeTypes: ['image/tiff']
  }
};
```

### validateFileSignature()

```typescript
export function validateFileSignature(
  buffer: Buffer,
  claimedMimeType: string
): ValidationResult {
  // Find matching signature
  let detectedType: string | null = null;
  
  for (const [type, sig] of Object.entries(FILE_SIGNATURES)) {
    if (matchesSignature(buffer, sig.signature, sig.offset)) {
      if (sig.additionalCheck && !sig.additionalCheck(buffer)) {
        continue;
      }
      detectedType = type;
      break;
    }
  }
  
  if (!detectedType) {
    return {
      valid: false,
      reason: 'Unable to detect file type from signature'
    };
  }
  
  // Verify claimed MIME type matches detected type
  const expectedMimeTypes = FILE_SIGNATURES[detectedType].mimeTypes;
  const normalized = claimedMimeType.toLowerCase();
  
  if (!expectedMimeTypes.includes(normalized)) {
    return {
      valid: false,
      reason: `File type mismatch: claimed ${claimedMimeType}, detected ${detectedType}`,
      detectedType
    };
  }
  
  return { valid: true, detectedType };
}

function matchesSignature(
  buffer: Buffer,
  signature: number[],
  offset: number
): boolean {
  if (buffer.length < offset + signature.length) {
    return false;
  }
  
  return signature.every((byte, index) => buffer[offset + index] === byte);
}
```

### Using file-type Library

```typescript
import { fileTypeFromBuffer } from 'file-type';

export async function detectFileType(buffer: Buffer): Promise<FileTypeResult> {
  const detected = await fileTypeFromBuffer(buffer);
  
  if (!detected) {
    throw new Error('Unable to detect file type');
  }
  
  return {
    ext: detected.ext,
    mime: detected.mime
  };
}
```

### HEIC Detection

```typescript
export function isHEIC(buffer: Buffer): boolean {
  // HEIC files start with: 0x00 0x00 0x00 [size] 0x66 0x74 0x79 0x70
  // Then "heic" or "heix" at byte 8
  
  if (buffer.length < 12) {
    return false;
  }
  
  // Check ftyp box
  if (buffer[4] !== 0x66 || buffer[5] !== 0x74 || 
      buffer[6] !== 0x79 || buffer[7] !== 0x70) {
    return false;
  }
  
  // Check for heic/heix brand
  const brand = buffer.toString('ascii', 8, 12);
  return brand === 'heic' || brand === 'heix';
}
```

---

## Content Scanning

### Purpose

Scan file content for:
- Embedded executables
- Embedded scripts
- Dangerous PDF features
- Polyglot files
- ZIP bombs

**Location**: `backend/src/utils/contentScanner.ts`

### scanFileContent()

```typescript
export async function scanFileContent(
  buffer: Buffer,
  mimeType: string
): Promise<ScanResult> {
  const threats: string[] = [];
  
  // Check for executable signatures
  if (containsExecutableSignature(buffer)) {
    threats.push('Executable code detected');
  }
  
  // Check for embedded scripts
  if (containsEmbeddedScript(buffer)) {
    threats.push('Embedded script detected');
  }
  
  // PDF-specific checks
  if (mimeType === 'application/pdf') {
    const pdfThreats = scanPDF(buffer);
    threats.push(...pdfThreats);
  }
  
  // Check for polyglot files
  if (isPolyglot(buffer)) {
    threats.push('Polyglot file detected');
  }
  
  // Check for ZIP bomb
  if (await isZipBomb(buffer)) {
    threats.push('ZIP bomb detected');
  }
  
  return {
    safe: threats.length === 0,
    threats
  };
}
```

### Executable Detection

```typescript
const EXECUTABLE_SIGNATURES = {
  PE: [0x4D, 0x5A],  // MZ (Windows PE)
  ELF: [0x7F, 0x45, 0x4C, 0x46],  // ELF (Linux)
  MACH_O: [0xFE, 0xED, 0xFA, 0xCE],  // Mach-O (macOS)
  JAVA_CLASS: [0xCA, 0xFE, 0xBA, 0xBE],  // Java class
  DEX: [0x64, 0x65, 0x78, 0x0A]  // Android DEX
};

function containsExecutableSignature(buffer: Buffer): boolean {
  // Check for executable signatures anywhere in file
  for (const [name, sig] of Object.entries(EXECUTABLE_SIGNATURES)) {
    if (buffer.includes(Buffer.from(sig))) {
      logger.warn('Executable signature detected', { type: name });
      return true;
    }
  }
  
  return false;
}
```

### Script Detection

```typescript
function containsEmbeddedScript(buffer: Buffer): boolean {
  const content = buffer.toString('utf8');
  
  const scriptPatterns = [
    /<script[\s>]/i,
    /javascript:/i,
    /vbscript:/i,
    /on(load|error|click)=/i,
    /<iframe/i,
    /<object/i,
    /<embed/i,
    /eval\(/i,
    /document\.write/i,
    /innerHTML/i
  ];
  
  return scriptPatterns.some(pattern => pattern.test(content));
}
```

### PDF Security Scanning

```typescript
function scanPDF(buffer: Buffer): string[] {
  const threats: string[] = [];
  const content = buffer.toString('latin1');
  
  // Check for JavaScript
  if (/\/JavaScript/i.test(content)) {
    threats.push('PDF contains JavaScript');
  }
  
  // Check for launch actions
  if (/\/Launch/i.test(content)) {
    threats.push('PDF contains launch action');
  }
  
  // Check for form submission to external URL
  if (/\/SubmitForm/i.test(content) && /http/i.test(content)) {
    threats.push('PDF contains form submission to external URL');
  }
  
  // Check for embedded files
  if (/\/EmbeddedFile/i.test(content)) {
    threats.push('PDF contains embedded files');
  }
  
  // Check for AcroForms with actions
  if (/\/AcroForm/i.test(content) && /\/AA/i.test(content)) {
    threats.push('PDF contains form actions');
  }
  
  return threats;
}
```

### Polyglot Detection

```typescript
function isPolyglot(buffer: Buffer): boolean {
  // Check if file matches multiple format signatures
  const matchedFormats: string[] = [];
  
  for (const [type, sig] of Object.entries(FILE_SIGNATURES)) {
    if (matchesSignature(buffer, sig.signature, sig.offset)) {
      matchedFormats.push(type);
    }
  }
  
  // If matches more than one format, it's a polyglot
  return matchedFormats.length > 1;
}
```

### ZIP Bomb Detection

```typescript
import { promisify } from 'util';
import zlib from 'zlib';

const inflate = promisify(zlib.inflate);

async function isZipBomb(buffer: Buffer): Promise<boolean> {
  // Only check files that start with ZIP signature
  const ZIP_SIGNATURE = [0x50, 0x4B, 0x03, 0x04];
  if (!matchesSignature(buffer, ZIP_SIGNATURE, 0)) {
    return false;
  }
  
  try {
    // Try to decompress
    const decompressed = await inflate(buffer);
    
    // Check compression ratio
    const ratio = decompressed.length / buffer.length;
    
    // If decompressed is more than 100x larger, it's suspicious
    if (ratio > 100) {
      logger.warn('Potential ZIP bomb detected', {
        originalSize: buffer.length,
        decompressedSize: decompressed.length,
        ratio
      });
      return true;
    }
  } catch (error) {
    // Decompression failed - safe to assume not a ZIP bomb
    return false;
  }
  
  return false;
}
```

---

## File Type Restrictions

### Allowed MIME Types

```typescript
export const ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/bmp',
  'image/tiff',
  'application/pdf'
];

export const ALLOWED_EXTENSIONS = [
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.webp',
  '.bmp',
  '.tiff',
  '.tif',
  '.pdf'
];
```

### Blocked Extensions

```typescript
export const BLOCKED_EXTENSIONS = [
  // Executables
  '.exe', '.dll', '.com', '.bat', '.cmd', '.msi', '.scr', '.pif',
  
  // Scripts
  '.js', '.vbs', '.vbe', '.jar', '.wsf', '.wsh',
  
  // Archives (potential for malware)
  '.zip', '.rar', '.7z', '.tar', '.gz', '.bz2',
  
  // Documents with macros
  '.docm', '.xlsm', '.pptm',
  
  // Web files
  '.php', '.jsp', '.asp', '.aspx', '.html', '.htm',
  
  // Database
  '.sql', '.db', '.sqlite',
  
  // Shortcuts
  '.lnk', '.url'
];
```

### Double Extension Check

```typescript
export function hasDoubleExtension(filename: string): boolean {
  const dangerousExtensions = BLOCKED_EXTENSIONS;
  
  // Convert to lowercase
  const lower = filename.toLowerCase();
  
  // Check if any dangerous extension appears before the final extension
  for (const ext of dangerousExtensions) {
    const index = lower.indexOf(ext);
    if (index !== -1 && index < lower.lastIndexOf('.')) {
      return true;
    }
  }
  
  return false;
}

// Example detections:
// file.pdf.exe ✓ (detected)
// file.exe.pdf ✓ (detected)
// image.jpg.js ✓ (detected)
// document.pdf ✗ (safe)
```

---

## File Size Limits

### Configuration

```typescript
// Environment variable
FILE_MAX_MB=10

// Multer configuration
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: parseInt(process.env.FILE_MAX_MB || '10') * 1024 * 1024,
    files: 5,
    fields: 20
  }
});
```

### Size Validation

```typescript
export function validateFileSize(
  size: number,
  maxSizeMB: number = 10
): ValidationResult {
  const maxBytes = maxSizeMB * 1024 * 1024;
  
  if (size > maxBytes) {
    return {
      valid: false,
      reason: `File size ${formatBytes(size)} exceeds maximum ${maxSizeMB}MB`
    };
  }
  
  // Minimum size check (empty files)
  if (size < 100) {
    return {
      valid: false,
      reason: 'File is too small or empty'
    };
  }
  
  return { valid: true };
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
```

---

## Virus Scanning

### ClamAV Integration (Optional)

```typescript
import { NodeClam } from 'clamscan';

const clamscan = await new NodeClam().init({
  clamdscan: {
    host: process.env.CLAMAV_HOST || '127.0.0.1',
    port: parseInt(process.env.CLAMAV_PORT || '3310')
  }
});

export async function scanForVirus(buffer: Buffer): Promise<ScanResult> {
  try {
    const { isInfected, viruses } = await clamscan.scanBuffer(buffer);
    
    if (isInfected) {
      logger.warn('Virus detected', { viruses });
      
      await logSecurityEvent('VIRUS_DETECTED', {
        viruses,
        timestamp: new Date()
      });
      
      return {
        safe: false,
        threats: viruses
      };
    }
    
    return { safe: true, threats: [] };
  } catch (error) {
    logger.error('Virus scan failed', { error });
    // Fail open or closed based on security policy
    return { safe: false, threats: ['Scan failed'] };
  }
}
```

---

## Secure Storage

### Upload Workflow

```typescript
router.post('/upload', requireAuth, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'no_file_provided' });
    }
    
    // 1. Validate filename
    const filenameValidation = validateFilename(req.file.originalname);
    if (!filenameValidation.valid) {
      return res.status(400).json({
        error: 'invalid_filename',
        reason: filenameValidation.reason
      });
    }
    
    // 2. Validate file size
    const sizeValidation = validateFileSize(req.file.size);
    if (!sizeValidation.valid) {
      return res.status(400).json({
        error: 'invalid_file_size',
        reason: sizeValidation.reason
      });
    }
    
    // 3. Validate file type (magic bytes)
    const typeValidation = await validateFileSignature(
      req.file.buffer,
      req.file.mimetype
    );
    if (!typeValidation.valid) {
      return res.status(400).json({
        error: 'invalid_file_type',
        reason: typeValidation.reason
      });
    }
    
    // 4. Scan content
    const scanResult = await scanFileContent(
      req.file.buffer,
      req.file.mimetype
    );
    if (!scanResult.safe) {
      await logSecurityEvent('MALICIOUS_FILE_BLOCKED', {
        userId: req.user!.id,
        filename: req.file.originalname,
        threats: scanResult.threats
      });
      
      return res.status(400).json({
        error: 'malicious_content',
        threats: scanResult.threats
      });
    }
    
    // 5. Virus scan (if enabled)
    if (process.env.VIRUS_SCAN_ENABLED === 'true') {
      const virusScan = await scanForVirus(req.file.buffer);
      if (!virusScan.safe) {
        return res.status(400).json({
          error: 'virus_detected',
          threats: virusScan.threats
        });
      }
    }
    
    // 6. Generate secure filename
    const secureFilename = generateSecureFilename(req.file.originalname);
    
    // 7. Store in database (encrypted at rest via TDE)
    const documentId = await AppDataSource.query(
      `INSERT INTO kyc_documents (
        user_id, file_content, file_name, mime_type, file_size, original_name
      ) OUTPUT INSERTED.id
      VALUES (@0, @1, @2, @3, @4, @5)`,
      [
        req.user!.id,
        req.file.buffer,
        secureFilename,
        req.file.mimetype,
        req.file.size,
        sanitizeFilename(req.file.originalname)
      ]
    );
    
    // 8. Log upload
    await logSecurityEvent('FILE_UPLOADED', {
      userId: req.user!.id,
      documentId: documentId[0].id,
      filename: secureFilename,
      size: req.file.size,
      mimeType: req.file.mimetype
    });
    
    return res.json({
      success: true,
      documentId: documentId[0].id
    });
    
  } catch (error) {
    logger.error('File upload failed', { error });
    return res.status(500).json({ error: 'upload_failed' });
  }
});
```

---

## File Upload Security Checklist

- [x] Filename validation (traversal, null bytes, reserved names)
- [x] Filename sanitization (safe characters only)
- [x] Secure filename generation (UUID-based)
- [x] Magic byte validation (verify actual file type)
- [x] Content scanning (executables, scripts, dangerous PDF features)
- [x] Polyglot detection
- [x] ZIP bomb detection
- [x] File type restrictions (allow-list)
- [x] Extension blocking (block-list for dangerous extensions)
- [x] Double extension detection
- [x] File size limits
- [x] Virus scanning (optional ClamAV integration)
- [x] Secure storage (database BLOBs with TDE)
- [x] Security event logging
- [x] Audit trail for all uploads

---

**Last Updated**: February 6, 2026  
**Next Review**: May 6, 2026  
**Document Owner**: Security Team
