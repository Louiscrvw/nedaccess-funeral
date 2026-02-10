# Security Request Flow - Complete Journey

## Overview

This document visualizes how a typical request flows through all security layers in NedAccess, from the moment it enters the network until it reaches the database, with every security checkpoint explained.

---

## Complete Request Flow with Security Checkpoints

```
┌─────────────────────────────────────────────────────────────────────────┐
│  USER BROWSER                                                           │
│  • Chrome/Firefox/Safari                                                │
│  • IP: 102.45.67.89                                                     │
└────────────────────────┬────────────────────────────────────────────────┘
                         │
                         │ 1. HTTPS Request
                         │    POST https://nedaccess.today.com.na/api/applications
                         │    Cookie: accessToken=eyJhbGc...
                         │    X-CSRF-Token: abc123...
                         │    Content-Type: application/json
                         │    Body: { "productId": 1, "answers": {...} }
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  CHECKPOINT 1: NETWORK PERIMETER                                        │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  UFW Firewall                                                     │  │
│  │  ✓ Port 443 allowed                                               │  │
│  │  ✓ Source IP not in ban list                                      │  │
│  │  → ALLOW                                                           │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└────────────────────────┬────────────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  CHECKPOINT 2: SSL/TLS HANDSHAKE                                        │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  Nginx SSL/TLS                                                    │  │
│  │  1. Client Hello (supported ciphers)                              │  │
│  │  2. Server Hello (selected cipher)                                │  │
│  │     → TLS 1.3 with ECDHE-RSA-AES128-GCM-SHA256                    │  │
│  │  3. Certificate exchange                                          │  │
│  │     ✓ Valid certificate                                           │  │
│  │     ✓ Not expired                                                 │  │
│  │     ✓ Matches domain                                              │  │
│  │  4. Key exchange (ECDHE - Perfect Forward Secrecy)                │  │
│  │  5. Encrypted tunnel established                                  │  │
│  │  → DECRYPT REQUEST                                                 │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└────────────────────────┬────────────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  CHECKPOINT 3: NGINX SECURITY                                           │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  Rate Limiting                                                    │  │
│  │  • Check: IP 102.45.67.89 request count                           │  │
│  │  • Window: Last 60 seconds                                        │  │
│  │  • Count: 15 requests (limit: 60)                                 │  │
│  │  ✓ Within limit                                                   │  │
│  │  → ALLOW                                                           │  │
│  └───────────────────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  Request Size Check                                               │  │
│  │  • Content-Length: 45,234 bytes (~45 KB)                          │  │
│  │  • Limit: 25 MB                                                   │  │
│  │  ✓ Within limit                                                   │  │
│  │  → ALLOW                                                           │  │
│  └───────────────────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  Security Headers Added                                           │  │
│  │  • Strict-Transport-Security: max-age=31536000                    │  │
│  │  • X-Frame-Options: DENY                                          │  │
│  │  • X-Content-Type-Options: nosniff                                │  │
│  │  • Content-Security-Policy: [directives]                          │  │
│  └───────────────────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  Proxy to Backend                                                 │  │
│  │  • Add X-Real-IP: 102.45.67.89                                    │  │
│  │  • Add X-Forwarded-For: 102.45.67.89                              │  │
│  │  • Add X-Forwarded-Proto: https                                   │  │
│  │  • Proxy to: http://127.0.0.1:4001/applications                   │  │
│  │  → FORWARD (HTTP internally)                                      │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└────────────────────────┬────────────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  CHECKPOINT 4: EXPRESS MIDDLEWARE CHAIN                                 │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  Step 1: Correlation ID                                           │  │
│  │  • Generate: UUID v4 (or use existing X-Correlation-ID)           │  │
│  │  • ID: 550e8400-e29b-41d4-a716-446655440000                        │  │
│  │  • Attach to req.correlationId                                    │  │
│  │  • Add to response header                                         │  │
│  │  → CONTINUE                                                        │  │
│  └───────────────────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  Step 2: Request Logger                                           │  │
│  │  • Log: "POST /applications 102.45.67.89 user:123"                │  │
│  │  • Fields: method, path, IP, user_id, user_agent                  │  │
│  │  • Winston: JSON structured log                                   │  │
│  │  → CONTINUE                                                        │  │
│  └───────────────────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  Step 3: Global Rate Limiter                                      │  │
│  │  • Window: 60 seconds                                             │  │
│  │  • Limit: 300 requests                                            │  │
│  │  • Current: 45 requests from IP                                   │  │
│  │  ✓ Within limit                                                   │  │
│  │  • Set headers:                                                   │  │
│  │    - X-RateLimit-Limit: 300                                       │  │
│  │    - X-RateLimit-Remaining: 255                                   │  │
│  │  → CONTINUE                                                        │  │
│  └───────────────────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  Step 4: Body Parser                                              │  │
│  │  • Parse JSON body                                                │  │
│  │  • Size: 45 KB (limit: 50 MB)                                     │  │
│  │  • Attach to req.body                                             │  │
│  │  ✓ Valid JSON                                                     │  │
│  │  → CONTINUE                                                        │  │
│  └───────────────────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  Step 5: Cookie Parser                                            │  │
│  │  • Extract cookies from Cookie header                             │  │
│  │  • Attach to req.cookies                                          │  │
│  │    - accessToken: "eyJhbGc..."                                    │  │
│  │    - XSRF-TOKEN: "abc123..."                                      │  │
│  │  → CONTINUE                                                        │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└────────────────────────┬────────────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  CHECKPOINT 5: AUTHENTICATION (requireAuth middleware)                  │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  5.1: Extract JWT Token                                           │  │
│  │  • Check req.cookies.accessToken: "eyJhbGc..."                    │  │
│  │  ✓ Token found                                                    │  │
│  └───────────────────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  5.2: Verify Token Signature                                      │  │
│  │  • Algorithm: HS256                                               │  │
│  │  • Secret: JWT_SECRET from env                                    │  │
│  │  • Verify: HMAC-SHA256(header.payload, JWT_SECRET) == signature  │  │
│  │  ✓ Valid signature                                                │  │
│  └───────────────────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  5.3: Check Token Expiration                                      │  │
│  │  • Issued: 2026-02-06 07:00:00                                    │  │
│  │  • Expires: 2026-02-06 08:00:00 (1 hour)                          │  │
│  │  • Now: 2026-02-06 07:45:00                                       │  │
│  │  ✓ Not expired (15 minutes remaining)                             │  │
│  │  • Set header: X-Token-Expiring-Soon: true                        │  │
│  └───────────────────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  5.4: Check Token Revocation                                      │  │
│  │  • Hash token: SHA256(token)                                      │  │
│  │  • Query: SELECT 1 FROM revoked_tokens WHERE jti = ?             │  │
│  │  • Result: No rows                                                │  │
│  │  ✓ Not revoked                                                    │  │
│  └───────────────────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  5.5: Check Session Age                                           │  │
│  │  • sessionCreatedAt: 2026-02-04 07:00:00                          │  │
│  │  • Current time: 2026-02-06 07:45:00                              │  │
│  │  • Age: 2 days, 45 minutes                                        │  │
│  │  • Limit: 5 days                                                  │  │
│  │  ✓ Within limit                                                   │  │
│  └───────────────────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  5.6: Attach User to Request                                      │  │
│  │  • Decoded payload:                                               │  │
│  │    {                                                              │  │
│  │      sub: 123,                                                    │  │
│  │      roles: ['user'],                                             │  │
│  │      sessionCreatedAt: 1707030000                                 │  │
│  │    }                                                              │  │
│  │  • Set req.user = { id: 123, roles: ['user'] }                   │  │
│  │  → AUTHENTICATED                                                  │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└────────────────────────┬────────────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  CHECKPOINT 6: CSRF PROTECTION                                          │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  Conditional CSRF Check                                           │  │
│  │  • Has JWT token in cookie? YES                                   │  │
│  │  ✓ CSRF exempt (JWT provides protection)                          │  │
│  │  → SKIP CSRF VALIDATION                                           │  │
│  │                                                                    │  │
│  │  (If no JWT, would validate:)                                     │  │
│  │  • Compare req.headers['x-csrf-token'] with cookie XSRF-TOKEN     │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└────────────────────────┬────────────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  CHECKPOINT 7: ROUTE-SPECIFIC RATE LIMITING                             │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  Application Creation Limiter                                     │  │
│  │  • Route: POST /applications                                      │  │
│  │  • Limit: 30 requests/minute                                      │  │
│  │  • Current: 2 requests in window                                  │  │
│  │  ✓ Within limit                                                   │  │
│  │  → CONTINUE                                                        │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└────────────────────────┬────────────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  CHECKPOINT 8: INPUT VALIDATION (Zod Schema)                            │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  Request Body Validation                                          │  │
│  │  Schema:                                                          │  │
│  │    productId: z.coerce.number().int().positive()                 │  │
│  │    answers: z.record(z.string(), z.any())                         │  │
│  │                                                                    │  │
│  │  Received:                                                        │  │
│  │    { productId: 1, answers: { "personal.firstName": "John" } }   │  │
│  │                                                                    │  │
│  │  Validation:                                                      │  │
│  │  ✓ productId is positive integer                                  │  │
│  │  ✓ answers is object                                              │  │
│  │  → VALID                                                           │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└────────────────────────┬────────────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  CHECKPOINT 9: FORM SCHEMA VALIDATION                                   │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  Dynamic Form Validation                                          │  │
│  │  1. Fetch product's form schema from DB                           │  │
│  │     Query: SELECT form_definition FROM products WHERE id = 1     │  │
│  │                                                                    │  │
│  │  2. Extract valid field keys from schema                          │  │
│  │     Valid keys: [                                                 │  │
│  │       "personal.firstName",                                       │  │
│  │       "personal.lastName",                                        │  │
│  │       "personal.idNumber",                                        │  │
│  │       ...                                                         │  │
│  │     ]                                                             │  │
│  │                                                                    │  │
│  │  3. Validate submitted keys                                       │  │
│  │     Submitted: ["personal.firstName"]                             │  │
│  │     ✓ All keys exist in schema                                    │  │
│  │     ✓ Field count (1) < max (200)                                 │  │
│  │  → VALID                                                           │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└────────────────────────┬────────────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  CHECKPOINT 10: SANITIZATION                                            │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  HTML Escaping                                                    │  │
│  │  • Input: "John <script>alert('XSS')</script>"                    │  │
│  │  • Escaped: "John &lt;script&gt;alert(&#x27;XSS&#x27;)&lt;/script&gt;" │  │
│  │  → SANITIZED                                                       │  │
│  └───────────────────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  Dangerous Content Detection                                      │  │
│  │  • Check for: <script>, javascript:, onerror=, etc.               │  │
│  │  • Result: Patterns removed                                       │  │
│  │  ✓ Safe content                                                   │  │
│  │  → CONTINUE                                                        │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└────────────────────────┬────────────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  CHECKPOINT 11: AUTHORIZATION                                           │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  Role Check (if required by route)                                │  │
│  │  • Required: None (users can create applications)                 │  │
│  │  → SKIP                                                            │  │
│  └───────────────────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  Profile Completion Check                                         │  │
│  │  • User ID: 123                                                   │  │
│  │  • Query: Check users.profile_completed                           │  │
│  │  • Result: true                                                   │  │
│  │  ✓ Profile complete                                               │  │
│  │  → CONTINUE                                                        │  │
│  └───────────────────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  KYC Status Check (if required)                                   │  │
│  │  • User ID: 123                                                   │  │
│  │  • Query: Check users.kyc_status                                  │  │
│  │  • Result: 'passed'                                               │  │
│  │  ✓ KYC verified                                                   │  │
│  │  → CONTINUE                                                        │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└────────────────────────┬────────────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  CHECKPOINT 12: BUSINESS LOGIC                                          │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  Route Handler: createApplication()                               │  │
│  │                                                                    │  │
│  │  1. Validate product exists                                       │  │
│  │     Query: SELECT * FROM products WHERE id = 1                    │  │
│  │     ✓ Product exists                                              │  │
│  │                                                                    │  │
│  │  2. Check user eligibility                                        │  │
│  │     • Max active applications: 5                                  │  │
│  │     • User's active count: 2                                      │  │
│  │     ✓ Eligible                                                    │  │
│  │                                                                    │  │
│  │  3. Generate reference number                                     │  │
│  │     • Format: APP-YYYYMMDD-XXXXX                                  │  │
│  │     • Generated: APP-20260206-00123                               │  │
│  │                                                                    │  │
│  │  → PROCEED TO DATABASE                                            │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└────────────────────────┬────────────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  CHECKPOINT 13: DATABASE ACCESS                                         │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  Database Connection                                              │  │
│  │  • Pool: Get connection from pool                                 │  │
│  │  • Available: 3/10 connections                                    │  │
│  │  • TLS: Encrypted connection                                      │  │
│  │  ✓ Connection acquired                                            │  │
│  └───────────────────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  SQL Query Execution (Parameterized)                              │  │
│  │  Query:                                                           │  │
│  │    INSERT INTO applications (                                     │  │
│  │      user_id, product_id, status, answers, reference, created_at │  │
│  │    ) OUTPUT INSERTED.id                                           │  │
│  │    VALUES (@0, @1, @2, @3, @4, GETDATE())                         │  │
│  │                                                                    │  │
│  │  Parameters: [123, 1, 'draft', '{"personal.firstName":"John"}',  │  │
│  │               'APP-20260206-00123']                               │  │
│  │                                                                    │  │
│  │  ✓ No SQL injection (parameterized)                               │  │
│  │  ✓ Executed successfully                                          │  │
│  │  • Result: applicationId = 456                                    │  │
│  └───────────────────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  Audit Log Entry                                                  │  │
│  │  Query:                                                           │  │
│  │    INSERT INTO audit_log (                                        │  │
│  │      event_type, user_id, ip_address, path, metadata            │  │
│  │    ) VALUES (                                                     │  │
│  │      'APPLICATION_CREATED', 123, '102.45.67.89',                  │  │
│  │      '/applications', '{"applicationId":456}'                     │  │
│  │    )                                                              │  │
│  │  ✓ Logged                                                         │  │
│  └───────────────────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  Return Connection to Pool                                        │  │
│  │  • Available: 4/10 connections                                    │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└────────────────────────┬────────────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  CHECKPOINT 14: RESPONSE GENERATION                                     │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  Build Response                                                   │  │
│  │  {                                                                │  │
│  │    "success": true,                                               │  │
│  │    "applicationId": 456,                                          │  │
│  │    "reference": "APP-20260206-00123",                             │  │
│  │    "status": "draft"                                              │  │
│  │  }                                                                │  │
│  └───────────────────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  Add Response Headers                                             │  │
│  │  • X-Correlation-ID: 550e8400-e29b-41d4-a716-446655440000         │  │
│  │  • X-Token-Expiring-Soon: true                                    │  │
│  │  • X-RateLimit-Remaining: 254                                     │  │
│  │  • Content-Type: application/json                                 │  │
│  └───────────────────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  Log Response                                                     │  │
│  │  • Winston: "POST /applications 201 45ms user:123"                │  │
│  │  • Correlation ID: 550e8400-e29b-41d4-a716-446655440000           │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└────────────────────────┬────────────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  CHECKPOINT 15: NGINX RESPONSE                                          │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  Add Security Headers (if not already present)                    │  │
│  │  • Strict-Transport-Security: max-age=31536000                    │  │
│  │  • X-Frame-Options: DENY                                          │  │
│  │  • X-Content-Type-Options: nosniff                                │  │
│  │  • Content-Security-Policy: default-src 'self'...                 │  │
│  └───────────────────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  Compress Response (if applicable)                                │  │
│  │  • Gzip enabled for JSON                                          │  │
│  │  • Original: 1,234 bytes                                          │  │
│  │  • Compressed: 456 bytes                                          │  │
│  │  • Compression ratio: 63%                                         │  │
│  └───────────────────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  TLS Encryption                                                   │  │
│  │  • Encrypt response with session key                              │  │
│  │  • Send over established TLS connection                           │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└────────────────────────┬────────────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  USER BROWSER                                                           │
│  • Receives encrypted response                                          │
│  • Decrypts using TLS                                                   │
│  • Status: 201 Created                                                  │
│  • Body: { applicationId: 456, ... }                                    │
│  • Frontend updates UI                                                  │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## Security Checkpoint Summary

| # | Checkpoint | Purpose | Pass/Fail Action |
|---|-----------|---------|------------------|
| 1 | UFW Firewall | Port filtering | Pass: Allow; Fail: Drop packet |
| 2 | SSL/TLS Handshake | Encrypt communication | Pass: Establish tunnel; Fail: Connection refused |
| 3 | Nginx Rate Limit | DoS prevention | Pass: Forward; Fail: 429 Too Many Requests |
| 4 | Nginx Size Check | Large payload DoS | Pass: Forward; Fail: 413 Payload Too Large |
| 5 | Correlation ID | Request tracing | Always pass (add ID) |
| 6 | Request Logger | Audit trail | Always pass (log only) |
| 7 | Global Rate Limit | API abuse prevention | Pass: Continue; Fail: 429 Too Many Requests |
| 8 | Body Parser | Parse JSON | Pass: Continue; Fail: 400 Bad Request |
| 9 | Cookie Parser | Extract cookies | Always pass |
| 10 | requireAuth | Authentication | Pass: Set req.user; Fail: 401 Unauthorized |
| 11 | CSRF Protection | CSRF prevention | Pass: Continue; Fail: 403 Forbidden |
| 12 | Route Rate Limit | Endpoint-specific limit | Pass: Continue; Fail: 429 Too Many Requests |
| 13 | Input Validation | Invalid data rejection | Pass: Continue; Fail: 400 Validation Error |
| 14 | Form Schema Validation | Dynamic form security | Pass: Continue; Fail: 400 Invalid Fields |
| 15 | Sanitization | XSS prevention | Always pass (sanitize) |
| 16 | Authorization | Access control | Pass: Continue; Fail: 403 Forbidden |
| 17 | Business Logic | Application rules | Pass: Continue; Fail: 400/409 Business Error |
| 18 | SQL Execution | Database operation | Pass: Return data; Fail: 500 Internal Error |
| 19 | Audit Logging | Security trail | Always pass (log) |
| 20 | Response Build | Create response | Always pass |

**Total Security Checkpoints**: 20 per request

---

## Failed Request Example (Unauthorized)

```
User Request → Nginx → Backend
                         │
                         ▼
                 ┌──────────────────┐
                 │  requireAuth     │
                 │  • Token expired │
                 │  ✗ FAIL          │
                 └────────┬─────────┘
                          │
                          ▼
                 ┌──────────────────┐
                 │  Clear Cookies   │
                 │  • accessToken   │
                 │  • refreshToken  │
                 └────────┬─────────┘
                          │
                          ▼
                 ┌──────────────────┐
                 │  Log Event       │
                 │  TOKEN_EXPIRED   │
                 └────────┬─────────┘
                          │
                          ▼
                 ┌──────────────────┐
                 │  Return 401      │
                 │  {               │
                 │   error:         │
                 │   "unauthorized" │
                 │  }               │
                 └────────┬─────────┘
                          │
                          ▼
                    User Browser
                    • Redirect to /login
                    • Clear local state
