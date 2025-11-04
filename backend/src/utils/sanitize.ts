/**
 * Input Sanitization Utilities
 * Provides functions to sanitize user inputs to prevent XSS and injection attacks
 * 
 * Note: This is a backend API that returns JSON. Frontend should also sanitize
 * inputs when displaying to users. This provides defense in depth.
 */

/**
 * Remove HTML tags and script content from a string
 * Simple implementation for server-side sanitization
 */
export function sanitizeText(input: string | null | undefined): string {
  if (!input || typeof input !== 'string') {
    return '';
  }
  
  // Remove HTML tags
  let sanitized = input.replace(/<[^>]*>/g, '');
  
  // Remove common script injection patterns
  sanitized = sanitized
    .replace(/javascript:/gi, '')
    .replace(/on\w+\s*=/gi, '') // Remove event handlers like onclick=
    .replace(/data:text\/html/gi, '')
    .replace(/vbscript:/gi, '');
  
  // Decode HTML entities
  sanitized = sanitized
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#x2F;/g, '/');
  
  // Remove script tags (case insensitive)
  sanitized = sanitized.replace(/<script[\s\S]*?<\/script>/gi, '');
  
  // Trim whitespace
  return sanitized.trim();
}

/**
 * Sanitize an email address
 * Validates and sanitizes email input
 */
export function sanitizeEmail(email: string | null | undefined): string {
  if (!email || typeof email !== 'string') {
    return '';
  }
  
  // Remove whitespace and convert to lowercase
  const cleaned = email.trim().toLowerCase();
  
  // Basic email validation (Zod provides more comprehensive validation)
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(cleaned)) {
    return '';
  }
  
  // Remove any HTML tags or scripts
  return sanitizeText(cleaned);
}

/**
 * Sanitize a URL
 * Validates and sanitizes URL input
 */
export function sanitizeUrl(url: string | null | undefined): string {
  if (!url || typeof url !== 'string') {
    return '';
  }
  
  const cleaned = url.trim();
  
  // Only allow http://, https://, or relative URLs
  if (!cleaned.match(/^(https?:\/\/|\/|\.\/|#)/i) && !cleaned.startsWith('mailto:')) {
    return '';
  }
  
  // Remove javascript: and other dangerous protocols
  const sanitized = cleaned
    .replace(/javascript:/gi, '')
    .replace(/vbscript:/gi, '')
    .replace(/data:text\/html/gi, '');
  
  return sanitized;
}

/**
 * Sanitize text input for database storage
 * Removes HTML, scripts, and normalizes whitespace
 */
export function sanitizeForStorage(input: string | null | undefined, maxLength?: number): string {
  if (!input || typeof input !== 'string') {
    return '';
  }
  
  let sanitized = sanitizeText(input);
  
  // Normalize whitespace (replace multiple spaces/tabs/newlines with single space)
  sanitized = sanitized.replace(/\s+/g, ' ');
  
  // Apply max length if specified
  if (maxLength && sanitized.length > maxLength) {
    sanitized = sanitized.substring(0, maxLength);
  }
  
  return sanitized.trim();
}

/**
 * Sanitize object with string values recursively
 * Useful for sanitizing nested objects before storage
 */
export function sanitizeObject(obj: Record<string, any>, maxDepth = 5, currentDepth = 0): Record<string, any> {
  if (currentDepth >= maxDepth) {
    return {};
  }
  
  const sanitized: Record<string, any> = {};
  
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value === 'string') {
      sanitized[key] = sanitizeText(value);
    } else if (Array.isArray(value)) {
      sanitized[key] = value.map(item => 
        typeof item === 'string' ? sanitizeText(item) : 
        typeof item === 'object' && item !== null ? sanitizeObject(item, maxDepth, currentDepth + 1) : 
        item
      );
    } else if (typeof value === 'object' && value !== null) {
      sanitized[key] = sanitizeObject(value, maxDepth, currentDepth + 1);
    } else {
      sanitized[key] = value;
    }
  }
  
  return sanitized;
}

/**
 * Check if a string contains potentially dangerous content
 */
export function containsDangerousContent(input: string): boolean {
  if (!input || typeof input !== 'string') {
    return false;
  }
  
  const dangerousPatterns = [
    /<script/i,
    /javascript:/i,
    /on\w+\s*=/i,
    /<iframe/i,
    /<object/i,
    /<embed/i,
    /vbscript:/i,
    /data:text\/html/i,
  ];
  
  return dangerousPatterns.some(pattern => pattern.test(input));
}

