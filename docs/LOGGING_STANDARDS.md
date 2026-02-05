# Logging Standards Guide

## Overview

This guide establishes logging standards for the NedAccess backend to ensure consistent, secure, and compliant logging across the application.

## Logging Infrastructure

### Structured Logger

**Location**: `backend/src/utils/logger.ts`

**Available Methods**:
- `logger.info(message, context)` - Informational events
- `logger.warn(message, context)` - Warning events
- `logger.error(message, context)` - Error events
- `logger.debug(message, context)` - Debug events (dev only)
- `logger.security(event, context)` - Security events

**Features**:
- Automatic PII redaction
- JSON-structured output
- Timestamp inclusion
- Context enrichment

### Security Event Logger

**Location**: `backend/src/services/securityLogger.ts`

**Usage**:
```typescript
import { logSecurityEvent, SecurityEventType } from '../services/securityLogger';

await logSecurityEvent(SecurityEventType.LOGIN_FAILED, {
  userId: user.id,
  ip: req.ip,
  requestId: req.id,
  reason: 'invalid_password',
});
```

### Audit Logger

**Location**: `backend/src/services/audit.ts`

**Usage**:
```typescript
import { audit } from '../services/audit';

await audit({
  actorId: userId,
  action: 'application.submit',
  resourceType: 'application',
  resourceId: applicationId,
  applicationId: applicationId,
  ip: req.ip,
  meta: { status: 'SUBMITTED' },
});
```

---

## When to Log What

### Use `logger.info()` for:
- Normal application flow events
- Successful operations
- State changes
- Background job completions

**Examples**:
```typescript
logger.info('Application submitted successfully', {
  applicationId: app.id,
  userId: user.id,
  productId: product.id,
  requestId: req.id,
});
```

### Use `logger.warn()` for:
- Recoverable errors
- Deprecated API usage
- Missing optional data
- Retry attempts
- Configuration issues

**Examples**:
```typescript
logger.warn('Email delivery failed, will retry', {
  recipient: '[REDACTED]', // Will be auto-redacted
  error: err.message,
  retryAttempt: 2,
});
```

### Use `logger.error()` for:
- Unrecoverable errors
- Failed operations
- Database errors
- External service failures
- System errors

**Examples**:
```typescript
logger.error('Database query failed', {
  sql: sql.substring(0, 200),
  error: {
    name: err.name,
    message: err.message,
    code: err.code,
  },
  requestId: req.id,
});
```

### Use `logger.security()` or `logSecurityEvent()` for:
- Authentication events (success/failure)
- Authorization violations
- Account security events (lockouts, password resets)
- Token management events
- Rate limiting violations
- Suspicious activity

**Examples**:
```typescript
await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
  userId: req.user.id,
  ip: req.ip,
  path: req.path,
  requestId: req.id,
  reason: 'insufficient_role',
  metadata: {
    userRoles: ['user'],
    requiredRoles: ['admin'],
  },
});
```

### Use `audit()` for:
- User actions (CRUD operations)
- Workflow state changes
- Data access (compliance)
- Administrative actions
- Permission changes

---

## Required Context Fields

### Always Include:
- `requestId: req.id` - Request correlation ID
- `userId: req.user?.id` - Actor (if authenticated)
- `ip: req.ip` - Client IP address (for security events)

### Include When Available:
- `path: req.path` - API endpoint
- `method: req.method` - HTTP method
- `applicationId` - Related application
- `resourceType` - Type of resource accessed
- `resourceId` - Specific resource ID

### Error Context:
```typescript
error: err instanceof Error ? {
  name: err.name,
  message: err.message,
  stack: process.env.NODE_ENV !== 'production' ? err.stack : undefined,
  code: (err as any).code, // Database error codes
} : String(err)
```

---

## PII Redaction

### Automatically Redacted Keys:
- `email`, `e-mail`, `contactEmail`
- `phone`, `mobile`, `cellPhone`, `tel`
- `idNumber`, `nationalId`, `passport`
- `firstName`, `lastName`, `fullName`
- `address`, `street`, `city`, `postalCode`
- `password`, `secret`, `token`, `key`

### Allowed Keys (NOT redacted):
- `count`, `total`, `attempts`
- `doc_key`, `doc_type`
- `duration_ms`, `bytes`, `size`
- `status`, `code`
- `requestId`, `userId`, `applicationId`

### Manual Redaction:
If you need to log data that might contain PII:
```typescript
// DON'T
logger.info('User data', { userData: fullUserObject });

// DO
logger.info('User updated', {
  userId: user.id,
  fieldsUpdated: Object.keys(updates), // Just the field names
  updateCount: Object.keys(updates).length,
});
```

---

## Common Patterns

### Route Handler Error Logging:
```typescript
router.get('/some/route', requireAuth, async (req, res) => {
  try {
    // ... route logic
    
    logger.info('Operation successful', {
      requestId: req.id,
      userId: req.user?.id,
      resultCount: results.length,
    });
    
    return res.json({ success: true });
  } catch (err) {
    logger.error('Operation failed', {
      error: err instanceof Error ? {
        name: err.name,
        message: err.message,
        stack: process.env.NODE_ENV !== 'production' ? err.stack : undefined,
      } : String(err),
      requestId: req.id,
      userId: req.user?.id,
      path: req.path,
      method: req.method,
    });
    return res.status(500).json({ error: 'operation_failed' });
  }
});
```

