# Monitoring, Audit & Logging

## Overview

Comprehensive monitoring, audit logging, and observability are critical for security, compliance, and operational excellence. This document covers all logging mechanisms, security event tracking, and monitoring systems in NedAccess.

## Table of Contents

1. [Security Event Logging](#security-event-logging)
2. [Audit Trail](#audit-trail)
3. [Request Logging](#request-logging)
4. [Error Handling & Logging](#error-handling--logging)
5. [Correlation IDs](#correlation-ids)
6. [Log Management](#log-management)
7. [Monitoring & Alerting](#monitoring--alerting)
8. [Compliance & Reporting](#compliance--reporting)

---

## Security Event Logging

### Location

`backend/src/services/securityLogger.ts`

### Purpose

Log all security-relevant events for:
- Incident response
- Forensic analysis
- Compliance auditing
- Threat detection
- Behavioral analytics

### Event Types

```typescript
type SecurityEventType =
  // Authentication
  | 'LOGIN_FAILED'
  | 'LOGIN_SUCCESS'
  | 'LOGOUT'
  | 'PASSWORD_CHANGED'
  | 'PASSWORD_RESET_REQUESTED'
  | 'PASSWORD_RESET_COMPLETED'
  | 'EMAIL_VERIFIED'
  | 'OTP_GENERATED'
  | 'OTP_VERIFIED'
  | 'OTP_FAILED'
  
  // Authorization
  | 'UNAUTHORIZED_ACCESS'
  | 'FORBIDDEN_ACCESS'
  | 'PRIVILEGE_ESCALATION'
  | 'ROLE_CHANGED'
  
  // Account Security
  | 'ACCOUNT_LOCKED'
  | 'ACCOUNT_UNLOCKED'
  | 'ACCOUNT_DELETED'
  | 'ACCOUNT_CREATED'
  
  // Token Management
  | 'TOKEN_REVOKED'
  | 'TOKEN_EXPIRED'
  | 'TOKEN_REFRESH'
  
  // Rate Limiting
  | 'RATE_LIMIT_EXCEEDED'
  
  // Data Access
  | 'PII_ACCESS'
  | 'DOCUMENT_DOWNLOADED'
  | 'DOCUMENT_UPLOADED'
  | 'APPLICATION_VIEWED'
  | 'APPLICATION_EDITED'
  
  // Product Access
  | 'PRODUCT_ACCESS_GRANTED'
  | 'PRODUCT_ACCESS_REVOKED'
  
  // API Keys
  | 'API_KEY_CREATED'
  | 'API_KEY_REVOKED'
  | 'API_KEY_USED'
  
  // File Security
  | 'MALICIOUS_FILE_BLOCKED'
  | 'VIRUS_DETECTED'
  
  // CSRF & Security
  | 'CSRF_VIOLATION'
  | 'CORS_REJECTION'
  | 'CSP_VIOLATION'
  
  // Suspicious Activity
  | 'MULTIPLE_FAILED_LOGINS'
  | 'IP_CHANGE_DETECTED'
  | 'SESSION_HIJACKING_SUSPECTED';
```

### Implementation

```typescript
import { logger } from '../config/logger';
import { AppDataSource } from '../config/typeorm.ops';

interface SecurityEventContext {
  userId?: number;
  ip?: string;
  userAgent?: string;
  path?: string;
  method?: string;
  reason?: string;
  metadata?: Record<string, any>;
}

export async function logSecurityEvent(
  eventType: SecurityEventType,
  context: SecurityEventContext
): Promise<void> {
  try {
    // Log to structured logger (console/file)
    logger.security({
      event: eventType,
      timestamp: new Date().toISOString(),
      ...context
    });
    
    // Persist to database (audit_log table)
    await AppDataSource.query(
      `INSERT INTO audit_log (
        event_type,
        user_id,
        ip_address,
        user_agent,
        path,
        method,
        reason,
        metadata,
        created_at
      ) VALUES (@0, @1, @2, @3, @4, @5, @6, @7, GETDATE())`,
      [
        eventType,
        context.userId || null,
        context.ip || null,
        context.userAgent || null,
        context.path || null,
        context.method || null,
        context.reason || null,
        JSON.stringify(context.metadata || {})
      ]
    );
    
    // Send alerts for critical events
    if (isCriticalEvent(eventType)) {
      await sendSecurityAlert(eventType, context);
    }
  } catch (error) {
    // Never let logging failures break the application
    logger.error('Failed to log security event', { 
      error, 
      eventType, 
      context 
    });
  }
}
```

### Usage Examples

#### Login Failure

```typescript
// In auth.ts
try {
  const user = await authenticateUser(email, password);
} catch (error) {
  await logSecurityEvent('LOGIN_FAILED', {
    userId: user?.id,
    ip: req.ip,
    userAgent: req.headers['user-agent'],
    path: req.path,
    method: req.method,
    reason: error.message,
    metadata: { email }
  });
  
  throw error;
}
```

#### Unauthorized Access

```typescript
// In auth.ts middleware
if (!hasPermission) {
  await logSecurityEvent('FORBIDDEN_ACCESS', {
    userId: req.user!.id,
    ip: req.ip,
    path: req.path,
    method: req.method,
    reason: 'Insufficient permissions',
    metadata: {
      requiredRoles: ['admin'],
      userRoles: req.user!.roles
    }
  });
  
  return res.status(403).json({ error: 'forbidden' });
}
```

#### Document Access

```typescript
// In documents route
router.get('/documents/:id', requireAuth, async (req, res) => {
  const document = await getDocument(req.params.id);
  
  await logSecurityEvent('DOCUMENT_DOWNLOADED', {
    userId: req.user!.id,
    ip: req.ip,
    metadata: {
      documentId: document.id,
      documentType: document.type,
      applicationId: document.application_id
    }
  });
  
  res.send(document.file_content);
});
```

### Database Schema

```sql
CREATE TABLE audit_log (
  id INT IDENTITY(1,1) PRIMARY KEY,
  event_type VARCHAR(100) NOT NULL,
  user_id INT NULL,
  ip_address VARCHAR(50),
  user_agent TEXT,
  path VARCHAR(500),
  method VARCHAR(10),
  reason VARCHAR(500),
  metadata TEXT,
  created_at DATETIME2 DEFAULT GETDATE(),
  
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE INDEX idx_audit_log_event_type ON audit_log(event_type);
CREATE INDEX idx_audit_log_user_id ON audit_log(user_id);
CREATE INDEX idx_audit_log_created_at ON audit_log(created_at);
CREATE INDEX idx_audit_log_ip ON audit_log(ip_address);
```

---

## Audit Trail

### Purpose

Maintain immutable record of:
- Who did what
- When it happened
- Where it happened (IP, location)
- Why it happened (reason)
- What changed (before/after values)

### Change Tracking

**Application Changes**:
```typescript
async function updateApplicationAnswers(
  applicationId: number,
  answers: Record<string, any>,
  userId: number,
  reason?: string
): Promise<void> {
  // Fetch current answers
  const current = await getApplicationAnswers(applicationId);
  
  // Identify changes
  const changes = findChanges(current, answers);
  
  // Update answers
  await saveApplicationAnswers(applicationId, answers);
  
  // Log changes
  for (const change of changes) {
    await AppDataSource.query(
      `INSERT INTO application_edit_history (
        application_id,
        field_key,
        old_value,
        new_value,
        edited_by,
        reason,
        edited_at
      ) VALUES (@0, @1, @2, @3, @4, @5, GETDATE())`,
      [
        applicationId,
        change.key,
        JSON.stringify(change.oldValue),
        JSON.stringify(change.newValue),
        userId,
        reason
      ]
    );
  }
  
  // Log security event
  await logSecurityEvent('APPLICATION_EDITED', {
    userId,
    metadata: {
      applicationId,
      changesCount: changes.length,
      reason
    }
  });
}
```

**User Changes**:
```typescript
async function updateUserRoles(
  userId: number,
  newRoles: string[],
  changedBy: number,
  reason: string
): Promise<void> {
  const user = await getUserById(userId);
  const oldRoles = JSON.parse(user.roles);
  
  // Update roles
  await AppDataSource.query(
    'UPDATE users SET roles = @0 WHERE id = @1',
    [JSON.stringify(newRoles), userId]
  );
  
  // Log change
  await logSecurityEvent('ROLE_CHANGED', {
    userId: changedBy,
    metadata: {
      targetUserId: userId,
      oldRoles,
      newRoles,
      reason
    }
  });
}
```

### Audit Schema

```sql
CREATE TABLE application_edit_history (
  id INT IDENTITY(1,1) PRIMARY KEY,
  application_id INT NOT NULL,
  field_key VARCHAR(255) NOT NULL,
  old_value TEXT,
  new_value TEXT,
  edited_by INT NOT NULL,
  reason VARCHAR(500),
  edited_at DATETIME2 DEFAULT GETDATE(),
  
  FOREIGN KEY (application_id) REFERENCES applications(id),
  FOREIGN KEY (edited_by) REFERENCES users(id)
);

CREATE INDEX idx_edit_history_application ON application_edit_history(application_id);
CREATE INDEX idx_edit_history_edited_at ON application_edit_history(edited_at);
```

### Audit Queries

```typescript
// Get audit trail for application
async function getApplicationAuditTrail(
  applicationId: number
): Promise<AuditEntry[]> {
  return await AppDataSource.query(
    `SELECT 
      h.field_key,
      h.old_value,
      h.new_value,
      h.edited_at,
      h.reason,
      u.first_name,
      u.last_name,
      u.email
    FROM application_edit_history h
    JOIN users u ON u.id = h.edited_by
    WHERE h.application_id = @0
    ORDER BY h.edited_at DESC`,
    [applicationId]
  );
}

// Get user activity log
async function getUserActivityLog(
  userId: number,
  startDate: Date,
  endDate: Date
): Promise<SecurityEvent[]> {
  return await AppDataSource.query(
    `SELECT *
    FROM audit_log
    WHERE user_id = @0
      AND created_at BETWEEN @1 AND @2
    ORDER BY created_at DESC`,
    [userId, startDate, endDate]
  );
}
```

---

## Request Logging

### Location

`backend/src/middleware/logger.ts`

### Purpose

Log all HTTP requests for:
- Debugging
- Performance monitoring
- Traffic analysis
- Anomaly detection

### Implementation

```typescript
import morgan from 'morgan';
import { logger } from '../config/logger';

// Custom token for user ID
morgan.token('user-id', (req: any) => {
  return req.user?.id?.toString() || 'anonymous';
});

// Custom format
const format = ':remote-addr - :user-id [:date[clf]] ":method :url HTTP/:http-version" :status :res[content-length] ":referrer" ":user-agent" :response-time ms';

export const requestLogger = morgan(format, {
  stream: {
    write: (message: string) => {
      logger.http(message.trim());
    }
  },
  skip: (req) => {
    // Skip health checks
    return req.path === '/healthz' || req.path === '/readyz';
  }
});

app.use(requestLogger);
```

**Log Output Example**:
```
102.218.213.52 - 123 [06/Feb/2026:10:30:45 +0200] "GET /api/applications/456 HTTP/1.1" 200 1234 "https://nedaccess.today.com.na/applications" "Mozilla/5.0..." 45 ms
```

### Structured Logging

```typescript
// Winston logger configuration
import winston from 'winston';

export const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  transports: [
    new winston.transports.File({
      filename: '/var/log/nedaccess/error.log',
      level: 'error',
      maxsize: 10485760,  // 10MB
      maxFiles: 5
    }),
    new winston.transports.File({
      filename: '/var/log/nedaccess/combined.log',
      maxsize: 10485760,
      maxFiles: 5
    }),
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.simple()
      )
    })
  ]
});

// Log levels: error, warn, info, http, debug
```

### Sensitive Data Redaction

```typescript
function redactSensitiveData(data: any): any {
  const sensitiveFields = [
    'password',
    'password_hash',
    'token',
    'accessToken',
    'refreshToken',
    'api_key',
    'secret',
    'credit_card',
    'cvv'
  ];
  
  if (typeof data !== 'object' || data === null) {
    return data;
  }
  
  const redacted = { ...data };
  
  for (const [key, value] of Object.entries(redacted)) {
    if (sensitiveFields.some(field => key.toLowerCase().includes(field))) {
      redacted[key] = '[REDACTED]';
    } else if (typeof value === 'object') {
      redacted[key] = redactSensitiveData(value);
    }
  }
  
  return redacted;
}

// Usage
logger.info('User login', redactSensitiveData({ 
  email: 'user@example.com',
  password: 'secret123'  // Will be [REDACTED]
}));
```

---

## Error Handling & Logging

### Location

`backend/src/middleware/error.ts`

### Purpose

- Centralized error handling
- Prevent stack trace leakage
- Log all errors
- Consistent error responses

### Implementation

```typescript
export function errorHandler(
  err: Error | ApiError,
  req: Request,
  res: Response,
  next: NextFunction
): void {
  // Extract error details
  const statusCode = (err as ApiError).statusCode || 500;
  const message = err.message || 'Internal server error';
  const code = (err as ApiError).code || 'INTERNAL_ERROR';
  
  // Log error
  logger.error('Request error', {
    error: {
      message,
      code,
      statusCode,
      stack: err.stack
    },
    request: {
      method: req.method,
      path: req.path,
      query: req.query,
      params: req.params,
      body: redactSensitiveData(req.body),
      userId: req.user?.id,
      ip: req.ip,
      userAgent: req.headers['user-agent']
    }
  });
  
  // Log security event for suspicious errors
  if (statusCode === 401 || statusCode === 403) {
    logSecurityEvent(
      statusCode === 401 ? 'UNAUTHORIZED_ACCESS' : 'FORBIDDEN_ACCESS',
      {
        userId: req.user?.id,
        ip: req.ip,
        path: req.path,
        method: req.method,
        reason: message
      }
    );
  }
  
  // Send error response
  const response: ErrorResponse = {
    error: code,
    message: process.env.NODE_ENV === 'production'
      ? message
      : message,  // In dev, could include more details
  };
  
  // Never send stack trace in production
  if (process.env.NODE_ENV !== 'production') {
    response.stack = err.stack;
  }
  
  res.status(statusCode).json(response);
}

app.use(errorHandler);
```

### Custom Error Classes

```typescript
export class ApiError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export class NotFoundError extends ApiError {
  constructor(resource: string) {
    super(404, 'NOT_FOUND', `${resource} not found`);
  }
}

export class UnauthorizedError extends ApiError {
  constructor(message = 'Unauthorized') {
    super(401, 'UNAUTHORIZED', message);
  }
}

export class ForbiddenError extends ApiError {
  constructor(message = 'Forbidden') {
    super(403, 'FORBIDDEN', message);
  }
}

export class ValidationError extends ApiError {
  constructor(message: string, public errors?: any) {
    super(400, 'VALIDATION_ERROR', message);
  }
}

// Usage
if (!user) {
  throw new NotFoundError('User');
}

if (!hasPermission) {
  throw new ForbiddenError('You do not have access to this resource');
}
```

---

## Correlation IDs

### Location

`backend/src/middleware/correlationId.ts`

### Purpose

- Trace requests across services
- Link related log entries
- Debugging distributed systems
- Request-response correlation

### Implementation

```typescript
import { v4 as uuidv4 } from 'uuid';

export function correlationId(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  // Generate or use existing correlation ID
  const correlationId = req.headers['x-correlation-id'] as string || uuidv4();
  
  // Attach to request
  req.correlationId = correlationId;
  
  // Add to response headers
  res.setHeader('X-Correlation-ID', correlationId);
  
  // Add to logger context
  logger.defaultMeta = { correlationId };
  
  next();
}

app.use(correlationId);
```

### Usage in Logs

```typescript
logger.info('Processing payment', {
  correlationId: req.correlationId,
  applicationId: 123,
  amount: 1000
});

// Later in another service/function
logger.info('Payment completed', {
  correlationId: req.correlationId,
  transactionId: 'TX123'
});

// Both logs linked by correlation ID
```

### Tracing Across Services

```typescript
// When calling external service
const response = await axios.post(externalServiceUrl, data, {
  headers: {
    'X-Correlation-ID': req.correlationId
  }
});

// External service can log with same correlation ID
```

---

## Log Management

### Log Rotation

**PM2 Log Rotate**:
```bash
pm2 install pm2-logrotate

pm2 set pm2-logrotate:max_size 10M
pm2 set pm2-logrotate:retain 30
pm2 set pm2-logrotate:compress true
pm2 set pm2-logrotate:dateFormat YYYY-MM-DD_HH-mm-ss
```

**Logrotate (System)**:
```
# /etc/logrotate.d/nedaccess
/var/log/nedaccess/*.log {
  daily
  rotate 30
  compress
  delaycompress
  notifempty
  create 0640 deployer deployer
  sharedscripts
  postrotate
    systemctl reload nginx
  endscript
}
```

### Log Retention

**Policy**:
- Application logs: 30 days
- Security audit logs: 365 days
- Error logs: 90 days
- Access logs: 30 days

**Archival**:
```typescript
async function archiveOldLogs(): Promise<void> {
  // Archive logs older than retention period
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - 365);
  
  // Export to S3
  const logs = await AppDataSource.query(
    'SELECT * FROM audit_log WHERE created_at < @0',
    [cutoffDate]
  );
  
  await uploadToS3('audit-archive', logs);
  
  // Delete from database
  await AppDataSource.query(
    'DELETE FROM audit_log WHERE created_at < @0',
    [cutoffDate]
  );
}

// Run monthly
schedule.scheduleJob('0 0 1 * *', archiveOldLogs);
```

---

## Monitoring & Alerting

### Health Checks

```typescript
router.get('/healthz', async (req, res) => {
  try {
    // Check database connection
    await AppDataSource.query('SELECT 1');
    
    res.status(200).json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime: process.uptime()
    });
  } catch (error) {
    res.status(503).json({
      status: 'error',
      error: 'Database connection failed'
    });
  }
});

router.get('/readyz', async (req, res) => {
  // More comprehensive readiness check
  const checks = {
    database: false,
    redis: false,
    storage: false
  };
  
  try {
    await AppDataSource.query('SELECT 1');
    checks.database = true;
  } catch (e) {}
  
  // ... other checks
  
  const ready = Object.values(checks).every(v => v);
  
  res.status(ready ? 200 : 503).json({
    status: ready ? 'ready' : 'not_ready',
    checks
  });
});
```

### Metrics

```typescript
import promClient from 'prom-client';

// Register metrics
const register = new promClient.Registry();

// HTTP request duration
const httpRequestDuration = new promClient.Histogram({
  name: 'http_request_duration_seconds',
  help: 'Duration of HTTP requests in seconds',
  labelNames: ['method', 'route', 'status_code']
});

register.registerMetric(httpRequestDuration);

// Middleware to collect metrics
app.use((req, res, next) => {
  const start = Date.now();
  
  res.on('finish', () => {
    const duration = (Date.now() - start) / 1000;
    httpRequestDuration
      .labels(req.method, req.route?.path || req.path, res.statusCode.toString())
      .observe(duration);
  });
  
  next();
});

// Metrics endpoint
router.get('/metrics', async (req, res) => {
  res.set('Content-Type', register.contentType);
  res.send(await register.metrics());
});
```

### Alerting

```typescript
async function sendSecurityAlert(
  eventType: SecurityEventType,
  context: SecurityEventContext
): Promise<void> {
  // Check if event is critical
  const criticalEvents = [
    'ACCOUNT_LOCKED',
    'PRIVILEGE_ESCALATION',
    'MALICIOUS_FILE_BLOCKED',
    'VIRUS_DETECTED',
    'MULTIPLE_FAILED_LOGINS'
  ];
  
  if (!criticalEvents.includes(eventType)) {
    return;
  }
  
  // Send email alert
  await sendEmail({
    to: process.env.SECURITY_ALERT_EMAIL!,
    subject: `Security Alert: ${eventType}`,
    body: `
      Event: ${eventType}
      User ID: ${context.userId}
      IP: ${context.ip}
      Time: ${new Date().toISOString()}
      Reason: ${context.reason}
    `
  });
  
  // Send Slack notification (if configured)
  if (process.env.SLACK_WEBHOOK_URL) {
    await axios.post(process.env.SLACK_WEBHOOK_URL, {
      text: `🚨 Security Alert: ${eventType}`,
      attachments: [{
        color: 'danger',
        fields: [
          { title: 'User ID', value: context.userId?.toString() },
          { title: 'IP', value: context.ip },
          { title: 'Reason', value: context.reason }
        ]
      }]
    });
  }
}
```

---

## Compliance & Reporting

### GDPR/POPIA Compliance

**Data Access Log**:
```typescript
async function logDataAccess(
  userId: number,
  dataType: string,
  dataId: number,
  accessedBy: number
): Promise<void> {
  await logSecurityEvent('PII_ACCESS', {
    userId: accessedBy,
    metadata: {
      targetUserId: userId,
      dataType,
      dataId
    }
  });
}
```

**Data Export**:
```typescript
async function exportUserData(userId: number): Promise<any> {
  // Export all user data
  const data = {
    profile: await getUserProfile(userId),
    applications: await getUserApplications(userId),
    documents: await getUserDocuments(userId),
    auditLog: await getUserActivityLog(userId, ...)
  };
  
  await logSecurityEvent('DATA_EXPORT', {
    userId,
    metadata: { requestedBy: userId }
  });
  
  return data;
}
```

### Audit Reports

```typescript
async function generateAuditReport(
  startDate: Date,
  endDate: Date
): Promise<AuditReport> {
  const events = await AppDataSource.query(
    `SELECT 
      event_type,
      COUNT(*) as count
    FROM audit_log
    WHERE created_at BETWEEN @0 AND @1
    GROUP BY event_type
    ORDER BY count DESC`,
    [startDate, endDate]
  );
  
  const failedLogins = events.find(e => e.event_type === 'LOGIN_FAILED')?.count || 0;
  const successfulLogins = events.find(e => e.event_type === 'LOGIN_SUCCESS')?.count || 0;
  const accountLockouts = events.find(e => e.event_type === 'ACCOUNT_LOCKED')?.count || 0;
  
  return {
    period: { start: startDate, end: endDate },
    summary: {
      totalEvents: events.reduce((sum, e) => sum + e.count, 0),
      failedLogins,
      successfulLogins,
      accountLockouts
    },
    eventBreakdown: events
  };
}
```

---

## Monitoring Checklist

- [x] Security event logging
- [x] Audit trail for data changes
- [x] HTTP request logging
- [x] Error logging with context
- [x] Correlation IDs for tracing
- [x] Log rotation configured
- [x] Log retention policy
- [x] Health check endpoints
- [x] Metrics collection
- [x] Alerting for critical events
- [x] GDPR/POPIA compliance logging
- [x] Audit report generation

---

**Last Updated**: February 6, 2026  
**Next Review**: May 6, 2026  
**Document Owner**: Security Team
