# AWS Integrations - Detailed Analysis

## Overview

NedAccess integrates with three AWS services for document processing, identity verification, and file storage:

1. **AWS Rekognition** - Face detection, comparison, and liveness verification
2. **AWS Textract** - Document OCR, ID analysis, and structured data extraction
3. **AWS S3** - Temporary file storage for async Textract processing

**SDK Version:** AWS SDK v3 (`@aws-sdk/client-*` packages)  
**Region:** Configurable via `AWS_REGION` (default: `eu-east-1`)

---

## 1. AWS Rekognition

### 1.1 DetectFaces

**Purpose:** Analyze face quality in an image (selfie or ID document)

**API Call:**
```typescript
DetectFacesCommand({
  Image: { Bytes: Uint8Array },
  Attributes: ['ALL']
})
```

**Request Format:**
- `Image.Bytes`: Image bytes as `Uint8Array` (max 15MB)
- `Attributes`: `['ALL']` to get all face attributes

**Response Format:**
```typescript
{
  FaceDetails?: Array<{
    Confidence?: number;              // Overall face detection confidence (0-100)
    Quality?: {
      Brightness?: number;            // Image brightness (0-100)
      Sharpness?: number;             // Image sharpness (0-100)
    };
    Pose?: {
      Roll?: number;                 // Face rotation around Z-axis (-180 to 180)
      Pitch?: number;                // Face rotation around X-axis (-180 to 180)
      Yaw?: number;                   // Face rotation around Y-axis (-180 to 180)
    };
    EyesOpen?: {
      Value?: boolean;               // Whether eyes are open
      Confidence?: number;
    };
    MouthOpen?: {
      Value?: boolean;               // Whether mouth is open
      Confidence?: number;
    };
    AgeRange?: {
      Low?: number;                  // Estimated age range (low)
      High?: number;                 // Estimated age range (high)
    };
    Gender?: {
      Value?: 'Male' | 'Female';
      Confidence?: number;
    };
  }>;
}
```

**What We Do With Response:**
- Extract first face details (`FaceDetails[0]`)
- Return structured quality metrics:
  ```typescript
  {
    hasFace: boolean,
    quality: {
      brightness: number,
      sharpness: number,
      pose: { Roll, Pitch, Yaw },
      eyesOpen: boolean,
      mouthOpen: boolean,
      confidence: number,
      ageRange: { Low, High },
      gender: { Value, Confidence }
    } | null
  }
  ```
- Zero out image bytes immediately after use (security)
- Store raw response in debug mode (`storage/rekog-detectfaces-*.json`)

**Usage:** `backend/src/services/rekognition.ts::detectFaceQuality()`

---

### 1.2 CompareFaces

**Purpose:** Compare two face images (selfie vs ID photo) to verify identity match

**API Call:**
```typescript
CompareFacesCommand({
  SourceImage: { Bytes: Uint8Array },
  TargetImage: { Bytes: Uint8Array },
  SimilarityThreshold: number  // Minimum similarity (0-100)
})
```

**Request Format:**
- `SourceImage.Bytes`: First image (usually selfie)
- `TargetImage.Bytes`: Second image (usually ID photo)
- `SimilarityThreshold`: Minimum similarity percentage (e.g., 85)

**Response Format:**
```typescript
{
  FaceMatches?: Array<{
    Similarity?: number;              // Similarity score (0-100)
    Face?: {
      Confidence?: number;           // Face detection confidence
      BoundingBox?: { ... };         // Face location in image
      Landmarks?: Array<{ ... }>;   // Facial landmarks
    };
  }>;
  SourceImageFace?: {
    Confidence?: number;
    BoundingBox?: { ... };
  };
  UnmatchedFaces?: Array<{ ... }>;  // Faces in target not matching source
}
```

**What We Do With Response:**
- Extract highest similarity score (`FaceMatches[0].Similarity`)
- Return comparison result:
  ```typescript
  {
    similarity: number,              // 0-100 similarity score
    passed: boolean                  // similarity >= threshold
  }
  ```
- Zero out image bytes immediately after use (security)
- Store raw response in debug mode (`storage/rekog-compare-*.json`)
- Store comparison result in database (`kyc_selfie_comparisons` table)

**Usage:** 
- `backend/src/services/rekognition.ts::compareFaces()`
- `backend/src/services/rekognition.ts::compareFaceBytesToLocal()`

**Thresholds:**
- Selfie comparison: `FACE_MATCH_THRESHOLD` (default: 85)
- ID comparison: `FACE_MATCH_ID_THRESHOLD` (default: 80)

---

### 1.3 CreateFaceLivenessSession

**Purpose:** Create a new face liveness detection session for frontend

**API Call:**
```typescript
CreateFaceLivenessSessionCommand({
  Settings?: {
    AuditImagesLimit?: number;      // Number of audit images (default: 2)
    OutputConfig?: {
      S3Bucket?: string;             // Optional: S3 bucket for results
      S3Prefix?: string;             // Optional: S3 prefix
    };
  };
})
```

