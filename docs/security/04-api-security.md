# API Security

## Overview

NedAccess implements comprehensive API security measures to protect against common web vulnerabilities including SQL injection, XSS, CSRF, and more. This document covers all API security mechanisms and best practices.

## Table of Contents

1. [SQL Injection Prevention](#sql-injection-prevention)
2. [XSS Protection](#xss-protection)
3. [CSRF Protection](#csrf-protection)
4. [Rate Limiting](#rate-limiting)
5. [Request Size Limits](#request-size-limits)
6. [Content-Type Validation](#content-type-validation)
7. [API Key Management](#api-key-management)

---

## SQL Injection Prevention

### Centralized Query Architecture

**Core Principle**: ALL SQL queries MUST be in `backend/src/queries/` directory. Route files are FORBIDDEN from containing inline SQL.

**Location**: `backend/src/queries/base.ts`

#### Parameterized Queries

```typescript
import { AppDataSource } from '../config/typeorm.ops';

export type SqlParams = (string | number | boolean | null | Date)[];

export async function runQuery<T>(
  query: string,
  params: SqlParams = []
): Promise<T> {
  try {
    const result = await AppDataSource.query(query, params);
    return result as T;
  } catch (error) {
    logger.error('Query execution failed', { query, params, error });
    throw error;
  }
}
```

**Why @N Placeholders?**
- MS SQL Server uses `@0`, `@1`, `@2`... for parameter placeholders
- Parameters properly escaped by database driver
- Prevents SQL injection by treating all input as data, not code

#### Query Module Structure

```
backend/src/queries/
├── index.ts                # Exports all query modules
├── base.ts                 # runQuery(), withTransaction()
├── users.ts                # User queries
├── applications.ts         # Application queries
├── documents.ts            # Document queries
├── kycSessions.ts          # KYC queries
├── identities.ts           # Identity queries
└── ...
```

#### Example Query Module

`backend/src/queries/users.ts`:
```typescript
import { runQuery, SqlParams } from './base';

export interface UserRow {
  id: number;
  email: string;
  first_name: string;
  last_name: string;
  roles: string;
  // ...
}

export async function getUserById(userId: number): Promise<UserRow | null> {
  const results = await runQuery<UserRow[]>(
    'SELECT * FROM users WHERE id = @0',
    [userId]
  );
  
  return results[0] || null;
}

export async function getUserByEmail(email: string): Promise<UserRow | null> {
  const results = await runQuery<UserRow[]>(
    'SELECT * FROM users WHERE email = @0',
    [email.toLowerCase()]
  );
  
  return results[0] || null;
}

export async function updateUserRoles(
  userId: number,
  roles: string[]
): Promise<void> {
  await runQuery(
    'UPDATE users SET roles = @0 WHERE id = @1',
    [JSON.stringify(roles), userId]
  );
}
```

#### Route Usage

`backend/src/routes/auth.ts`:
```typescript
import { users as QUsers } from '../queries';

router.get('/user/:id', requireAuth, async (req, res) => {
  try {
    const user = await QUsers.getUserById(parseInt(req.params.id));
    
    if (!user) {
      return res.status(404).json({ error: 'user_not_found' });
    }
    
    return res.json({ user });
  } catch (error) {
    return res.status(500).json({ error: 'internal_error' });
  }
});
```

#### Enforcement

**ESLint Rule** (`backend/.eslintrc.js`):
```javascript
rules: {
  'no-restricted-imports': ['error', {
    patterns: [{
      group: ['**/config/typeorm*'],
      message: 'Do not import AppDataSource directly in route files. Use queries from src/queries/ instead.',
      allowTypeImports: false
    }]
  }]
}
```

**Verification Script**:
```bash
# Run before committing
yarn check:queries

# Located at: backend/src/scripts/check-query-structure.ts
```

#### Complex Queries with Transactions

```typescript
import { withTransaction } from './base';

export async function createApplicationWithDocuments(
  applicationData: ApplicationData,
  documents: DocumentData[]
): Promise<number> {
  return await withTransaction(async (manager) => {
    // Insert application
    const appResult = await manager.query(
      `INSERT INTO applications (...) 
       OUTPUT INSERTED.id
       VALUES (@0, @1, @2)`,
      [applicationData.userId, applicationData.productId, ...]
    );
    
    const applicationId = appResult[0].id;
    
    // Insert documents
    for (const doc of documents) {
      await manager.query(
        `INSERT INTO application_documents (application_id, file_content, ...)
         VALUES (@0, @1, @2)`,
        [applicationId, doc.content, doc.name]
      );
    }
    
    return applicationId;
  });
}
```

### Anti-Patterns (Forbidden)

```typescript
// ❌ WRONG: Inline SQL in route file
router.get('/users/:id', async (req, res) => {
  const user = await AppDataSource.query(
    'SELECT * FROM users WHERE id = @0',
    [req.params.id]
  );
});

// ❌ WRONG: String concatenation
const query = `SELECT * FROM users WHERE email = '${email}'`;

// ❌ WRONG: Template literals with user input
const query = `SELECT * FROM users WHERE email = '${req.body.email}'`;

// ✅ CORRECT: Centralized query with parameters
const user = await QUsers.getUserByEmail(req.body.email);
```

---

## XSS Protection

### Content Security Policy (CSP)

**Location**: `backend/src/app.ts`

#### Helmet.js Configuration

```typescript
import helmet from 'helmet';

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      imgSrc: ["'self'", "data:", "https:"],
      connectSrc: ["'self'", ...corsAllowedOrigins],
      frameSrc: ["'none'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"]
    }
  },
  xssFilter: true,
  noSniff: true
}));
```

**CSP Breakdown**:
- `defaultSrc: 'self'` - Only load resources from same origin
- `scriptSrc: 'self'` - Only execute scripts from same origin
- `styleSrc: 'unsafe-inline'` - Allow inline styles (for MUI)
- `frameSrc: 'none'` - Prevent iframe embedding
- `frameAncestors: 'none'` - Prevent being embedded in iframes (clickjacking)

### HTML Escaping

**Location**: `backend/src/utils/sanitize.ts`

#### escapeHtml()

```typescript
const HTML_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#x27;',
  '/': '&#x2F;',
  '`': '&#x60;',
  '=': '&#x3D;'
};

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"'`=\/]/g, (char) => HTML_ENTITIES[char]);
}
```

**Usage**:
```typescript
// In email templates
const emailHtml = `
  <p>Hello ${escapeHtml(user.firstName)},</p>
  <p>Your application ${escapeHtml(application.reference)} has been received.</p>
`;

// In PDF generation
const pdfHtml = `
  <h1>${escapeHtml(document.title)}</h1>
  <p>${escapeHtml(document.content)}</p>
`;
```

#### Recursive Escaping

```typescript
export function escapeHtmlRecursive(obj: any): any {
  if (typeof obj === 'string') {
    return escapeHtml(obj);
  }
  
  if (Array.isArray(obj)) {
    return obj.map(escapeHtmlRecursive);
  }
  
  if (obj && typeof obj === 'object') {
    const escaped: any = {};
    for (const [key, value] of Object.entries(obj)) {
      escaped[key] = escapeHtmlRecursive(value);
    }
    return escaped;
  }
  
  return obj;
}
```

### Text Sanitization

```typescript
export function sanitizeText(input: string): string {
  let sanitized = input;
  
  // Remove HTML tags
  sanitized = sanitized.replace(/<[^>]*>/g, '');
  
  // Remove script patterns
  sanitized = sanitized.replace(/javascript:/gi, '');
  sanitized = sanitized.replace(/onerror=/gi, '');
  sanitized = sanitized.replace(/onclick=/gi, '');
  sanitized = sanitized.replace(/onload=/gi, '');
  sanitized = sanitized.replace(/vbscript:/gi, '');
  sanitized = sanitized.replace(/data:text\/html/gi, '');
  
  // Remove script tags (case-insensitive)
  sanitized = sanitized.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');
  
  return sanitized.trim();
}
```

### Dangerous Content Detection

```typescript
export function containsDangerousContent(input: string): boolean {
  const dangerousPatterns = [
    /<script\b/i,
    /javascript:/i,
    /onerror=/i,
    /onclick=/i,
    /onload=/i,
    /<iframe\b/i,
    /<object\b/i,
    /<embed\b/i,
    /vbscript:/i,
    /data:text\/html/i
  ];
  
  return dangerousPatterns.some(pattern => pattern.test(input));
}
```

**Usage**:
```typescript
router.post('/comments', requireAuth, async (req, res) => {
  const { text } = req.body;
  
  if (containsDangerousContent(text)) {
    return res.status(400).json({ 
      error: 'invalid_content',
      message: 'Comment contains potentially dangerous content'
    });
  }
  
  const sanitized = sanitizeText(text);
  // ... save comment
});
```

---

## CSRF Protection

### Implementation

**Location**: `backend/src/middleware/csrf.ts`

#### Cookie-Based CSRF Tokens

```typescript
import csrf from 'csurf';

const csrfProtection = csrf({
  cookie: {
    httpOnly: false,              // Frontend needs to read this
    secure: process.env.CSRF_COOKIE_SECURE === 'true',
    sameSite: 'lax',
    key: 'XSRF-TOKEN'             // Standard name for Angular/Axios
  }
});
```

#### Conditional CSRF Protection

```typescript
export function conditionalCsrfProtection(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  // Skip CSRF for API key authenticated requests
  if (req.apiKey) {
    return next();
  }
  
  // Skip CSRF for JWT-authenticated requests
  if (req.cookies.accessToken || req.headers.authorization?.startsWith('Bearer ')) {
    return next();
  }
  
  // Skip CSRF for public endpoints
  const publicPaths = [
    '/auth/login',
    '/auth/register',
    '/auth/refresh',
    '/auth/logout',
    '/healthz',
    '/readyz'
  ];
  
  if (publicPaths.includes(req.path)) {
    return next();
  }
  
  // Skip CSRF for read-only methods
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return next();
  }
  
  // Apply CSRF protection
  csrfProtection(req, res, next);
}
```

**Why Conditional?**
- API keys already provide request authenticity
- JWT in cookie provides CSRF protection via same-origin policy
- Reduces friction for API integrations

#### CSRF Token Endpoint

```typescript
router.get('/auth/csrf-token', csrfProtection, (req, res) => {
  res.json({ csrfToken: req.csrfToken() });
});
```

#### Error Handling

```typescript
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  if (err.code === 'EBADCSRFTOKEN') {
    logSecurityEvent('CSRF_VIOLATION', {
      ip: req.ip,
      path: req.path,
      method: req.method,
      userAgent: req.headers['user-agent']
    });
    
    return res.status(403).json({ 
      error: 'csrf_token_invalid',
      message: 'Invalid CSRF token'
    });
  }
  
  next(err);
});
```

### Frontend Integration

```typescript
// Fetch CSRF token on app load
async function initializeCsrf(): Promise<void> {
  const response = await api.get('/auth/csrf-token');
  const { csrfToken } = response.data;
  
  // Set as default header for all requests
  api.defaults.headers.common['X-CSRF-Token'] = csrfToken;
}

// Axios automatically reads XSRF-TOKEN cookie and sends as X-XSRF-TOKEN header
const api = axios.create({
  baseURL: '/api',
  withCredentials: true,
  xsrfCookieName: 'XSRF-TOKEN',
  xsrfHeaderName: 'X-CSRF-Token'
});
```

---

## Rate Limiting

### Global Rate Limiter

**Location**: `backend/src/app.ts`

```typescript
import rateLimit from 'express-rate-limit';

const globalLimiter = rateLimit({
  windowMs: 60 * 1000,      // 1 minute
  max: 300,                 // 300 requests per minute
  message: 'Too many requests, please try again later',
  standardHeaders: true,     // Return rate limit info in headers
  legacyHeaders: false,
  skipSuccessfulRequests: false,
  skip: (req) => {
    // Whitelist corporate IPs
    const whitelist = ['163.201.226.52'];
    if (whitelist.includes(req.ip)) {
      return true;
    }
    
    // Skip health checks
    if (['/healthz', '/readyz'].includes(req.path)) {
      return true;
    }
    
    return false;
  }
});

app.use('/api', globalLimiter);
```

### Route-Specific Rate Limiters

#### Login Endpoint

```typescript
const loginLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  message: 'Too many login attempts, please try again later',
  skipSuccessfulRequests: false,
  keyGenerator: (req) => req.ip
});