```

---

## Document Upload Security Flow

```
┌────────┐
│  User  │ Select PDF file (5 MB)
└───┬────┘
    │ POST /api/uploads
    │ Content-Type: multipart/form-data
    │ File: document.pdf
    ▼
[Checkpoints 1-10: Same as above]
    │
    ▼
┌──────────────────────────────────────────────────────┐
│  UPLOAD-SPECIFIC SECURITY                            │
│  ┌────────────────────────────────────────────────┐  │
│  │  Multer File Parsing                           │  │
│  │  • Max file size: 10 MB                        │  │
│  │  • Current: 5 MB                               │  │
│  │  ✓ Within limit                                │  │
│  │  • Store in memory: req.file.buffer            │  │
│  └────────────────────────────────────────────────┘  │
│  ┌────────────────────────────────────────────────┐  │
│  │  Filename Validation                           │  │
│  │  • Original: "my document.pdf"                 │  │
│  │  • Check: No directory traversal (../)         │  │
│  │  • Check: No null bytes (\0)                   │  │
│  │  • Check: No control characters                │  │
│  │  • Check: Not reserved name (CON, PRN)         │  │
│  │  ✓ Valid filename                              │  │
│  └────────────────────────────────────────────────┘  │
│  ┌────────────────────────────────────────────────┐  │
│  │  Filename Sanitization                         │  │
│  │  • Remove path components                      │  │
│  │  • Unicode normalization                       │  │
│  │  • Keep: [a-zA-Z0-9._-]                        │  │
│  │  • Sanitized: "my_document.pdf"                │  │
│  └────────────────────────────────────────────────┘  │
│  ┌────────────────────────────────────────────────┐  │
│  │  Magic Byte Validation                         │  │
│  │  • Read first 8 bytes: 25 50 44 46 2D 31 2E 34 │  │
│  │  • Signature: %PDF-1.4                         │  │
│  │  • Claimed MIME: application/pdf               │  │
│  │  • Detected: application/pdf                   │  │
│  │  ✓ Match confirmed                             │  │
│  └────────────────────────────────────────────────┘  │
│  ┌────────────────────────────────────────────────┐  │
│  │  Content Scanning                              │  │
│  │  • Check for executable signatures (PE, ELF)   │  │
│  │    ✓ None found                                │  │
│  │  • Check for embedded scripts                  │  │
│  │    ✓ None found                                │  │
│  │  • PDF security scan:                          │  │
│  │    - Check for /JavaScript                     │  │
│  │    - Check for /Launch actions                 │  │
│  │    - Check for /SubmitForm                     │  │
│  │    ✓ Safe PDF                                  │  │
│  │  • Polyglot detection                          │  │
│  │    ✓ Not polyglot                              │  │
│  │  • ZIP bomb detection                          │  │
│  │    ✓ Not compressed                            │  │
│  └────────────────────────────────────────────────┘  │
│  ┌────────────────────────────────────────────────┐  │
│  │  Generate Secure Filename                      │  │
│  │  • Format: timestamp_random.ext                │  │
│  │  • Generated: 1707206700000_a1b2c3d4e5f6.pdf   │  │
│  └────────────────────────────────────────────────┘  │
│  ┌────────────────────────────────────────────────┐  │
│  │  Store in Database                             │  │
│  │  INSERT INTO kyc_documents (                   │  │
│  │    user_id, file_content, file_name,           │  │
│  │    mime_type, file_size, uploaded_at           │  │
│  │  ) VALUES (@0, @1, @2, @3, @4, GETDATE())      │  │
│  │                                                 │  │
│  │  • file_content: VARBINARY(MAX) = 5,242,880 bytes│ │
│  │  ✓ Stored (encrypted via TDE if enabled)      │  │
│  │  • documentId: 789                             │  │
│  └────────────────────────────────────────────────┘  │
│  ┌────────────────────────────────────────────────┐  │
│  │  Queue Textract Job                            │  │
│  │  • textractQueue.add('analyze-document', {     │  │
│  │      documentId: 789,                          │  │
│  │      userId: 123                               │  │
│  │    })                                          │  │
│  │  ✓ Queued for OCR processing                   │  │
│  └────────────────────────────────────────────────┘  │
│  ┌────────────────────────────────────────────────┐  │
│  │  Log Security Event                            │  │
│  │  • Event: DOCUMENT_UPLOADED                    │  │
│  │  • Metadata: { documentId: 789, size: 5MB }    │  │
│  └────────────────────────────────────────────────┘  │
│  ┌────────────────────────────────────────────────┐  │
│  │  Return Response                               │  │
│  │  Status: 201 Created                           │  │
│  │  {                                             │  │
│  │    "documentId": 789,                          │  │
│  │    "status": "uploaded",                       │  │
│  │    "queueStatus": "pending"                    │  │
│  │  }                                             │  │
│  └────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────┘
```

---

## Encryption Points

```
┌─────────────────────────────────────────────────────────────┐
│  DATA FLOW WITH ENCRYPTION                                  │
└─────────────────────────────────────────────────────────────┘

