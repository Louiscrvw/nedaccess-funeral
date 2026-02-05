# Log Analysis Guide

## Overview

Guide for analyzing logs in NedAccess for troubleshooting, security monitoring, and compliance reporting.

---

## Log Locations

### Application Logs

**Staging Server**: `ssh deployer@nedaccess.today-ww.net`

**PM2 Logs**:
```bash
# Backend application logs
pm2 logs backend-staging --lines 100

# Real-time log streaming
pm2 logs backend-staging --lines 0

# Error logs only
pm2 logs backend-staging --err --lines 50

# Specific time window (via grep)
pm2 logs backend-staging --lines 1000 | grep "2026-01-29"
```

**Log Files**:
- `/home/deployer/.pm2/logs/backend-staging-out.log` (stdout)
- `/home/deployer/.pm2/logs/backend-staging-error.log` (stderr)

### Database Logs

**Audit Logs**: `verifytoday_logs` database → `audit_log` table
**Document Access**: `nedaccess` database → `document_access_logs` table
**Data Access Summary**: `nedaccess` database → `data_access_summary` table

---

## Log Formats

### Structured Application Logs (JSON)

```json
{
  "ts": "2026-01-29T10:30:15.123Z",
  "level": "error",
  "message": "Database query failed",
  "sql": "SELECT * FROM users WHERE...",
  "error": {
    "name": "QueryFailedError",
    "message": "Connection timeout",
    "code": "ETIMEOUT"
  },
  "requestId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "userId": "42"
}
```

### Request Logs

```json
{
  "ts": "2026-01-29T10:30:15.000Z",
  "phase": "end",
  "method": "POST",
  "path": "/auth/login",
  "status": 200,
  "durationMs": 145.67,
  "userId": "42",
  "apiKey": null,
  "ip": "192.168.1.1"
}
```

### Security Event Logs

```json
{
  "ts": "2026-01-29T10:30:15.000Z",
  "level": "security",
  "message": "SECURITY_EVENT: auth.login.failed",
  "userId": "42",
  "ip": "192.168.1.1",
  "requestId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "reason": "invalid_password",
  "path": "/auth/login",
  "metadata": {
    "failedAttempts": 3
  }
}
```

---

## Common Analysis Tasks

### 1. Trace a Request End-to-End

**Use Case**: User reports error, you have request ID from response headers

```bash
# Get request ID from user/frontend logs
REQUEST_ID="a1b2c3d4-e5f6-7890-abcd-ef1234567890"

# Search all logs for this request
ssh deployer@nedaccess.today-ww.net "pm2 logs backend-staging --lines 5000 | grep '$REQUEST_ID'"

# Or query audit log
SELECT * FROM audit_log 
WHERE meta LIKE '%$REQUEST_ID%'
ORDER BY created_at
```

**What to look for**:
- Request start log
- Any errors during processing
- Database query failures
- External service calls
- Request end log with status

---

### 2. Investigate Failed Login

**Use Case**: User reports cannot log in

```sql
-- Find recent failed logins for user
SELECT 
  action,
  ip,
  meta,
  created_at
FROM audit_log
WHERE actor_id = @user_email
  AND action LIKE 'auth.%'
  AND created_at > DATEADD(hour, -24, GETUTCDATE())
ORDER BY created_at DESC

-- Check if account is locked
SELECT 
  failed_login_attempts,
  failed_login_window_start,
  locked_until
FROM users
WHERE email = @user_email
```

**Common Causes**:
- Wrong password (reason: 'invalid_password')
- Account locked (reason: 'login_attempt_while_locked')
- Email not verified (check `email_verified_at`)
- Rate limit (action: 'rate_limit.exceeded')

---

### 3. Analyze Security Incident

**Use Case**: Multiple failed logins detected

```sql
-- Failed logins by IP
SELECT 
  ip,
  COUNT(*) as attempts,
  MIN(created_at) as first_attempt,
  MAX(created_at) as last_attempt,
  COUNT(DISTINCT JSON_VALUE(meta, '$.email')) as unique_emails
FROM audit_log
WHERE action = 'auth.login.failed'
  AND created_at > DATEADD(hour, -24, GETUTCDATE())
GROUP BY ip
HAVING COUNT(*) > 10
ORDER BY COUNT(*) DESC

-- Check if single user or spray attack
SELECT 
  JSON_VALUE(meta, '$.email') as targeted_email,
  COUNT(*) as attempts,
  COUNT(DISTINCT ip) as unique_ips
FROM audit_log
WHERE action = 'auth.login.failed'
  AND created_at > DATEADD(hour, -1, GETUTCDATE())
GROUP BY JSON_VALUE(meta, '$.email')
HAVING COUNT(*) > 5
```