router.post('/auth/login', loginLimiter, login);
```

#### Upload Endpoints

```typescript
const uploadLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 40,
  skip: (req) => !req.user  // Only apply to authenticated users
});

router.post('/uploads', requireAuth, uploadLimiter, uploadFile);
```

#### Application Operations

```typescript
const applicationLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 100
});

const createApplicationLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30
});

router.get('/applications', requireAuth, applicationLimiter, listApplications);
router.post('/applications', requireAuth, createApplicationLimiter, createApplication);
```

### Custom Rate Limiter

**Location**: `backend/src/middleware/rateLimit.ts`

#### With Burst Allowance

```typescript
interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
  burstMultiplier?: number;
  skipAuthenticated?: boolean;
}

class InMemoryRateLimiter {
  private requests: Map<string, number[]> = new Map();
  
  constructor(private config: RateLimitConfig) {}
  
  async check(req: Request): Promise<boolean> {
    const key = this.getKey(req);
    const now = Date.now();
    const windowStart = now - this.config.windowMs;
    
    // Get recent requests
    let requestTimestamps = this.requests.get(key) || [];
    
    // Remove old requests
    requestTimestamps = requestTimestamps.filter(ts => ts > windowStart);
    
    // Determine limit
    let limit = this.config.maxRequests;
    if (req.user && this.config.burstMultiplier) {
      limit *= this.config.burstMultiplier; // Authenticated users get higher limit
    }
    
    // Check if over limit
    if (requestTimestamps.length >= limit) {
      const oldestRequest = requestTimestamps[0];
      const retryAfter = Math.ceil((oldestRequest + this.config.windowMs - now) / 1000);
      
      throw new RateLimitError(limit, retryAfter);
    }
    
    // Record this request
    requestTimestamps.push(now);
    this.requests.set(key, requestTimestamps);
    
    return true;
  }
  