**Request Format:**
- `Settings.AuditImagesLimit`: Number of audit images to capture (default: 2)
- `Settings.OutputConfig`: Optional S3 configuration (not used)

**Response Format:**
```typescript
{
  SessionId: string;                // Unique session ID (e.g., "abc123-def456-...")
}
```

**What We Do With Response:**
- Extract `SessionId` for tracking
- Create KYC session record in database (`kyc_sessions` table)
- Generate temporary AWS credentials via STS for frontend
- Return to frontend:
  ```typescript
  {
    kycSessionId: number,            // Internal KYC session ID
    awsSessionId: string,            // AWS Rekognition session ID
    region: string,                 // AWS region (e.g., "us-east-1")
    credentials: {
      accessKeyId: string,
      secretAccessKey: string,
      sessionToken: string,
      expiration: string             // ISO timestamp
    }
  }
  ```

**Usage:** `backend/src/services/faceLiveness.ts::createSession()`

**Security:** Uses STS AssumeRole to generate scoped credentials for frontend (no direct AWS keys exposed)

---

### 1.4 GetFaceLivenessSessionResults

**Purpose:** Retrieve results from a completed face liveness session

**API Call:**
```typescript
GetFaceLivenessSessionResultsCommand({
  SessionId: string                 // AWS Rekognition session ID
})
```

**Request Format:**
- `SessionId`: Session ID returned from `CreateFaceLivenessSession`

**Response Format:**
```typescript
{
  Status: 'SUCCEEDED' | 'FAILED' | 'IN_PROGRESS';
  Confidence?: number;               // Liveness confidence (0-100)
  StatusMessage?: string;            // Human-readable status
  ReferenceImage?: {
    Bytes?: Uint8Array | string;     // Base64 or binary reference image
    S3Object?: {                     // Or S3 reference
      Bucket?: string;
      Name?: string;
    };
  };
  AuditImages?: Array<{
    Bytes?: Uint8Array | string;     // Audit images captured during session
    S3Object?: { ... };
  }>;
}
```

**What We Do With Response:**
- Extract status (`SUCCEEDED`, `FAILED`, or `IN_PROGRESS`)
- Extract confidence score (0-100)
- Extract reference image bytes (for face comparison)
- Extract audit images (for verification)
- Convert base64 strings to `Uint8Array` if needed
- Return structured result:
  ```typescript
  {
    status: 'SUCCEEDED' | 'FAILED' | 'IN_PROGRESS',
    confidence: number | null,       // 0-100 or null
    statusMessage?: string,
    referenceImage?: Uint8Array,     // Reference frame for comparison
    auditImages?: Uint8Array[]       // Audit frames
  }
  ```
- Compare reference image against stored selfie and ID documents
- Save verification results to database (`liveness_verifications` table)
- Update KYC session status (`kyc_sessions.status`)

**Usage:** `backend/src/services/faceLiveness.ts::getSessionResults()`

**Confidence Threshold:** `LIVENESS_CONFIDENCE_THRESHOLD` (default: 80)

---

## 2. AWS Textract

### 2.1 DetectDocumentText (Synchronous)

**Purpose:** Extract plain text from a document (fastest, cheapest option)

**API Call:**
```typescript
DetectDocumentTextCommand({
  Document: {
    Bytes?: Uint8Array;              // Document bytes (max 5MB sync, 500MB async)
    S3Object?: {                     // Or S3 reference
      Bucket: string;
      Name: string;
    };
  }
})
```

**Request Format:**
- `Document.Bytes`: Document bytes (images or PDFs)
- `Document.S3Object`: Alternative S3 reference (for async operations)

**Response Format:**
```typescript
{
  Blocks?: Array<{
    Id?: string;                     // Unique block ID
    BlockType?: 'PAGE' | 'LINE' | 'WORD' | 'SELECTION_ELEMENT';
    Text?: string;                   // Extracted text (for LINE/WORD blocks)
    Confidence?: number;             // Confidence score (0-100)
    Geometry?: {                     // Text location in document
      BoundingBox?: { ... };
      Polygon?: Array<{ ... }>;
    };
    Page?: number;                   // Page number (for multi-page docs)
    Relationships?: Array<{          // Block relationships
      Type?: 'CHILD' | 'VALUE' | 'ANSWER';
      Ids?: string[];
    }>;
  }>;
  DocumentMetadata?: {
    Pages?: number;                  // Total pages in document
  };
}
```

**What We Do With Response:**
- Filter blocks by `BlockType === 'LINE'` to extract text lines
- Concatenate text lines with newlines
- Return simplified result:
  ```typescript
  {
    text: string,                    // Extracted text
    pages: number,                   // Page count (1 for images)
    raw?: any                        // Full AWS response (debug mode)
  }
  ```
- Store in database (`document_ocr` table):
  - `text`: Extracted text
  - `page_count`: Number of pages
  - `textract_mode`: `'DETECT_TEXT'`
  - `status`: `'COMPLETED'`

