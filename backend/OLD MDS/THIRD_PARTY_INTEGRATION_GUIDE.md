# Third-Party Integration Guide for NedAccess API

## Overview

The NedAccess API provides a comprehensive REST API for third-party integrations using **API Key authentication**. This allows external systems to query submitted applications, manage application data, and access user information programmatically.

---

## Table of Contents

- [Authentication](#authentication)
- [API Key Management](#api-key-management)
- [Available Scopes](#available-scopes)
- [Integration Endpoints](#integration-endpoints)
  - [Applications](#applications)
  - [Users](#users)
  - [Documents](#documents)
  - [CSV Export](#csv-export)
- [Rate Limiting](#rate-limiting)
- [Request Logging & Analytics](#request-logging--analytics)
- [Error Handling](#error-handling)
- [Example Workflows](#example-workflows)
- [Best Practices](#best-practices)

---

## Authentication

### API Key Format

API keys follow this format:
```
sk_[64-character-hex-string]
```

Example: `sk_a1b2c3d4e5f6...`

### Authentication Methods

**Method 1: X-API-Key Header** (Recommended)
```http
GET /integrations/applications HTTP/1.1
Host: api.nedaccess.com
X-API-Key: sk_your_api_key_here
```

**Method 2: Authorization Header**
```http
GET /integrations/applications HTTP/1.1
Host: api.nedaccess.com
Authorization: ApiKey sk_your_api_key_here
```

### Security Features

- ✅ Keys are **SHA-256 hashed** before storage
- ✅ Only the **prefix** (first 12 chars) is stored in plain text
- ✅ Keys shown **only once** during creation
- ✅ Automatic **expiration** support (optional)
- ✅ **Revocation** with audit trail
- ✅ **Scope-based** access control
- ✅ **IP hashing** in logs (no PII storage)

---

## API Key Management

### Creating API Keys (Admin Only)

**Endpoint:** `POST /admin/api-keys`

**Authentication:** JWT (Admin role required)

**Request Body:**
```json
{
  "name": "Production Integration - Partner XYZ",
  "scopes": [
    "applications:read",
    "applications:write",
    "users:read"
  ],
  "expiresInDays": 365  // Optional: expires after 365 days
}
```

**Response (201 Created):**
```json
{
  "id": 1,
  "name": "Production Integration - Partner XYZ",
  "key": "sk_a1b2c3d4e5f6...",  // ⚠️ SAVE THIS NOW - shown only once!
  "keyPrefix": "sk_a1b2c3d4",
  "scopes": ["applications:read", "applications:write", "users:read"],
  "expiresAt": "2026-01-15T10:00:00Z",
  "createdAt": "2025-01-15T10:00:00Z",
  "warning": "Save this key now. You will not be able to see it again!"
}
```

⚠️ **CRITICAL**: The full API key is **only returned once** during creation. Store it securely immediately!

### Listing API Keys

**Endpoint:** `GET /admin/api-keys`

**Response:**
```json
{
  "keys": [
    {
      "id": 1,
      "name": "Production Integration",
      "keyPrefix": "sk_a1b2c3d4",
      "scopes": ["applications:read", "applications:write"],
      "isActive": true,
      "isExpired": false,
      "isRevoked": false,
      "lastUsedAt": "2025-01-15T14:30:00Z",
      "expiresAt": "2026-01-15T10:00:00Z",
      "createdBy": "admin-user-id",
      "createdAt": "2025-01-15T10:00:00Z"
    }
  ]
}
```

### Revoking API Keys

**Endpoint:** `PATCH /admin/api-keys/:id/revoke`

**Request Body:**
```json
{
  "reason": "Security incident - key compromised"  // Optional
}
```

**Response:**
```json
{
  "ok": true,
  "message": "API key \"Production Integration\" has been revoked",
  "revokedBy": "admin-user-id",
  "revokedAt": "2025-01-15T15:00:00Z"
}
```

### Viewing API Key Usage

**Endpoint:** `GET /admin/api-keys/:id/stats?days=30`

**Response:**
```json
{
  "apiKey": {
    "id": 1,
    "name": "Production Integration"
  },
  "stats": {
    "totalRequests": 15234,
    "errorCount": 45,
    "successRate": "99.70%",
    "avgResponseTime": 245,  // milliseconds
    "maxResponseTime": 3200,
    "totalBandwidth": 1024,  // MB
    "period": "30 days"
  }
}
```

### Viewing Request Logs

**Endpoint:** `GET /admin/api-keys/:id/logs`

**Query Parameters:**
- `start_date` - Filter from date (ISO 8601)
- `end_date` - Filter to date (ISO 8601)
- `status_code` - Filter by HTTP status
- `is_error` - Filter errors only (true/false)
- `endpoint` - Filter by endpoint pattern
- `page` - Page number (default: 1)
- `limit` - Results per page (default: 50, max: 100)

**Response:**
```json
{
  "apiKey": {
    "id": 1,
    "name": "Production Integration"
  },
  "logs": [
    {
      "id": 12345,
      "method": "GET",
      "endpoint": "/integrations/applications/:id/details",
      "scopeUsed": "applications:read",
      "statusCode": 200,
      "responseTimeMs": 245,
      "responseSizeBytes": 15234,
      "ipAddressHash": "abc123...",  // Hashed for privacy
      "ipCountry": "ZA",
      "applicationId": 123,
      "isError": false,
      "timestamp": "2025-01-15T14:30:00Z"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 50,
    "total": 15234,
    "totalPages": 305,
    "hasMore": true
  }
}
```

---

## Available Scopes

API keys must have one or more of the following scopes:

| Scope | Description | Endpoints Enabled |
|-------|-------------|-------------------|
| `applications:read` | Read application data | `GET /integrations/applications/*` |
| `applications:write` | Create and modify applications | `POST /integrations/applications`, `PATCH /integrations/applications/:id/status` |
| `applications:edit` | Edit application answers | `POST /integrations/applications/:id/edit-answers`, `POST /integrations/applications/:id/edit-section` |
| `users:read` | Read user profile and KYC data | `GET /integrations/users/:id` |
| `users:write` | Create and modify users | Future use |
| `documents:read` | Read application documents | `GET /integrations/applications/:id/documents` |
| `integration:applications:read` | CSV export access | `GET /integrations/applications/export/csv` |

### Scope Validation

If an API key lacks the required scope, the API returns:

```json
{
  "error": "insufficient_scope",
  "requiredScopes": ["applications:write"]
}
```

---

## Integration Endpoints

### Base URL

- **Staging:** `https://staging.nedaccess.com/integrations`
- **Production:** `https://api.nedaccess.com/integrations`

All integration endpoints are prefixed with `/integrations`.

---

### Applications

#### 1. List & Search Applications

**Endpoint:** `GET /integrations/applications`

**Required Scope:** `applications:read`

**Query Parameters:**
- `status` - Filter by status (DRAFT, SUBMITTED, APPROVED, etc.)
- `product_id` - Filter by product ID
- `user_email` - Filter by user email
- `date_from` - Filter from date (ISO 8601)
- `date_to` - Filter to date (ISO 8601)
- `page` - Page number (default: 1)
- `limit` - Results per page (default: 50, max: 100)

**Example Request:**
```http
GET /integrations/applications?status=SUBMITTED&product_id=1&page=1&limit=50
X-API-Key: sk_your_api_key_here
```

**Response (200 OK):**
```json
{
  "items": [
    {
      "id": 123,
      "user_id": "user-uuid",
      "product_id": 1,
      "status": "SUBMITTED",
      "created_at": "2025-01-15T10:00:00Z",
      "updated_at": "2025-01-15T10:30:00Z",
      "user_email": "john.doe@example.com",
      "product_name": "Personal Loan",
      "product_key": "personal_loan"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 50,
    "total": 1234,
    "totalPages": 25,
    "hasMore": true
  }
}
```

#### 2. Get Application Details

**Endpoint:** `GET /integrations/applications/:id/details`

**Required Scope:** `applications:read`

**Response (200 OK):**
```json
{
  "application": {
    "id": 123,
    "user_id": "user-uuid",
    "product_id": 1,
    "status": "SUBMITTED",
    "computed_snapshot": { /* Full application summary */ },
    "created_at": "2025-01-15T10:00:00Z"
  },
  "answers": [
    {
      "field_key": "personal_details.first_name",
      "field_value": "John"
    },
    {
      "field_key": "personal_details.last_name",
      "field_value": "Doe"
    }
  ],
  "sections": [
    {
      "section_key": "employment",
      "section_json": {
        "employer": "Acme Corp",
        "salary": 50000
      }
    }
  ],
  "documents": [
    {
      "id": 1,
      "doc_key": "id_document",
      "file_path": "[encrypted]",
      "mime_type": "application/pdf",
      "size_bytes": 1024000,
      "created_at": "2025-01-15T10:15:00Z"
    }
  ],
  "kyc": {
    "session": {
      "id": 456,
      "status": "PASSED",
      "notes": null,
      "created_at": "2025-01-15T09:00:00Z"
    },
    "identity": {
      "surname": "Doe",
      "first_names": "John",
      "id_type": "id",
      "id_number": "8001015800085",
      "dob": "1980-01-01",
      "country": "ZA",
      "gender": "M"
    },
    "comparisons": [
      {
        "compared_to": "id_front",
        "similarity": 0.95,
        "threshold": 0.85,
        "passed": true
      }
    ]
  },
  "snapshot": { /* Full computed application summary */ }
}
```

#### 3. Create Application

**Endpoint:** `POST /integrations/applications`

**Required Scope:** `applications:write`

**Request Body:**
```json
{
  "user_email": "john.doe@example.com",
  "product_id": 1,
  "answers": {
    "personal_details.first_name": "John",
    "personal_details.last_name": "Doe",
    "employment.employer": "Acme Corp"
  },
  "sections": {
    "employment": {
      "employer": "Acme Corp",
      "salary": 50000
    }
  }
}
```

**Response (201 Created):**
```json
{
  "application_id": 123,
  "user_id": "user-uuid",
  "product_id": 1,
  "status": "DRAFT",
  "created_at": "2025-01-15T10:00:00Z"
}
```

#### 4. Update Application Status

**Endpoint:** `PATCH /integrations/applications/:id/status`

**Required Scope:** `applications:write`

**Request Body:**
```json
{
  "status": "APPROVED",
  "reason": "Credit check passed",
  "notes": "Additional verification completed"
}
```

**Valid Statuses:**
- `DRAFT` - Application being created
- `SUBMITTED` - Application submitted for review
- `UNDER_REVIEW` - Being reviewed by ops
- `APPROVED` - Application approved
- `REJECTED` - Application rejected
- `OFFERED` - Offer made to customer
- `ACCEPTED` - Customer accepted offer
- `DECLINED` - Customer declined offer
- `REFERRED` - Referred to underwriting
- `PENDING_DOCUMENTS` - Waiting for documents
- `COMPLETED` - Process completed
- `CANCELLED` - Application cancelled

**Response (200 OK):**
```json
{
  "ok": true,
  "application_id": 123,
  "status": "APPROVED",
  "old_status": "SUBMITTED",
  "message": "Application 123 status updated from SUBMITTED to APPROVED"
}
```

#### 5. Edit Application Answers

**Endpoint:** `POST /integrations/applications/:id/edit-answers`

**Required Scope:** `applications:edit`

**Request Body:**
```json
{
  "edits": [
    {
      "key": "personal_details.first_name",
      "value": "Jonathan"
    },
    {
      "key": "employment.salary",
      "value": 55000
    }
  ],
  "reason": "Customer requested correction"
}
```

**Response (200 OK):**
```json
{
  "success": true,
  "answersUpdated": 2,
  "fieldsUpdated": [
    "personal_details.first_name",
    "employment.salary"
  ],
  "message": "Successfully updated 2 answer(s) via API integration"
}
```

**Audit Trail:** All edits are logged in `application_answer_edits` table with:
- Old value
- New value
- Edited by (API key name)
- Reason
- Timestamp

#### 6. Edit Application Section

**Endpoint:** `POST /integrations/applications/:id/edit-section`

**Required Scope:** `applications:edit`

**Request Body:**
```json
{
  "sectionKey": "employment",
  "json": {
    "employer": "New Employer Inc",
    "salary": 60000,
    "start_date": "2025-01-01"
  },
  "reason": "Customer changed jobs"
}
```

**Response (200 OK):**
```json
{
  "ok": true,
  "sectionKey": "employment"
}
```

---

### Users

#### 1. Get User Profile & KYC Data

**Endpoint:** `GET /integrations/users/:userId`

**Required Scope:** `users:read`

**Response (200 OK):**
```json
{
  "id": "user-uuid",
  "email": "john.doe@example.com",
  "cellPhone": "+27821234567",
  "kycStatus": "PASSED",
  "kycPassedAt": "2025-01-15T09:00:00Z",
  "kycValidUntil": "2026-01-15T09:00:00Z",
  "createdAt": "2025-01-01T08:00:00Z",
  "kyc": {
    "identity": {
      "title": "Mr",
      "first_name": "John",
      "last_name": "Doe",
      "date_of_birth": "1980-01-01",
      "id_type": "id",
      "id_number": "8001015800085",
      "nationality": "ZA",
      "sex": "M"
    },
    "contact": {
      "mobile_country_code": "+27",
      "mobile_number": "821234567",
      "email": "john.doe@example.com"
    },
    "address": {
      "address_type": "RESIDENTIAL",
      "address_line1": "123 Main Street",
      "suburb": "Sandton",
      "city": "Johannesburg",
      "region": "Gauteng",
      "postal_code": "2196",
      "country": "ZA"
    }
  }
}
```

---

### Documents

#### 1. List Application Documents

**Endpoint:** `GET /integrations/applications/:id/documents`

**Required Scope:** `documents:read`

**Response (200 OK):**
```json
{
  "documents": [
    {
      "id": 1,
      "doc_key": "id_document",
      "mime_type": "application/pdf",
      "size_bytes": 1024000,
      "created_at": "2025-01-15T10:15:00Z"
    },
    {
      "id": 2,
      "doc_key": "proof_of_residence",
      "mime_type": "image/jpeg",
      "size_bytes": 512000,
      "created_at": "2025-01-15T10:20:00Z"
    }
  ]
}
```

**Note:** File content/download endpoints are not exposed via integration API for security. Contact admin to access actual files.

---

### CSV Export

#### 1. Export Applications to CSV

**Endpoint:** `GET /integrations/applications/export/csv`

**Required Scope:** `integration:applications:read` OR admin role

**Query Parameters:**
- `product` - Filter by product key (e.g., `personal_loan`, `funeral_cover`)

**Example Request:**
```http
GET /integrations/applications/export/csv?product=personal_loan
X-API-Key: sk_your_api_key_here
```

**Response Headers:**
```http
Content-Type: text/csv; charset=utf-8
Content-Disposition: attachment; filename="personal_loan_applications_2025-01-15.csv"
X-Product-Name: Personal Loan
X-Total-Records: 123
```

**Response Body:** CSV file with all application data

---

## Rate Limiting

All integration endpoints are rate-limited to prevent abuse:

- **Limit:** 100 requests per 15 minutes per API key
- **Window:** Sliding 15-minute window

### Rate Limit Headers

Every response includes:

```http
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 95
X-RateLimit-Reset: 1642342800
```

### Rate Limit Exceeded (429)

```json
{
  "error": "rate_limit_exceeded",
  "message": "Too many API requests. Please try again later."
}
```

**Best Practice:** Implement exponential backoff when receiving 429 responses.

---

## Request Logging & Analytics

### What Gets Logged

All API key requests are logged to a separate `logs` database with:

- ✅ API key ID and prefix
- ✅ HTTP method and endpoint (sanitized)
- ✅ Status code and response time
- ✅ IP address (hashed, not stored directly)
- ✅ Country code (if available)
- ✅ Application/user IDs (context only)
- ✅ Error details (sanitized)
- ✅ Scope used
- ✅ Rate limit status

### Privacy Protection

**PII is NOT stored:**
- ❌ Actual IP addresses (only hashed)
- ❌ Email addresses in logs
- ❌ Phone numbers
- ❌ Actual application data

**Only metadata is logged:**
- ✅ Application ID (integer)
- ✅ User ID (UUID only, not email)
- ✅ Response times and sizes
- ✅ Error codes and types

---

## Error Handling

### Standard Error Response

```json
{
  "error": "error_code",
  "message": "Human-readable error message",
  "timestamp": "2025-01-15T14:30:00Z"
}
```

### Common Error Codes

| Status | Error Code | Description |
|--------|------------|-------------|
| 400 | `invalid_request` | Malformed request |
| 400 | `invalid_body` | Invalid request body |
| 401 | `api_key_required` | No API key provided |
| 401 | `invalid_api_key` | API key not found or invalid |
| 403 | `insufficient_scope` | API key lacks required scope |
| 404 | `application_not_found` | Application does not exist |
| 404 | `user_not_found` | User does not exist |
| 409 | `already_exists` | Resource already exists |
| 422 | `validation_failed` | Request validation failed |
| 429 | `rate_limit_exceeded` | Too many requests |
| 500 | `internal_error` | Server error |

---

## Example Workflows

### Workflow 1: Query Submitted Applications

```bash
# 1. List all submitted applications
curl -X GET "https://api.nedaccess.com/integrations/applications?status=SUBMITTED&page=1&limit=50" \
  -H "X-API-Key: sk_your_api_key"

# 2. Get details for specific application
curl -X GET "https://api.nedaccess.com/integrations/applications/123/details" \
  -H "X-API-Key: sk_your_api_key"

# 3. Update application status
curl -X PATCH "https://api.nedaccess.com/integrations/applications/123/status" \
  -H "X-API-Key: sk_your_api_key" \
  -H "Content-Type: application/json" \
  -d '{
    "status": "APPROVED",
    "reason": "Credit check passed"
  }'
```

### Workflow 2: Export Applications to CSV

```bash
# Export all applications for a product
curl -X GET "https://api.nedaccess.com/integrations/applications/export/csv?product=personal_loan" \
  -H "X-API-Key: sk_your_api_key" \
  --output applications.csv

# Export with date range (via list endpoint + custom processing)
curl -X GET "https://api.nedaccess.com/integrations/applications?date_from=2025-01-01&date_to=2025-01-31" \
  -H "X-API-Key: sk_your_api_key"
```

### Workflow 3: Sync User KYC Data

```bash
# Get user KYC status
curl -X GET "https://api.nedaccess.com/integrations/users/user-uuid" \
  -H "X-API-Key: sk_your_api_key"

# Check applications for that user
curl -X GET "https://api.nedaccess.com/integrations/applications?user_email=john@example.com" \
  -H "X-API-Key: sk_your_api_key"
```

---

## Best Practices

### 1. Secure API Key Storage

- ✅ Store keys in environment variables or secret managers
- ✅ Never commit keys to source control
- ✅ Use different keys for staging and production
- ✅ Rotate keys periodically (e.g., every 6-12 months)
- ❌ Never hardcode keys in application code
- ❌ Never share keys via email or chat

### 2. Error Handling

```javascript
const MAX_RETRIES = 3;
const BACKOFF_MS = 1000;

async function fetchWithRetry(url, options, retries = 0) {
  try {
    const response = await fetch(url, options);
    
    // Handle rate limiting with exponential backoff
    if (response.status === 429 && retries < MAX_RETRIES) {
      const delay = BACKOFF_MS * Math.pow(2, retries);
      await new Promise(resolve => setTimeout(resolve, delay));
      return fetchWithRetry(url, options, retries + 1);
    }
    
    return response;
  } catch (error) {
    if (retries < MAX_RETRIES) {
      const delay = BACKOFF_MS * Math.pow(2, retries);
      await new Promise(resolve => setTimeout(resolve, delay));
      return fetchWithRetry(url, options, retries + 1);
    }
    throw error;
  }
}
```

### 3. Pagination

Always implement pagination for list endpoints:

```javascript
async function fetchAllApplications() {
  const allApplications = [];
  let page = 1;
  let hasMore = true;
  
  while (hasMore) {
    const response = await fetch(
      `https://api.nedaccess.com/integrations/applications?page=${page}&limit=100`,
      { headers: { 'X-API-Key': process.env.NEDACCESS_API_KEY } }
    );
    
    const data = await response.json();
    allApplications.push(...data.items);
    
    hasMore = data.pagination.hasMore;
    page++;
    
    // Respect rate limits - add delay between requests
    if (hasMore) {
      await new Promise(resolve => setTimeout(resolve, 200));
    }
  }
  
  return allApplications;
}
```

### 4. Monitoring

- ✅ Monitor API key usage via `/admin/api-keys/:id/stats`
- ✅ Set up alerts for error rates > 5%
- ✅ Track response times - alert if > 2 seconds
- ✅ Monitor rate limit remaining
- ✅ Log failed requests for investigation

### 5. Scopes

- ✅ Grant minimum required scopes (principle of least privilege)
- ✅ Create separate keys for different integrations
- ✅ Use `applications:read` for read-only integrations
- ✅ Only grant `applications:write` and `applications:edit` when necessary

### 6. Testing

- ✅ Test in staging environment first
- ✅ Use separate API keys for development/staging/production
- ✅ Test error scenarios (404, 401, 403, 429)
- ✅ Validate pagination logic with large datasets
- ✅ Test rate limiting behavior

---

## Support & Contact

For API integration support:

- **Technical Issues:** Contact your account manager
- **API Key Creation:** Admin users can create keys via admin panel
- **Rate Limit Increases:** Contact support with justification
- **Custom Scopes:** Contact support for special requirements

---

## Changelog

### v1.0.0 (2025-01-15)
- Initial integration API documentation
- API key management endpoints
- Applications, Users, Documents endpoints
- CSV export functionality
- Request logging and analytics

---

**API Version:** 1.0.0  
**Last Updated:** 2025-01-15  
**Status:** Production Ready

