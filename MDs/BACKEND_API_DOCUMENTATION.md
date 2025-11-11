# NedAccess Backend API Documentation

**Version:** 1.0.0  
**Base URL:** `https://nedaccess.today.com.na/api` (Production)  
**Base URL:** `https://nedaccess.today-ww.net/api` (Staging)

---

## Table of Contents

1. [Authentication & Authorization](#authentication--authorization)
2. [KYC - User Self-Service](#kyc---user-self-service)
3. [KYC - Agent-Driven](#kyc---agent-driven)
4. [User Profile Management](#user-profile-management)
5. [Applications](#applications)
6. [Documents & Uploads](#documents--uploads)
7. [Forms & Products](#forms--products)
8. [Agent Management](#agent-management)
9. [Integrations (API Keys)](#integrations-api-keys)
10. [Admin Endpoints](#admin-endpoints)
11. [Common Response Codes](#common-response-codes)
12. [Authentication](#authentication)

---

## Authentication & Authorization

### Register User

**Endpoint:** `POST /auth/register`

**Description:** Register a new user account. Admin/agent/ops roles require admin token.

**Rate Limit:** 60 requests/minute

**Request Body:**
```json
{
  "email": "user@example.com",
  "username": "john_doe",  // Optional, auto-generated if not provided
  "password": "SecurePassword123!",
  "cellPhone": "+264812345678",  // Optional
  "role": "user",  // "user" | "agent" | "admin" | "ops"
  "adminToken": "secret_admin_token",  // Required for admin/agent/ops
  "createdByAdminId": 123  // Optional, for admin-created users
}
```

**Response:** `201 Created`
```json
{
  "id": 123,
  "email": "user@example.com",
  "cellPhone": "+264812345678",
  "roles": ["user"],
  "message": "Registration successful. Please check your email to verify your account."
}
```

**Errors:**
- `400` - Invalid body / Password validation failed
- `409` - Email already in use
- `403` - Admin registration forbidden (missing/invalid admin token)

---

### Login

**Endpoint:** `POST /auth/login`

**Description:** Authenticate user and receive JWT tokens.

**Request Body:**
```json
{
  "email": "user@example.com",
  "password": "SecurePassword123!"
}
```

**Response:** `200 OK`
```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "user": {
    "id": 123,
    "email": "user@example.com",
    "roles": ["user"],
    "cellPhone": "+264812345678",
    "kycStatus": "PASSED",
    "requiresPasswordChange": false,
    "profileCompleteness": {
      "isComplete": true,
      "completionPercentage": 100,
      "missingSteps": []
    }
  }
}
```

**Errors:**
- `400` - Invalid credentials
- `403` - Account locked / Email not verified
- `429` - Too many failed login attempts

---

### Refresh Token

**Endpoint:** `POST /auth/refresh`

**Description:** Get new access token using refresh token.

**Request Body:**
```json
{
  "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
}
```

**Response:** `200 OK`
```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
}
```

---

### Logout

**Endpoint:** `POST /auth/logout`

**Auth Required:** Yes

**Description:** Invalidate refresh token.

**Request Body:**
```json
{
  "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
}
```

**Response:** `200 OK`
```json
{
  "message": "Logged out successfully"
}
```

---

### Verify Email

**Endpoint:** `GET /auth/verify-email?token={token}`

**Description:** Verify user email address.

**Response:** `200 OK`
```json
{
  "message": "Email verified successfully"
}
```

---

### Request Password Reset

**Endpoint:** `POST /auth/forgot-password`

**Request Body:**
```json
{
  "email": "user@example.com"
}
```

**Response:** `200 OK`
```json
{
  "message": "Password reset email sent"
}
```

---

### Reset Password

**Endpoint:** `POST /auth/reset-password`

**Request Body:**
```json
{
  "token": "reset_token_from_email",
  "newPassword": "NewSecurePassword123!"
}
```

**Response:** `200 OK`
```json
{
  "message": "Password reset successful"
}
```

---

## KYC - User Self-Service

### Start Liveness Session

**Endpoint:** `POST /kyc/liveness/start`

**Auth Required:** Yes

**Description:** Start AWS Rekognition liveness detection session.

**Response:** `200 OK`
```json
{
  "sessionId": "aws-liveness-session-id",
  "token": "session-token"
}
```

---

### Get Liveness Result

**Endpoint:** `GET /kyc/liveness/:sessionId/result`

**Auth Required:** Yes

**Description:** Get liveness detection result.

**Response:** `200 OK`
```json
{
  "status": "SUCCEEDED",
  "confidence": 99.5,
  "referenceImage": "<base64_encoded_image>"
}
```

---

### Submit Identity for Verification

**Endpoint:** `POST /kyc/identity/verify`

**Auth Required:** Yes

**Description:** Submit identity document for AWS Textract verification.

**Request Body:**
```json
{
  "documentType": "ID_CARD",  // "ID_CARD" | "DRIVER_LICENCE" | "PASSPORT"
  "documents": {
    "selfie": 123,  // temp upload ID
    "idFront": 124,
    "idBack": 125
  }
}
```

**Response:** `202 Accepted`
```json
{
  "kycSessionId": 456,
  "status": "PENDING",
  "message": "Identity verification started"
}
```

---

### Get KYC Status

**Endpoint:** `GET /kyc/status`

**Auth Required:** Yes

**Description:** Get current user's KYC status.

**Response:** `200 OK`
```json
{
  "kycStatus": "PASSED",  // "NOT_STARTED" | "PENDING" | "PASSED" | "FAILED" | "EXPIRED"
  "kycPassedAt": "2025-11-07T10:00:00Z",
  "kycValidUntil": "2026-11-07T10:00:00Z",
  "kycSessionId": 456,
  "lastAttempt": {
    "status": "PASSED",
    "createdAt": "2025-11-07T09:55:00Z",
    "completedAt": "2025-11-07T10:00:00Z"
  }
}
```

---

### Get KYC Documents

**Endpoint:** `GET /kyc/documents`

**Auth Required:** Yes

**Description:** List current user's KYC documents.

**Response:** `200 OK`
```json
{
  "items": [
    {
      "id": 123,
      "docKey": "ID_FRONT",
      "mimeType": "image/jpeg",
      "sizeBytes": 1024000,
      "createdAt": "2025-11-07T10:00:00Z",
      "capture": {
        "deviceInfo": "iPhone 13",
        "location": null
      }
    }
  ],
  "count": 3
}
```

---

### Download KYC Document

**Endpoint:** `GET /kyc/documents/:id/content`

**Auth Required:** Yes

**Description:** Download specific KYC document.

**Response:** Binary file stream with appropriate Content-Type

---

## KYC - Agent-Driven

### Run KYC for Client

**Endpoint:** `POST /agents/kyc/run`

**Auth Required:** Yes (Agent role)

**Description:** Agent manually verifies client identity and captures details.

**Request Body:**
```json
{
  "clientUserId": "789",
  "documentType": "ID_CARD",
  "documents": [
    {
      "role": "ID_FRONT",
      "tempId": 123,
      "mimeType": "image/jpeg",
      "sizeBytes": 1024000
    },
    {
      "role": "ID_BACK",
      "tempId": 124,
      "mimeType": "image/jpeg",
      "sizeBytes": 1024000
    }
  ],
  "identity": {
    "title": "Mr",
    "firstName": "John",
    "lastName": "Doe",
    "middleName": "Michael",
    "dateOfBirth": "1990-01-15",
    "sex": "M",
    "nationality": "Namibian",
    "idType": "National ID",
    "idNumber": "90011512345",
    "maritalStatus": "MARRIED",
    "placeOfBirth": "Windhoek",
    "countryOfBirth": "Namibia",
    "residenceStatus": "PERMANENT_RESIDENT",
    "passportIssueDate": "2020-01-01",  // If PASSPORT
    "passportExpiryDate": "2030-01-01",
    "passportIssuePlace": "Windhoek",
    "passportIssueCountry": "Namibia"
  },
  "contact": {  // Optional
    "mobileCountryCode": "+264",
    "mobileNumber": "812345678",
    "email": "john.doe@example.com",
    "allowEmail": true,
    "allowSms": true,
    "allowPhone": false,
    "allowDirectMail": false
  },
  "address": {  // Optional
    "addressType": "RESIDENTIAL",
    "unitNumber": "12A",
    "buildingName": "Sunrise Apartments",
    "streetNumber": "45",
    "streetName": "Independence Avenue",
    "addressLine1": "45 Independence Avenue",
    "addressLine2": "Unit 12A",
    "suburb": "Windhoek West",
    "city": "Windhoek",
    "region": "Khomas",
    "postalCode": "9000",
    "country": "Namibia",
    "isPrimary": true
  },
  "employment": {  // Optional
    "employmentStatus": "EMPLOYED",
    "occupation": "Software Engineer",
    "employerName": "Tech Corp Namibia",
    "incomeFrequency": "MONTHLY",
    "totalMonthlyIncome": 25000,
    "marriedInCommunityOfProperty": false,
    "srcfundsSalary": true,
    "srcfundsBusiness": false,
    "srcfundsInvestment": true,
    "srcfundsPension": false,
    "srcfundsOther": false,
    "srcfundsOtherDescription": null
  }
}
```

**Response:** `200 OK`
```json
{
  "success": true,
  "kycSessionId": 456,
  "status": "PASSED",
  "message": "KYC completed successfully by agent"
}
```

**Errors:**
- `400` - Invalid body
- `404` - Client not found or not assigned to agent
- `404` - Temp upload not found

---

### Get Agent KYC Sessions

**Endpoint:** `GET /agents/kyc/sessions`

**Auth Required:** Yes (Agent role)

**Query Parameters:**
- `clientUserId` (optional) - Filter by client
- `status` (optional) - Filter by status
- `limit` - Pagination limit (default: 20)
- `offset` - Pagination offset (default: 0)

**Response:** `200 OK`
```json
{
  "sessions": [
    {
      "id": 456,
      "clientUserId": "789",
      "clientEmail": "john.doe@example.com",
      "status": "PASSED",
      "completedAt": "2025-11-07T10:00:00Z",
      "agentId": "123"
    }
  ],
  "total": 45,
  "limit": 20,
  "offset": 0
}
```

---

## User Profile Management

### Get Profile Completeness

**Endpoint:** `GET /profile/completeness`

**Auth Required:** Yes

**Description:** Check profile completion status and missing steps.

**Response:** `200 OK`
```json
{
  "isComplete": false,
  "completionPercentage": 75,
  "missingSteps": [
    {
      "step": "employment",
      "label": "Employment Details",
      "required": true
    }
  ],
  "completedSteps": [
    "identity",
    "contact",
    "address"
  ]
}
```

---

### Get Complete Profile

**Endpoint:** `GET /profile/complete`

**Auth Required:** Yes

**Description:** Get normalized profile data from all tables.

**Response:** `200 OK`
```json
{
  "user": {
    "id": 123,
    "email": "user@example.com",
    "cellPhone": "+264812345678",
    "kycStatus": "PASSED"
  },
  "identity": {
    "firstName": "John",
    "lastName": "Doe",
    "middleName": "Michael",
    "dateOfBirth": "1990-01-15",
    "sex": "M",
    "nationality": "Namibian",
    "idNumber": "90011512345",
    "maritalStatus": "MARRIED",
    "verificationSource": "agent_kyc",
    "verifiedAt": "2025-11-07T10:00:00Z"
  },
  "contact": {
    "mobileCountryCode": "+264",
    "mobileNumber": "812345678",
    "email": "john.doe@example.com",
    "allowEmail": true,
    "allowSms": true
  },
  "addresses": [
    {
      "id": 1,
      "addressType": "RESIDENTIAL",
      "addressLine1": "45 Independence Avenue",
      "city": "Windhoek",
      "region": "Khomas",
      "postalCode": "9000",
      "country": "Namibia",
      "isPrimary": true
    }
  ],
  "employment": {
    "employmentStatus": "EMPLOYED",
    "occupation": "Software Engineer",
    "employerName": "Tech Corp Namibia",
    "totalMonthlyIncome": 25000
  }
}
```

---

### Update Identity

**Endpoint:** `PUT /profile/identity`

**Auth Required:** Yes

**Request Body:**
```json
{
  "title": "Mr",
  "middleName": "Michael",
  "maritalStatus": "MARRIED",
  "placeOfBirth": "Windhoek",
  "countryOfBirth": "Namibia"
}
```

**Response:** `200 OK`
```json
{
  "ok": true,
  "message": "Identity updated successfully"
}
```

---

### Update Contact Details

**Endpoint:** `PUT /profile/contact`

**Auth Required:** Yes

**Request Body:**
```json
{
  "mobileCountryCode": "+264",
  "mobileNumber": "812345678",
  "email": "new.email@example.com",
  "allowEmail": true,
  "allowSms": true,
  "allowPhone": false,
  "allowDirectMail": false
}
```

**Response:** `200 OK`

---

### Add/Update Address

**Endpoint:** `POST /profile/addresses`

**Auth Required:** Yes

**Request Body:**
```json
{
  "addressType": "POSTAL",
  "addressLine1": "P.O. Box 12345",
  "city": "Windhoek",
  "region": "Khomas",
  "postalCode": "9000",
  "country": "Namibia",
  "isPrimary": false
}
```

**Response:** `201 Created`
```json
{
  "id": 2,
  "message": "Address added successfully"
}
```

---

### Update Employment

**Endpoint:** `PUT /profile/employment`

**Auth Required:** Yes

**Request Body:**
```json
{
  "employmentStatus": "EMPLOYED",
  "occupation": "Software Engineer",
  "employerName": "Tech Corp Namibia",
  "incomeFrequency": "MONTHLY",
  "totalMonthlyIncome": 25000,
  "srcfundsSalary": true,
  "srcfundsBusiness": false,
  "marriedInCommunityOfProperty": false
}
```

**Response:** `200 OK`

---

## Applications

### Create Application

**Endpoint:** `POST /applications`

**Auth Required:** Yes

**Description:** Start a new product application.

**Request Body:**
```json
{
  "productKey": "personal_loan",
  "formVersionId": 1  // Optional, uses active version if not provided
}
```

**Response:** `201 Created`
```json
{
  "id": 789,
  "productKey": "personal_loan",
  "status": "DRAFT",
  "createdAt": "2025-11-07T10:00:00Z"
}
```

---

### Get User Applications

**Endpoint:** `GET /applications`

**Auth Required:** Yes

**Query Parameters:**
- `status` (optional) - Filter by status
- `productKey` (optional) - Filter by product
- `limit` - Pagination limit (default: 20)
- `offset` - Pagination offset (default: 0)

**Response:** `200 OK`
```json
{
  "applications": [
    {
      "id": 789,
      "productKey": "personal_loan",
      "productName": "Personal Loan",
      "status": "DRAFT",
      "submittedAt": null,
      "createdAt": "2025-11-07T10:00:00Z",
      "updatedAt": "2025-11-07T10:05:00Z"
    }
  ],
  "total": 5,
  "limit": 20,
  "offset": 0
}
```

---

### Get Application Details

**Endpoint:** `GET /applications/:id`

**Auth Required:** Yes

**Response:** `200 OK`
```json
{
  "id": 789,
  "productKey": "personal_loan",
  "productName": "Personal Loan",
  "status": "DRAFT",
  "answers": {
    "personal_info.full_name": "John Doe",
    "personal_info.date_of_birth": "1990-01-15",
    "loan_details.amount": 50000,
    "loan_details.term_months": 24
  },
  "submittedAt": null,
  "createdAt": "2025-11-07T10:00:00Z"
}
```

---

### Save Application Answers

**Endpoint:** `PUT /applications/:id/answers`

**Auth Required:** Yes

**Description:** Save answers to application form (auto-saves).

**Request Body:**
```json
{
  "answers": {
    "personal_info.full_name": "John Doe",
    "personal_info.date_of_birth": "1990-01-15",
    "loan_details.amount": 50000
  }
}
```

**Response:** `200 OK`
```json
{
  "ok": true,
  "savedCount": 3
}
```

---

### Submit Application

**Endpoint:** `POST /applications/:id/submit`

**Auth Required:** Yes

**Description:** Submit completed application for review.

**Response:** `200 OK`
```json
{
  "ok": true,
  "applicationId": 789,
  "status": "SUBMITTED",
  "submittedAt": "2025-11-07T10:30:00Z",
  "referenceNumber": "APP-2025-789"
}
```

**Errors:**
- `400` - Missing required fields
- `400` - Invalid field values
- `409` - Application already submitted

---

### Cancel Application

**Endpoint:** `POST /applications/:id/cancel`

**Auth Required:** Yes

**Description:** Cancel a draft or submitted application.

**Response:** `200 OK`
```json
{
  "ok": true,
  "status": "CANCELLED"
}
```

---

### Prefill Application

**Endpoint:** `GET /applications/:id/prefill`

**Auth Required:** Yes

**Description:** Get prefill data for application from profile.

**Response:** `200 OK`
```json
{
  "prefillData": {
    "personal_info.full_name": "John Doe",
    "personal_info.date_of_birth": "1990-01-15",
    "personal_info.email": "john.doe@example.com",
    "personal_info.phone": "+264812345678",
    "address.street": "45 Independence Avenue",
    "address.city": "Windhoek"
  }
}
```

---

## Agent Applications

### Create Agent Application

**Endpoint:** `POST /agents/applications`

**Auth Required:** Yes (Agent role)

**Description:** Create application on behalf of client.

**Request Body:**
```json
{
  "clientUserId": "789",
  "productKey": "casa_account"
}
```

**Response:** `201 Created`
```json
{
  "id": 890,
  "clientUserId": "789",
  "agentCreated": true
}
```

---

### Get Agent Applications

**Endpoint:** `GET /agent-applications`

**Auth Required:** Yes (Agent role)

**Response:** `200 OK`
```json
{
  "applications": [
    {
      "id": 890,
      "status": "SUBMITTED",
      "clientEmail": "client@example.com",
      "clientPhone": "+264812345678",
      "productName": "CASA Account",
      "productKey": "casa_account",
      "submittedAt": "2025-11-07T11:00:00Z"
    }
  ]
}
```

---

### Save Agent Application Answers

**Endpoint:** `PUT /agent-applications/:id/answers`

**Auth Required:** Yes (Agent role)

**Request Body:**
```json
{
  "answers": {
    "account_type": "SAVINGS",
    "initial_deposit": 1000
  }
}
```

**Response:** `200 OK`

---

### Submit Agent Application

**Endpoint:** `POST /agent-applications/:id/submit`

**Auth Required:** Yes (Agent role)

**Response:** `200 OK`
```json
{
  "ok": true,
  "applicationId": 890,
  "status": "SUBMITTED"
}
```

---

## Documents & Uploads

### Upload Temporary File

**Endpoint:** `POST /uploads`

**Auth Required:** Yes

**Description:** Upload file temporarily before attaching to application.

**Content-Type:** `multipart/form-data`

**Form Fields:**
- `file` - The file to upload
- `docKey` (optional) - Document key/type

**Response:** `201 Created`
```json
{
  "tempId": 123,
  "mimeType": "application/pdf",
  "sizeBytes": 1024000,
  "originalName": "bank_statement.pdf",
  "message": "File uploaded successfully. Use tempId when registering document."
}
```

**Limits:**
- Max file size: 10MB
- Max files per request: 5

---

### Register Document to Application

**Endpoint:** `POST /applications/:id/documents`

**Auth Required:** Yes

**Description:** Attach uploaded file to application.

**Request Body:**
```json
{
  "docKey": "proof_of_income",
  "tempId": 123
}
```

**Response:** `201 Created`
```json
{
  "id": 456,
  "docKey": "proof_of_income",
  "applicationId": 789,
  "createdAt": "2025-11-07T10:00:00Z"
}
```

---

### List Application Documents

**Endpoint:** `GET /applications/:id/documents`

**Auth Required:** Yes

**Response:** `200 OK`
```json
{
  "items": [
    {
      "id": 456,
      "docKey": "proof_of_income",
      "mimeType": "application/pdf",
      "sizeBytes": 1024000,
      "createdAt": "2025-11-07T10:00:00Z"
    }
  ]
}
```

---

### Download Application Document

**Endpoint:** `GET /applications/:appId/documents/:docId/content`

**Auth Required:** Yes

**Description:** Download application document.

**Response:** Binary file stream

---

## Forms & Products

### List Products

**Endpoint:** `GET /products`

**Auth Required:** No (public)

**Query Parameters:**
- `listed` - Filter by listed status (default: true)

**Response:** `200 OK`
```json
{
  "products": [
    {
      "id": 1,
      "keySlug": "personal_loan",
      "name": "Personal Loan Application",
      "description": "Apply for a personal loan",
      "category": "LOAN",
      "active": true,
      "listed": true,
      "requiresKyc": true
    }
  ]
}
```

---

### Get Product Form

**Endpoint:** `GET /products/:key/form`

**Auth Required:** Yes

**Description:** Get form definition for product.

**Response:** `200 OK`
```json
{
  "formVersionId": 1,
  "productKey": "personal_loan",
  "form": {
    "version": 1,
    "sections": [
      {
        "key": "personal_info",
        "title": "Personal Information",
        "fields": [
          {
            "key": "full_name",
            "type": "text",
            "label": "Full Name",
            "required": true,
            "validation": {
              "minLength": 2,
              "maxLength": 160
            }
          }
        ]
      }
    ],
    "requiredDocuments": [
      {
        "key": "proof_of_income",
        "label": "Proof of Income",
        "accept": ["application/pdf", "image/jpeg"],
        "maxSizeMB": 5
      }
    ]
  }
}
```

---

### Get Form Prefill Data

**Endpoint:** `GET /forms/:productKey/prefill`

**Auth Required:** Yes

**Description:** Get data to prefill form from user profile.

**Response:** `200 OK`
```json
{
  "prefillData": {
    "personal_info.full_name": "John Doe",
    "personal_info.email": "john.doe@example.com"
  }
}
```

---

## Agent Management

### Search Clients

**Endpoint:** `GET /agents/clients/search`

**Auth Required:** Yes (Agent role)

**Query Parameters:**
- `q` - Search query (email, phone, or name)
- `limit` - Results limit (default: 10)

**Response:** `200 OK`
```json
{
  "clients": [
    {
      "id": 789,
      "email": "client@example.com",
      "cellPhone": "+264812345678",
      "kycStatus": "PASSED",
      "createdAt": "2025-11-01T10:00:00Z"
    }
  ]
}
```

---

### Create Client

**Endpoint:** `POST /agents/clients`

**Auth Required:** Yes (Agent role)

**Description:** Agent creates a new client account.

**Request Body:**
```json
{
  "email": "newclient@example.com",
  "cellPhone": "+264812345678",
  "firstName": "Jane",
  "lastName": "Smith"
}
```

**Response:** `201 Created`
```json
{
  "id": 790,
  "email": "newclient@example.com",
  "onboardedByAgentId": 123
}
```

---

### Get Agent Clients

**Endpoint:** `GET /agents/clients`

**Auth Required:** Yes (Agent role)

**Response:** `200 OK`
```json
{
  "clients": [
    {
      "id": 789,
      "email": "client@example.com",
      "cellPhone": "+264812345678",
      "kycStatus": "PASSED",
      "applicationsCount": 3,
      "createdAt": "2025-11-01T10:00:00Z"
    }
  ],
  "total": 25
}
```

---

## Integrations (API Keys)

### List Applications (Integration)

**Endpoint:** `GET /integrations/applications`

**Auth Required:** API Key

**Headers:**
```
X-API-Key: sk_prod_xxxxxxxxxxxxx
```

**Query Parameters:**
- `status` - Filter by status
- `limit` - Pagination limit
- `offset` - Pagination offset

**Response:** `200 OK`
```json
{
  "applications": [
    {
      "id": 789,
      "status": "SUBMITTED",
      "productKey": "personal_loan",
      "submittedAt": "2025-11-07T10:30:00Z"
    }
  ],
  "total": 150,
  "limit": 20,
  "offset": 0
}
```

---

### Get Application Details (Integration)

**Endpoint:** `GET /integrations/applications/:id`

**Auth Required:** API Key

**Response:** `200 OK`
```json
{
  "id": 789,
  "status": "SUBMITTED",
  "productKey": "personal_loan",
  "answers": {
    "loan_details.amount": 50000,
    "loan_details.term_months": 24
  },
  "submittedAt": "2025-11-07T10:30:00Z"
}
```

---

### Download Document (Integration)

**Endpoint:** `GET /integrations/applications/:id/documents/:docId/download`

**Auth Required:** API Key

**Description:** Direct download of application document.

**Response:** Binary file stream

**Errors:**
- `403` - Document doesn't belong to application
- `404` - Document not found

---

### Get Signed Document URL (Integration)

**Endpoint:** `POST /integrations/applications/:id/documents/:docId/link`

**Auth Required:** API Key

**Description:** Generate temporary signed URL for document access.

**Request Body:**
```json
{
  "expiresIn": 600,  // Seconds, default 600 (10 minutes)
  "disposition": "attachment"  // "attachment" or "inline"
}
```

**Response:** `200 OK`
```json
{
  "download_url": "/downloads/kind=appdoc&id=14&exp=1762443906&sig=...",
  "expires_at": "2025-11-07T15:45:06.000Z",
  "valid_for_seconds": 600
}
```

---

## Admin Endpoints

### List Users

**Endpoint:** `GET /admin/users`

**Auth Required:** Yes (Admin/Ops role)

**Query Parameters:**
- `search` - Search by email/username
- `role` - Filter by role
- `kycStatus` - Filter by KYC status
- `limit` - Pagination limit
- `offset` - Pagination offset

**Response:** `200 OK`

---

### Get User Details

**Endpoint:** `GET /admin/users/:id`

**Auth Required:** Yes (Admin/Ops role)

**Response:** `200 OK`
```json
{
  "user": {
    "id": 789,
    "email": "user@example.com",
    "roles": ["user"],
    "kycStatus": "PASSED",
    "createdAt": "2025-01-01T10:00:00Z"
  },
  "profile": {
    "identity": {...},
    "contact": {...},
    "addresses": [...],
    "employment": {...}
  },
  "applications": [...],
  "kycSessions": [...]
}
```

---

### Update Application Status

**Endpoint:** `PUT /admin/applications/:id/status`

**Auth Required:** Yes (Admin/Ops role)

**Request Body:**
```json
{
  "status": "APPROVED",  // "APPROVED" | "REJECTED" | "PENDING_REVIEW"
  "notes": "Application approved"
}
```

**Response:** `200 OK`

---

### Get System Health

**Endpoint:** `GET /healthz`

**Auth Required:** No

**Description:** Basic health check.

**Response:** `200 OK`
```json
{
  "status": "ok",
  "timestamp": "2025-11-07T10:00:00Z"
}
```

---

### Get AWS Health

**Endpoint:** `GET /healthz/aws`

**Auth Required:** Yes (Admin/Ops role)

**Description:** Check AWS services connectivity.

**Response:** `200 OK`
```json
{
  "rekognition": "ok",
  "textract": "ok",
  "s3": "ok",
  "sts": "ok"
}
```

---

## Common Response Codes

| Code | Meaning | Description |
|------|---------|-------------|
| 200 | OK | Request successful |
| 201 | Created | Resource created |
| 202 | Accepted | Request accepted for processing |
| 400 | Bad Request | Invalid request body or parameters |
| 401 | Unauthorized | Missing or invalid authentication |
| 403 | Forbidden | Insufficient permissions |
| 404 | Not Found | Resource not found |
| 409 | Conflict | Resource already exists or conflict |
| 422 | Unprocessable Entity | Validation failed |
| 429 | Too Many Requests | Rate limit exceeded |
| 500 | Internal Server Error | Server error |

---

## Authentication

### JWT Bearer Token

Most endpoints require JWT authentication:

```
Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
```

Get token from `/auth/login` endpoint.

### API Key

Integration endpoints use API key authentication:

```
X-API-Key: sk_prod_xxxxxxxxxxxxx
```

API keys are managed through admin panel.

---

## Error Response Format

All errors follow this format:

```json
{
  "error": "error_code",
  "message": "Human readable error message",
  "details": {
    // Additional error details (for validation errors)
  }
}
```

---

## Rate Limiting

- **Auth endpoints:** 60 requests/minute
- **Document uploads:** 20 requests/minute
- **General endpoints:** 100 requests/minute
- **Integration endpoints:** 1000 requests/hour

Rate limit headers:
```
X-RateLimit-Limit: 60
X-RateLimit-Remaining: 59
X-RateLimit-Reset: 1636300800
```

---

## Pagination

Paginated endpoints support:

**Query Parameters:**
- `limit` - Number of results (default: 20, max: 100)
- `offset` - Number of results to skip (default: 0)

**Response:**
```json
{
  "items": [...],
  "total": 150,
  "limit": 20,
  "offset": 40
}
```

---

## Date Formats

- All dates are in ISO 8601 format: `YYYY-MM-DDTHH:mm:ss.sssZ`
- Timezone: UTC
- Example: `2025-11-07T10:30:00.000Z`

---

## File Uploads

- **Max file size:** 10MB per file
- **Max files per request:** 5
- **Supported formats:** PDF, JPEG, PNG
- **Content-Type:** `multipart/form-data`

---

## Webhooks (Coming Soon)

Webhook events for application status changes and KYC completions will be available in a future version.

---

## Support

For API support or questions:
- **Email:** api-support@nedaccess.com
- **Documentation:** https://docs.nedaccess.com

---

**Last Updated:** 2025-11-07  
**API Version:** 1.0.0

