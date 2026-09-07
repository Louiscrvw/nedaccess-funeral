/**
 * Enhanced structured logger with PII redaction and request correlation
 */

export interface LogContext {
  requestId?: string | undefined;
  userId?: string | undefined;
  ip?: string | undefined;
  method?: string | undefined;
  path?: string | undefined;
  statusCode?: number | undefined;
  durationMs?: number | undefined;
  error?: unknown;
  [key: string]: any;
}

// PII detection patterns (aligned with audit service)
const PII_KEY_PATTERNS: RegExp[] = [
  /^(email|e-?mail|contact(_?email)?|mail)$/i,
  /^(phone|mobile|mobi|tel|whats(app)?|contact(_?number)?|msisdn|cell)$/i,
  /^(id(_?number)?|national[_-]?id|nid|nin|ssn|sin|nric|passport|driver(_?s)?[_-]?license|pan|aadhaar|aadhar|tax(_?id)?)$/i,
  /^(first|last|full|given|sur)name$/i,
  /^(dob|date[_-]?of[_-]?birth|birth(day|date))$/i,
  /^(address|street|city|state|province|region|postal|zip(code)?|country)$/i,
  /password/i,
  /secret/i,
  /token/i,
  /key/i,
];

const PII_VALUE_PATTERNS: Array<(v: unknown) => boolean> = [
  // Email-like
  (v) => typeof v === 'string' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v),
  // Phone-like (10-15 digits after stripping formatting)
  (v) => typeof v === 'string' && (() => { const digits = v.replace(/[^0-9]/g, ''); return digits.length >= 10 && digits.length <= 15; })(),
];

const ALLOWED_KEYS: RegExp[] = [
  /^(count|total|attempts?|success(es)?|failed)$/i,
  /^(doc_key|doc_type|resource_type|resource_id|action)$/i,
  /^(duration_ms|elapsed_ms|bytes|size|status|code)$/i,
  /^(request_id|correlation_id|user_id|application_id)$/i,
];

/**
 * Check if key contains sensitive data
 */
function isSensitiveKey(key: string): boolean {
  // Check if explicitly allowed first
  if (ALLOWED_KEYS.some((rx) => rx.test(key))) {
    return false;
  }
  return PII_KEY_PATTERNS.some((rx) => rx.test(key));
}

/**
 * Check if value looks like PII
 */
function looksLikePII(value: unknown): boolean {
  return PII_VALUE_PATTERNS.some((fn) => fn(value));
}

/**
 * Redact PII from log context
 */
function redactPII(data: any, depth = 0): any {
  if (depth > 3 || !data) return null;
  
  if (Array.isArray(data)) {
    return data.map(item => redactPII(item, depth + 1)).filter(v => v !== null);
  }
  
  if (typeof data === 'string' && looksLikePII(data)) {
    return '[REDACTED]';
  }

  if (typeof data === 'object' && data !== null) {
    const result: any = {};
    for (const [key, value] of Object.entries(data)) {
      // Skip sensitive keys
      if (isSensitiveKey(key) && !ALLOWED_KEYS.some(rx => rx.test(key))) {
        result[key] = '[REDACTED]';
        continue;
      }
      
      // Check nested objects
      if (value && typeof value === 'object') {
        result[key] = redactPII(value, depth + 1);
      } else if (typeof value === 'string' && value.length > 500) {
        // Truncate very long strings
        result[key] = value.substring(0, 500) + '...[TRUNCATED]';
      } else if (looksLikePII(value)) {
        result[key] = '[REDACTED]';
      } else {
        result[key] = value;
      }
    }
    return result;
  }
  
  return data;
}

/**
 * Format log entry with PII redaction
 */
function formatLog(level: string, message: string, context?: LogContext): string {
  const redactedContext = context ? redactPII(context) : {};
  
  return JSON.stringify({
    ts: new Date().toISOString(),
    level,
    message,
    ...redactedContext
  });
}

export const logger = {
  info(message: string, context?: LogContext): void {
    console.log(formatLog('info', message, context));
  },

  warn(message: string, context?: LogContext): void {
    console.warn(formatLog('warn', message, context));
  },

  error(message: string, context?: LogContext): void {
    console.error(formatLog('error', message, context));
  },

  debug(message: string, context?: LogContext): void {
    if (process.env.NODE_ENV !== 'production') {
      console.debug(formatLog('debug', message, context));
    }
  },

  /**
   * Security-specific logging for auth/authz events
   */
  security(event: string, context?: LogContext): void {
    console.warn(formatLog('security', `SECURITY_EVENT: ${event}`, context));
  }
};

