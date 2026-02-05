# Security Events Catalog

Complete reference of all security events logged by the NedAccess system.

## Event Categories

1. [Authentication Events](#authentication-events)
2. [Authorization Events](#authorization-events)
3. [Account Security Events](#account-security-events)
4. [Token Management Events](#token-management-events)
5. [Rate Limiting Events](#rate-limiting-events)
6. [Suspicious Activity Events](#suspicious-activity-events)

---

## Authentication Events

### LOGIN_FAILED (`auth.login.failed`)

**Description**: User failed to log in

**Triggers**:
- User not found
- Invalid password
- Email not verified

**Context**:
```typescript
{
  userId?: string,        // If user exists
  email: string,          // Attempted email (redacted in logs)
  ip: string,            // Client IP
  requestId: string,     // Correlation ID
  reason: string,        // 'user_not_found' | 'invalid_password' | 'email_not_verified'
  path: string,
  method: string
}
```

**Severity**: Medium

**Response**: Monitor for brute force attacks (>10 failures from same IP)

---

### LOGIN_SUCCESS (`auth.login.success`)

**Description**: User successfully logged in

**Triggers**:
- Valid credentials provided
- Email verified
- Account not locked

**Context**:
```typescript
{
  userId: string,
  ip: string,
  requestId: string,
  authSource: 'local' | 'paytoday',
  path: string
}
```

**Severity**: Low

**Response**: Track for unusual access patterns (login from new location/device)

---

### LOGOUT (`auth.logout`)

**Description**: User logged out

**Context**:
```typescript
{
  userId: string,
  ip: string,
  requestId: string
}
```

**Severity**: Low

---

## Authorization Events

### UNAUTHORIZED_ACCESS (`authz.unauthorized`)

**Description**: Request made without valid authentication

**Triggers**:
- No token provided
- Invalid token
- Expired token

**Context**:
```typescript
{
  ip: string,
  path: string,
  method: string,
  requestId: string,
  reason: 'no_token' | 'invalid_token' | 'expired_token'
}
```

**Severity**: Medium

**Response**: Monitor for API abuse or token theft

---

### FORBIDDEN_ACCESS (`authz.forbidden`)

**Description**: Authenticated user lacks permission for resource

**Triggers**:
- Insufficient role
- Not resource owner
- Missing required permission

**Context**:
```typescript
{
  userId: string,
  ip: string,
  path: string,
  method: string,
  requestId: string,
  reason: string,
  metadata: {
    userRoles?: string[],
    requiredRoles?: string[],
    resourceType?: string,
    resourceId?: string
  }
}
```

**Severity**: Medium-High

**Response**: Investigate privilege escalation attempts

---

### PRIVILEGE_ESCALATION (`authz.privilege_escalation`)

**Description**: Attempt to register/assign unauthorized role

**Triggers**:
- User attempts to register as admin/agent/ops without token
- User attempts to escalate their own role

**Context**:
```typescript
{
  userId?: string,
  ip: string,
  requestId: string,
  reason: string,
  metadata: {
    attemptedRole: string,
    severity: 'critical'
  }
}
```

**Severity**: Critical

**Response**: Immediate investigation required

---

## Account Security Events

### ACCOUNT_LOCKED (`account.locked`)

**Description**: Account locked due to failed login attempts

**Triggers**:
- 5 failed login attempts within 15 minutes

**Context**:
```typescript
{
  userId: string,
  email: string,
  ip: string,
  requestId: string,
  reason: 'max_failed_attempts_exceeded',
  metadata: {
    failedAttempts: number,
    lockoutExpiresAt: string, // ISO timestamp
    lockoutDurationMinutes: 15
  }
}
```

**Severity**: High

**Response**: Send lockout notification email to user

---

### PASSWORD_RESET_REQUESTED (`account.password_reset.requested`)

**Description**: User requested password reset

**Context**:
```typescript
{
  userId: string,
  email: string,
  ip: string,
  requestId: string
}
```

**Severity**: Low

**Response**: Normal operation, monitor for abuse

---

### PASSWORD_RESET_CONFIRMED (`account.password_reset.confirmed`)

**Description**: User completed password reset

**Context**:
```typescript
{
  userId: string,
  ip: string,
  requestId: string
}
```

**Severity**: Low

**Response**: Normal operation

---

### PASSWORD_CHANGED (`account.password.changed`)

**Description**: User changed password while logged in

**Context**:
```typescript
{
  userId: string,
  ip: string,
  requestId: string
}
```

**Severity**: Low

**Response**: Send confirmation email

---

## Token Management Events

### TOKEN_REVOKED (`token.revoked`)

**Description**: Access token manually revoked (logout)

**Context**:
```typescript
{
  userId: string,
  ip: string,
  requestId: string
}
```

**Severity**: Low

---

### TOKEN_EXPIRED (`token.expired`)

**Description**: User attempted to use expired token

**Context**:
```typescript
{
  userId: string,
  ip: string,
  requestId: string,
  reason: 'absolute_timeout' | 'token_ttl_expired'
}
```

**Severity**: Low

**Response**: Normal expiration, user will refresh

---

### INVALID_TOKEN (`token.invalid`)

**Description**: Invalid/malformed token provided

**Context**:
```typescript
{
  ip: string,
  requestId: string,
  reason: string
}
```

**Severity**: Medium

**Response**: Monitor for token tampering attempts

---

### TOKEN_REFRESH_FAILED (`token.refresh.failed`)

**Description**: Failed to refresh access token

**Triggers**:
- No refresh token
- Invalid refresh token
- Expired refresh token

**Context**:
```typescript
{
  ip: string,
  requestId: string,
  reason: 'no_refresh_token' | 'invalid_token' | 'expired_token'
}
```

**Severity**: Low-Medium

---

## Rate Limiting Events

### RATE_LIMIT_EXCEEDED (`rate_limit.exceeded`)

**Description**: Rate limit exceeded for operation

**Triggers**:
- Too many login attempts
- Too many API requests
- Too many password reset requests

**Context**:
```typescript
{
  email?: string,
  ip: string,
  requestId: string,
  reason: string, // 'login_rate_limit' | 'api_rate_limit'
  path: string,
  method: string
}
```

**Severity**: Medium

**Response**: Monitor for DoS attacks or automated tools

---

## Suspicious Activity Events

### MULTIPLE_FAILED_LOGINS (`suspicious.multiple_failed_logins`)

**Description**: Multiple failed logins detected

**Triggers**:
- >10 failed logins from same IP in short period
- Pattern of failed logins across multiple accounts

**Context**:
```typescript
{
  email?: string,
  ip: string,
  requestId: string,
  reason: 'potential_brute_force',
  metadata: {
    attemptCount: number,
    timeWindow: string
  }
}
```

**Severity**: High

**Response**: Consider IP blocking, alert security team

---

### UNUSUAL_ACCESS_PATTERN (`suspicious.unusual_access`)

**Description**: Unusual access pattern detected

**Triggers**:
- Login from unusual location
- High-volume data access
- Access to many different resources rapidly

**Context**:
```typescript
{
  userId: string,
  ip: string,
  requestId: string,
  reason: string,
  metadata: Record<string, any>
}
```

**Severity**: Medium-High

**Response**: Alert user and security team

---

## Monitoring & Response

### Real-Time Monitoring

**Critical Events** (respond immediately):
- `PRIVILEGE_ESCALATION`
- `MULTIPLE_FAILED_LOGINS`
- `UNUSUAL_ACCESS_PATTERN`

**High Priority** (respond within 1 hour):
- `ACCOUNT_LOCKED`
- `FORBIDDEN_ACCESS` (repeated attempts)
- `RATE_LIMIT_EXCEEDED` (from single IP)

**Medium Priority** (review daily):
- `LOGIN_FAILED` (patterns)
- `UNAUTHORIZED_ACCESS`
- `TOKEN_REFRESH_FAILED`

### Analytics Queries

**Failed logins by IP**:
```sql
SELECT 
  ip,
  COUNT(*) as attempts,
  MIN(created_at) as first_attempt,
  MAX(created_at) as last_attempt
FROM audit_log
WHERE action = 'auth.login.failed'
  AND created_at > DATEADD(hour, -24, GETUTCDATE())
GROUP BY ip
HAVING COUNT(*) > 10
ORDER BY COUNT(*) DESC
```

**Privilege escalation attempts**:
```sql
SELECT 
  actor_id,
  ip,
  meta,
  created_at
FROM audit_log
WHERE action = 'authz.privilege_escalation'
  AND created_at > DATEADD(day, -7, GETUTCDATE())
ORDER BY created_at DESC
```

---

## API Endpoints

### View Security Events

**Endpoint**: `GET /admin/security-events`

**Query Parameters**:
- `eventType` - Filter by event type
- `userId` - Filter by user
- `dateFrom` - Start date (ISO 8601)
- `dateTo` - End date (ISO 8601)
- `page` - Page number (default: 1)
- `limit` - Results per page (default: 50, max: 100)

**Response**:
```json
{
  "events": [
    {
      "id": "123",
      "actorId": "42",
      "action": "auth.login.failed",
      "resourceType": "security",
      "resourceId": "42",
      "ip": "192.168.1.1",
      "meta": { "reason": "invalid_password" },
      "createdAt": "2026-01-29T10:30:00Z"
    }
  ],
  "page": 1,
  "limit": 50,
  "total": 150,
  "pages": 3
}
```

### Security Event Summary

**Endpoint**: `GET /admin/security-events/summary`

**Query Parameters**:
- `dateFrom` - Start date
- `dateTo` - End date

**Response**:
```json
{
  "summary": [
    {
      "eventType": "auth.login.failed",
      "count": 45,
      "uniqueUsers": 12,
      "lastOccurrence": "2026-01-29T15:45:00Z"
    }
  ]
}
```

---

## Incident Response Playbook

### High Failed Login Rate

1. Query failed logins by IP
2. Check if concentrated on specific users
3. Consider temporary IP blocks
4. Alert affected users
5. Review for password spray attacks

### Privilege Escalation Attempt

1. IMMEDIATE: Verify user account integrity
2. Review recent user actions
3. Check for other compromised accounts
4. Force password reset if needed
5. Alert security team

### Account Lockout Spike

1. Check if legitimate (forgotten passwords)
2. Review IP patterns
3. Check for distributed attack
4. Consider temporary lockout adjustments
5. Alert users via email

---

## Retention Policy

- **Security Events**: 1 year minimum (compliance)
- **Audit Logs**: 7 years (financial compliance)
- **Access Logs**: 1 year (GDPR)
- **Error Logs**: 90 days

---

## Related Documentation

- [Logging Standards](./LOGGING_STANDARDS.md)
- [Audit Compliance](./AUDIT_COMPLIANCE.md)
- [Log Analysis Guide](./LOG_ANALYSIS.md)