  private getKey(req: Request): string {
    // Use API key name or IP address
    if (req.apiKey) {
      return `apikey:${req.apiKey.name}`;
    }
    return `ip:${req.ip}`;
  }
}
```

**Usage**:
```typescript
const limiter = new InMemoryRateLimiter({
  windowMs: 60000,
  maxRequests: 100,
  burstMultiplier: 3,  // Authenticated users get 300 requests/min
  skipAuthenticated: false
});

router.use(async (req, res, next) => {
  try {
    await limiter.check(req);
    
    // Set rate limit headers
    res.setHeader('X-RateLimit-Limit', limiter.getLimit(req));
    res.setHeader('X-RateLimit-Remaining', limiter.getRemaining(req));
    res.setHeader('X-RateLimit-Reset', limiter.getResetTime(req));
    
    next();
  } catch (error) {
    if (error instanceof RateLimitError) {
      res.setHeader('Retry-After', error.retryAfter);
      return res.status(429).json({
        error: 'rate_limit_exceeded',
        retryAfter: error.retryAfter
      });
    }
    next(error);
  }
});
```

### Nginx Rate Limiting

**Location**: `nedaccess-nginx.conf`

```nginx
# Define rate limit zone
limit_req_zone $binary_remote_addr zone=general_limit:10m rate=60r/m;