**Response**:
- Single user, single IP: Forgotten password
- Single user, multiple IPs: Targeted attack
- Multiple users, single IP: Credential stuffing
- Multiple users, multiple IPs: Password spray

---

### 4. Check Document Access for User

**Use Case**: User exercises GDPR right of access

```sql
-- Get all document access
SELECT 
  action,
  resource_type,
  resource_id,
  created_at,
  ip
FROM audit_log
WHERE resource_id = @user_id
  AND (action LIKE '%document.view%' OR action LIKE '%document.download%')
ORDER BY created_at DESC

-- Get summary
SELECT 
  resource_type,
  SUM(view_count) as total_views,
  SUM(download_count) as total_downloads
FROM data_access_summary
WHERE user_id = @user_id
GROUP BY resource_type
```

---

### 5. Troubleshoot Production Error

**Use Case**: Staging site showing errors

**Steps**:

1. **Check PM2 status**:
```bash
ssh deployer@nedaccess.today-ww.net "pm2 status"
```

2. **Check recent errors**:
```bash
ssh deployer@nedaccess.today-ww.net "pm2 logs backend-staging --err --lines 50"
```

3. **Look for patterns**:
```bash
# Database timeouts
pm2 logs backend-staging | grep -i timeout

# Query failures
pm2 logs backend-staging | grep "Database query failed"

# External service failures
pm2 logs backend-staging | grep -i "aws\|textract\|sendgrid"
```

4. **Check specific request**:
```bash
# If you have correlation ID
pm2 logs backend-staging --lines 2000 | grep "a1b2c3d4"
```

---

### 6. Monitor Performance

**Use Case**: Check if API is slow

```bash
# High-duration requests
ssh deployer@nedaccess.today-ww.net "pm2 logs backend-staging --lines 500 | grep 'durationMs' | grep -E 'durationMs\":[5-9][0-9]{3}|durationMs\":[0-9]{5}'"

# Parse to JSON and analyze (local)
pm2 logs backend-staging --lines 1000 | grep '"phase":"end"' > requests.jsonl

# Count by endpoint
grep -o '"path":"[^"]*"' requests.jsonl | sort | uniq -c | sort -rn
```

---

### 7. Audit Compliance Check

**Use Case**: Monthly compliance review

```sql
-- Check audit log completeness
SELECT 
  action,
  COUNT(*) as count,
  MIN(created_at) as first_occurrence,
  MAX(created_at) as last_occurrence
FROM audit_log
WHERE created_at > DATEADD(day, -30, GETUTCDATE())
GROUP BY action
ORDER BY COUNT(*) DESC

-- Verify sensitive data access is logged
SELECT COUNT(*) as kyc_document_views
FROM audit_log
WHERE action = 'kyc.document.view'
  AND created_at > DATEADD(day, -30, GETUTCDATE())

-- Should be > 0 if KYC documents are being accessed
```

---

## Log Analysis Tools

### jq (JSON Processing)

**Install**: `brew install jq` (Mac) or `choco install jq` (Windows)

**Examples**:

```bash
# Extract all error messages
pm2 logs backend-staging --lines 1000 --json | jq -r '.message' | grep error

# Count by log level
pm2 logs backend-staging --json | jq -r '.level' | sort | uniq -c

# Find requests slower than 1 second
pm2 logs backend-staging --json | jq 'select(.durationMs > 1000)'
```

### grep patterns

```bash
# Find all 500 errors
pm2 logs backend-staging | grep '"status":500'

# Find specific user activity
pm2 logs backend-staging | grep '"userId":"42"'

# Find correlation ID
pm2 logs backend-staging | grep 'a1b2c3d4-e5f6'

# Find security events
pm2 logs backend-staging | grep SECURITY_EVENT
```

---

## Performance Analysis

### Slow Endpoint Detection

```bash
# Get all request end logs with duration
ssh deployer@nedaccess.today-ww.net "pm2 logs backend-staging --lines 2000 | grep '\"phase\":\"end\"' > /tmp/requests.jsonl"

# Download and analyze locally
scp deployer@nedaccess.today-ww.net:/tmp/requests.jsonl .

# Parse with jq
cat requests.jsonl | jq -r '[.path, .durationMs] | @csv' | sort -t, -k2 -rn | head -20
```