**Usage:** `backend/src/services/textract.ts::detectText()`

**Limitations:**
- Synchronous: Max 5MB document size
- Max 5 pages for sync operations (`KYC_MAX_SYNC_PAGES`)
- For larger docs, use async `StartDocumentTextDetection`

---

### 2.2 AnalyzeDocument (Synchronous)

**Purpose:** Extract text, forms (key-value pairs), and tables from documents

**API Call:**
```typescript
AnalyzeDocumentCommand({
  Document: {
    Bytes?: Uint8Array;
    S3Object?: { Bucket: string; Name: string; };
  },
  FeatureTypes: ('FORMS' | 'TABLES')[]  // Features to extract
})
```

**Request Format:**
- `Document`: Same as `DetectDocumentText`
- `FeatureTypes`: `['FORMS', 'TABLES']` to extract structured data

**Response Format:**
```typescript
{
  Blocks?: Array<{
    Id?: string;
    BlockType?: 'PAGE' | 'LINE' | 'WORD' | 'KEY_VALUE_SET' | 'TABLE' | 'CELL';
    Text?: string;
    Confidence?: number;
    EntityTypes?: string[];          // ['KEY'] or ['VALUE'] for key-value sets
    Relationships?: Array<{
      Type?: 'CHILD' | 'VALUE' | 'CHILD' | 'MERGED_CELL';
      Ids?: string[];
    }>;
    // ... other fields
  }>;
  DocumentMetadata?: {
    Pages?: number;
  };
}
```

**What We Do With Response:**
- Extract plain text (same as `DetectDocumentText`)
- Extract key-value pairs:
  - Find blocks with `BlockType === 'KEY_VALUE_SET'` and `EntityTypes.includes('KEY')`
  - Follow `Relationships` to find associated VALUE blocks
  - Build key-value map: `Record<string, string>`
- Extract tables:
  - Find blocks with `BlockType === 'TABLE'`
  - Follow relationships to CELL blocks
  - Build structured table data
- Return result:
  ```typescript
  {
    text: string,                    // Plain text
    pages: number,                   // Page count
    kv: Record<string, string>,      // Key-value pairs
    raw?: any                        // Full AWS response
  }
  ```
- Store in database (`document_ocr` table):
  - `text`: Extracted text
  - `kv_pairs`: JSON stringified key-value pairs
  - `textract_mode`: `'ANALYZE_DOCUMENT'`
  - `features`: JSON stringified raw blocks

**Usage:** `backend/src/services/textract.ts::analyzeDocument()`

**Key-Value Extraction Logic:**
1. Build block map (`Id` → `Block`)
2. Find KEY blocks (`BlockType === 'KEY_VALUE_SET'` with `EntityTypes.includes('KEY')`)
3. Follow `CHILD` relationships to get key text (WORD blocks)
4. Follow `VALUE` relationships to get value blocks
5. Extract value text from value block's CHILD relationships

---

### 2.3 AnalyzeID

