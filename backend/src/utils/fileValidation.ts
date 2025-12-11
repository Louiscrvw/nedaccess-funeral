import { fileTypeFromBuffer } from 'file-type';

/**
 * Allowed MIME types for document uploads
 * Strict allowlist approach (OWASP recommendation)
 */
export const ALLOWED_MIME_TYPES = [
  // Images (for ID documents, selfies)
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  // Documents
  'application/pdf',
] as const;

/**
 * MIME type to file extension mapping
 */
const MIME_TO_EXTENSIONS: Record<string, string[]> = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/jpg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
  'image/heic': ['.heic'],
  'image/heif': ['.heif'],
  'application/pdf': ['.pdf'],
};

/**
 * Result of file validation
 */
export interface FileValidationResult {
  isValid: boolean;
  detectedMime?: string;
  claimedMime: string;
  fileName: string;
  errors: string[];
  warnings: string[];
}

/**
 * Validate file type using magic bytes (trusted) vs claimed MIME type (untrusted)
 * 
 * Security approach:
 * 1. Read magic bytes from file buffer (cannot be spoofed)
 * 2. Compare with claimed MIME type from client
 * 3. Check against strict allowlist
 * 4. Verify file extension matches MIME type
 * 
 * @param fileBuffer - The file content as Buffer
 * @param claimedMimeType - MIME type provided by client (untrusted)
 * @param fileName - Original filename from client
 * @returns Validation result with detailed errors/warnings
 */
export async function validateFileType(
  fileBuffer: Buffer,
  claimedMimeType: string,
  fileName: string
): Promise<FileValidationResult> {
  const result: FileValidationResult = {
    isValid: false,
    claimedMime: claimedMimeType,
    fileName,
    errors: [],
    warnings: [],
  };

  // 1. Check claimed MIME type is in allowlist
  if (!ALLOWED_MIME_TYPES.includes(claimedMimeType as any)) {
    result.errors.push(
      `File type '${claimedMimeType}' is not allowed. Allowed types: ${ALLOWED_MIME_TYPES.join(', ')}`
    );
    return result;
  }

  // 2. Detect actual MIME type from magic bytes
  let detectedType;
  try {
    detectedType = await fileTypeFromBuffer(fileBuffer);
  } catch (err) {
    result.errors.push('Failed to detect file type from content');
    return result;
  }

  if (!detectedType) {
    result.errors.push(
      'Could not detect file type from magic bytes. File may be corrupted or unsupported.'
    );
    return result;
  }

  result.detectedMime = detectedType.mime;

  // 3. Verify detected type is in allowlist
  if (!ALLOWED_MIME_TYPES.includes(detectedType.mime as any)) {
    result.errors.push(
      `Detected file type '${detectedType.mime}' is not allowed (claimed: '${claimedMimeType}')`
    );
    return result;
  }

  // 4. Check for MIME type mismatch (potential spoofing)
  if (detectedType.mime !== claimedMimeType) {
    // Allow common MIME aliases (image/jpg vs image/jpeg)
    const isAlias =
      (claimedMimeType === 'image/jpg' && detectedType.mime === 'image/jpeg') ||
      (claimedMimeType === 'image/jpeg' && detectedType.mime === 'image/jpeg');

    if (!isAlias) {
      result.errors.push(
        `File type mismatch: claimed '${claimedMimeType}' but detected '${detectedType.mime}'. Possible file spoofing.`
      );
      return result;
    } else {
      result.warnings.push(
        `MIME type alias detected: '${claimedMimeType}' -> '${detectedType.mime}'`
      );
    }
  }

  // 5. Verify file extension matches MIME type
  const fileExtension = fileName.toLowerCase().substring(fileName.lastIndexOf('.'));
  const expectedExtensions = MIME_TO_EXTENSIONS[detectedType.mime] || [];

  if (expectedExtensions.length > 0 && !expectedExtensions.includes(fileExtension)) {
    result.warnings.push(
      `File extension '${fileExtension}' does not match detected type '${detectedType.mime}' (expected: ${expectedExtensions.join(', ')})`
    );
  }

  // 6. All checks passed
  result.isValid = true;
  return result;
}

/**
 * Quick check if MIME type is allowed
 */
export function isMimeTypeAllowed(mimeType: string): boolean {
  return ALLOWED_MIME_TYPES.includes(mimeType as any);
}

/**
 * Get human-readable description of allowed file types
 */
export function getAllowedFileTypesDescription(): string {
  return 'Images (JPEG, PNG, WEBP, HEIC) and PDF documents';
}

