import crypto from 'crypto';

/**
 * Maximum allowed filename length (without extension)
 * Standard filesystem limit is 255, we use 200 to be safe
 */
const MAX_FILENAME_LENGTH = 200;

/**
 * Sanitize a filename to prevent security issues
 * 
 * Security threats addressed:
 * - Directory traversal (../, ..\, /)
 * - Null byte injection (%00, \0)
 * - Control characters
 * - Special characters that could break filesystem operations
 * - Unicode normalization attacks
 * - Overly long filenames
 * 
 * @param filename - Original filename from client (untrusted)
 * @returns Safe filename suitable for storage
 */
export function sanitizeFilename(filename: string): string {
  if (!filename || typeof filename !== 'string') {
    return 'unnamed_file';
  }

  // 1. Remove any path components (directory traversal prevention)
  let sanitized = filename.replace(/^.*[\\\/]/, '');

  // 2. Remove null bytes and control characters
  sanitized = sanitized.replace(/[\x00-\x1F\x7F]/g, '');

  // 3. Remove or replace dangerous characters
  // Keep: alphanumeric, dot, dash, underscore, space
  sanitized = sanitized.replace(/[^a-zA-Z0-9._\-\s]/g, '_');

  // 4. Prevent directory traversal patterns
  sanitized = sanitized.replace(/\.\./g, '_');

  // 5. Remove leading/trailing dots and spaces (Windows issues)
  sanitized = sanitized.trim().replace(/^\.+|\.+$/g, '');

  // 6. Collapse multiple spaces/underscores
  sanitized = sanitized.replace(/\s+/g, '_').replace(/_+/g, '_');

  // 7. Unicode normalization (prevent homograph attacks)
  sanitized = sanitized.normalize('NFC');

  // 8. Enforce length limit (separate name and extension)
  const lastDotIndex = sanitized.lastIndexOf('.');
  let name = sanitized;
  let ext = '';

  if (lastDotIndex > 0) {
    name = sanitized.substring(0, lastDotIndex);
    ext = sanitized.substring(lastDotIndex);
  }

  // Limit name length
  if (name.length > MAX_FILENAME_LENGTH) {
    name = name.substring(0, MAX_FILENAME_LENGTH);
  }

  // Limit extension length (max 10 chars for extension)
  if (ext.length > 10) {
    ext = ext.substring(0, 10);
  }

  sanitized = name + ext;

  // 9. Fallback to generic name if sanitization removed everything
  if (!sanitized || sanitized === '.' || sanitized === '_') {
    sanitized = 'unnamed_file';
  }

  return sanitized;
}

/**
 * Generate a cryptographically secure unique filename
 * 
 * Format: {timestamp}_{random}_{sanitized_original}.{ext}
 * 
 * @param originalFilename - Original filename from client
 * @returns Unique, safe filename that preserves original info
 */
export function generateUniqueFilename(originalFilename: string): string {
  const sanitized = sanitizeFilename(originalFilename);
  const timestamp = Date.now();
  const randomBytes = crypto.randomBytes(8).toString('hex');

  // Extract extension
  const lastDotIndex = sanitized.lastIndexOf('.');
  let ext = '';
  let nameWithoutExt = sanitized;

  if (lastDotIndex > 0) {
    ext = sanitized.substring(lastDotIndex);
    nameWithoutExt = sanitized.substring(0, lastDotIndex);
  }

  // Limit the original name part to 50 chars
  if (nameWithoutExt.length > 50) {
    nameWithoutExt = nameWithoutExt.substring(0, 50);
  }

  return `${timestamp}_${randomBytes}_${nameWithoutExt}${ext}`;
}

/**
 * Validate that a filename doesn't contain dangerous patterns
 * 
 * @param filename - Filename to validate
 * @returns Validation result with errors if any
 */
export function validateFilename(filename: string): {
  isValid: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  if (!filename || typeof filename !== 'string') {
    errors.push('Filename is required and must be a string');
    return { isValid: false, errors };
  }

  // Check for directory traversal patterns
  if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
    errors.push('Filename contains directory traversal patterns');
  }

  // Check for null bytes
  if (filename.includes('\0') || filename.includes('%00')) {
    errors.push('Filename contains null bytes');
  }

  // Check for control characters
  if (/[\x00-\x1F\x7F]/.test(filename)) {
    errors.push('Filename contains control characters');
  }

  // Check length
  if (filename.length > 255) {
    errors.push('Filename is too long (max 255 characters)');
  }

  // Check for Windows reserved names
  const windowsReserved = [
    'CON',
    'PRN',
    'AUX',
    'NUL',
    'COM1',
    'COM2',
    'COM3',
    'COM4',
    'COM5',
    'COM6',
    'COM7',
    'COM8',
    'COM9',
    'LPT1',
    'LPT2',
    'LPT3',
    'LPT4',
    'LPT5',
    'LPT6',
    'LPT7',
    'LPT8',
    'LPT9',
  ];

  const nameWithoutExt = filename.split('.')[0]?.toUpperCase() || '';
  if (windowsReserved.includes(nameWithoutExt)) {
    errors.push('Filename uses a reserved Windows system name');
  }

  return {
    isValid: errors.length === 0,
    errors,
  };
}

/**
 * Extract file extension from filename (with dot)
 * 
 * @param filename - Filename to extract extension from
 * @returns Extension with dot (e.g., '.pdf') or empty string
 */
export function getFileExtension(filename: string): string {
  if (!filename || typeof filename !== 'string') {
    return '';
  }

  const lastDotIndex = filename.lastIndexOf('.');
  if (lastDotIndex <= 0 || lastDotIndex === filename.length - 1) {
    return '';
  }

  return filename.substring(lastDotIndex).toLowerCase();
}

/**
 * Check if filename has a valid extension
 * 
 * @param filename - Filename to check
 * @param allowedExtensions - Array of allowed extensions (with dots, e.g., ['.pdf', '.jpg'])
 * @returns True if extension is allowed
 */
export function hasValidExtension(
  filename: string,
  allowedExtensions: string[]
): boolean {
  const ext = getFileExtension(filename);
  return ext !== '' && allowedExtensions.map((e) => e.toLowerCase()).includes(ext);
}

