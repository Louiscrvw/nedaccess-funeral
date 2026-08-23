/**
 * File Format Validator
 * 
 * Validates file formats by checking magic bytes (file signatures)
 * to ensure files are actually the format they claim to be.
 */

/**
 * File format signatures (magic bytes)
 */
const FILE_SIGNATURES = {
  // Images
  JPEG: [
    [0xff, 0xd8, 0xff, 0xe0], // JPEG JFIF
    [0xff, 0xd8, 0xff, 0xe1], // JPEG EXIF
    [0xff, 0xd8, 0xff, 0xe2], // JPEG ICC
    [0xff, 0xd8, 0xff, 0xe3], // JPEG
    [0xff, 0xd8, 0xff, 0xe8], // JPEG SPIFF
    [0xff, 0xd8, 0xff, 0xdb], // JPEG
  ],
  PNG: [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  GIF: [
    [0x47, 0x49, 0x46, 0x38, 0x37, 0x61], // GIF87a
    [0x47, 0x49, 0x46, 0x38, 0x39, 0x61], // GIF89a
  ],
  WEBP: [[0x52, 0x49, 0x46, 0x46, null, null, null, null, 0x57, 0x45, 0x42, 0x50]], // RIFF....WEBP
  BMP: [[0x42, 0x4d]], // BM
  TIFF: [
    [0x49, 0x49, 0x2a, 0x00], // Little-endian
    [0x4d, 0x4d, 0x00, 0x2a], // Big-endian
  ],
  
  // Documents
  PDF: [[0x25, 0x50, 0x44, 0x46]], // %PDF
  
  // Unsupported formats that users commonly try to upload
  HEIC: [
    [null, null, null, null, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63], // ....ftypheic at offset 4
    [null, null, null, null, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x69, 0x66, 0x31], // ....ftypmif1 at offset 4
  ],
};

/**
 * Supported formats for Textract
 */
const TEXTRACT_SUPPORTED_FORMATS = {
  'image/jpeg': FILE_SIGNATURES.JPEG,
  'image/jpg': FILE_SIGNATURES.JPEG,
  'image/png': FILE_SIGNATURES.PNG,
  'application/pdf': FILE_SIGNATURES.PDF,
};

/**
 * Known unsupported formats (for helpful error messages)
 */
const KNOWN_UNSUPPORTED_FORMATS = {
  'image/heic': FILE_SIGNATURES.HEIC,
  'image/heif': FILE_SIGNATURES.HEIC,
};

/**
 * Check if buffer matches a signature pattern
 * Null bytes in signature are wildcards
 */
function matchesSignature(buffer: Buffer, signature: (number | null)[]): boolean {
  if (buffer.length < signature.length) {
    return false;
  }
  
  for (let i = 0; i < signature.length; i++) {
    if (signature[i] !== null && buffer[i] !== signature[i]) {
      return false;
    }
  }
  
  return true;
}

/**
 * Detect actual file format from magic bytes
 */
function detectActualFormat(buffer: Buffer): string | null {
  // Check all known formats
  const allFormats = {
    ...TEXTRACT_SUPPORTED_FORMATS,
    ...KNOWN_UNSUPPORTED_FORMATS,
  };
  
  for (const [mimeType, signatures] of Object.entries(allFormats)) {
    for (const signature of signatures) {
      if (matchesSignature(buffer, signature)) {
        return mimeType;
      }
    }
  }
  
  return null;
}

/**
 * Validation result
 */
export interface FileFormatValidationResult {
  isValid: boolean;
  detectedFormat: string | null;
  claimedFormat: string;
  error?: string;
  suggestion?: string;
}

/**
 * Validate file format for Textract compatibility
 * 
 * @param fileBuffer - File content
 * @param claimedMimeType - MIME type from upload (Content-Type header or file extension)
 * @returns Validation result with helpful error messages
 */
export function validateFileFormatForTextract(
  fileBuffer: Buffer,
  claimedMimeType: string
): FileFormatValidationResult {
  const result: FileFormatValidationResult = {
    isValid: false,
    detectedFormat: null,
    claimedFormat: claimedMimeType.toLowerCase(),
  };
  
  // Detect actual format from magic bytes
  const detectedFormat = detectActualFormat(fileBuffer);
  result.detectedFormat = detectedFormat;
  
  // Check if it's a known unsupported format (HEIC)
  if (detectedFormat && detectedFormat in KNOWN_UNSUPPORTED_FORMATS) {
    result.isValid = false;
    result.error = 'unsupported_format';
    
    if (detectedFormat === 'image/heic' || detectedFormat === 'image/heif') {
      result.suggestion = 'HEIC/HEIF format is not supported. iPhone users: please convert to JPEG in your Photos app before uploading, or use the "Share > Save as JPEG" option.';
    } else {
      result.suggestion = `${detectedFormat} format is not supported. Please convert to JPEG, PNG, or PDF.`;
    }
    
    return result;
  }
  
  // Check if detected format is supported by Textract
  if (detectedFormat && detectedFormat in TEXTRACT_SUPPORTED_FORMATS) {
    // Normalize claimed format (jpg vs jpeg)
    const normalizedClaimed = claimedMimeType.toLowerCase().replace('image/jpg', 'image/jpeg');
    const normalizedDetected = detectedFormat.toLowerCase().replace('image/jpg', 'image/jpeg');
    
    // Formats match - valid!
    if (normalizedClaimed === normalizedDetected) {
      result.isValid = true;
      return result;
    }
    
    // Format mismatch (claimed one thing, detected another)
    result.isValid = false;
    result.error = 'format_mismatch';
    result.suggestion = `File appears to be ${detectedFormat} but was uploaded as ${claimedMimeType}. The file extension may be incorrect.`;
    return result;
  }
  
  // Couldn't detect format or format is unknown
  if (!detectedFormat) {
    result.isValid = false;
    result.error = 'unknown_format';
    result.suggestion = 'Could not identify file format. Please ensure you are uploading a valid JPEG, PNG, or PDF file.';
    return result;
  }
  
  // Detected format but not supported by Textract
  result.isValid = false;
  result.error = 'unsupported_format';
  result.suggestion = `${detectedFormat} format is not supported. Please convert to JPEG, PNG, or PDF.`;
  return result;
}

/**
 * Quick check if file format is supported (without detailed validation)
 */
export function isFormatSupported(mimeType: string): boolean {
  const normalized = mimeType.toLowerCase();
  return normalized in TEXTRACT_SUPPORTED_FORMATS;
}

/**
 * Check if file is likely HEIC/HEIF (common iPhone format)
 */
export function isLikelyHEIC(buffer: Buffer): boolean {
  // Check for ftypheic or ftypmif1 at offset 4
  if (buffer.length < 12) return false;
  
  for (const signature of FILE_SIGNATURES.HEIC) {
    if (matchesSignature(buffer, signature)) {
      return true;
    }
  }
  
  return false;
}

/**
 * Dangerous extensions that must be blocked
 */
export const BLOCKED_EXTENSIONS = [
  // Executables
  '.exe', '.bat', '.cmd', '.com', '.pif', '.scr', '.vbs', '.js', '.jar',
  // Server-side scripts
  '.jsp', '.php', '.asp', '.aspx', '.cgi', '.pl', '.py', '.rb', '.sh',
  // Office macros
  '.docm', '.xlsm', '.pptm', '.dotm', '.xltm',
  // Archives (could contain malware)
  '.zip', '.rar', '.7z', '.tar', '.gz',
  // Other dangerous
  '.apk', '.app', '.deb', '.dmg', '.iso', '.msi',
];

/**
 * Maximum file size. Driven by the same FILE_MAX_MB used for the multer limit
 * in routes/uploads.ts so the two cannot drift apart.
 * Read from process.env directly to keep this module free of config/env, which
 * throws at import time when database variables are absent.
 */
export const MAX_FILE_SIZE_MB = Number(process.env.FILE_MAX_MB) || 10;
export const MAX_FILE_SIZE = MAX_FILE_SIZE_MB * 1024 * 1024;

/**
 * Comprehensive file validation for security
 */
export function validateUploadSecurity(
  filename: string,
  buffer: Buffer,
  claimedMimeType: string
): { isValid: boolean; error?: string; suggestion?: string } {
  // 1. Check file size
  if (buffer.length > MAX_FILE_SIZE) {
    return {
      isValid: false,
      error: 'file_too_large',
      suggestion: `File size exceeds maximum of ${MAX_FILE_SIZE_MB}MB. Current size: ${(buffer.length / 1024 / 1024).toFixed(2)}MB`,
    };
  }

  // 2. Check for blocked extensions
  const extension = filename.toLowerCase().match(/\.[^.]+$/)?.[0] || '';
  if (BLOCKED_EXTENSIONS.includes(extension)) {
    return {
      isValid: false,
      error: 'blocked_file_type',
      suggestion: `File type ${extension} is not allowed for security reasons. Please upload PDF, JPEG, or PNG files only.`,
    };
  }

  // 3. Check double extensions (e.g., document.pdf.exe)
  const allExtensions = filename.toLowerCase().match(/\.[^.]+/g) || [];
  for (const ext of allExtensions) {
    if (BLOCKED_EXTENSIONS.includes(ext)) {
      return {
        isValid: false,
        error: 'suspicious_filename',
        suggestion: `Filename contains suspicious extension: ${ext}`,
      };
    }
  }

  // 4. Validate magic bytes match claimed type
  const formatValidation = validateFileFormatForTextract(buffer, claimedMimeType);
  if (!formatValidation.isValid) {
    const result: any = {
      isValid: false,
    };
    if (formatValidation.error) result.error = formatValidation.error;
    if (formatValidation.suggestion) result.suggestion = formatValidation.suggestion;
    return result;
  }

  return { isValid: true };
}