Browser ──[TLS 1.3]──> Nginx ──[HTTP]──> Backend ──[TLS]──> Database
  │                      │                  │                  │
  │ Encrypted            │ Decrypted        │ Encrypted        │ Encrypted
  │ (AES-GCM)            │ (Plaintext)      │ (TLS)            │ (TDE)
  │                      │                  │                  │
  ├─ Cookie: encrypted   ├─ Proxy headers   ├─ Parameterized  ├─ VARBINARY
  │  in transit          │  added           │  queries         │  BLOBs
  │                      │                  │                  │
  └─ HTTPS enforced      └─ Rate limited    └─ Validated      └─ Backed up
                            via HSTS           input             daily


Backend ──[HTTPS]──> AWS Services (Rekognition, Textract, S3)
  │
  │ Encrypted
  │ (TLS 1.2+)
  │
  ├─ AWS SDK enforces HTTPS
  ├─ Credentials encrypted in DB (AES-256-GCM)
  └─ S3 server-side encryption (AES256)


Backend ──[HTTPS]──> SendGrid (Email API)
  │
  │ Encrypted
  │ (TLS 1.2+)
  │
  ├─ API key encrypted in DB (AES-256-GCM)
  └─ Email content over TLS


Backend ──[HTTPS]──> Keycloak (SSO)
  │
  │ Encrypted
  │ (TLS 1.2+)
  │
  ├─ OAuth2 token exchange
  ├─ User info retrieval
  └─ Keycloak token NOT stored (one-time use)