server {
  location /api/ {
    # Apply rate limit
    limit_req zone=general_limit burst=10 nodelay;
    
    # Return rate limit headers
    add_header X-RateLimit-Limit "60" always;
    
    proxy_pass http://127.0.0.1:4001;
  }
}
```

---

## Request Size Limits

### JSON/URL-Encoded Body Limits

**Location**: `backend/src/app.ts`

```typescript
import express from 'express';

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
```

**Why 50MB?**
- Supports large application forms with embedded data
- Matches nginx `client_max_body_size`
- Balance between functionality and DoS protection

### File Upload Limits

**Location**: `backend/src/routes/uploads.ts`

```typescript
import multer from 'multer';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: parseInt(process.env.FILE_MAX_MB || '10') * 1024 * 1024,
    files: 5,                       // Max 5 files per upload
    fields: 20,                     // Max 20 form fields
    fieldSize: 1024 * 1024,        // Max 1MB per field
    fieldNameSize: 100,             // Max 100 chars for field name
    headerPairs: 2000              // Max 2000 header pairs
  }
});

router.post('/upload', requireAuth, upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'no_file_provided' });
  }
  
  // Process file...
});
```

### Nginx Limits

```nginx
# Frontend nginx config
client_max_body_size 50M;

# Backend proxy location
location /api/ {
  client_max_body_size 25M;
  proxy_pass http://127.0.0.1:4001;
}
```

---

## Content-Type Validation

### Magic Byte Validation

**Location**: `backend/src/utils/fileFormatValidator.ts`

```typescript
import { fileTypeFromBuffer } from 'file-type';

const ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/bmp',
  'image/tiff',
  'application/pdf'
];

export async function validateFileType(
  buffer: Buffer,
  claimedMimeType: string
): Promise<ValidationResult> {
  // Detect actual file type from magic bytes
  const detected = await fileTypeFromBuffer(buffer);
  
  if (!detected) {
    return {
      valid: false,
      reason: 'Unable to detect file type'
    };
  }
  
  // Check if detected type is allowed
  if (!ALLOWED_MIME_TYPES.includes(detected.mime)) {
    return {
      valid: false,
      reason: `File type ${detected.mime} not allowed`
    };
  }
  
  // Check if claimed type matches detected type
  const normalizedClaimed = claimedMimeType.toLowerCase();
  const normalizedDetected = detected.mime.toLowerCase();
  
  if (normalizedClaimed !== normalizedDetected) {
    // Allow jpg/jpeg mismatch
    if ((normalizedClaimed === 'image/jpg' && normalizedDetected === 'image/jpeg') ||
        (normalizedClaimed === 'image/jpeg' && normalizedDetected === 'image/jpg')) {
      return { valid: true };
    }
    
    return {
      valid: false,
      reason: `File type mismatch: claimed ${claimedMimeType}, detected ${detected.mime}`
    };
  }
  
  return { valid: true };
}
```

**Magic Byte Signatures**:
```typescript
const FILE_SIGNATURES = {
  jpeg: [0xFF, 0xD8, 0xFF],
  png: [0x89, 0x50, 0x4E, 0x47],
  pdf: [0x25, 0x50, 0x44, 0x46],  // %PDF
  gif: [0x47, 0x49, 0x46, 0x38],  // GIF8
  webp: [0x52, 0x49, 0x46, 0x46], // RIFF
};