**Purpose:** Specialized analysis for identity documents (ID cards, passports, driver's licenses)

**API Call:**
```typescript
AnalyzeIDCommand({
  DocumentPages: Array<{
    Bytes?: Uint8Array;
    S3Object?: { Bucket: string; Name: string; };
  }>
})
```

**Request Format:**
- `DocumentPages`: Array of document pages (usually 1-2 pages for ID documents)

**Response Format:**
```typescript
{
  IdentityDocuments?: Array<{
    DocumentIndex?: number;          // Page index
    IdentityDocumentFields?: Array<{
      Type?: {
        Text?: string;              // Field type (e.g., "FIRST_NAME", "DATE_OF_BIRTH")
        NormalizedValue?: {         // Normalized value (if applicable)
          Value?: string;
          ValueType?: string;
        };
      };
      ValueDetection?: {
        Text?: string;              // Extracted value
        NormalizedValue?: { ... };
        Confidence?: number;        // Confidence score
      };
    }>;
  }>;
  DocumentMetadata?: {
    Pages?: number;
  };
}
```

**What We Do With Response:**
- Extract identity fields from `IdentityDocumentFields`
- Build field map:
  ```typescript
  {
    fields: Record<string, string>,  // e.g., { "FIRST_NAME": "John", "LAST_NAME": "Doe" }
    raw?: any                        // Full AWS response
  }
  ```
- Field types extracted:
  - `FIRST_NAME`, `LAST_NAME`, `MIDDLE_NAME`
  - `DATE_OF_BIRTH`, `EXPIRATION_DATE`, `ISSUE_DATE`
  - `DOCUMENT_NUMBER`, `ID_NUMBER`
  - `ADDRESS`, `CITY`, `STATE`, `ZIP_CODE`
  - `COUNTRY`, `NATIONALITY`
  - And more...
- Store in database (`identities` table) with verification metadata
- Used for KYC identity verification

**Usage:** `backend/src/services/textract.ts::analyzeIdSmart()`

**Error Handling:** Falls back gracefully if `AnalyzeID` is not permitted or fails

---

### 2.4 StartDocumentTextDetection (Asynchronous)

**Purpose:** Start async text detection for large documents (>5MB or >5 pages)

**API Call:**
```typescript
StartDocumentTextDetectionCommand({
  DocumentLocation: {
    S3Object: {
      Bucket: string;               // S3 bucket name
      Name: string;                  // S3 object key
    }
  },
  NotificationChannel?: {           // Optional: SNS notification
    SNSTopicArn: string;
    RoleArn: string;
  }
})
```

**Request Format:**
- `DocumentLocation.S3Object`: S3 reference (document must be in S3)
- `NotificationChannel`: Optional SNS notification (not used)

**Response Format:**
```typescript
{
  JobId: string;                    // Unique job ID for polling
}
```

**What We Do With Response:**
- Extract `JobId` for tracking
- Store in database (`document_ocr` table):
  - `job_id`: Job ID
  - `status`: `'PROCESSING'`
  - `textract_mode`: `'DETECT_TEXT'`
- Background worker polls for completion (see `GetDocumentTextDetection`)

**Usage:** `backend/src/services/textractAsync.ts::startDocumentTextDetection()`

**Workflow:**
1. Upload document to S3 (`uploadForTextractProcessing()`)
2. Start async job (`StartDocumentTextDetectionCommand`)
3. Store `JobId` in database
4. Background worker polls for results (every 30 seconds)
5. On completion, extract text and update database

---

### 2.5 GetDocumentTextDetection (Asynchronous)

**Purpose:** Poll for async text detection job results

**API Call:**
```typescript
GetDocumentTextDetectionCommand({
  JobId: string,                    // Job ID from StartDocumentTextDetection
  NextToken?: string                 // Pagination token
})
```

**Request Format:**
- `JobId`: Job ID from `StartDocumentTextDetection`
- `NextToken`: Pagination token (for multi-page documents)

**Response Format:**
```typescript
{
  JobStatus: 'IN_PROGRESS' | 'SUCCEEDED' | 'FAILED' | 'PARTIAL_SUCCESS';
  StatusMessage?: string;           // Human-readable status
  Blocks?: Array<{ ... }>;          // Same block structure as DetectDocumentText
  NextToken?: string;               // Pagination token
  Warnings?: Array<{ ... }>;       // Warnings (e.g., low confidence)
}
```

**What We Do With Response:**
- Check `JobStatus`:
  - `IN_PROGRESS`: Continue polling
  - `SUCCEEDED` or `PARTIAL_SUCCESS`: Extract results
  - `FAILED`: Mark as failed in database
- Paginate through all pages using `NextToken`
- Extract text from blocks (same as sync `DetectDocumentText`)
- Update database (`document_ocr` table):
  - `status`: `'COMPLETED'` or `'FAILED'`
  - `text`: Extracted text
  - `page_count`: Number of pages
  - `processed_at`: Completion timestamp

**Usage:** 
- `backend/src/services/textractAsync.ts::getDocumentTextDetection()`
- `backend/src/workers/textractPollingWorker.ts` (background polling)

**Polling Strategy:**
- Poll every 30 seconds (`POLL_INTERVAL_MS`)
- Max job age: 24 hours (expired jobs marked as failed)
- Handles pagination automatically

---

### 2.6 StartDocumentAnalysis (Asynchronous)

**Purpose:** Start async document analysis (FORMS, TABLES) for large documents

**API Call:**
```typescript
StartDocumentAnalysisCommand({
  DocumentLocation: {
    S3Object: {
      Bucket: string;
      Name: string;
    }
  },
  FeatureTypes: ('FORMS' | 'TABLES')[]  // Features to extract
})
```

**Request Format:**
- Same as `StartDocumentTextDetection`, plus `FeatureTypes`

**Response Format:**
```typescript
{
  JobId: string;                    // Unique job ID
}
```

**What We Do With Response:**
- Extract `JobId`
- Store in database (`document_ocr` table):
  - `job_id`: Job ID
  - `status`: `'PROCESSING'`
  - `textract_mode`: `'ANALYZE_DOCUMENT'`
- Background worker polls for completion

**Usage:** `backend/src/services/textractAsync.ts::startDocumentAnalysis()`

---

### 2.7 GetDocumentAnalysis (Asynchronous)

**Purpose:** Poll for async document analysis job results

**API Call:**
```typescript
GetDocumentAnalysisCommand({
  JobId: string,
  NextToken?: string
})
```

**Response Format:**
```typescript
{
  JobStatus: 'IN_PROGRESS' | 'SUCCEEDED' | 'FAILED' | 'PARTIAL_SUCCESS';
  StatusMessage?: string;
  Blocks?: Array<{ ... }>;          // Same as AnalyzeDocument
  NextToken?: string;
  Warnings?: Array<{ ... }>;
}
```

**What We Do With Response:**
- Same polling logic as `GetDocumentTextDetection`
- Extract text, key-value pairs, and tables from blocks
- Update database (`document_ocr` table):
  - `status`: `'COMPLETED'` or `'FAILED'`
  - `text`: Extracted text
  - `kv_pairs`: JSON stringified key-value pairs
  - `page_count`: Number of pages
  - `features`: JSON stringified raw blocks

**Usage:** 
- `backend/src/services/textractAsync.ts::getDocumentAnalysis()`
- `backend/src/workers/textractPollingWorker.ts`

---

### 2.8 StartDocumentAnalysis with QUERIES

**Purpose:** Extract specific information using natural language queries

**API Call:**
```typescript
StartDocumentAnalysisCommand({
  DocumentLocation: {
    S3Object: {
      Bucket: string;
      Name: string;
    }
  },
  FeatureTypes: ['QUERIES', 'TABLES'],
  QueriesConfig: {
    Queries: Array<{
      Text: string;                 // Natural language query
      Alias: string;                 // Alias for result (max 32 chars)
      Pages?: string[];              // Pages to query (e.g., ['1'])
    }>
  }
})
```

**Request Format:**
- `QueriesConfig.Queries`: Array of natural language queries
- Example queries:
  - `"What is the account number?"` → Alias: `"account_number"`
  - `"What is the statement period?"` → Alias: `"statement_period"`
  - `"What is the account holder name?"` → Alias: `"account_holder"`

**Response Format:**
```typescript
{
  JobId: string;
}
```

**What We Do With Response:**
- Extract `JobId`
- Store queries in database (`document_ocr.queries` as JSON)
- Store `job_id` and `status: 'PROCESSING'`
- Background worker polls for completion

**Usage:** `backend/src/services/textractQueries.ts::startQueriesAnalysis()`

**Query Results Extraction:**
- Poll using `GetDocumentAnalysisCommand` (same as regular analysis)
- Extract query answers from blocks:
  - Find blocks with `BlockType === 'QUERY'`
  - Follow `ANSWER` relationships to `QUERY_RESULT` blocks
  - Build answer map: `Record<string, { text: string; confidence?: number }>`
- Store in database (`document_ocr.query_results` as JSON)

**Example Query Results:**
```json
{
  "account_number": { "text": "1234567890", "confidence": 95.5 },
  "statement_period": { "text": "01/01/2025 to 31/01/2025", "confidence": 98.2 },
  "account_holder": { "text": "John Doe", "confidence": 92.1 }
}
```

**Usage:** Bank statement processing for income verification

---

## 3. AWS S3

### 3.1 PutObject

**Purpose:** Upload document to S3 for async Textract processing

**API Call:**
```typescript
PutObjectCommand({
  Bucket: string,                   // S3 bucket name
  Key: string,                      // Object key (path)
  Body: Buffer,                     // Document content
  ContentType: string,              // MIME type (e.g., "application/pdf")
  Metadata?: {                      // Custom metadata
    documentId?: string;
    uploadedAt?: string;            // ISO timestamp
  }
})
```

**Request Format:**
- `Bucket`: Configured via `AWS_TEXTRACT_S3_BUCKET`
- `Key`: Generated path (e.g., `textract-processing/1234567890-123`)
- `Body`: Document buffer
- `ContentType`: MIME type from upload
- `Metadata`: Tracking metadata

**Response Format:**
```typescript
{
  ETag?: string;                    // Object ETag
  VersionId?: string;               // Object version (if versioning enabled)
  $metadata: {
    httpStatusCode: number;         // Usually 200
    requestId: string;
  };
}
```

**What We Do With Response:**
- Extract S3 reference (`bucket`, `key`)
- Add lifecycle tags for auto-cleanup:
  ```typescript
  PutObjectTaggingCommand({
    Bucket: string,
    Key: string,
    Tagging: {
      TagSet: [
        { Key: 'Purpose', Value: 'textract-processing' },
        { Key: 'DocumentId', Value: string },
        { Key: 'AutoCleanup', Value: 'true' },
        { Key: 'CleanupAfter', Value: ISO_timestamp }  // 7 days from now
      ]
    }
  })
  ```
- Return S3 reference:
  ```typescript
  {
    bucket: string,
    key: string,
    cleanupAfter: Date              // Cleanup date (7 days)
  }
  ```
- Store S3 reference in database (`document_ocr.s3_bucket`, `document_ocr.s3_key`)

**Usage:** `backend/src/services/s3Lifecycle.ts::uploadForTextractProcessing()`

**Cleanup:** Documents auto-deleted after 7 days (or manually via `cleanupProcessedDocument()`)

---

### 3.2 DeleteObject

**Purpose:** Delete document from S3 after processing complete

**API Call:**
```typescript
DeleteObjectCommand({
  Bucket: string,
  Key: string
})
```

**Request Format:**
- `Bucket`: S3 bucket name
- `Key`: Object key to delete

**Response Format:**
```typescript
{
  DeleteMarker?: boolean;           // If versioning enabled
  VersionId?: string;
  $metadata: {
    httpStatusCode: number;         // Usually 204
  };
}
```

**What We Do With Response:**
- Log success/failure (cleanup failures are non-fatal)
- Called after Textract processing completes
- Controlled by `AWS_TEXTRACT_CLEANUP_ENABLED` (default: true)

**Usage:** `backend/src/services/s3Lifecycle.ts::cleanupProcessedDocument()`

---

### 3.3 HeadBucket

**Purpose:** Validate S3 bucket exists and is accessible

**API Call:**
```typescript
HeadBucketCommand({
  Bucket: string
})
```

**Request Format:**
- `Bucket`: S3 bucket name to check

**Response Format:**
```typescript
{
  $metadata: {
    httpStatusCode: number;         // 200 if accessible, 403/404 if not
  };
}
```

**What We Do With Response:**
- Check HTTP status code (200 = accessible)
- Used for health checks and validation
- Log validation result

**Usage:** `backend/src/services/s3Lifecycle.ts::validateTextractBucket()`

---

### 3.4 GetObject

**Purpose:** Retrieve document from S3 (currently not used, documents stored in database)

**API Call:**
```typescript
GetObjectCommand({
  Bucket: string,
  Key: string
})
```

**Response Format:**
```typescript
{
  Body?: Readable | Blob;           // Streamable body
  ContentType?: string;
  ContentLength?: number;
  Metadata?: Record<string, string>;
  $metadata: {
    httpStatusCode: number;
  };
}
```

**Note:** Currently not used - documents are stored in database, not retrieved from S3

---

## 4. AWS STS (Security Token Service)

### 4.1 AssumeRole

**Purpose:** Generate temporary AWS credentials for frontend liveness checks

**API Call:**
```typescript
AssumeRoleCommand({
  RoleArn: string,                  // IAM role ARN
  RoleSessionName: string,          // Unique session name
  DurationSeconds: number,          // Credential TTL (300-3600 seconds)
  Policy?: string                    // Optional: inline policy (JSON string)
})
```

**Request Format:**
- `RoleArn`: Configured via `LIVENESS_STS_ROLE_ARN`
- `RoleSessionName`: Unique name (e.g., `liveness-{sessionId}`)
- `DurationSeconds`: Credential lifetime (default: 60 minutes)
- `Policy`: Optional inline policy to restrict permissions

**Response Format:**
```typescript
{
  Credentials?: {
    AccessKeyId: string;            // Temporary access key
    SecretAccessKey: string;        // Temporary secret key
    SessionToken: string;            // Session token (required for temp creds)
    Expiration: Date;               // Credential expiration time
  };
  AssumedRoleUser?: {
    Arn: string;                    // Assumed role ARN
    AssumedRoleId: string;          // Assumed role ID
  };
}
```

**What We Do With Response:**
- Extract credentials:
  ```typescript
  {
    accessKeyId: string,
    secretAccessKey: string,
    sessionToken: string,
    expiration: string              // ISO timestamp
  }
  ```
- Return to frontend for AWS Amplify Liveness component
- Credentials scoped to Rekognition liveness actions only:
  - `rekognition:CreateFaceLivenessSession`
  - `rekognition:StartFaceLivenessSession`
  - `rekognition:GetFaceLivenessSessionResults`
- Credentials expire after configured duration (default: 60 minutes)

**Usage:** 
- `backend/src/services/livenessCreds.ts::issueLivenessTempCreds()`
- `backend/src/services/faceLiveness.ts::getSessionCredentials()`

**Security:**
- Frontend never receives permanent AWS credentials
- Credentials are scoped to specific actions
- Credentials expire automatically
- Session name includes user/session ID for audit

---

### 4.2 GetCallerIdentity

**Purpose:** Validate AWS credentials and get account information

**API Call:**
```typescript
GetCallerIdentityCommand({})
```

**Request Format:**
- No parameters (uses credentials from client config)

**Response Format:**
```typescript
{
  Account: string;                  // AWS account ID (12 digits)
  Arn: string;                      // Full ARN of caller
  UserId: string;                   // User ID (for IAM users) or role ID
}
```

**What We Do With Response:**
- Extract account ID for validation
- Used in admin credential validation endpoint
- Return to admin UI:
  ```typescript
  {
    account: string,                 // AWS account ID
    userId: string,                  // User/role ID
    arn: string                      // Full ARN
  }
  ```
- Audit log includes account ID

**Usage:** 
- `backend/src/routes/admin.awsCreds.ts::validateCredentials()`
- `backend/src/utils/healthCheck.ts::checkAwsHealth()`

---

## 5. Response Processing Summary

### 5.1 Database Storage

**document_ocr Table:**
- `text`: Extracted plain text
- `kv_pairs`: JSON stringified key-value pairs
- `query_results`: JSON stringified query answers
- `features`: JSON stringified raw AWS blocks (for debugging)
- `page_count`: Number of pages
- `textract_mode`: `'DETECT_TEXT'` | `'ANALYZE_DOCUMENT'` | `'QUERIES'`
- `status`: `'PROCESSING'` | `'COMPLETED'` | `'FAILED'`
- `job_id`: AWS job ID (for async operations)
- `s3_bucket`, `s3_key`: S3 reference (if used)

**kyc_sessions Table:**
- `session_id`: AWS Rekognition session ID
- `status`: `'CREATED'` | `'PASSED'` | `'FAILED'`

**liveness_verifications Table:**
- `aws_session_id`: AWS Rekognition session ID
- `status`: `'SUCCEEDED'` | `'FAILED'` | `'IN_PROGRESS'`
- `confidence_score`: Liveness confidence (0-100)
- `selfie_similarity`: Face match similarity with selfie
- `id_front_similarity`: Face match similarity with ID front
- `metadata`: JSON stringified additional data

**kyc_selfie_comparisons Table:**
- `similarity`: Face comparison similarity (0-100)
- `threshold`: Minimum threshold used
- `passed`: Boolean match result
- `comparison_type`: `'selfie'` | `'id_front'` | `'liveness_reference'`

**identities Table:**
- `extracted_data_json`: JSON stringified Textract ID analysis results
- `verification_source`: `'AWS'` | `'MANUAL'`
- `confidence_score`: Textract confidence score

**income_verifications Table:**
- `extracted_average`: Average income from bank statement
- `monthly_credits`: JSON array of monthly credit transactions
- `raw_table_data`: JSON stringified Textract table blocks
- `all_transactions`: JSON array of all parsed transactions
- `detected_bank`: Bank type detected (e.g., "FNB", "Nedbank")
- `flags`: JSON array of verification flags

---

### 5.2 Error Handling

**Retry Logic:**
- Retryable errors:
  - `ThrottlingException`
  - `ProvisionedThroughputExceededException`
  - `RequestTimeout`
  - `ServiceUnavailable`
  - HTTP 429, 500, 502, 503, 504
- Exponential backoff: 1s, 2s, 4s (max 10s)
- Max attempts: 3 (configurable)

**Error Storage:**
- `document_ocr.error_message`: Error message for failed jobs
- `document_ocr.status`: Set to `'FAILED'` on error
- Audit logs include error details

**Usage:** `backend/src/utils/awsErrorHandler.ts`

---

### 5.3 Debug Mode

**Debug Logging:**
- Enabled via `KYC_DEBUG=true` or `config.kyc.debug`
- Raw AWS responses saved to `storage/` directory:
  - `rekog-detectfaces-*.json`
  - `rekog-compare-*.json`
  - `textract-detect-*.json`
  - `textract-analyze-*.json`
  - `textract-analyzeid-*.json`
  - `textract-detect-async-*.json`
  - `textract-analyze-async-*.json`

**Console Logging:**
- All AWS operations logged with `[AWS]`, `[Textract]`, `[Rekognition]` prefixes
- Includes timing information, job IDs, confidence scores

---

## 6. Health Checks

### 6.1 AWS Health Endpoint

**Endpoint:** `GET /healthz/aws`

**Checks:**
1. **STS** - `GetCallerIdentityCommand` (5s timeout)
2. **S3** - `HeadBucketCommand` (bucket validation)
3. **Rekognition** - Client initialization check
4. **Textract** - Client initialization check

**Response Format:**
```typescript
{
  status: 'ok' | 'degraded' | 'error',
  checks: {
    sts: {
      status: 'ok' | 'degraded',
      message: string,
      details: { account?: string, region?: string, error?: string }
    },
    s3: { ... },
    rekognition: { ... },
    textract: { ... }
  },
  timestamp: string
}
```

**Usage:** `backend/src/utils/healthCheck.ts::checkAwsHealth()`

---

## 7. Configuration

### 7.1 Environment Variables

```bash
# AWS Region
AWS_REGION=us-east-1

# AWS Credentials (fallback if database credentials not available)
AWS_ACCESS_KEY_ID=AKIA...
AWS_SECRET_ACCESS_KEY=...

# Textract Configuration
AWS_TEXTRACT_S3_BUCKET=my-textract-bucket
AWS_TEXTRACT_S3_PREFIX=textract-processing/
AWS_TEXTRACT_CLEANUP_ENABLED=true
TEXTRACT_ROLE_ARN=arn:aws:iam::123456789012:role/TextractRole  # Optional

# Liveness Configuration
LIVENESS_STS_ROLE_ARN=arn:aws:iam::123456789012:role/LivenessRole
LIVENESS_CONFIDENCE_THRESHOLD=80
LIVENESS_SESSION_DURATION_SECONDS=3600
LIVENESS_CREDS_TTL_MIN=60

# Face Matching Thresholds
FACE_MATCH_THRESHOLD=85          # Selfie comparison
FACE_MATCH_ID_THRESHOLD=80        # ID comparison

# OCR Configuration
KYC_MAX_SYNC_PAGES=5              # Max pages for sync operations
OCR_QUEUE_CONCURRENCY=5           # Concurrent OCR jobs
OCR_RATE_LIMIT_MAX=10             # Rate limit per duration
OCR_RATE_LIMIT_DURATION=60000     # Rate limit window (ms)

# AWS SDK Configuration
AWS_SDK_MAX_ATTEMPTS=3            # Max retry attempts
AWS_SDK_LOG_LEVEL=debug           # Optional: debug logging
```

### 7.2 Database Configuration

**aws_credentials Table:**
- `name`: Credential set name
- `access_key_id`: AWS access key ID
- `secret_access_key`: Encrypted secret key
- `region`: AWS region
- `is_active`: Active flag (only one active set)
- `rotated_at`: Last rotation timestamp

**aws_config Table:**
- `key`: Configuration key (e.g., `AWS_TEXTRACT_S3_BUCKET`)
- `value`: Configuration value
- `description`: Human-readable description

---

## 8. Rate Limits & Costs

### 8.1 AWS Service Limits

**Rekognition:**
- Face detection: 50 TPS (transactions per second)
- Face comparison: 50 TPS
- Liveness sessions: 10 TPS

**Textract:**
- Synchronous: 10 TPS per account
- Asynchronous: 1000 concurrent jobs
- Document size: 5MB sync, 500MB async

**S3:**
- PUT requests: 3500 PUT/COPY/POST/DELETE per second per prefix
- GET requests: 5500 GET/HEAD per second per prefix

### 8.2 Cost Optimization

**Textract:**
- Use `DetectDocumentText` for simple text extraction (cheapest)
- Use `AnalyzeDocument` only when forms/tables needed
- Use async operations for documents >5MB or >5 pages
- Clean up S3 objects after processing (7-day lifecycle)

**Rekognition:**
- Face liveness sessions expire after 30 minutes (no cost after expiration)
- Reuse sessions when possible (deduplication logic)

**S3:**
- Use lifecycle policies for auto-cleanup
- Store documents temporarily (7 days max)
- Use appropriate storage class (Standard)

---

## 9. Security Considerations

### 9.1 Credential Management

- **Database Storage:** AWS credentials encrypted at rest using `sealSecret()`
- **No Hardcoding:** Credentials never hardcoded in source code
- **Rotation:** Support for multiple credential sets with activation
- **Scoped Credentials:** Frontend receives temporary, scoped credentials only

### 9.2 Data Privacy

- **Image Zeroing:** Face images zeroed from memory immediately after use
- **No Persistent Storage:** Liveness images not stored (only reference frame for comparison)
- **Encrypted Storage:** Documents encrypted in database
- **Audit Logging:** All AWS operations logged with user context

### 9.3 Access Control

- **IAM Roles:** Use IAM roles with least privilege
- **Session Policies:** Inline policies restrict frontend credentials
- **Role Assumption:** STS AssumeRole with session names for audit
- **Time-Limited:** Temporary credentials expire automatically

---

## 10. Monitoring & Troubleshooting

### 10.1 Logging

**Log Prefixes:**
- `[AWS]` - General AWS operations
- `[Textract]` - Textract operations
- `[Rekognition]` - Rekognition operations
- `[S3]` - S3 operations
- `[Face Liveness]` - Liveness operations
- `[OCR Worker]` - Background OCR processing
- `[Textract Polling]` - Async job polling

**Log Levels:**
- `INFO`: Normal operations
- `WARN`: Retries, fallbacks
- `ERROR`: Failures, exceptions

### 10.2 Common Issues

**Throttling:**
- Symptoms: `ThrottlingException` errors
- Solution: Implement exponential backoff (already implemented)
- Monitoring: Track retry counts in logs

**Job Timeouts:**
- Symptoms: Jobs stuck in `PROCESSING` status
- Solution: Background worker polls every 30 seconds
- Max Age: Jobs older than 24 hours marked as failed

**Credential Errors:**
- Symptoms: `AccessDeniedException`, `InvalidUserID`
- Solution: Check IAM role trust policy and permissions
- Validation: Use `/admin/aws/credentials/validate` endpoint

**S3 Access:**
- Symptoms: `AccessDenied` or `NoSuchBucket`
- Solution: Verify bucket exists and IAM permissions
- Validation: Use `validateTextractBucket()`

---

## Summary

This document covers all AWS integration points in NedAccess:

- **4 AWS Services:** Rekognition, Textract, S3, STS
- **15+ API Operations:** Face detection, comparison, liveness, OCR, ID analysis, queries, S3 operations, credential generation
- **Comprehensive Response Processing:** Text extraction, key-value parsing, table extraction, query answers, face matching
- **Database Storage:** All results stored in normalized tables with audit trails
- **Error Handling:** Retry logic, exponential backoff, graceful degradation
- **Security:** Encrypted credentials, scoped permissions, temporary credentials
- **Monitoring:** Health checks, debug logging, audit trails

All AWS operations follow best practices:
- Async operations for large documents
- Retry logic for transient failures
- Proper error handling and logging
- Security-first credential management
- Cost optimization (cheapest operations first)
