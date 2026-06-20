/**
 * Security Event Logger
 * 
 * Dedicated logger for security-critical events including authentication failures,
 * authorization violations, account security events, and suspicious activity.
 * 
 * All security events are:
 * 1. Logged to structured logger for real-time monitoring
 * 2. Persisted to audit_log for compliance and forensics
 */

import { logger } from '../utils/logger';
import { audit } from './audit';

export enum SecurityEventType {
  // Authentication Events
  LOGIN_FAILED = 'auth.login.failed',
  LOGIN_SUCCESS = 'auth.login.success',
  LOGOUT = 'auth.logout',
  LOGOUT_FAILED = 'auth.logout.failed',
  
  // Authorization Events
  UNAUTHORIZED_ACCESS = 'authz.unauthorized',
  FORBIDDEN_ACCESS = 'authz.forbidden',
  PRIVILEGE_ESCALATION = 'authz.privilege_escalation',
  
  // Account Security Events
  ACCOUNT_LOCKED = 'account.locked',
  ACCOUNT_UNLOCKED = 'account.unlocked',
  PASSWORD_RESET_REQUESTED = 'account.password_reset.requested',
  PASSWORD_RESET_CONFIRMED = 'account.password_reset.confirmed',
  PASSWORD_CHANGED = 'account.password.changed',
  EMAIL_VERIFIED = 'account.email.verified',
  
  // Token Management Events
  TOKEN_REVOKED = 'token.revoked',
  TOKEN_EXPIRED = 'token.expired',
  INVALID_TOKEN = 'token.invalid',
  TOKEN_REFRESH_FAILED = 'token.refresh.failed',
  
  // OTP Events
  OTP_FAILED = 'auth.otp.failed',

  // Rate Limiting Events
  RATE_LIMIT_EXCEEDED = 'rate_limit.exceeded',
  
  // Admin Audit Events
  ADMIN_CLIENT_VIEW = 'admin.client.view',

  // Suspicious Activity Events
  MULTIPLE_FAILED_LOGINS = 'suspicious.multiple_failed_logins',
  UNUSUAL_ACCESS_PATTERN = 'suspicious.unusual_access',
  ENUMERATION_ATTEMPT = 'suspicious.enumeration',
}

export interface SecurityEventContext {
  userId?: string | undefined;
  email?: string | undefined;
  ip?: string | undefined;
  userAgent?: string | undefined;
  requestId?: string | undefined;
  reason?: string | undefined;
  path?: string | undefined;
  method?: string | undefined;
  metadata?: Record<string, any> | undefined;
}

/**
 * Log a security event
 * 
 * This function:
 * 1. Logs to structured logger for real-time monitoring/alerting
 * 2. Persists to audit_log database for compliance and forensics
 * 3. Redacts PII automatically
 * 
 * @param eventType - Type of security event from SecurityEventType enum
 * @param context - Event context (userId, IP, reason, etc.)
 */
export async function logSecurityEvent(
  eventType: SecurityEventType,
  context: SecurityEventContext
): Promise<void> {
  // Log to structured logger (real-time monitoring)
  logger.security(eventType, {
    ...context,
    timestamp: new Date().toISOString(),
  });
  
  // Persist to audit log database (compliance/forensics)
  try {
    await audit({
      actorId: context.userId || 'anonymous',
      action: eventType,
      resourceType: 'security',
      resourceId: context.userId || 'anonymous',
      ip: context.ip || null,
      meta: {
        reason: context.reason,
        path: context.path,
        method: context.method,
        requestId: context.requestId,
        ...context.metadata,
      },
    });
  } catch (auditError) {
    // Don't fail request if audit log fails
    logger.error('Failed to write security event to audit log', {
      eventType,
      error: auditError,
      requestId: context.requestId,
    });
  }
}

/**
 * Log multiple failed login attempts (potential brute force)
 */
export async function logMultipleFailedLogins(
  email: string,
  ip: string,
  attemptCount: number,
  requestId?: string
): Promise<void> {
  await logSecurityEvent(SecurityEventType.MULTIPLE_FAILED_LOGINS, {
    email,
    ip,
    requestId,
    reason: 'potential_brute_force',
    metadata: {
      attemptCount,
      timeWindow: '15min',
    },
  });
}

/**
 * Log account lockout event
 */
export async function logAccountLocked(
  userId: string,
  email: string,
  ip: string,
  failedAttempts: number,
  lockoutExpiresAt: Date,
  requestId?: string
): Promise<void> {
  await logSecurityEvent(SecurityEventType.ACCOUNT_LOCKED, {
    userId,
    email,
    ip,
    requestId,
    reason: 'max_failed_attempts_exceeded',
    metadata: {
      failedAttempts,
      lockoutExpiresAt: lockoutExpiresAt.toISOString(),
      lockoutDurationMinutes: 15,
    },
  });
}

/**
 * Log privilege escalation attempt
 */
export async function logPrivilegeEscalation(
  userId: string | undefined,
  attemptedRole: string,
  ip: string,
  requestId?: string
): Promise<void> {
  await logSecurityEvent(SecurityEventType.PRIVILEGE_ESCALATION, {
    userId: userId || 'anonymous',
    ip,
    requestId,
    reason: 'unauthorized_role_registration',
    metadata: {
      attemptedRole,
      severity: 'critical',
    },
  });
}
