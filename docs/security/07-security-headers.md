# Security Headers & CORS

## Overview

HTTP security headers are crucial for protecting web applications from various attacks. NedAccess implements comprehensive security headers using Helmet.js and custom CORS configuration to provide defense-in-depth protection.

## Table of Contents

1. [Helmet.js Configuration](#helmetjs-configuration)
2. [Content Security Policy (CSP)](#content-security-policy-csp)
3. [HSTS (HTTP Strict Transport Security)](#hsts-http-strict-transport-security)
4. [Other Security Headers](#other-security-headers)
5. [CORS Configuration](#cors-configuration)
6. [Document Security Headers](#document-security-headers)

---

## Helmet.js Configuration

### Location

`backend/src/app.ts`

### Installation

```typescript
import helmet from 'helmet';

app.use(helmet({
  contentSecurityPolicy: { /* ... */ },
  hsts: { /* ... */ },
  xssFilter: true,
  noSniff: true,
  hidePoweredBy: true,
  frameguard: { action: 'deny' }
}));
```

### Benefits

- Automatically sets multiple security headers
- Well-maintained and updated
- Industry-standard defaults
- Customizable per application needs
- Protection against common attacks

---

## Content Security Policy (CSP)

### Purpose

CSP prevents:
- Cross-Site Scripting (XSS)
- Data injection attacks
- Clickjacking
- Malicious resource loading

### Configuration

```typescript
app.use(helmet.contentSecurityPolicy({
  directives: {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'"],
    styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
    fontSrc: ["'self'", "https://fonts.gstatic.com"],
    imgSrc: ["'self'", "data:", "https:"],
    connectSrc: ["'self'", ...corsAllowedOrigins],
    frameSrc: ["'none'"],
    objectSrc: ["'none'"],
    frameAncestors: ["'none'"],
    baseUri: ["'self'"],
    formAction: ["'self'"]
  },
  reportOnly: false  // Set to true for testing
}));
```

### Directive Breakdown

#### defaultSrc

```
default-src 'self'
```

- Default policy for all resource types
- Only allow resources from same origin
- Fallback for directives not explicitly set

#### scriptSrc

```
script-src 'self'
```

- Only execute scripts from same origin
- Blocks inline scripts (`<script>...</script>`)
- Blocks `eval()` and similar functions
- **Security**: Prevents XSS attacks

**Why not `'unsafe-inline'`?**
- Inline scripts are a major XSS vector
- Modern frameworks (React, Vue) don't need inline scripts
- Use external script files or CSP nonces

#### styleSrc

```
style-src 'self' 'unsafe-inline' https://fonts.googleapis.com
```

- Allow styles from same origin
- Allow inline styles (for MUI, styled-components)
- Allow Google Fonts stylesheets

**Trade-off**: `'unsafe-inline'` reduces XSS protection for CSS injection, but necessary for CSS-in-JS libraries.

**Better approach** (future improvement):
```typescript
// Generate nonce per request
const nonce = crypto.randomBytes(16).toString('base64');
res.locals.cspNonce = nonce;

// CSP header
style-src 'self' 'nonce-${nonce}' https://fonts.googleapis.com

// In HTML
<style nonce="${nonce}">...</style>
```

#### fontSrc

```
font-src 'self' https://fonts.gstatic.com
```

- Allow fonts from same origin
- Allow Google Fonts

#### imgSrc

```
img-src 'self' data: https:
```

- Allow images from same origin
- Allow data URIs (base64-encoded images)
- Allow HTTPS images from any domain

**Why allow HTTPS images?**
- User profile pictures from external providers
- Embeds from trusted domains
- Document previews

**Future improvement**: Restrict to specific domains

#### connectSrc

```
connect-src 'self' https://nedaccess.today.com.na https://keycloak.paytoday.com.na
```

- Control AJAX, WebSocket, fetch() destinations
- Allow API calls to same origin
- Allow PayToday SSO

**Dynamic configuration**:
```typescript
const corsAllowedOrigins = process.env.CORS_ALLOWED_ORIGINS?.split(',') || [];
connectSrc: ["'self'", ...corsAllowedOrigins]
```

#### frameSrc

```
frame-src 'none'
```

- Block loading content in `<iframe>`, `<frame>`, `<embed>`
- Prevents loading malicious content
- Prevents clickjacking attacks

#### objectSrc

```
object-src 'none'
```

- Block `<object>`, `<embed>`, `<applet>` tags
- Prevents Flash/Java applet exploits
- Prevents plugin-based attacks

#### frameAncestors

```
frame-ancestors 'none'
```

- Prevents page from being embedded in iframes
- **Clickjacking protection**
- Equivalent to `X-Frame-Options: DENY`

**Why both frameAncestors and X-Frame-Options?**
- `frame-ancestors` is CSP (modern)
- `X-Frame-Options` is legacy header (browser support)
- Both provide defense-in-depth

#### baseUri

```
base-uri 'self'
```

- Restricts URLs in `<base>` tag
- Prevents base tag hijacking attacks

#### formAction

```
form-action 'self'
```

- Restricts form submission URLs
- Prevents forms from submitting to external sites
- **CSRF protection layer**

### CSP Reporting

```typescript
app.use(helmet.contentSecurityPolicy({
  directives: {
    // ... directives
    reportUri: '/csp-violation-report'
  }
}));

router.post('/csp-violation-report', async (req, res) => {
  const report = req.body['csp-report'];
  
  logger.warn('CSP violation', {
    documentUri: report['document-uri'],
    violatedDirective: report['violated-directive'],
    blockedUri: report['blocked-uri'],
    sourceFile: report['source-file'],
    lineNumber: report['line-number']
  });
  
  // Store in database for analysis
  await logSecurityEvent('CSP_VIOLATION', report);
  
  res.status(204).end();
});
```

### Testing CSP

```typescript
// Test mode: report violations but don't enforce
app.use(helmet.contentSecurityPolicy({
  directives: { /* ... */ },
  reportOnly: true  // Log violations, don't block
}));
```

**Process**:
1. Deploy with `reportOnly: true`
2. Monitor CSP violation reports
3. Fix legitimate violations (update directives or fix code)
4. Deploy with `reportOnly: false` (enforce)

---

## HSTS (HTTP Strict Transport Security)

### Purpose

- Forces browsers to only use HTTPS
- Prevents downgrade attacks
- Prevents SSL stripping attacks

### Configuration

```typescript
app.use(helmet.hsts({
  maxAge: 31536000,        // 1 year in seconds
  includeSubDomains: true, // Apply to all subdomains
  preload: true           // Allow preloading in browsers
}));
```

**Header Output**:
```
Strict-Transport-Security: max-age=31536000; includeSubDomains; preload
```

### maxAge

```
maxAge: 31536000  // 1 year
```

- Duration browser should remember to only use HTTPS
- Recommended: 1-2 years (31536000-63072000 seconds)
- Shorter during testing, longer in production

### includeSubDomains

```
includeSubDomains: true
```

- Apply HSTS to all subdomains
- **Caution**: Only enable if ALL subdomains support HTTPS
- Prevents mixed content attacks on subdomains

### preload

```
preload: true
```

- Allow inclusion in browser HSTS preload list
- Browsers ship with list of domains that MUST use HTTPS
- **Permanent decision** - removal takes months

**Preload Requirements**:
1. Valid HTTPS certificate
2. Redirect HTTP to HTTPS (301)
3. HSTS header on base domain
4. `maxAge` >= 31536000 (1 year)
5. `includeSubDomains` directive
6. `preload` directive

**Submit to preload list**: https://hstspreload.org/

### Nginx HSTS Header

```nginx
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains; preload" always;
```

**Why `always`?**
- Ensures header sent even on error responses
- Without it, header only sent on 2xx responses

---

## Other Security Headers

### X-Content-Type-Options

```typescript
app.use(helmet.noSniff());
```

**Header**:
```
X-Content-Type-Options: nosniff
```

**Purpose**:
- Prevents MIME type sniffing
- Browser must respect declared Content-Type
- Prevents executing JavaScript disguised as images

**Example attack prevented**:
```html
<!-- Attacker uploads image.jpg with JavaScript content -->
<img src="/uploads/image.jpg" />
<!-- Without nosniff, browser might execute as JavaScript -->
```

### X-XSS-Protection

```typescript
app.use(helmet.xssFilter());
```

**Header**:
```
X-XSS-Protection: 1; mode=block
```

**Purpose**:
- Enables browser's XSS filter
- Blocks page load if XSS detected
- **Deprecated** in favor of CSP, but provides defense-in-depth

**Note**: Modern browsers rely on CSP instead. This header provides legacy browser support.

### X-Frame-Options

```typescript
app.use(helmet.frameguard({ action: 'deny' }));
```

**Header**:
```
X-Frame-Options: DENY
```

**Purpose**:
- Prevents clickjacking attacks
- Blocks page from being embedded in iframe

**Options**:
- `DENY`: Never allow framing
- `SAMEORIGIN`: Allow framing by same origin
- `ALLOW-FROM uri`: Allow framing by specific URI (deprecated)

**Modern alternative**: CSP `frame-ancestors` directive

### X-Download-Options

```typescript
app.use(helmet.ieNoOpen());
```

**Header**:
```
X-Download-Options: noopen
```

**Purpose**:
- Prevents IE from executing downloads in site's context
- IE-specific security issue

### X-Powered-By

```typescript
app.use(helmet.hidePoweredBy());
```

**Removes**:
```
X-Powered-By: Express
```

**Purpose**:
- Removes server fingerprinting information
- Prevents attackers from knowing framework
- Security through obscurity (minor benefit)

### Referrer-Policy

```typescript
app.use(helmet.referrerPolicy({ policy: 'strict-origin-when-cross-origin' }));
```

**Header**:
```
Referrer-Policy: strict-origin-when-cross-origin
```

**Purpose**:
- Controls Referer header sent with requests
- Protects user privacy
- Prevents leaking sensitive URLs

**Policy Options**:
- `no-referrer`: Never send referrer
- `no-referrer-when-downgrade`: Don't send on HTTPS → HTTP
- `origin`: Send only origin (https://example.com)
- `strict-origin-when-cross-origin`: Full URL for same-origin, origin-only for cross-origin
- `unsafe-url`: Always send full URL (not recommended)

---

## CORS Configuration

### Location

`backend/src/app.ts`

### Purpose

CORS (Cross-Origin Resource Sharing) controls which origins can access the API.

### Configuration

```typescript
import cors from 'cors';

const corsOptions: cors.CorsOptions = {
  origin: (origin, callback) => {
    // Allow requests with no origin (mobile apps, Postman)
    if (!origin) {
      return callback(null, true);
    }
    
    // Parse allowed origins from environment
    const allowedOrigins = process.env.CORS_ALLOWED_ORIGINS?.split(',') || [];
    
    // Development origins
    if (process.env.NODE_ENV !== 'production') {
      allowedOrigins.push(
        'http://localhost:3000',
        'http://localhost:5173',
        'http://127.0.0.1:3000',
        'http://127.0.0.1:5173'
      );
    }
    
    // Case-insensitive comparison
    const isAllowed = allowedOrigins.some(allowed => 
      allowed.toLowerCase() === origin.toLowerCase()
    );
    
    if (isAllowed) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true,  // Allow cookies
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Requested-With',
    'Accept',
    'Origin',
    'X-CSRF-Token',
    'CSRF-Token'
  ],
  exposedHeaders: ['X-Total-Count'],
  maxAge: 86400  // Cache preflight for 24 hours
};

app.use(cors(corsOptions));
```

### origin Callback

**Why function instead of array?**
- Dynamic origin validation
- Case-insensitive comparison
- Environment-specific origins
- Logging of rejected origins

**Allow no origin**:
```typescript
if (!origin) {
  return callback(null, true);
}
```

- Mobile apps don't send Origin header
- Server-to-server requests don't have Origin
- Tools like Postman, curl

### credentials

```
credentials: true
```

- Allow `withCredentials` requests
- Enables cookie-based authentication
- Required for httpOnly cookies

**Frontend must set**:
```typescript
axios.create({
  withCredentials: true
});
```

### methods

```
methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH']
```

- Allowed HTTP methods
- OPTIONS for preflight requests

### allowedHeaders

```
allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', ...]
```

- Headers frontend can send
- Must include custom headers
- CSRF token headers for CSRF protection

### exposedHeaders

```
exposedHeaders: ['X-Total-Count']
```

- Headers frontend can read
- By default, only simple headers exposed
- `X-Total-Count` for pagination

### maxAge

```
maxAge: 86400  // 24 hours
```

- Cache preflight OPTIONS requests
- Reduces preflight overhead
- Browser caches CORS response

### Environment Configuration

```bash
# .env
CORS_ALLOWED_ORIGINS=https://nedaccess.today.com.na,https://admin.nedaccess.today.com.na
```

### CORS Error Handling

```typescript
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  if (err.message === 'Not allowed by CORS') {
    logger.warn('CORS rejection', {
      origin: req.headers.origin,
      method: req.method,
      path: req.path,
      ip: req.ip
    });
    
    return res.status(403).json({
      error: 'cors_rejected',
      message: 'Origin not allowed'
    });
  }
  
  next(err);
});
```

---

## Document Security Headers

### Purpose

Additional security headers for document downloads to prevent:
- Document execution in browser
- Caching of sensitive documents
- Embedding documents

### Location

`backend/src/middleware/documentSecurityHeaders.ts`

### Configuration

```typescript
export function setDocumentSecurityHeaders(
  res: Response,
  contentType: string,
  filename: string
): void {
  // Strict CSP for documents
  res.setHeader('Content-Security-Policy', "default-src 'none'");
  
  // Prevent MIME sniffing
  res.setHeader('X-Content-Type-Options', 'nosniff');
  
  // Prevent framing
  res.setHeader('X-Frame-Options', 'DENY');
  
  // IE-specific: prevent opening in browser context
  res.setHeader('X-Download-Options', 'noopen');
  
  // No caching of sensitive documents
  res.setHeader('Cache-Control', 'private, no-cache, no-store, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  
  // Force download, don't display inline
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  
  // Set content type
  res.setHeader('Content-Type', contentType);
}
```

**Usage**:
```typescript
router.get('/documents/:id', requireAuth, async (req, res) => {
  const document = await getDocument(req.params.id);
  
  setDocumentSecurityHeaders(
    res,
    document.mime_type,
    document.file_name
  );
  
  res.send(document.file_content);
});
```

---

## Security Headers Best Practices

### Checklist

- [x] CSP with strict directives
- [x] HSTS with long maxAge
- [x] X-Content-Type-Options: nosniff
- [x] X-Frame-Options: DENY
- [x] X-XSS-Protection: 1; mode=block
- [x] Referrer-Policy set
- [x] Hide X-Powered-By
- [x] CORS with origin whitelist
- [x] Document-specific security headers
- [x] Cache control for sensitive content

### Testing Headers

**Online Tools**:
- https://securityheaders.com/
- https://observatory.mozilla.org/

**Manual Testing**:
```bash
curl -I https://nedaccess.today.com.na
```

**Expected Headers**:
```
HTTP/2 200
content-security-policy: default-src 'self'; ...
strict-transport-security: max-age=31536000; includeSubDomains; preload
x-content-type-options: nosniff
x-frame-options: DENY
x-xss-protection: 1; mode=block
referrer-policy: strict-origin-when-cross-origin
```

### Common Mistakes

❌ **Don't**:
```typescript
// Too permissive CSP
script-src *
frame-ancestors *

// Short HSTS maxAge
maxAge: 300  // 5 minutes - too short

// Allow all CORS origins
origin: '*'  // Insecure with credentials

// Cache sensitive documents
Cache-Control: public, max-age=31536000
```

✅ **Do**:
```typescript
// Strict CSP
script-src 'self'
frame-ancestors 'none'

// Long HSTS maxAge
maxAge: 31536000  // 1 year

// Whitelist CORS origins
origin: (origin, callback) => { /* validate */ }

// No cache for sensitive content
Cache-Control: private, no-cache, no-store
```

---

**Last Updated**: February 6, 2026  
**Next Review**: May 6, 2026  
**Document Owner**: Security Team
