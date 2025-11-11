# NedAccess Backend Flows and Architecture

**Version:** 1.0.0  
**Last Updated:** 2025-11-07

---

## Table of Contents

1. [System Architecture](#system-architecture)
2. [Authentication Flow](#authentication-flow)
3. [User Self-Service KYC Flow](#user-self-service-kyc-flow)
4. [Agent-Driven KYC Flow](#agent-driven-kyc-flow)
5. [Application Submission Flow](#application-submission-flow)
6. [Document Upload Flow](#document-upload-flow)
7. [Profile Management Flow](#profile-management-flow)
8. [Integration API Flow](#integration-api-flow)
9. [Data Model](#data-model)
10. [Security Architecture](#security-architecture)

---

## System Architecture

### Technology Stack

**Backend:**
- **Runtime:** Node.js v20.x
- **Framework:** Express.js
- **Language:** TypeScript
- **Database:** Microsoft SQL Server
- **ORM:** TypeORM
- **Process Manager:** PM2
- **Web Server:** nginx (reverse proxy)

**AWS Services:**
- **AWS Rekognition:** Face liveness detection
- **AWS Textract:** Document text extraction
- **AWS S3:** Document storage (optional)

**External Services:**
- **SMTP:** Email notifications
- **SFTP:** Document export (optional)

### Architecture Diagram

```
┌─────────────┐
│   Client    │
│  (Browser)  │
└──────┬──────┘
       │
       │ HTTPS
       │
┌──────▼──────────────────────────┐
│        nginx (Port 443)         │
│  - SSL/TLS termination          │
│  - Static file serving          │
│  - Reverse proxy                │
└──────┬──────────────────────────┘
       │
       │ HTTP (internal)
       │
┌──────▼──────────────────────────┐
│   Express.js (Port 4000)        │
│  - API Routes                   │
│  - Middleware                   │
│  - Business Logic               │
└──────┬──────────────────────────┘
       │
       ├──────────────┬──────────────┬────────────┐
       │              │              │            │
┌──────▼──────┐  ┌───▼────┐   ┌────▼─────┐  ┌──▼─────┐
│   SQL       │  │  AWS   │   │   SMTP   │  │  SFTP  │
│   Server    │  │Services│   │  Server  │  │ Server │
│ (MSSQL)     │  └────────┘   └──────────┘  └────────┘
└─────────────┘
```

### Deployment Architecture

```
Production Server (102.218.213.62)
├── /var/www/nedaccess.today.com.na/
│   ├── backend/
│   │   ├── dist/              (Compiled JS)
│   │   ├── .env               (Configuration)
│   │   ├── node_modules/
│   │   └── ecosystem.config.js (PM2 config)
│   ├── frontend/
│   │   ├── dist/              (Built assets)
│   │   └── ecosystem.config.js
│   └── source/                (Git repository)
├── /var/log/nedaccess/
│   ├── backend-*.log
│   ├── frontend-*.log
│   └── nginx/
└── /etc/nginx/
    └── sites-enabled/nedaccess.today.com.na
```

---

## Authentication Flow

### Registration Flow

```
1. User Submits Registration
   └─> POST /auth/register
       ├─> Validate password strength
       ├─> Check email uniqueness
       ├─> Hash password (bcrypt, 12 rounds)
       ├─> Generate verification token (self-signup only)
       ├─> Insert into `users` table
       ├─> Audit log entry
       └─> Send verification email
           └─> Return 201 Created

2. User Clicks Email Link
   └─> GET /auth/verify-email?token=xxx
       ├─> Validate token
       ├─> Check expiration (24 hours)
       ├─> Update `email_verified_at`
       ├─> Clear verification token
       └─> Return success

3. User Can Now Login
```

### Login Flow

```
1. User Submits Credentials
   └─> POST /auth/login
       ├─> Find user by email
       ├─> Check account status
       │   ├─> Email verified?
       │   ├─> Account locked?
       │   └─> Requires password change?
       ├─> Verify password (bcrypt compare)
       ├─> Check failed login attempts
       ├─> Generate JWT tokens
       │   ├─> Access token (7 days)
       │   └─> Refresh token (30 days)
       ├─> Check profile completeness
       ├─> Reset failed login counter
       └─> Return tokens + user data

2. Client Stores Tokens
   └─> localStorage or httpOnly cookies

3. Client Makes Authenticated Requests
   └─> Header: Authorization: Bearer <access_token>

4. Token Expires
   └─> POST /auth/refresh
       ├─> Validate refresh token
       ├─> Generate new access token
       └─> Return new access token
```

### Middleware Stack

```
Request
  │
  ├─> CORS Check
  │     └─> Validate origin
  │
  ├─> Rate Limiting
  │     └─> Check request count per IP
  │
  ├─> CSRF Protection
  │     └─> Validate CSRF token
  │
  ├─> Request Logging
  │     └─> Log request details
  │
  ├─> Authentication (requireAuth)
  │     ├─> Extract JWT from header
  │     ├─> Verify signature
  │     ├─> Check expiration
  │     └─> Attach user to req.user
  │
  ├─> Authorization (requireRole)
  │     └─> Check user roles
  │
  ├─> Idempotency
  │     └─> Prevent duplicate requests
  │
  └─> Route Handler
        └─> Business logic
```

---

## User Self-Service KYC Flow

### Overview

Users complete KYC themselves using AWS Rekognition (liveness) and AWS Textract (document verification).

### Flow Diagram

```
┌─────────────────────┐
│  1. Start Liveness  │
│  POST /kyc/liveness │
│     /start          │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  2. Face Liveness   │
│  (AWS Rekognition)  │
│  - User faces       │
│    camera           │
│  - Performs         │
│    challenges       │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  3. Get Result      │
│  GET /kyc/liveness  │
│     /:id/result     │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  4. Upload Docs     │
│  POST /uploads      │
│  - Selfie           │
│  - ID Front         │
│  - ID Back          │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  5. Submit Identity │
│  POST /kyc/identity │
│     /verify         │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  6. AWS Processing  │
│  - Textract extract │
│  - Compare faces    │
│  - Validate data    │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  7. KYC Decision    │
│  - PASSED/FAILED    │
│  - Update user      │
│  - Normalize data   │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  8. Populate Tables │
│  - identities       │
│  - contact_details  │
│  - addresses        │
│  - kyc_sessions     │
└─────────────────────┘
```

### Database Updates

**On KYC Success:**
1. `users.kyc_status` = 'PASSED'
2. `users.kyc_passed_at` = NOW
3. `users.kyc_valid_until` = NOW + 2 years
4. `kyc_sessions.status` = 'PASSED'
5. `kyc_sessions.completed_at` = NOW
6. Insert/Update `identities` (normalized data)
7. Insert/Update `contact_details`
8. Insert/Update `addresses`
9. Move documents from temp to `kyc_documents`
10. Audit log entry

---

## Agent-Driven KYC Flow

### Overview

Agents manually verify clients in-person and capture details directly.

### Flow Diagram

```
┌─────────────────────┐
│  1. Agent Login     │
│  POST /auth/login   │
│  (agent role)       │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  2. Search/Create   │
│     Client          │
│  GET /agents/       │
│      clients/search │
│  POST /agents/      │
│       clients       │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  3. Upload Client   │
│     Documents       │
│  POST /uploads      │
│  (as client)        │
│  - ID Front         │
│  - ID Back          │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  4. Capture Details │
│  (Agent verifies    │
│   in person)        │
│  - Identity         │
│  - Contact          │
│  - Address          │
│  - Employment       │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  5. Submit KYC      │
│  POST /agents/kyc   │
│       /run          │
│  - All captured     │
│    details          │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  6. Instant         │
│     Approval        │
│  - No AWS check     │
│  - Agent verified   │
│  - Status: PASSED   │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  7. Populate Tables │
│  - identities       │
│  - contact_details  │
│  - addresses        │
│  - employment_      │
│    details          │
│  - kyc_sessions     │
└─────────────────────┘
```

### Key Differences from User KYC

| Aspect | User Self-Service | Agent-Driven |
|--------|-------------------|--------------|
| **AWS Verification** | Yes (Rekognition + Textract) | No |
| **Liveness Check** | Required | Not required |
| **Processing Time** | Async (2-5 minutes) | Instant |
| **Approval** | Automated | Instant (agent verified) |
| **Data Capture** | Extracted from documents | Manually entered by agent |
| **Employment Data** | Optional (later) | Captured upfront |
| **Extended Fields** | Basic only | Full (marital status, place of birth, etc.) |

---

## Application Submission Flow

### Standard Application Flow

```
┌─────────────────────┐
│  1. Check KYC       │
│  GET /kyc/status    │
│  (must be PASSED)   │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  2. Get Product     │
│     Form            │
│  GET /products/:key │
│       /form         │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  3. Create Draft    │
│  POST /applications │
│  {productKey}       │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  4. Get Prefill     │
│  GET /applications  │
│      /:id/prefill   │
│  (from profile)     │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  5. User Fills Form │
│  PUT /applications  │
│      /:id/answers   │
│  (auto-saves)       │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  6. Upload Docs     │
│  POST /uploads      │
│  POST /applications │
│       /:id/documents│
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  7. Validate Form   │
│  - Required fields  │
│  - Field types      │
│  - Conditional      │
│    logic            │
│  - Document reqs    │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  8. Submit          │
│  POST /applications │
│       /:id/submit   │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  9. Update Status   │
│  - status:          │
│    SUBMITTED        │
│  - submitted_at     │
│  - Assign ref #     │
│  - Audit log        │
│  - Email            │
│    notification     │
└─────────────────────┘
```

### Agent Application Flow

Same as above, but:
- Agent submits on behalf of client
- Uses `/agent-applications` endpoints
- Stored in `agent_applications` table (separate)
- Links to both agent and client IDs

---

## Document Upload Flow

### Two-Phase Upload

```
Phase 1: Temporary Upload
┌─────────────────────┐
│  1. Upload File     │
│  POST /uploads      │
│  multipart/form-    │
│  data               │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  2. Store in        │
│     temporary_      │
│     uploads table   │
│  - file_content     │
│    (BLOB)           │
│  - expires_at       │
│    (24 hours)       │
│  - user_id          │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  3. Return tempId   │
│  {tempId: 123}      │
└─────────────────────┘

Phase 2: Register to Application
┌─────────────────────┐
│  4. Register Doc    │
│  POST /applications │
│       /:id/         │
│       documents     │
│  {docKey, tempId}   │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  5. Move to         │
│     application_    │
│     documents       │
│  - Copy BLOB        │
│  - Link to app      │
│  - Set doc_key      │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  6. Cleanup Temp    │
│  DELETE FROM        │
│  temporary_uploads  │
│  WHERE id=tempId    │
└─────────────────────┘
```

### Document Storage Strategy

**Current:** Binary BLOB in database
- Pros: Simple, no external dependencies
- Cons: Database size, backup complexity

**Future:** S3 storage (optional)
- Pros: Scalable, separate backup
- Cons: Network latency, AWS dependency

---

## Profile Management Flow

### Data Normalization

User data is stored in normalized tables:

```
┌────────────┐
│   users    │  (Core account)
│  - id      │
│  - email   │
│  - roles   │
│  - kyc_    │
│    status  │
└──────┬─────┘
       │ 1:1
       ├─────────────────────┐
       │                     │
       ▼                     ▼
┌──────────────┐      ┌─────────────┐
│  identities  │      │  contact_   │
│  - user_id   │      │   details   │
│  - first_    │      │  - user_id  │
│    name      │      │  - mobile   │
│  - last_name │      │  - email    │
│  - id_number │      │  - allow_   │
│  - dob       │      │    email    │
│  - ...       │      └─────────────┘
└──────────────┘
       │
       │ 1:N
       ▼
┌──────────────┐
│  addresses   │
│  - user_id   │
│  - type      │
│  - city      │
│  - is_       │
│    primary   │
└──────────────┘
       │
       │ 1:1
       ▼
┌──────────────┐
│  employment_ │
│   details    │
│  - user_id   │
│  - status    │
│  - income    │
│  - ...       │
└──────────────┘
```

### Profile Completion Flow

```
1. User Completes KYC
   └─> Populates: identities

2. User Updates Profile
   └─> PUT /profile/contact
       └─> Populates: contact_details
   
   └─> POST /profile/addresses
       └─> Populates: addresses
   
   └─> PUT /profile/employment
       └─> Populates: employment_details

3. Profile Completeness Check
   └─> GET /profile/completeness
       └─> Returns:
           - isComplete: true/false
           - completionPercentage: 0-100
           - missingSteps: [...]
```

---

## Integration API Flow

### API Key Authentication

```
1. Admin Creates API Key
   └─> POST /admin/api-keys
       ├─> Generate key: sk_prod_xxx
       ├─> Assign scopes
       │   - applications:read
       │   - applications:write
       │   - documents:read
       ├─> Store hash in database
       └─> Return key (show once)

2. Integration Uses Key
   └─> GET /integrations/applications
       Header: X-API-Key: sk_prod_xxx
       ├─> Validate key hash
       ├─> Check scopes
       ├─> Check rate limits
       ├─> Log API usage
       └─> Return data

3. Audit Logging
   └─> Every API key request logged:
       - api_key_request_logs table
       - Endpoint, status, response time
       - IP, user agent
       - Application ID (if applicable)
```

### Document Download Security

**Direct Download:**
```
GET /integrations/applications/:id/documents/:docId/download
└─> Requires API key
└─> Immediate binary stream
└─> Audit logged
```

**Signed Temporary URL:**
```
POST /integrations/applications/:id/documents/:docId/link
└─> Requires API key
└─> Returns temporary URL (10 min default)
└─> URL format: /downloads/kind=appdoc&id=14&exp=XXX&sig=YYY
└─> No auth required for signed URL (time-limited)
└─> Audit logged on creation and access
```

---

## Data Model

### Core Tables

**users**
- Authentication & authorization
- KYC status tracking
- Profile references

**identities** (Normalized KYC data)
- First name, last name, middle name
- Date of birth, sex, nationality
- ID type, ID number
- Marital status, place of birth
- Passport details (if applicable)
- Verification source (aws_kyc, agent_kyc)

**contact_details**
- Mobile phone (country code + number)
- Email address
- Communication preferences

**addresses**
- Address type (RESIDENTIAL, POSTAL)
- Full address components
- City, region, postal code, country
- Primary address flag

**employment_details**
- Employment status
- Occupation, employer name
- Income frequency, total monthly income
- Source of funds (checkboxes)
- Marital property status

**applications**
- User applications (self-submitted)
- Product reference
- Status tracking
- Submission timestamp

**agent_applications**
- Agent-submitted applications
- Links agent_id and client_id
- Separate from regular applications

**application_documents**
- Documents attached to applications
- Binary BLOB storage
- Document key/type

**kyc_sessions**
- KYC attempt tracking
- Status (PENDING, PASSED, FAILED)
- AWS session IDs
- Completion timestamps

**kyc_documents**
- User-uploaded KYC documents
- Selfies, ID photos
- Binary BLOB storage

**temporary_uploads**
- Temporary file storage (24 hours)
- Before attachment to application
- Auto-cleanup on expiration

**audit_logs** (separate database)
- All user actions
- Admin actions
- System events
- Immutable records

---

## Security Architecture

### Defense in Depth

**Layer 1: Network**
- nginx reverse proxy
- SSL/TLS encryption (HTTPS only)
- Firewall rules (ports 80, 443, 22 only)

**Layer 2: Application**
- Rate limiting (per endpoint)
- CORS restrictions
- CSRF protection
- Request size limits

**Layer 3: Authentication**
- JWT with HMAC-SHA256
- Bcrypt password hashing (12 rounds)
- Refresh token rotation
- Account lockout after failed attempts

**Layer 4: Authorization**
- Role-based access control (RBAC)
- Resource ownership checks
- Middleware stack validation

**Layer 5: Data**
- SQL injection prevention (parameterized queries)
- Input validation (Zod schemas)
- Output sanitization
- Secure file storage (binary BLOBs)

**Layer 6: Monitoring**
- Comprehensive audit logging
- API request logging
- Error tracking
- Security event alerts

### Sensitive Data Handling

**Passwords:**
- Never stored in plain text
- Bcrypt hash (12 rounds)
- Never logged or returned in API

**JWT Secrets:**
- Environment variables
- Rotated periodically
- Never committed to git

**API Keys:**
- Hashed before storage (SHA-256)
- Prefix shown for identification
- Full key shown only once at creation

**KYC Documents:**
- Binary BLOB in database
- No filesystem exposure
- Access audit logged
- Temporary URLs time-limited

**Personal Data:**
- Encrypted in transit (HTTPS)
- Access controlled by auth
- Audit trail for all access
- GDPR/POPIA compliance ready

---

## Performance Considerations

### Database Optimization

- Indexed columns: `user_id`, `email`, `application_id`
- Query parameterization (prevents SQL injection + query plan caching)
- Connection pooling (TypeORM)
- Prepared statements

### Caching Strategy

- Static assets (nginx): 1 year cache
- API responses: No cache (real-time data)
- JWT validation: In-memory cache of active tokens

### Scalability

**Current (Single Server):**
- PM2 process management
- Single backend instance
- Database connection pooling

**Future (Horizontal Scaling):**
- Multiple backend instances (load balanced)
- Redis for session storage
- Separate database read replicas
- CDN for static assets

---

## Error Handling

### Error Levels

**User Errors (4xx):**
- Logged at INFO level
- Returned with helpful message
- No stack traces exposed

**Server Errors (5xx):**
- Logged at ERROR level
- Full stack trace to logs
- Generic message to user
- Alert sent to ops team

### Error Response Format

```json
{
  "error": "error_code",
  "message": "Human-readable message",
  "details": {
    "field": "validation details"
  }
}
```

---

## Monitoring & Observability

### Health Checks

- `/healthz` - Basic health
- `/healthz/aws` - AWS services connectivity
- `/healthz/db` - Database connectivity (internal)

### Metrics Tracked

- Request rate (per endpoint)
- Response time (percentiles)
- Error rate (5xx responses)
- KYC success rate
- Application submission rate
- API key usage

### Logs

**Application Logs:**
- `/var/log/nedaccess/backend-out.log`
- `/var/log/nedaccess/backend-error.log`

**nginx Logs:**
- `/var/log/nedaccess/access.log`
- `/var/log/nedaccess/error.log`

**Audit Logs:**
- Separate database: `nedaccess_logs`
- Table: `audit_logs`
- Immutable records

---

## Deployment Process

See `PRODUCTION_DEPLOYMENT_GUIDE.md` for full deployment details.

**Quick Summary:**
1. Code tested on staging
2. Create Git release tag from staging branch
3. Run deployment script on production
4. Script handles: build, migrate, restart, verify
5. Zero-downtime deployment (PM2)
6. Health checks before declaring success
7. Easy rollback (deploy previous tag)

---

## Future Enhancements

### Planned Features

1. **Webhooks**
   - Application status changes
   - KYC completion
   - Document processing

2. **GraphQL API**
   - Alternative to REST
   - Flexible queries
   - Reduced over-fetching

3. **Microservices**
   - Separate KYC service
   - Document processing service
   - Notification service

4. **Enhanced Monitoring**
   - Distributed tracing
   - APM integration
   - Real-time dashboards

5. **Advanced Security**
   - 2FA support
   - Biometric authentication
   - Enhanced fraud detection

---

## Support & Documentation

- **API Docs:** `BACKEND_API_DOCUMENTATION.md`
- **Deployment:** `PRODUCTION_DEPLOYMENT_GUIDE.md`
- **Quick Reference:** `PROD_QUICK_REFERENCE.md`

---

**Last Updated:** 2025-11-07  
**Version:** 1.0.0


