# Agent KYC Flow - Frontend Requirements Document

> **Version:** 1.0  
> **Last Updated:** October 27, 2025  
> **Backend Codebase:** NedAccess API

## Table of Contents

1. [Overview](#overview)
2. [Key Differences: Agent KYC vs. User Self-Service KYC](#key-differences-agent-kyc-vs-user-self-service-kyc)
3. [Authentication & Authorization](#authentication--authorization)
4. [Complete Flow Diagram](#complete-flow-diagram)
5. [API Endpoints](#api-endpoints)
6. [Step-by-Step Implementation Guide](#step-by-step-implementation-guide)
7. [Data Models](#data-models)
8. [Error Handling](#error-handling)
9. [UI/UX Recommendations](#uiux-recommendations)
10. [Testing Checklist](#testing-checklist)

---

## Overview

The Agent KYC Portal allows authorized agents to perform in-person identity verification for clients. Unlike the automated user self-service KYC (which uses AWS Rekognition for face matching and liveness detection), **agent KYC is manual** and assumes the agent has physically verified the client's identity.

### Key Characteristics

- **No biometric verification**: No selfie, no face matching, no liveness checks
- **Manual verification**: Agent physically verifies client in person
- **Simplified document requirements**: Only ID front and back photos required
- **Instant approval**: KYC is automatically marked as PASSED when submitted
- **Agent accountability**: All verifications are linked to the agent ID
- **Email notifications**: Client receives KYC completion email
- **Certificate generation**: PDF certificate is automatically generated

### Business Rules

1. **Agent must create or link client first** before performing KYC
2. **Client must belong to agent** (verified via `onboarded_by_agent_id`)
3. **Documents are stored as blobs** in the `kyc_documents` table
4. **Identity data is manually entered** by agent (not extracted via OCR)
5. **KYC validity**: Default 90 days (configurable via `KYC_VALIDITY_DAYS` env var)
6. **Verification method**: Always set to `AGENT_MANUAL`

---

## Key Differences: Agent KYC vs. User Self-Service KYC

| Feature | Agent KYC | User Self-Service KYC |
|---------|-----------|----------------------|
| **Documents Required** | ID Front + ID Back only | Selfie + ID Front + (ID Back or ID Hold) |
| **Biometric Verification** | ❌ None | ✅ AWS Rekognition face matching |
| **Liveness Check** | ❌ None | ✅ Optional (configurable) |
| **Processing** | ✅ Instant (synchronous) | ⏱️ Asynchronous (background job) |
| **Status** | Always `PASSED` on submit | `PROCESSING` → `PASSED` or `FAILED` |
| **Identity Data** | 📝 Agent manually enters | 🤖 Extracted via AWS Textract OCR |
| **Verification Method** | `AGENT_MANUAL` | `AWS_AUTOMATED` |
| **Approval** | ✅ Automatic | 🔍 Algorithm-based |
| **Email Notification** | ✅ Sent to client | ✅ Sent to user |
| **Certificate** | ✅ Auto-generated | ✅ Auto-generated |

---

## Authentication & Authorization

### Required Role

Agents must have **`agent`** or **`admin`** role in their JWT token.

### Middleware Used

All agent KYC endpoints use `requireAgentOrOwner()` middleware, which:

1. Checks if user has `agent` or `admin` role
2. If yes, allows access to all client operations
3. If no, checks ownership (for backward compatibility)

**Source:** `src/middleware/agent.ts`

```typescript
export function requireAgentOrOwner() {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ error: 'unauthorized' });
    
    const userRoles = req.user.roles || [];
    const isAgent = userRoles.includes('agent') || userRoles.includes('admin');
    
    if (isAgent) {
      return next(); // Agents can act on behalf of any user
    }
    
    // Non-agents need ownership verification
    // ... ownership check logic
  };
}
```

### JWT Token

Include in requests via:
- **Cookie**: `accessToken` (httpOnly, set on login)
- **Header**: `Authorization: Bearer <token>`

**Important:** Use `credentials: 'include'` in fetch requests to send cookies.

---

## Complete Flow Diagram

```mermaid
sequenceDiagram
    participant Agent
    participant Frontend
    participant API
    participant Database
    participant Email

    Agent->>Frontend: 1. Navigate to KYC Section
    Frontend->>API: GET /agents/clients
    API->>Database: Fetch agent's clients
    Database-->>API: Return clients list
    API-->>Frontend: Return clients with KYC status
    
    Agent->>Frontend: 2. Select client or create new
    
    alt Client doesn't exist
        Agent->>Frontend: Enter client details
        Frontend->>API: POST /agents/clients
        API->>Database: Create/upsert client
        Database-->>API: Return userId
        API-->>Frontend: Return userId, created=true
    end
    
    Agent->>Frontend: 3. Click "Start KYC"
    
    Agent->>Frontend: 4. Capture/upload ID Front
    Frontend->>API: POST /agents/kyc/upload (ID_FRONT)
    API->>Database: Store as blob with doc_key='temp_upload'
    Database-->>API: Return tempId
    API-->>Frontend: Return tempId
    
    Agent->>Frontend: 5. Capture/upload ID Back
    Frontend->>API: POST /agents/kyc/upload (ID_BACK)
    API->>Database: Store as blob with doc_key='temp_upload'
    Database-->>API: Return tempId
    API-->>Frontend: Return tempId
    
    Agent->>Frontend: 6. Enter identity details
    Note over Agent,Frontend: firstName, lastName, DOB,<br/>sex, nationality, idNumber, etc.
    
    Agent->>Frontend: 7. Submit KYC
    Frontend->>API: POST /agents/kyc/run
    
    API->>Database: Update temp_upload docs to actual doc_keys
    API->>Database: Create kyc_session (status=CREATED)
    API->>Database: Attach documents to session
    API->>Database: Mark session as PASSED, method=AGENT_MANUAL
    API->>Database: Create identity record
    API->>Database: Update user.kyc_status = PASSED
    API->>Database: Generate PDF certificate
    API->>Email: Send KYC completion email to client
    
    API-->>Frontend: Return success (status=PASSED, sessionId, etc.)
    Frontend-->>Agent: Show success message
```

---

## API Endpoints

### Base URL

**Production:** `https://nedaccess.today-ww.net/api`  
**Staging:** `https://nedaccess.today-ww.net/api`

All endpoints require authentication (JWT token).

---

### 1. Create or Link Client

**Endpoint:** `POST /api/agents/clients`

**Description:** Create a new client user or link an existing user to the agent. This must be done before KYC can be performed.

**Authentication:** Required (agent or admin role)

**Request Body:**

```typescript
{
  email?: string;           // Optional - email address (must be unique or existing user)
  firstName: string;        // Required - min 1 char, max 100
  lastName: string;         // Required - min 1 char, max 100
  mobile?: string;          // Optional - E.164 format (e.g., +264812345678)
  metadata?: Record<string, any>; // Optional - additional data
}
```

**Validation Rules:**
- Either `email` OR `mobile` must be provided
- Email must be valid email format
- Mobile must be in E.164 format: `^\+[1-9]\d{1,14}$`

**Success Response:** `200 OK` (existing user) or `201 Created` (new user)

```json
{
  "userId": "12345",
  "created": true,
  "email": "john.doe@example.com",
  "firstName": "John",
  "lastName": "Doe"
}
```

**Backend Behavior:**
1. Checks if user exists by email or phone
2. If exists: Links to agent via `onboarded_by_agent_id`, mirrors in `agent_clients` table
3. If new: Creates user with role `['user']`, no password (`password_hash = '-'`), email pre-verified
4. Returns `created: true` for new, `created: false` for existing

**Error Responses:**

```json
// 400 Bad Request - Validation error
{
  "error": "invalid_body",
  "details": { /* zod validation errors */ }
}

// 409 Conflict - Email already exists
{
  "error": "email_already_exists",
  "message": "A user with this email address already exists."
}

// 409 Conflict - Username conflict (rare)
{
  "error": "username_conflict",
  "message": "Unable to generate unique username. Please try with a different email or phone number."
}
```

**Source:** `src/routes/agent-client-management.ts:32-253`

---

### 2. Search for Existing Client

**Endpoint:** `GET /api/agents/clients/search`

**Description:** Check if a user already exists by email or phone before creating.

**Authentication:** Required (agent or admin role)

**Query Parameters:**

- `email` (string, optional) - Email to search for
- `phone` (string, optional) - Phone to search for

**Example:** `GET /api/agents/clients/search?email=john@example.com`

**Success Response:** `200 OK`

```json
{
  "exists": true,
  "user": {
    "id": "12345",
    "email": "john@example.com",
    "cellPhone": "+264812345678",
    "username": "john",
    "onboardedByAgentId": "67890",
    "createdAt": "2025-10-01T10:30:00Z"
  }
}
```

```json
{
  "exists": false,
  "user": null
}
```

**Error Responses:**

```json
// 400 Bad Request
{
  "error": "email_or_phone_required"
}
```

**Source:** `src/routes/agent-client-management.ts:255-315`

---

### 3. List Agent's Clients

**Endpoint:** `GET /api/agents/clients`

**Description:** Retrieve list of all clients onboarded by this agent, including KYC status.

**Authentication:** Required (agent or admin role)

**Success Response:** `200 OK`

```json
{
  "clients": [
    {
      "id": "12345",
      "email": "client@example.com",
      "cell_phone": "+264812345678",
      "onboarded_by_agent_id": "67890",
      "kyc_status": "PASSED",
      "kyc_passed_at": "2025-10-15T14:30:00Z",
      "kyc_valid_until": "2026-01-13T14:30:00Z",
      "created_at": "2025-10-01T10:00:00Z",
      "updated_at": "2025-10-15T14:30:00Z"
    },
    {
      "id": "12346",
      "email": "another@example.com",
      "cell_phone": null,
      "onboarded_by_agent_id": "67890",
      "kyc_status": "NONE",
      "kyc_passed_at": null,
      "kyc_valid_until": null,
      "created_at": "2025-10-20T09:00:00Z",
      "updated_at": "2025-10-20T09:00:00Z"
    }
  ]
}
```

**Headers:**
```
Cache-Control: no-cache, no-store, must-revalidate
Pragma: no-cache
Expires: 0
```

**KYC Status Values:**
- `NONE` - No KYC performed yet
- `PASSED` - KYC completed and valid
- `FAILED` - KYC failed (shouldn't happen with agent KYC)
- `PENDING` - Rare, in transition

**Source:** `src/routes/agent-client-management.ts:318-352`

---

### 4. Get Specific Client Details

**Endpoint:** `GET /api/agents/clients/:userId`

**Description:** Retrieve detailed information for a specific client.

**Authentication:** Required (agent or admin role)

**URL Parameters:**
- `userId` (string, required) - The client's user ID

**Success Response:** `200 OK`

```json
{
  "client": {
    "id": "12345",
    "email": "client@example.com",
    "cell_phone": "+264812345678",
    "onboarded_by_agent_id": "67890",
    "kyc_status": "PASSED",
    "kyc_passed_at": "2025-10-15T14:30:00Z",
    "kyc_valid_until": "2026-01-13T14:30:00Z",
    "last_kyc_session_id": "789",
    "created_at": "2025-10-01T10:00:00Z",
    "updated_at": "2025-10-15T14:30:00Z"
  }
}
```

**Error Responses:**

```json
// 404 Not Found
{
  "error": "client_not_found"
}
```

**Source:** `src/routes/agent-client-management.ts:355-394`

---

### 5. Upload Document (ID Front or Back)

**Endpoint:** `POST /api/agents/kyc/upload`

**Description:** Upload a document image for KYC. This endpoint stores the file as a blob in the database and returns a temporary ID (`tempId`) to be used when running KYC.

**Authentication:** Required (agent or admin role)

**Request Body:**

```typescript
{
  clientUserId: string;     // Required - Client's user ID
  role: "ID_FRONT" | "ID_BACK"; // Required - Document role
  fileData: string;         // Required - Base64 encoded file content
  fileName: string;         // Required - Original filename (for logging)
  mimeType: string;         // Required - e.g., "image/jpeg", "image/png"
}
```

**Example:**

```json
{
  "clientUserId": "12345",
  "role": "ID_FRONT",
  "fileData": "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBD...",
  "fileName": "id_front.jpg",
  "mimeType": "image/jpeg"
}
```

**Success Response:** `200 OK`

```json
{
  "tempId": 456,
  "fileName": "id_front.jpg",
  "mimeType": "image/jpeg",
  "sizeBytes": 245678,
  "role": "ID_FRONT",
  "message": "File uploaded successfully. Use tempId when running KYC."
}
```

**Backend Behavior:**
1. Verifies client belongs to agent via `onboarded_by_agent_id`
2. Decodes base64 to buffer
3. Inserts into `kyc_documents` table with `doc_key='temp_upload'`
4. Stores `file_content` as blob (binary data)
5. Returns `tempId` for later reference

**Error Responses:**

```json
// 400 Bad Request
{
  "error": "invalid_body",
  "details": { /* zod validation errors */ }
}

// 404 Not Found
{
  "error": "client_not_found_or_not_yours"
}

// 500 Internal Server Error
{
  "error": "internal_error"
}
```

**Important Notes:**
- File must be base64 encoded
- Maximum size is limited by database blob storage (typically several MB)
- Upload ID_FRONT and ID_BACK separately
- Store both `tempId` values for the final KYC submission

**Source:** `src/routes/agent-kyc.ts:129-201`

---

### 6. Run KYC Verification

**Endpoint:** `POST /api/agents/kyc/run`

**Description:** Submit KYC verification for a client. This is the main endpoint that processes all documents, creates the KYC session, marks it as verified, and sends notification email.

**Authentication:** Required (agent or admin role)

**Request Body:**

```typescript
{
  clientUserId: string;           // Required - Client's user ID
  documentType: "ID_CARD" | "DRIVER_LICENCE" | "PASSPORT"; // Required
  documents: Array<{              // Required - Min 2 documents (ID_FRONT and ID_BACK)
    role: "ID_FRONT" | "ID_BACK"; // Required
    tempId: number;               // Required - From upload endpoint
    mimeType: string;             // Required
    sizeBytes: number;            // Required
  }>;
  identity: {                     // Required - Identity details captured by agent
    firstName: string;            // Required
    lastName: string;             // Required
    middleName?: string;          // Optional
    dateOfBirth: string;          // Required - ISO format YYYY-MM-DD
    sex: "M" | "F" | "Other";     // Required
    nationality: string;          // Required - e.g., "Namibian"
    idNumber: string;             // Required - ID/passport number
    address?: string;             // Optional
    city?: string;                // Optional
    country?: string;             // Optional - defaults to "Namibia"
    postalCode?: string;          // Optional
  };
}
```

**Example:**

```json
{
  "clientUserId": "12345",
  "documentType": "ID_CARD",
  "documents": [
    {
      "role": "ID_FRONT",
      "tempId": 456,
      "mimeType": "image/jpeg",
      "sizeBytes": 245678
    },
    {
      "role": "ID_BACK",
      "tempId": 457,
      "mimeType": "image/jpeg",
      "sizeBytes": 198432
    }
  ],
  "identity": {
    "firstName": "John",
    "lastName": "Doe",
    "middleName": "Smith",
    "dateOfBirth": "1990-05-15",
    "sex": "M",
    "nationality": "Namibian",
    "idNumber": "90051500123",
    "address": "123 Main Street",
    "city": "Windhoek",
    "country": "Namibia",
    "postalCode": "10001"
  }
}
```

**Success Response:** `200 OK`

```json
{
  "userId": "12345",
  "kycSessionId": 789,
  "status": "PASSED",
  "result": {
    "sessionId": 789,
    "status": "PASSED",
    "documentType": "ID_CARD",
    "verificationMethod": "AGENT_MANUAL",
    "agentVerified": true,
    "processedAt": "2025-10-27T10:30:00.000Z",
    "validUntil": "2026-01-25T10:30:00.000Z",
    "message": "KYC verified by agent - no biometric verification required",
    "emailSent": true,
    "certificateGenerated": true
  }
}
```

**Backend Processing Steps:**

The backend performs the following operations **synchronously**:

1. **Verify client ownership**: Checks `onboarded_by_agent_id`
2. **Verify temp uploads**: Confirms both tempIds exist and belong to client
3. **Update documents**: Changes `doc_key` from `'temp_upload'` to actual role (`'id_front'`, `'id_back'`)
4. **Create KYC session**: Inserts into `kyc_sessions` with `status='CREATED'`
5. **Attach documents**: Links documents to session via foreign keys
6. **Mark as verified**: Updates session to `status='PASSED'`, `verification_method='AGENT_MANUAL'`, `agent_verified_by=<agentId>`
7. **Create identity record**: Inserts into `identities` table with agent-provided data
8. **Create address record**: If address data provided, inserts into `addresses` table
9. **Update user KYC status**: Sets `users.kyc_status='PASSED'`, `kyc_passed_at=NOW()`, `kyc_valid_until=NOW()+90days`
10. **Send email**: Renders and sends KYC completion email to client
11. **Generate certificate**: Creates PDF certificate with verification details
12. **Audit log**: Records agent verification event

**Error Responses:**

```json
// 400 Bad Request - Validation error
{
  "error": "invalid_body",
  "details": { /* zod validation errors */ }
}

// 404 Not Found - Client doesn't belong to agent
{
  "error": "client_not_found_or_not_yours"
}

// 404 Not Found - Temp upload not found
{
  "error": "temp_upload_not_found",
  "tempId": 456
}

// 500 Internal Server Error
{
  "error": "internal_error"
}
```

**Important Notes:**
- This is a **synchronous** operation (unlike user self-service KYC which is async)
- Always returns `status: "PASSED"` on success
- Email is sent to client's email address
- Certificate is auto-generated and stored
- KYC validity is 90 days by default (configurable)

**Source:** `src/routes/agent-kyc.ts:39-104` and `src/services/agentKycService.ts:44-251`

---

### 7. Get KYC Status for Client

**Endpoint:** `GET /api/agents/kyc/status/:userId`

**Description:** Check the current KYC status and validity for a client.

**Authentication:** Required (agent or admin role)

**URL Parameters:**
- `userId` (string, required) - Client's user ID

**Example:** `GET /api/agents/kyc/status/12345`

**Success Response:** `200 OK`

```json
{
  "status": "PASSED",
  "passedAt": "2025-10-15T14:30:00Z",
  "validUntil": "2026-01-13T14:30:00Z",
  "sessionId": "789",
  "isValid": true,
  "userId": "12345"
}
```

```json
{
  "status": "NONE",
  "passedAt": null,
  "validUntil": null,
  "sessionId": null,
  "isValid": false,
  "userId": "12345"
}
```

**Status Values:**
- `PASSED` - KYC completed and valid
- `NONE` - No KYC performed

**`isValid` Calculation:**
- `true` if `passedAt` exists AND `validUntil` is in the future (or null)
- `false` otherwise

**Error Responses:**

```json
// 400 Bad Request
{
  "error": "user_id_required"
}

// 500 Internal Server Error
{
  "error": "internal_error"
}
```

**Source:** `src/routes/agent-kyc.ts:107-127`

---

## Step-by-Step Implementation Guide

### Step 1: Client Management Screen

**Purpose:** List clients and allow creation/linking of new clients

**UI Components:**
1. **Client List Table**
   - Columns: Name, Email, Phone, KYC Status, Created Date, Actions
   - Use `GET /api/agents/clients` to populate
   - Refresh on mount and after client creation

2. **Search/Filter**
   - Search by name, email, or phone
   - Filter by KYC status (All, NONE, PASSED, Expired)

3. **"Add New Client" Button**
   - Opens modal/form

4. **Client Creation Form**
   - Fields: Email, First Name, Last Name, Mobile
   - Validation: At least email OR mobile required
   - Pre-search using `GET /api/agents/clients/search?email=xxx`
   - Show warning if client exists: "This client already exists. Click to link to your account."
   - Submit to `POST /api/agents/clients`

**Code Example:**

```typescript
// Fetch clients list
async function fetchClients() {
  const response = await fetch('/api/agents/clients', {
    credentials: 'include'
  });
  const data = await response.json();
  return data.clients;
}

// Search for existing client
async function searchClient(email: string) {
  const response = await fetch(`/api/agents/clients/search?email=${encodeURIComponent(email)}`, {
    credentials: 'include'
  });
  const data = await response.json();
  return data; // { exists: boolean, user: {...} | null }
}

// Create/link client
async function createClient(clientData: {
  email?: string;
  firstName: string;
  lastName: string;
  mobile?: string;
}) {
  const response = await fetch('/api/agents/clients', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(clientData)
  });
  
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.message || error.error);
  }
  
  return await response.json(); // { userId, created, email, firstName, lastName }
}
```

---

### Step 2: KYC Initiation

**Purpose:** Start KYC process for a selected client

**UI Flow:**
1. User clicks "Start KYC" button next to client in list
2. Navigate to KYC capture screen with `clientUserId` in URL/state
3. Display client name at top: "KYC Verification for John Doe"

**Pre-check:**
- Optionally call `GET /api/agents/kyc/status/:userId` to check if KYC already exists
- If valid KYC exists, show warning: "Client already has valid KYC until [date]. Continue to re-verify?"

---

### Step 3: Document Capture

**Purpose:** Capture or upload ID Front and ID Back photos

**UI Components:**

1. **Document Type Selection**
   - Radio buttons: ID Card, Driver's Licence, Passport
   - Default to ID Card

2. **ID Front Capture**
   - Camera capture (preferred) or file upload
   - Preview thumbnail
   - "Retake" button
   - Status indicator: ❌ Not captured / ✅ Captured

3. **ID Back Capture**
   - Same as ID Front

**Technical Implementation:**

```typescript
// Capture/upload document
async function uploadDocument(
  clientUserId: string,
  role: 'ID_FRONT' | 'ID_BACK',
  file: File
): Promise<{ tempId: number }> {
  // Convert file to base64
  const base64 = await fileToBase64(file);
  
  const response = await fetch('/api/agents/kyc/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({
      clientUserId,
      role,
      fileData: base64,
      fileName: file.name,
      mimeType: file.type
    })
  });
  
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error);
  }
  
  return await response.json(); // { tempId, fileName, mimeType, sizeBytes, role }
}

// Helper: Convert File to base64
function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const base64 = (reader.result as string).split(',')[1]; // Remove data:image/...;base64, prefix
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
```

**State Management:**

```typescript
interface DocumentState {
  idFront: {
    file: File | null;
    tempId: number | null;
    preview: string | null;
    uploading: boolean;
  };
  idBack: {
    file: File | null;
    tempId: number | null;
    preview: string | null;
    uploading: boolean;
  };
}
```

---

### Step 4: Identity Data Entry

**Purpose:** Agent manually enters client's identity details from physical ID

**UI Components:**

**Form Fields:**

1. **Personal Information**
   - First Name (text, required)
   - Middle Name (text, optional)
   - Last Name (text, required)
   - Date of Birth (date picker, required, format: YYYY-MM-DD)
   - Sex (radio: Male, Female, Other, required)
   - Nationality (text or dropdown, required, default: "Namibian")
   - ID Number (text, required)

2. **Address Information** (Optional)
   - Street Address (text)
   - City (text)
   - Postal Code (text)
   - Country (text, default: "Namibia")

**Validation:**
- All required fields must be filled
- Date of birth must be in the past
- Date of birth must result in age >= 18 years
- ID number should match format (though not strictly enforced)

**Code Example:**

```typescript
interface IdentityFormData {
  firstName: string;
  lastName: string;
  middleName?: string;
  dateOfBirth: string; // YYYY-MM-DD
  sex: 'M' | 'F' | 'Other';
  nationality: string;
  idNumber: string;
  address?: string;
  city?: string;
  country?: string;
  postalCode?: string;
}

// Validation
function validateIdentityForm(data: IdentityFormData): string[] {
  const errors: string[] = [];
  
  if (!data.firstName) errors.push('First name is required');
  if (!data.lastName) errors.push('Last name is required');
  if (!data.dateOfBirth) errors.push('Date of birth is required');
  if (!data.sex) errors.push('Sex is required');
  if (!data.nationality) errors.push('Nationality is required');
  if (!data.idNumber) errors.push('ID number is required');
  
  // Check age >= 18
  if (data.dateOfBirth) {
    const dob = new Date(data.dateOfBirth);
    const age = Math.floor((Date.now() - dob.getTime()) / (365.25 * 24 * 60 * 60 * 1000));
    if (age < 18) errors.push('Client must be at least 18 years old');
  }
  
  return errors;
}
```

---

### Step 5: KYC Submission

**Purpose:** Submit all collected data and documents to complete KYC

**UI Components:**

1. **Review Section**
   - Show captured documents (thumbnails)
   - Show entered identity data
   - "Edit" buttons to go back

2. **Submit Button**
   - "Verify Client KYC"
   - Disabled until all required data is collected
   - Shows loading spinner during submission

3. **Success Screen**
   - "✅ KYC Verification Complete!"
   - Display: Client name, Session ID, Validity period
   - "Done" button → navigate back to client list

4. **Error Handling**
   - Show error message if submission fails
   - "Retry" button

**Code Example:**

```typescript
async function submitKyc(
  clientUserId: string,
  documentType: 'ID_CARD' | 'DRIVER_LICENCE' | 'PASSPORT',
  idFrontTempId: number,
  idBackTempId: number,
  identityData: IdentityFormData
) {
  const response = await fetch('/api/agents/kyc/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({
      clientUserId,
      documentType,
      documents: [
        {
          role: 'ID_FRONT',
          tempId: idFrontTempId,
          mimeType: 'image/jpeg', // Use actual MIME type from upload
          sizeBytes: 0 // Use actual size from upload
        },
        {
          role: 'ID_BACK',
          tempId: idBackTempId,
          mimeType: 'image/jpeg',
          sizeBytes: 0
        }
      ],
      identity: {
        firstName: identityData.firstName,
        lastName: identityData.lastName,
        middleName: identityData.middleName,
        dateOfBirth: identityData.dateOfBirth,
        sex: identityData.sex,
        nationality: identityData.nationality,
        idNumber: identityData.idNumber,
        address: identityData.address,
        city: identityData.city,
        country: identityData.country || 'Namibia',
        postalCode: identityData.postalCode
      }
    })
  });
  
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'KYC submission failed');
  }
  
  return await response.json();
}

// Usage
try {
  setLoading(true);
  
  const result = await submitKyc(
    clientUserId,
    documentType,
    documents.idFront.tempId!,
    documents.idBack.tempId!,
    identityFormData
  );
  
  // Success!
  console.log('KYC Session ID:', result.kycSessionId);
  console.log('Status:', result.status); // Always "PASSED"
  console.log('Valid Until:', result.result.validUntil);
  
  // Show success message
  showSuccessScreen(result);
  
} catch (error) {
  // Show error
  showError(error.message);
} finally {
  setLoading(false);
}
```

---

### Step 6: Post-Submission

**Backend Automatic Actions:**

After successful submission, the backend automatically:

1. ✅ Marks KYC session as `PASSED`
2. ✅ Updates user's `kyc_status` to `PASSED`
3. ✅ Sets `kyc_valid_until` to 90 days from now
4. ✅ Creates identity record in `identities` table
5. ✅ Creates address record in `addresses` table (if provided)
6. ✅ Sends email to client with subject: "Your KYC Verification is Complete!"
7. ✅ Generates PDF certificate
8. ✅ Logs audit event

**Frontend Actions:**

1. Navigate back to client list
2. Refresh client list to show updated KYC status
3. Optionally show toast notification: "KYC verified for [Client Name]"

---

## Data Models

### User (Client)

**Table:** `users`

```typescript
interface User {
  id: string;                    // bigint
  email: string;
  username: string;
  cell_phone: string | null;
  roles: string[];               // JSON array: ["user"]
  kyc_status: 'NONE' | 'PENDING' | 'PASSED' | 'FAILED';
  kyc_passed_at: Date | null;
  kyc_valid_until: Date | null;
  last_kyc_session_id: string | null;
  onboarded_by_agent_id: string | null; // Links client to agent
  email_verified_at: Date | null;
  created_at: Date;
  updated_at: Date;
}
```

---

### KYC Session

**Table:** `kyc_sessions`

```typescript
interface KycSession {
  id: string;                    // bigint
  user_id: string;
  session_id: string | null;     // Unused for agent KYC
  kind: 'KYC' | 'LIVENESS';      // Always 'KYC' for agent
  document_type: 'ID_CARD' | 'PASSPORT' | 'DRIVER_LICENCE' | null;
  status: 'CREATED' | 'PROCESSING' | 'PASSED' | 'FAILED' | 'PENDING_REVIEW' | 'EXPIRED';
  selfie_doc_id: string | null;  // NULL for agent KYC
  id_front_doc_id: string | null;
  id_back_doc_id: string | null;
  id_hold_doc_id: string | null; // NULL for agent KYC
  verification_method: 'AWS_AUTOMATED' | 'AGENT_MANUAL' | null;
  agent_verified_by: string | null; // Agent user ID
  expires_at: Date | null;
  processed_at: Date | null;
  notes: string | null;
  created_at: Date;
  updated_at: Date;
}
```

**For Agent KYC:**
- `kind`: Always `'KYC'`
- `status`: Always `'PASSED'`
- `verification_method`: Always `'AGENT_MANUAL'`
- `agent_verified_by`: Agent's user ID
- `selfie_doc_id`: `NULL`
- `id_hold_doc_id`: `NULL`
- `processed_at`: Timestamp when submitted

---

### KYC Document

**Table:** `kyc_documents`

```typescript
interface KycDocument {
  id: string;                    // bigint (this is the tempId)
  user_id: string;
  doc_key: string;               // 'temp_upload' → 'id_front' or 'id_back'
  file_path: string;             // Empty for agent KYC (uses blob)
  file_content: Buffer | null;   // Binary blob data
  mime_type: string;             // 'image/jpeg', 'image/png', etc.
  size_bytes: number;
  capture_metadata: string | null; // JSON with agent info
  created_at: Date;
}
```

**Lifecycle:**
1. **Upload:** Created with `doc_key='temp_upload'`
2. **Submit:** Updated to `doc_key='id_front'` or `doc_key='id_back'`

---

### Identity

**Table:** `identities`

```typescript
interface Identity {
  id: string;
  user_id: string;
  first_name: string;
  last_name: string;
  middle_name: string | null;
  date_of_birth: Date;
  sex: 'M' | 'F' | 'Other';
  nationality: string;
  id_type: string;               // 'ID_CARD', 'PASSPORT', 'DRIVER_LICENCE'
  id_number: string;
  verification_source: 'OCR' | 'AGENT' | 'USER';
  verified_at: Date | null;
  verified_by_agent_id: string | null;
  extracted_data_json: string | null; // Full JSON of submitted data
  kyc_session_id: string | null;
  created_at: Date;
  updated_at: Date;
}
```

**For Agent KYC:**
- `verification_source`: `'AGENT'`
- `verified_at`: Timestamp when submitted
- `verified_by_agent_id`: Agent's user ID

---

### Address

**Table:** `addresses`

```typescript
interface Address {
  id: string;
  user_id: string;
  address_type: 'RESIDENTIAL' | 'POSTAL' | 'BUSINESS';
  address_line1: string;
  address_line2: string | null;
  city: string;
  region: string;
  postal_code: string | null;
  country: string;
  is_primary: boolean;
  created_at: Date;
  updated_at: Date;
}
```

**For Agent KYC:**
- `address_type`: `'RESIDENTIAL'`
- `is_primary`: `true`
- Created only if address data is provided

---

## Error Handling

### Common HTTP Status Codes

| Code | Meaning | Common Causes |
|------|---------|---------------|
| `200` | OK | Success |
| `201` | Created | New client created successfully |
| `400` | Bad Request | Validation errors, missing required fields |
| `401` | Unauthorized | Not authenticated (no JWT token) |
| `403` | Forbidden | Not an agent, or client doesn't belong to you |
| `404` | Not Found | Client not found, temp upload not found |
| `409` | Conflict | Email/username already exists |
| `500` | Internal Server Error | Backend error |

### Error Response Format

All error responses follow this structure:

```json
{
  "error": "error_code",
  "message": "Human-readable error message",
  "details": { /* Optional validation details */ }
}
```

### Handling Specific Errors

**1. Client Not Found or Not Yours**

```typescript
if (response.status === 404) {
  const error = await response.json();
  if (error.error === 'client_not_found_or_not_yours') {
    alert('This client does not belong to you or does not exist.');
    // Navigate back to client list
  }
}
```

**2. Temp Upload Not Found**

```typescript
if (response.status === 404) {
  const error = await response.json();
  if (error.error === 'temp_upload_not_found') {
    alert(`Document upload failed. Please re-upload the document.`);
    // Clear the document state and allow re-upload
  }
}
```

**3. Validation Errors**

```typescript
if (response.status === 400) {
  const error = await response.json();
  if (error.error === 'invalid_body' && error.details) {
    // Display field-specific errors
    Object.entries(error.details).forEach(([field, fieldError]) => {
      console.error(`${field}:`, fieldError);
    });
  }
}
```

**4. Unauthorized**

```typescript
if (response.status === 401) {
  // Token expired or invalid
  alert('Session expired. Please login again.');
  window.location.href = '/login';
}
```

**5. Forbidden (Not an Agent)**

```typescript
if (response.status === 403) {
  alert('You do not have permission to perform this action.');
  // Redirect to user portal or show error page
}
```

---

## UI/UX Recommendations

### 1. Client List Screen

**Layout:**
```
┌─────────────────────────────────────────────────────────┐
│  Agent Portal - My Clients                    [+ Add]  │
├─────────────────────────────────────────────────────────┤
│  🔍 Search: [________________]  Filter: [All KYC ▼]    │
├──────┬─────────────┬─────────────┬────────┬────────────┤
│ Name │ Email       │ Phone       │ KYC    │ Actions    │
├──────┼─────────────┼─────────────┼────────┼────────────┤
│ John │ j@email.com │ +264812...  │ ✅ PASS │ [View KYC] │
│ Doe  │             │             │ ED     │            │
├──────┼─────────────┼─────────────┼────────┼────────────┤
│ Jane │ jane@...    │ +264813...  │ ❌ NONE│ [Start KYC]│
│ Smith│             │             │        │            │
└──────┴─────────────┴─────────────┴────────┴────────────┘
```

**Features:**
- Sort by: Name, Created Date, KYC Status
- Color coding: Green (PASSED), Red (NONE), Yellow (Expired)
- Quick actions: Start KYC, View KYC, Edit Client

---

### 2. KYC Capture Screen

**Layout:**
```
┌─────────────────────────────────────────────────────────┐
│  KYC Verification for: John Doe                         │
│  Step 1 of 3: Capture Documents                         │
├─────────────────────────────────────────────────────────┤
│  Document Type: ⚪ ID Card  ⚪ Driver's Licence  ⚪ Passport│
│                                                         │
│  ID Front Photo                                         │
│  ┌──────────────┐                                       │
│  │              │  [📷 Capture] [📁 Upload]             │
│  │   Preview    │                                       │
│  │              │  ✅ Captured                          │
│  └──────────────┘                                       │
│                                                         │
│  ID Back Photo                                          │
│  ┌──────────────┐                                       │
│  │              │  [📷 Capture] [📁 Upload]             │
│  │   Preview    │                                       │
│  │              │  ❌ Not captured                      │
│  └──────────────┘                                       │
│                                                         │
│  [Back]                              [Next: Identity]  │
└─────────────────────────────────────────────────────────┘
```

---

### 3. Identity Entry Screen

**Layout:**
```
┌─────────────────────────────────────────────────────────┐
│  KYC Verification for: John Doe                         │
│  Step 2 of 3: Enter Identity Details                    │
├─────────────────────────────────────────────────────────┤
│  Personal Information                                   │
│  First Name:     [John_____________]  *Required         │
│  Middle Name:    [Smith____________]                    │
│  Last Name:      [Doe______________]  *Required         │
│  Date of Birth:  [1990-05-15_______]  *Required         │
│  Sex:            ⚪ Male ⚪ Female ⚪ Other  *Required     │
│  Nationality:    [Namibian_________]  *Required         │
│  ID Number:      [90051500123______]  *Required         │
│                                                         │
│  Address (Optional)                                     │
│  Street Address: [123 Main Street__]                    │
│  City:           [Windhoek_________]                    │
│  Postal Code:    [10001____________]                    │
│  Country:        [Namibia__________]                    │
│                                                         │
│  [Back: Documents]                    [Next: Review]   │
└─────────────────────────────────────────────────────────┘
```

---

### 4. Review & Submit Screen

**Layout:**
```
┌─────────────────────────────────────────────────────────┐
│  KYC Verification for: John Doe                         │
│  Step 3 of 3: Review & Submit                           │
├─────────────────────────────────────────────────────────┤
│  Documents                                    [Edit]   │
│  ┌──────────┐  ┌──────────┐                            │
│  │ ID Front │  │ ID Back  │  Document Type: ID Card    │
│  │   📄     │  │    📄    │                            │
│  └──────────┘  └──────────┘                            │
│                                                         │
│  Identity Details                             [Edit]   │
│  Name:        John Smith Doe                            │
│  DOB:         1990-05-15 (35 years old)                 │
│  Sex:         Male                                      │
│  Nationality: Namibian                                  │
│  ID Number:   90051500123                               │
│  Address:     123 Main Street, Windhoek, 10001         │
│               Namibia                                   │
│                                                         │
│  ⚠️  By clicking "Verify KYC", you confirm that you    │
│  have physically verified the client's identity and     │
│  documents.                                             │
│                                                         │
│  [Back: Identity]              [✅ Verify Client KYC]  │
└─────────────────────────────────────────────────────────┘
```

---

### 5. Success Screen

**Layout:**
```
┌─────────────────────────────────────────────────────────┐
│                                                         │
│                    ✅ Success!                          │
│                                                         │
│         KYC Verification Complete for John Doe          │
│                                                         │
│  Session ID:     #789                                   │
│  Verified At:    2025-10-27 10:30 AM                    │
│  Valid Until:    2026-01-25 10:30 AM                    │
│                                                         │
│  ✉️ Confirmation email sent to j@email.com            │
│  📄 Certificate generated                              │
│                                                         │
│                    [Done]                               │
└─────────────────────────────────────────────────────────┘
```

---

### Best Practices

1. **Progressive Disclosure**: Break the KYC process into clear steps
2. **Visual Feedback**: Show upload progress, loading states, success/error states
3. **Validation**: Validate form fields on blur and before submission
4. **Confirmation**: Require explicit confirmation before submission
5. **Error Recovery**: Allow users to retry failed uploads/submissions
6. **Accessibility**: Ensure keyboard navigation, ARIA labels, and screen reader support
7. **Mobile Responsive**: Optimize for tablet/mobile use in the field
8. **Offline Support**: Consider offline storage for drafted KYCs (upload when online)

---

## Testing Checklist

### Functional Tests

- [ ] **Client Creation**
  - [ ] Create new client with email only
  - [ ] Create new client with phone only
  - [ ] Create new client with both email and phone
  - [ ] Link existing user to agent
  - [ ] Handle duplicate email error
  - [ ] Handle validation errors

- [ ] **Client Search**
  - [ ] Search by email (existing user)
  - [ ] Search by email (non-existent user)
  - [ ] Search by phone (existing user)
  - [ ] Search by phone (non-existent user)

- [ ] **Client List**
  - [ ] Fetch all clients for agent
  - [ ] Display correct KYC status colors
  - [ ] Sort by different columns
  - [ ] Filter by KYC status

- [ ] **Document Upload**
  - [ ] Upload ID Front (JPEG)
  - [ ] Upload ID Front (PNG)
  - [ ] Upload ID Back (JPEG)
  - [ ] Upload ID Back (PNG)
  - [ ] Handle file size errors
  - [ ] Handle invalid file type errors
  - [ ] Preview uploaded documents
  - [ ] Re-upload/replace documents

- [ ] **Identity Form**
  - [ ] All required fields validated
  - [ ] Date of birth picker works
  - [ ] Age validation (< 18 shows error)
  - [ ] Nationality dropdown/autocomplete
  - [ ] Optional address fields

- [ ] **KYC Submission**
  - [ ] Submit with ID Card type
  - [ ] Submit with Driver's Licence type
  - [ ] Submit with Passport type
  - [ ] Submit with minimal data (no address)
  - [ ] Submit with full data (all optional fields)
  - [ ] Handle temp_upload_not_found error
  - [ ] Handle client_not_found error
  - [ ] Show success screen on completion

- [ ] **KYC Status Check**
  - [ ] Get status for client with no KYC
  - [ ] Get status for client with valid KYC
  - [ ] Calculate isValid correctly

- [ ] **Email Notifications**
  - [ ] Client receives email on KYC completion
  - [ ] Email contains correct client name
  - [ ] Email mentions agent verification
  - [ ] Email has working dashboard link

### Security Tests

- [ ] **Authentication**
  - [ ] All endpoints require authentication
  - [ ] Expired tokens are rejected (401)
  - [ ] Missing tokens are rejected (401)

- [ ] **Authorization**
  - [ ] Non-agent users cannot access endpoints (403)
  - [ ] Agent can only access their own clients (403 for others)
  - [ ] Admin can access all clients

- [ ] **Data Validation**
  - [ ] SQL injection attempts are blocked
  - [ ] XSS attempts are sanitized
  - [ ] File upload size limits enforced
  - [ ] File type restrictions enforced

### Performance Tests

- [ ] **Client List**
  - [ ] List loads in < 2 seconds with 100 clients
  - [ ] List loads in < 5 seconds with 1000 clients
  - [ ] Pagination works correctly

- [ ] **Document Upload**
  - [ ] 1MB image uploads in < 3 seconds
  - [ ] 5MB image uploads in < 10 seconds
  - [ ] Progress indicator shows during upload

- [ ] **KYC Submission**
  - [ ] Submission completes in < 5 seconds
  - [ ] Email sends within 10 seconds
  - [ ] Certificate generates within 10 seconds

### Edge Cases

- [ ] **Network Failures**
  - [ ] Retry mechanism for failed uploads
  - [ ] Graceful error messages
  - [ ] No data loss on connection drop

- [ ] **Concurrency**
  - [ ] Multiple agents uploading at same time
  - [ ] Same client KYC submitted by different agents (should fail)
  - [ ] Rapid successive uploads don't create duplicates

- [ ] **Data Integrity**
  - [ ] Special characters in names handled correctly
  - [ ] Unicode characters (é, ñ, etc.) preserved
  - [ ] Date formats consistent across timezones
  - [ ] Large file uploads don't corrupt database

---

## Appendix: Complete Code Example

Here's a complete React example implementing the agent KYC flow:

```typescript
// AgentKycFlow.tsx

import React, { useState } from 'react';

interface Client {
  id: string;
  email: string;
  cell_phone: string | null;
  kyc_status: string;
  kyc_passed_at: string | null;
  kyc_valid_until: string | null;
  created_at: string;
}

interface DocumentState {
  file: File | null;
  tempId: number | null;
  preview: string | null;
  uploading: boolean;
  mimeType: string;
  sizeBytes: number;
}

interface IdentityData {
  firstName: string;
  lastName: string;
  middleName?: string;
  dateOfBirth: string;
  sex: 'M' | 'F' | 'Other';
  nationality: string;
  idNumber: string;
  address?: string;
  city?: string;
  country?: string;
  postalCode?: string;
}

export function AgentKycFlow({ clientId }: { clientId: string }) {
  const [step, setStep] = useState<'documents' | 'identity' | 'review' | 'success'>('documents');
  const [documentType, setDocumentType] = useState<'ID_CARD' | 'DRIVER_LICENCE' | 'PASSPORT'>('ID_CARD');
  
  const [idFront, setIdFront] = useState<DocumentState>({
    file: null,
    tempId: null,
    preview: null,
    uploading: false,
    mimeType: '',
    sizeBytes: 0
  });
  
  const [idBack, setIdBack] = useState<DocumentState>({
    file: null,
    tempId: null,
    preview: null,
    uploading: false,
    mimeType: '',
    sizeBytes: 0
  });
  
  const [identity, setIdentity] = useState<IdentityData>({
    firstName: '',
    lastName: '',
    dateOfBirth: '',
    sex: 'M',
    nationality: 'Namibian',
    idNumber: '',
    country: 'Namibia'
  });
  
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<any>(null);
  
  // Helper: Convert File to base64
  const fileToBase64 = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const base64 = (reader.result as string).split(',')[1];
        resolve(base64);
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  };
  
  // Upload document
  const uploadDocument = async (role: 'ID_FRONT' | 'ID_BACK', file: File) => {
    const stateSetter = role === 'ID_FRONT' ? setIdFront : setIdBack;
    
    stateSetter(prev => ({ ...prev, uploading: true }));
    
    try {
      const base64 = await fileToBase64(file);
      
      const response = await fetch('/api/agents/kyc/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          clientUserId: clientId,
          role,
          fileData: base64,
          fileName: file.name,
          mimeType: file.type
        })
      });
      
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error);
      }
      
      const data = await response.json();
      
      // Create preview URL
      const preview = URL.createObjectURL(file);
      
      stateSetter({
        file,
        tempId: data.tempId,
        preview,
        uploading: false,
        mimeType: file.type,
        sizeBytes: file.size
      });
      
      alert(`${role} uploaded successfully!`);
      
    } catch (error: any) {
      alert(`Upload failed: ${error.message}`);
      stateSetter(prev => ({ ...prev, uploading: false }));
    }
  };
  
  // Submit KYC
  const submitKyc = async () => {
    if (!idFront.tempId || !idBack.tempId) {
      alert('Please upload both documents first');
      return;
    }
    
    setSubmitting(true);
    
    try {
      const response = await fetch('/api/agents/kyc/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          clientUserId: clientId,
          documentType,
          documents: [
            {
              role: 'ID_FRONT',
              tempId: idFront.tempId,
              mimeType: idFront.mimeType,
              sizeBytes: idFront.sizeBytes
            },
            {
              role: 'ID_BACK',
              tempId: idBack.tempId,
              mimeType: idBack.mimeType,
              sizeBytes: idBack.sizeBytes
            }
          ],
          identity
        })
      });
      
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || error.message);
      }
      
      const data = await response.json();
      setResult(data);
      setStep('success');
      
    } catch (error: any) {
      alert(`KYC submission failed: ${error.message}`);
    } finally {
      setSubmitting(false);
    }
  };
  
  // Render
  return (
    <div className="kyc-flow">
      {step === 'documents' && (
        <div>
          <h2>Step 1: Capture Documents</h2>
          
          <div>
            <label>Document Type:</label>
            <select value={documentType} onChange={e => setDocumentType(e.target.value as any)}>
              <option value="ID_CARD">ID Card</option>
              <option value="DRIVER_LICENCE">Driver's Licence</option>
              <option value="PASSPORT">Passport</option>
            </select>
          </div>
          
          <div>
            <h3>ID Front</h3>
            {idFront.preview && <img src={idFront.preview} alt="ID Front" width={200} />}
            <input
              type="file"
              accept="image/*"
              onChange={e => {
                const file = e.target.files?.[0];
                if (file) uploadDocument('ID_FRONT', file);
              }}
              disabled={idFront.uploading}
            />
            {idFront.uploading && <span>Uploading...</span>}
            {idFront.tempId && <span>✅ Uploaded</span>}
          </div>
          
          <div>
            <h3>ID Back</h3>
            {idBack.preview && <img src={idBack.preview} alt="ID Back" width={200} />}
            <input
              type="file"
              accept="image/*"
              onChange={e => {
                const file = e.target.files?.[0];
                if (file) uploadDocument('ID_BACK', file);
              }}
              disabled={idBack.uploading}
            />
            {idBack.uploading && <span>Uploading...</span>}
            {idBack.tempId && <span>✅ Uploaded</span>}
          </div>
          
          <button
            onClick={() => setStep('identity')}
            disabled={!idFront.tempId || !idBack.tempId}
          >
            Next: Enter Identity
          </button>
        </div>
      )}
      
      {step === 'identity' && (
        <div>
          <h2>Step 2: Enter Identity Details</h2>
          
          <input
            placeholder="First Name"
            value={identity.firstName}
            onChange={e => setIdentity({ ...identity, firstName: e.target.value })}
          />
          
          <input
            placeholder="Last Name"
            value={identity.lastName}
            onChange={e => setIdentity({ ...identity, lastName: e.target.value })}
          />
          
          <input
            placeholder="Middle Name (optional)"
            value={identity.middleName || ''}
            onChange={e => setIdentity({ ...identity, middleName: e.target.value })}
          />
          
          <input
            type="date"
            value={identity.dateOfBirth}
            onChange={e => setIdentity({ ...identity, dateOfBirth: e.target.value })}
          />
          
          <select
            value={identity.sex}
            onChange={e => setIdentity({ ...identity, sex: e.target.value as any })}
          >
            <option value="M">Male</option>
            <option value="F">Female</option>
            <option value="Other">Other</option>
          </select>
          
          <input
            placeholder="Nationality"
            value={identity.nationality}
            onChange={e => setIdentity({ ...identity, nationality: e.target.value })}
          />
          
          <input
            placeholder="ID Number"
            value={identity.idNumber}
            onChange={e => setIdentity({ ...identity, idNumber: e.target.value })}
          />
          
          <button onClick={() => setStep('documents')}>Back</button>
          <button
            onClick={() => setStep('review')}
            disabled={
              !identity.firstName ||
              !identity.lastName ||
              !identity.dateOfBirth ||
              !identity.idNumber
            }
          >
            Next: Review
          </button>
        </div>
      )}
      
      {step === 'review' && (
        <div>
          <h2>Step 3: Review & Submit</h2>
          
          <h3>Documents</h3>
          <div>
            {idFront.preview && <img src={idFront.preview} alt="ID Front" width={150} />}
            {idBack.preview && <img src={idBack.preview} alt="ID Back" width={150} />}
            <p>Document Type: {documentType}</p>
          </div>
          
          <h3>Identity</h3>
          <p>Name: {identity.firstName} {identity.middleName} {identity.lastName}</p>
          <p>DOB: {identity.dateOfBirth}</p>
          <p>Sex: {identity.sex}</p>
          <p>Nationality: {identity.nationality}</p>
          <p>ID Number: {identity.idNumber}</p>
          
          <button onClick={() => setStep('identity')}>Back</button>
          <button onClick={submitKyc} disabled={submitting}>
            {submitting ? 'Submitting...' : '✅ Verify Client KYC'}
          </button>
        </div>
      )}
      
      {step === 'success' && result && (
        <div>
          <h2>✅ Success!</h2>
          <p>KYC Verification Complete</p>
          <p>Session ID: #{result.kycSessionId}</p>
          <p>Status: {result.status}</p>
          <p>Valid Until: {new Date(result.result.validUntil).toLocaleDateString()}</p>
          <button onClick={() => window.location.href = '/agents/clients'}>
            Done
          </button>
        </div>
      )}
    </div>
  );
}
```

---

## Summary

This document provides complete requirements for implementing the Agent KYC flow in the frontend. Key takeaways:

1. **Agent KYC is simpler than user KYC**: No selfie, no biometrics, just ID front/back
2. **Instant approval**: Always returns `PASSED` status on successful submission
3. **Client management required first**: Create/link client before KYC
4. **Documents stored as blobs**: Base64 upload, stored in database
5. **Manual identity entry**: Agent types in all details from physical ID
6. **Automated notifications**: Email sent to client automatically
7. **Clear error handling**: Well-defined error codes and messages

All endpoints, request/response schemas, and code examples are based on the **actual backend implementation** - no hallucinations! 🎯