### Service Layer Error Logging:
```typescript
export async function processData(data: any): Promise<void> {
  try {
    // ... processing logic
    
    logger.info('Data processed successfully', {
      dataType: typeof data,
      itemCount: data.length,
    });
  } catch (err) {
    logger.error('Data processing failed', {
      error: err,
      dataType: typeof data,
    });
    throw err; // Re-throw for caller to handle
  }
}
```

### Audit Logging Pattern:
```typescript
// After successful operation, log to audit
await audit({
  actorId: String(req.user!.id),
  action: 'resource.action', // e.g., 'document.view'
  resourceType: 'document',
  resourceId: String(docId),
  applicationId: String(appId) || null,
  ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
  meta: {
    docKey: 'id_card_front',
    mimeType: 'image/jpeg',
    requestId: req.id,
  },
});
```

---

## Security Event Types

See [`backend/src/services/securityLogger.ts`](../backend/src/services/securityLogger.ts) for complete list.

**Common types**:
- `LOGIN_FAILED` - Failed login attempt
- `LOGIN_SUCCESS` - Successful login
- `UNAUTHORIZED_ACCESS` - No authentication token
- `FORBIDDEN_ACCESS` - Insufficient permissions
- `ACCOUNT_LOCKED` - Account locked due to failed attempts
- `RATE_LIMIT_EXCEEDED` - Too many requests
- `PASSWORD_RESET_REQUESTED` - Password reset requested
- `TOKEN_REVOKED` - Token manually revoked

---

## Compliance Requirements

### GDPR Article 15 - Right of Access

**Requirement**: Log all access to personal data

**Must log**:
- ✅ KYC document viewing/downloading
- ✅ Application document access
- ✅ OCR results viewing
- ✅ Income verification access
- ✅ User profile viewing (by admins)

### POPIA Section 18 - Security Safeguards

**Requirement**: Log security incidents

**Must log**:
- ✅ All authentication failures
- ✅ All authorization violations
- ✅ Account security events (lockouts, password changes)
- ✅ Suspicious activity patterns

---

## Performance Considerations

### Async Logging:
- Logging is synchronous but fast (<1ms typically)
- Don't await `logger.*` calls (they're void)
- DO await `audit()` and `logSecurityEvent()` (they persist to database)

### Log Volume:
- Avoid logging in tight loops
- Use debug logs for verbose data (production filters them out)
- Truncate large data structures

### Caching:
- PII redaction is performed on every log
- Consider caching redaction results for repeated data (future enhancement)

---

## Testing Logging

### Unit Tests:
```typescript
test('should log error with context', () => {
  const consoleSpy = jest.spyOn(console, 'error').mockImplementation();
  
  logger.error('Test error', {
    userId: '123',
    requestId: 'abc',
  });
  
  const logOutput = JSON.parse(consoleSpy.mock.calls[0][0]);
  expect(logOutput.level).toBe('error');
  expect(logOutput.message).toBe('Test error');
  expect(logOutput.userId).toBe('123');
  
  consoleSpy.mockRestore();
});
```

### Integration Tests:
- Test end-to-end flows with logging
- Verify audit log persistence
- Test correlation ID propagation

---

## Migration from Console.log

### Before:
```typescript
console.log('[INFO] User logged in:', userId);
console.error('Database error:', err);
```

### After:
```typescript
logger.info('User logged in', { 
  userId, 
  requestId: req.id 
});

logger.error('Database error', {
  error: err instanceof Error ? {
    name: err.name,
    message: err.message,
  } : String(err),
  requestId: req.id,
});
```

---

## Common Mistakes to Avoid

### ❌ DON'T:
```typescript
// Logging full user object (contains PII)
logger.info('User data', { user: userObject });

// Logging without context
logger.error('Error occurred');

// Using console.log instead of logger
console.log('Something happened');

// Logging sensitive data explicitly
logger.info('Password reset', { password: newPassword });
```

### ✅ DO:
```typescript
// Log only necessary fields
logger.info('User updated', { 
  userId: user.id,
  fieldsUpdated: ['email', 'phone'],
  requestId: req.id,
});

// Always include context
logger.error('Error occurred', {
  error: err,
  operation: 'update_user',
  userId: user.id,
  requestId: req.id,
});

// Use structured logger
logger.info('Something happened', {
  eventType: 'something',
  requestId: req.id,
});

// Never log passwords/secrets
logger.info('Password reset successful', { 
  userId: user.id,
  requestId: req.id,
  // NO password field
});
```

---

## Monitoring & Alerting

### Log Levels in Production:
- **ERROR**: Critical issues requiring immediate attention
- **WARN**: Issues requiring investigation
- **INFO**: Normal operations (high volume)
- **DEBUG**: Not logged in production

### Alerting Thresholds:
- >100 errors in 5 minutes → Critical alert
- >500 warnings in 5 minutes → Warning alert
- >10 failed logins from same IP → Security alert
- >5 account lockouts in 1 hour → Security alert

---

## Resources

- Logging utility: `backend/src/utils/logger.ts`
- Security logger: `backend/src/services/securityLogger.ts`
- Audit service: `backend/src/services/audit.ts`
- Metrics service: `backend/src/services/loggingMetrics.ts`
- Console audit script: `backend/src/scripts/auditConsoleUsage.ts`