```

---

## Security Event Flow

```
Security Event Triggered
         │
         ├──────────────────┬──────────────────┐
         │                  │                  │
         ▼                  ▼                  ▼
┌──────────────┐  ┌──────────────┐  ┌──────────────┐
│   Winston    │  │   Database   │  │    Alerts    │
│   Logger     │  │   audit_log  │  │  (Critical)  │
│              │  │              │  │              │
│ • Console    │  │ • Persistent │  │ • Email      │
│ • File       │  │ • Queryable  │  │ • Slack      │
│ • Structured │  │ • Indexed    │  │ • SMS        │
└──────────────┘  └──────────────┘  └──────────────┘
```

**Critical Events Triggering Alerts**:
- `ACCOUNT_LOCKED`
- `PRIVILEGE_ESCALATION`
- `MALICIOUS_FILE_BLOCKED`
- `VIRUS_DETECTED`
- `MULTIPLE_FAILED_LOGINS` (>10 in 5 minutes)

---

## Zero-Trust Verification

```
EVERY REQUEST VALIDATES:

┌─────────────────┐
│   Who are you?  │ → Authentication (JWT, API key)
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│   Prove it      │ → Token signature, revocation check
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│   Still valid?  │ → Session age, token expiration
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│   Can you do    │ → Authorization (roles, ownership)
│   this action?  │
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│   Is this data  │ → Input validation, sanitization
│   safe?         │
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│   Log what you  │ → Security event logging
│   did           │
└─────────────────┘
```

**Never trust, always verify.**

---

## Summary

Every request through NedAccess passes through **20 security checkpoints**:

1. ✅ Firewall filtering
2. ✅ TLS encryption
3. ✅ Rate limiting (nginx)
4. ✅ Size limits (nginx)
5. ✅ Correlation ID
6. ✅ Request logging
7. ✅ Rate limiting (express)
8. ✅ JSON parsing
9. ✅ Cookie parsing
10. ✅ Authentication (JWT)
11. ✅ CSRF protection
12. ✅ Route-specific rate limiting
13. ✅ Input validation (Zod)
14. ✅ Form schema validation
15. ✅ Sanitization (XSS)
16. ✅ Authorization (RBAC)
17. ✅ Business logic validation
18. ✅ SQL execution (parameterized)
19. ✅ Audit logging
20. ✅ Response encryption

**Average request time**: ~150ms (including all checks)

---

**Last Updated**: February 6, 2026  
**Maintained By**: NedAccess Security Team