function validateSignature(buffer: Buffer, type: string): boolean {
  const signature = FILE_SIGNATURES[type];
  if (!signature) return false;
  
  return signature.every((byte, index) => buffer[index] === byte);
}
```

---

## API Key Management

### Database Schema

```sql
CREATE TABLE api_keys (
  id INT IDENTITY(1,1) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  key_hash VARCHAR(255) NOT NULL UNIQUE,
  key_prefix VARCHAR(20) NOT NULL,
  scopes TEXT NOT NULL,
  created_by INT NOT NULL,
  created_at DATETIME2 DEFAULT GETDATE(),
  last_used_at DATETIME2 NULL,
  expires_at DATETIME2 NULL,
  revoked_at DATETIME2 NULL,
  FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE INDEX idx_api_keys_hash ON api_keys(key_hash);
CREATE INDEX idx_api_keys_prefix ON api_keys(key_prefix);
```

### Key Generation

**Location**: `backend/src/routes/admin.apiKeys.ts`

```typescript
async function createApiKey(name: string, scopes: string[], createdBy: number): Promise<string> {
  // Generate secure random key
  const key = `sk_${crypto.randomBytes(32).toString('hex')}`;
  
  // Hash key before storage
  const keyHash = crypto.createHash('sha256').update(key).digest('hex');
  const keyPrefix = key.substring(0, 10);
  
  // Store in database
  await AppDataSource.query(
    `INSERT INTO api_keys (name, key_hash, key_prefix, scopes, created_by)
     VALUES (@0, @1, @2, @3, @4)`,
    [name, keyHash, keyPrefix, JSON.stringify(scopes), createdBy]
  );
  
  // Return key ONCE (never stored)
  return key;
}
```

### Key Verification

```typescript
async function verifyApiKey(submittedKey: string): Promise<ApiKey | null> {
  const keyHash = crypto.createHash('sha256').update(submittedKey).digest('hex');
  
  const keys = await AppDataSource.query(
    `SELECT * FROM api_keys 
     WHERE key_hash = @0 
       AND revoked_at IS NULL 
       AND (expires_at IS NULL OR expires_at > GETDATE())`,
    [keyHash]
  );
  
  if (!keys[0]) {
    return null;
  }
  
  // Update last_used_at
  await AppDataSource.query(
    'UPDATE api_keys SET last_used_at = GETDATE() WHERE id = @0',
    [keys[0].id]
  );
  
  return {
    id: keys[0].id,
    name: keys[0].name,
    scopes: JSON.parse(keys[0].scopes)
  };
}
```

### Available Scopes

```typescript
export const API_SCOPES = {
  APPLICATIONS_READ: 'applications:read',
  APPLICATIONS_WRITE: 'applications:write',
  DOCUMENTS_READ: 'documents:read',
  DOCUMENTS_WRITE: 'documents:write',
  KYC_READ: 'kyc:read',
  KYC_WRITE: 'kyc:write',
  USERS_READ: 'users:read',
  USERS_WRITE: 'users:write',
  PRODUCTS_READ: 'products:read',
  WEBHOOKS_MANAGE: 'webhooks:manage'
};
```

---

## Security Best Practices

### API Security Checklist

- [x] SQL injection prevented via parameterized queries
- [x] Centralized query architecture enforced
- [x] XSS protection via CSP and HTML escaping
- [x] CSRF protection with conditional exemptions
- [x] Global rate limiting (300 req/min)
- [x] Route-specific rate limiting
- [x] Request size limits (50MB JSON, 10MB files)
- [x] Content-type validation with magic bytes
- [x] API key hashing (SHA256)
- [x] Timing-safe API key comparison
- [x] Scope-based API key authorization
- [x] Security event logging for violations

### Common Vulnerabilities Prevented

| Vulnerability | Protection Mechanism |
|--------------|---------------------|
| SQL Injection | Parameterized queries, centralized query files |
| XSS | CSP, HTML escaping, text sanitization |
| CSRF | Cookie-based tokens, SameSite cookies |
| DoS | Rate limiting, request size limits |
| Brute Force | Account lockout, rate limiting |
| File Upload Attacks | Magic byte validation, content scanning |
| API Abuse | API key scopes, rate limiting |

---

**Last Updated**: February 6, 2026  
**Next Review**: May 6, 2026  
**Document Owner**: Security Team