### Database Query Analysis

```bash
# Find slow queries
pm2 logs backend-staging | grep "Database query failed" | grep -o '"sql":"[^"]*"' | sort | uniq -c

# Count query errors
pm2 logs backend-staging | grep "Database query failed" | wc -l
```

---

## Alerting Setup (Future)

### Recommended Alerts

1. **High Error Rate**:
   - Condition: >100 errors in 5 minutes
   - Action: Alert DevOps team
   - Log: `logger.error('High error rate detected')`

2. **Failed Login Spike**:
   - Condition: >50 failed logins in 10 minutes
   - Action: Alert security team
   - Query: Count `auth.login.failed` events

3. **Account Lockout Spike**:
   - Condition: >10 lockouts in 1 hour
   - Action: Investigate potential attack
   - Query: Count `account.locked` events

4. **Privilege Escalation**:
   - Condition: Any occurrence
   - Action: Immediate security team alert
   - Query: Any `authz.privilege_escalation` event

---

## Useful SQL Queries

### User Activity Timeline

```sql
SELECT 
  created_at,
  action,
  resource_type,
  resource_id,
  ip,
  meta
FROM audit_log
WHERE actor_id = @user_id
  AND created_at BETWEEN @date_from AND @date_to
ORDER BY created_at DESC
```

### Application Audit Trail

```sql
SELECT 
  al.created_at,
  al.action,
  al.actor_id,
  u.email as actor_email,
  al.ip,
  al.meta
FROM audit_log al
LEFT JOIN users u ON u.id = TRY_CAST(al.actor_id AS BIGINT)
WHERE al.application_id = @application_id
ORDER BY al.created_at ASC
```

### Failed Operations by User

```sql
SELECT 
  action,
  COUNT(*) as failures,
  MAX(created_at) as last_failure
FROM audit_log
WHERE actor_id = @user_id
  AND (action LIKE '%.failed' OR action LIKE 'auth.login.failed')
GROUP BY action
ORDER BY COUNT(*) DESC
```

### Most Active Users

```sql
SELECT 
  actor_id,
  COUNT(*) as action_count,
  MIN(created_at) as first_action,
  MAX(created_at) as last_action
FROM audit_log
WHERE created_at > DATEADD(day, -7, GETUTCDATE())
GROUP BY actor_id
ORDER BY COUNT(*) DESC
LIMIT 20
```

---

## Troubleshooting Checklist

### User Can't Login

- [ ] Check failed login logs (`auth.login.failed`)
- [ ] Check if account locked (`account.locked`)
- [ ] Check if email verified (`users.email_verified_at`)
- [ ] Check rate limiting logs (`rate_limit.exceeded`)
- [ ] Verify password reset emails sent
- [ ] Check PM2 logs for auth service errors

### Application Not Submitting

- [ ] Check application logs for errors
- [ ] Check workflow transition logs
- [ ] Check database query logs
- [ ] Verify user has required permissions
- [ ] Check correlation ID for full trace

### Document Access Issues

- [ ] Check document access logs
- [ ] Verify ownership in applications table
- [ ] Check S3 errors (if using S3 storage)
- [ ] Verify file_content exists (blob storage)
- [ ] Check authorization logs (`authz.forbidden`)

### Performance Issues

- [ ] Check request duration logs
- [ ] Identify slow endpoints
- [ ] Check database query logs for timeouts
- [ ] Monitor error rate
- [ ] Check external service latency (AWS, email)

---

## Log Correlation

### Using Request IDs

Every request has a correlation ID in `req.id`. This ID appears in:
1. Response headers (`X-Correlation-ID`, `X-Request-ID`)
2. All application logs (`requestId` field)
3. All audit logs (`meta.requestId` field)
4. Error logs

**Tracing a Request**:

1. Get ID from frontend/user:
   - Check network tab in browser DevTools
   - Look for `X-Correlation-ID` response header

2. Search backend logs:
```bash
REQUEST_ID="abc123..."
pm2 logs backend-staging --lines 5000 | grep "$REQUEST_ID"
```

3. Search database:
```sql
SELECT * FROM audit_log
WHERE meta LIKE '%"requestId":"abc123%'
```

---

## Related Documentation

- [Logging Standards](./LOGGING_STANDARDS.md)
- [Security Events Catalog](./SECURITY_EVENTS.md)
- [Audit Compliance](./AUDIT_COMPLIANCE.md)
- [Debugging & Troubleshooting](../.cursor/rules/04-debugging-and-troubleshooting.mdc)
