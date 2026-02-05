# Bank Statement and Payslip OCR Processing

## Overview

This document details the OCR (Optical Character Recognition) processing workflow for **bank statements** and **payslips** using AWS Textract. These document types use a specialized OCR mode called **QUERIES** that allows us to ask natural language questions about the document and extract structured data from tables.

---

## 1. Specific AWS API Calls

For bank statements and payslips, the following AWS SDK API calls are made:

### 1.1 AWS S3 API Calls

#### PutObjectCommand (Upload Document)
**Package**: `@aws-sdk/client-s3`  
**Purpose**: Upload PDF document to S3 for Textract processing

**API Call:**
```typescript
import { PutObjectCommand } from '@aws-sdk/client-s3';

await s3.send(new PutObjectCommand({
  Bucket: "nedaccess-bucket-v2", // From AWS_TEXTRACT_S3_BUCKET config
  Key: "textract-processing/1234567890-12345", // Prefix + timestamp + documentId
  Body: Buffer, // PDF document bytes
  ContentType: "application/pdf",
  Metadata: {
    documentId: "12345",
    uploadedAt: "2025-01-29T10:30:00.000Z"
  }
}));
```

**Response:**
```typescript
{
  ETag?: string;
  VersionId?: string;
  $metadata: {
    httpStatusCode: 200,
    requestId: string
  }
}
```

#### PutObjectTaggingCommand (Add Lifecycle Tags)
**Package**: `@aws-sdk/client-s3`  
**Purpose**: Tag document for automatic cleanup after 7 days

**API Call:**
```typescript
import { PutObjectTaggingCommand } from '@aws-sdk/client-s3';

await s3.send(new PutObjectTaggingCommand({
  Bucket: "nedaccess-bucket-v2",
  Key: "textract-processing/1234567890-12345",
  Tagging: {
    TagSet: [
      { Key: 'Purpose', Value: 'textract-processing' },
      { Key: 'DocumentId', Value: '12345' },
      { Key: 'AutoCleanup', Value: 'true' },
      { Key: 'CleanupAfter', Value: '2025-02-05T10:30:00.000Z' } // 7 days from upload
    ]
  }
}));
```

#### HeadBucketCommand (Validate Bucket Access)
**Package**: `@aws-sdk/client-s3`  
**Purpose**: Validate S3 bucket exists and is accessible (optional validation step)

**API Call:**
```typescript
import { HeadBucketCommand } from '@aws-sdk/client-s3';

await s3.send(new HeadBucketCommand({
  Bucket: "nedaccess-bucket-v2"
}));
```

#### DeleteObjectCommand (Cleanup After Processing)
**Package**: `@aws-sdk/client-s3`  
**Purpose**: Delete document from S3 after OCR processing completes (optional, if cleanup enabled)

**API Call:**
```typescript
import { DeleteObjectCommand } from '@aws-sdk/client-s3';

await s3.send(new DeleteObjectCommand({
  Bucket: "nedaccess-bucket-v2",
  Key: "textract-processing/1234567890-12345"
}));
```

### 1.2 AWS Textract API Calls

#### StartDocumentAnalysisCommand (Start OCR Job)
**Package**: `@aws-sdk/client-textract`  
**Purpose**: Start asynchronous document analysis with QUERIES and TABLES features

**API Call for Bank Statements:**
```typescript
import { StartDocumentAnalysisCommand } from '@aws-sdk/client-textract';

const result = await textract.send(new StartDocumentAnalysisCommand({
  DocumentLocation: {
    S3Object: {
      Bucket: "nedaccess-bucket-v2",
      Name: "textract-processing/1234567890-12345"
    }
  },
  FeatureTypes: ['QUERIES', 'TABLES'],
  QueriesConfig: {
    Queries: [
      {
        Text: "What is the name of the bank or financial institution shown in the header or logo of this statement?",
        Alias: "bank_name",
        Pages: ["1"]
      },
      {
        Text: "What is the account holder or client name to which this statement belongs?",
        Alias: "account_holder",
        Pages: ["1"]
      },
      {
        Text: "What is the account number to which this statement belongs?",
        Alias: "account_number",
        Pages: ["1"]
      },
      {
        Text: "What is the statement period or date range shown on this bank statement?",
        Alias: "statement_period",
        Pages: ["1"]
      }
    ]
  }
}));
```

**API Call for Payslips:**
```typescript
const result = await textract.send(new StartDocumentAnalysisCommand({
  DocumentLocation: {
    S3Object: {
      Bucket: "nedaccess-bucket-v2",
      Name: "textract-processing/1234567890-12346"
    }
  },
  FeatureTypes: ['QUERIES', 'TABLES'],
  QueriesConfig: {
    Queries: [
      {
        Text: "What is the gross salary or total package amount on the payslip?",
        Alias: "gross_salary",
        Pages: ["1"]
      },
      {
        Text: "What is the net salary amount?",
        Alias: "net_salary",
        Pages: ["1"]
      },
      {
        Text: "What is the name of the employer?",
        Alias: "employer_name",
        Pages: ["1"]
      },
      {
        Text: "What is the name of the employee?",
        Alias: "employee_name",
        Pages: ["1"]
      },
      {
        Text: "What is the pay period or pay date on the payslip?",
        Alias: "pay_period",
        Pages: ["1"]
      }
    ]
  }
}));
```

**Response:**
```typescript
{
  JobId: "abc123def456ghi789",
  $metadata: {
    httpStatusCode: 200,
    requestId: string
  }
}
```

#### GetDocumentAnalysisCommand (Poll for Results)
**Package**: `@aws-sdk/client-textract`  
**Purpose**: Poll for OCR job completion and retrieve results

**API Call:**
```typescript
import { GetDocumentAnalysisCommand } from '@aws-sdk/client-textract';

// First poll (no NextToken)
let response = await textract.send(new GetDocumentAnalysisCommand({
  JobId: "abc123def456ghi789"
}));

// Subsequent polls if pagination needed
if (response.NextToken) {
  response = await textract.send(new GetDocumentAnalysisCommand({
    JobId: "abc123def456ghi789",
    NextToken: response.NextToken
  }));
}
```

**Response Structure:**
```typescript
{
  JobStatus: "IN_PROGRESS" | "SUCCEEDED" | "FAILED" | "PARTIAL_SUCCESS",
  Blocks: [
    {
      Id: string,
      BlockType: "QUERY" | "QUERY_RESULT" | "TABLE" | "CELL" | "WORD" | "LINE" | "PAGE",
      Text?: string,
      Confidence?: number,
      Page?: number,
      Query?: {
        Text: string,
        Alias: string
      },
      Relationships?: [
        {
          Type: "ANSWER" | "CHILD" | "VALUE",
          Ids: string[]
        }
      ],
      RowIndex?: number, // For CELL blocks
      ColumnIndex?: number, // For CELL blocks
      Geometry?: {
        BoundingBox: {
          Width: number,
          Height: number,
          Left: number,
          Top: number
        },
        Polygon: [
          { X: number, Y: number }
        ]
      }
    }
    // ... more blocks
  ],
  NextToken?: string, // Present if more pages available
  DocumentMetadata?: {
    Pages: number
  },
  Warnings?: [
    {
      ErrorCode?: string,
      Pages?: number[]
    }
  ],
  StatusMessage?: string, // Present if FAILED
  $metadata: {
    httpStatusCode: 200,
    requestId: string
  }
}
```

**Polling Strategy:**
- Poll every 2 seconds initially
- Exponential backoff up to 10 seconds between polls
- Maximum timeout: 120 seconds (2 minutes)
- Continue polling while `JobStatus === "IN_PROGRESS"`
- Handle pagination by following `NextToken` until `null`

---

## 2. What Goes to AWS (Summary)

### 2.1 Document Upload to S3

Before OCR processing begins, the document must be uploaded to AWS S3:

**S3 Upload Details:**
- **Bucket**: Configured via `AWS_TEXTRACT_S3_BUCKET` environment variable (default: `nedaccess-bucket-v2`)
- **Key Path**: `textract-processing/{timestamp}-{documentId}`
- **Content Type**: `application/pdf` (for bank statements and payslips)
- **Lifecycle Tags**: Documents are tagged for automatic cleanup after 7 days

### 1.3 AWS Textract API Request

We use AWS Textract's **StartDocumentAnalysis** API with the **QUERIES** and **TABLES** feature types.

#### Bank Statement OCR Request

**API Call:**
```typescript
StartDocumentAnalysisCommand({
  DocumentLocation: {
    S3Object: {
      Bucket: "nedaccess-bucket-v2",
      Name: "ocr-processing/1234567890-12345"
    }
  },
  FeatureTypes: ['QUERIES', 'TABLES'],
  QueriesConfig: {
    Queries: [
      {
        Text: "What is the name of the bank or financial institution shown in the header or logo of this statement?",
        Alias: "bank_name",
        Pages: ["1"]
      },
      {
        Text: "What is the account holder or client name to which this statement belongs?",
        Alias: "account_holder",
        Pages: ["1"]
      },
      {
        Text: "What is the account number to which this statement belongs?",
        Alias: "account_number",
        Pages: ["1"]
      },
      {
        Text: "What is the statement period or date range shown on this bank statement?",
        Alias: "statement_period",
        Pages: ["1"]
      }
    ]
  }
})
```

**Query Details:**
- **bank_name**: Extracts the bank/financial institution name from header/logo
- **account_holder**: Extracts the account holder/client name
- **account_number**: Extracts the account number
- **statement_period**: Extracts the statement date range

#### Payslip OCR Request

**API Call:**
```typescript
StartDocumentAnalysisCommand({
  DocumentLocation: {
    S3Object: {
      Bucket: "nedaccess-bucket-v2",
      Name: "ocr-processing/1234567890-12346"
    }
  },
  FeatureTypes: ['QUERIES', 'TABLES'],
  QueriesConfig: {
    Queries: [
      {
        Text: "What is the gross salary or total package amount on the payslip?",
        Alias: "gross_salary",
        Pages: ["1"]
      },
      {
        Text: "What is the net salary amount?",
        Alias: "net_salary",
        Pages: ["1"]
      },
      {
        Text: "What is the name of the employer?",
        Alias: "employer_name",
        Pages: ["1"]
      },
      {
        Text: "What is the name of the employee?",
        Alias: "employee_name",
        Pages: ["1"]
      },
      {
        Text: "What is the pay period or pay date on the payslip?",
        Alias: "pay_period",
        Pages: ["1"]
      }
    ]
  }
})
```

**Query Details:**
- **gross_salary**: Extracts gross salary/total package amount
- **net_salary**: Extracts net salary amount
- **employer_name**: Extracts employer name
- **employee_name**: Extracts employee name
- **pay_period**: Extracts pay period or pay date

### 1.4 Initial Response from AWS

AWS Textract returns immediately with a **JobId**:

```typescript
{
  JobId: "abc123def456ghi789",
  $metadata: {
    httpStatusCode: 200,
    requestId: "..."
  }
}
```

**What We Do:**
- Store `JobId` in `document_ocr.job_id` column
- Update status to `PROCESSING` in `document_ocr.status`
- Store S3 bucket and key in `document_ocr.s3_bucket` and `document_ocr.s3_key`
- Store queries JSON in `document_ocr.queries` column

---

## 3. What Comes Back from AWS

### 3.1 Polling for Results

Since Textract processing is asynchronous, we poll AWS using `GetDocumentAnalysisCommand`:

```typescript
GetDocumentAnalysisCommand({
  JobId: "abc123def456ghi789",
  NextToken: undefined // For pagination
})
```

**Polling Strategy:**
- Poll every 2 seconds initially
- Exponential backoff up to 10 seconds between polls
- Maximum timeout: 120 seconds (2 minutes)
- Handle pagination if results span multiple pages

### 3.2 Response Structure

When processing completes, AWS returns a response containing **Blocks**:

```typescript
{
  JobStatus: "SUCCEEDED" | "FAILED" | "IN_PROGRESS",
  Blocks: [
    // QUERY blocks
    {
      Id: "block-001",
      BlockType: "QUERY",
      Query: {
        Text: "What is the account number?",
        Alias: "account_number"
      },
      Relationships: [
        {
          Type: "ANSWER",
          Ids: ["block-002"]
        }
      ]
    },
    // QUERY_RESULT blocks (answers)
    {
      Id: "block-002",
      BlockType: "QUERY_RESULT",
      Text: "1234567890",
      Confidence: 95.5,
      Page: 1
    },
    // TABLE blocks
    {
      Id: "block-003",
      BlockType: "TABLE",
      Relationships: [
        {
          Type: "CHILD",
          Ids: ["cell-001", "cell-002", "cell-003", ...]
        }
      ],
      Page: 1
    },
    // CELL blocks (table cells)
    {
      Id: "cell-001",
      BlockType: "CELL",
      RowIndex: 0,
      ColumnIndex: 0,
      Text: "Date",
      Relationships: [
        {
          Type: "CHILD",
          Ids: ["word-001"]
        }
      ]
    },
    // WORD blocks
    {
      Id: "word-001",
      BlockType: "WORD",
      Text: "Date",
      Confidence: 99.2,
      Geometry: {
        BoundingBox: { ... },
        Polygon: [ ... ]
      },
      Page: 1
    },
    // ... more blocks
  ],
  NextToken: undefined, // null if no more pages
  DocumentMetadata: {
    Pages: 3
  }
}
```

### 3.3 Block Types Explained

**QUERY Blocks:**
- Represent the natural language questions we asked
- Contain the query text and alias
- Linked to QUERY_RESULT blocks via ANSWER relationships

**QUERY_RESULT Blocks:**
- Contain the answers to our queries
- Include extracted text and confidence score (0-100)
- Linked from QUERY blocks via ANSWER relationships

**TABLE Blocks:**
- Represent detected tables in the document
- Linked to CELL blocks via CHILD relationships
- Critical for extracting transaction data from bank statements

**CELL Blocks:**
- Individual cells within tables
- Contain row/column indices
- Linked to WORD blocks via CHILD relationships

**WORD Blocks:**
- Individual words detected in the document
- Include text, confidence, and geometry (bounding box)
- Used to reconstruct cell and line text

---

## 4. What We Do with the Results

### 4.1 Extract Query Answers

We extract answers from QUERY_RESULT blocks:

**Extraction Process:**
1. Build a map of all block IDs to blocks
2. Find all QUERY blocks
3. Follow ANSWER relationships to find linked QUERY_RESULT blocks
4. Extract text and confidence from QUERY_RESULT blocks
5. Map answers by query alias

**Result Format:**
```typescript
{
  bank_name: {
    text: "First National Bank",
    confidence: 95.5
  },
  account_holder: {
    text: "John Doe",
    confidence: 92.1
  },
  account_number: {
    text: "1234567890",
    confidence: 98.7
  },
  statement_period: {
    text: "01/01/2025 to 31/01/2025",
    confidence: 96.3
  }
}
```

**Storage:**
- Stored in `document_ocr.query_results` as JSON
- Used for document metadata extraction

### 4.2 Extract Table Data (Bank Statements)

For bank statements, we extract transaction data from TABLE blocks:

**Extraction Process:**
1. Identify TABLE blocks in the response
2. Parse CELL blocks to extract table structure
3. Reconstruct cell text from WORD blocks
4. Use bank-specific parsers to extract transactions

**Bank-Specific Parsers:**
We maintain parsers for different banks:
- **FNB** (First National Bank)
- **Standard Bank**
- **Nedbank**
- **Bank Windhoek**
- **Generic** (fallback for other banks)

**Parser Selection:**
- Bank type identified from `bank_name` query result
- Appropriate parser selected based on bank name matching

**Transaction Extraction:**
Each parser extracts:
- **Date**: Transaction date
- **Description**: Transaction description/reference
- **Amount**: Transaction amount
- **Type**: Credit or debit
- **Balance**: Account balance (if available)
- **Reference**: Transaction reference number (if available)

**Example Extracted Transaction:**
```typescript
{
  date: new Date("2025-01-15"),
  description: "SALARY PAYMENT",
  amount: 50000.00,
  type: "credit",
  balance: 125000.00,
  reference: "REF123456"
}
```

**Storage:**
- Raw table blocks stored in `document_ocr.features` as JSON
- Used for income verification processing

### 4.3 Income Verification (Bank Statements Only)

After OCR completes, we automatically trigger income verification for bank statements:

**Verification Process:**
1. Extract all credit transactions from parsed table data
2. Group credits by month
3. Calculate average monthly income from credits
4. Compare with declared income from application
5. Validate statement period (3 months for salary, 6 months for commission)
6. Validate statement recency (must be recent)
7. Compare account holder name with application name
8. Compare account number with application account number
9. Detect unpaid/debited debit orders

**Verification Checks:**

**1. Income Variance:**
```typescript
variancePercent = Math.abs((declaredIncome - extractedAverage) / declaredIncome) * 100
```
- Tolerance threshold: `INCOME_VERIFICATION_TOLERANCE_PERCENT` (default: 20%)
- Flags if variance exceeds tolerance

**2. Statement Period:**
- Salary earners: Minimum 3 months of transactions
- Commission/variable income: Minimum 6 months of transactions
- Flags if insufficient period coverage

**3. Statement Recency:**
- Statement must be recent (within last 3 months)
- Flags if statement is too old

**4. Name Matching:**
- Compares declared name with account holder name from OCR
- Uses fuzzy string matching (similarity score)
- Flags if names don't match

**5. Account Number Matching:**
- Compares declared account number with OCR account number
- Normalizes both numbers before comparison
- Flags if account numbers don't match

**6. Unpaid Debit Orders:**
- Detects unpaid/dishonored debit orders
- Flags if more than 3 unpaid debit orders found

**Verification Result:**
```typescript
{
  status: "PASSED" | "FLAGGED" | "ERROR",
  declaredIncome: 50000.00,
  extractedAverage: 48500.00,
  variancePercent: 3.0,
  monthlyCredits: [
    {
      month: "2025-01",
      amount: 50000.00,
      date: new Date("2025-01-15"),
      description: "SALARY PAYMENT"
    },
    // ... more months
  ],
  detectedBank: "fnb",
  nameMatch: {
    declared: "John Doe",
    extracted: "John Doe",
    match: true,
    similarity: 1.0
  },
  flags: [], // Array of flag messages if any issues
  rawTransactions: [...] // All parsed transactions
}
```

**Storage:**
- Stored in `income_verifications` table
- Linked to application and document_ocr record
- Used by underwriters for review

### 4.4 Payslip Processing

For payslips, we extract the query answers but do not perform income verification:

**Extracted Data:**
- Gross salary
- Net salary
- Employer name
- Employee name
- Pay period

**Storage:**
- Query results stored in `document_ocr.query_results`
- Used for form pre-filling and validation

**Note:** Payslips are primarily used for form pre-filling and validation, not for automated income verification. Income verification relies on bank statement analysis.

### 4.5 Database Storage

All OCR results are stored in the `document_ocr` table:

**Table Structure:**
```sql
document_ocr
├── id (PK)
├── application_document_id (FK)
├── textract_mode: "QUERIES"
├── status: "COMPLETED" | "FAILED" | "PROCESSING" | "PENDING"
├── job_id: AWS Textract JobId
├── queries: JSON array of queries sent
├── query_results: JSON object of extracted answers
├── kv_pairs: JSON (not used for QUERIES mode)
├── features: JSON (contains raw blocks for table parsing)
├── text: Plain text extraction (not primary for QUERIES mode)
├── page_count: Number of pages
├── s3_bucket: S3 bucket name
├── s3_key: S3 object key
├── processed_at: Timestamp
└── error_message: Error message if failed
```

**Example Stored Data:**
```json
{
  "queries": [
    {"alias": "bank_name", "text": "What is the name of the bank..."},
    {"alias": "account_holder", "text": "What is the account holder..."},
    {"alias": "account_number", "text": "What is the account number..."},
    {"alias": "statement_period", "text": "What is the statement period..."}
  ],
  "query_results": {
    "bank_name": {"text": "First National Bank", "confidence": 95.5},
    "account_holder": {"text": "John Doe", "confidence": 92.1},
    "account_number": {"text": "1234567890", "confidence": 98.7},
    "statement_period": {"text": "01/01/2025 to 31/01/2025", "confidence": 96.3}
  },
  "features": {
    "blocks": [...] // Raw Textract blocks for table parsing
  }
}
```

---

## 5. Processing Flow Summary

### Bank Statement Flow

```
1. Document Upload
   ↓
2. Upload to S3
   ↓
3. Create PENDING OCR record
   ↓
4. Enqueue OCR job (high priority)
   ↓
5. OCR Worker picks up job
   ↓
6. StartDocumentAnalysis with QUERIES + TABLES
   ↓
7. Store JobId, status = PROCESSING
   ↓
8. Poll GetDocumentAnalysis until SUCCEEDED
   ↓
9. Extract query answers (bank_name, account_holder, etc.)
   ↓
10. Extract table blocks
   ↓
11. Parse transactions using bank-specific parser
   ↓
12. Store results in document_ocr
   ↓
13. Trigger income verification
   ↓
14. Calculate income variance, validate period, etc.
   ↓
15. Store verification results in income_verifications
```

### Payslip Flow

```
1. Document Upload
   ↓
2. Upload to S3
   ↓
3. Create PENDING OCR record
   ↓
4. Enqueue OCR job (high priority)
   ↓
5. OCR Worker picks up job
   ↓
6. StartDocumentAnalysis with QUERIES + TABLES
   ↓
7. Store JobId, status = PROCESSING
   ↓
8. Poll GetDocumentAnalysis until SUCCEEDED
   ↓
9. Extract query answers (gross_salary, net_salary, etc.)
   ↓
10. Store results in document_ocr
   ↓
11. Use query results for form pre-filling
```

---

## 6. Error Handling

### Common Errors

**1. Job Timeout:**
- If polling exceeds 120 seconds, job marked as FAILED
- Error message: "Textract job timed out"

**2. Invalid Job ID:**
- If job expires (AWS retains jobs for 7 days), marked as FAILED
- Error message: "Job expired or invalid"

**3. Parsing Errors:**
- If table parsing fails, income verification may still proceed with partial data
- Errors logged but don't fail entire OCR process

**4. S3 Upload Failures:**
- Falls back to synchronous processing if S3 unavailable
- Limited to 5MB documents for sync processing

### Retry Logic

- OCR jobs retry up to 3 times with exponential backoff
- Retryable errors: ThrottlingException, LimitExceededException, network errors
- Non-retryable errors: InvalidJobIdException, authentication errors

---

## 7. Performance Considerations

### Rate Limiting

- AWS Textract has a rate limit of 1 transaction per second (TPS)
- OCR queue configured with rate limiter: 1 job per 1000ms
- Prevents exceeding AWS limits

### Priority Queue

- Bank statements and payslips have **high priority** (priority = 1)
- Other documents have **normal priority** (priority = 5)
- Ensures critical documents processed first

### Concurrency

- OCR worker processes jobs with configurable concurrency (default: 1)
- Prevents overwhelming AWS API while maintaining throughput

### Async Processing

- All bank statement and payslip OCR uses async processing
- Prevents API timeouts for multi-page documents
- Supports documents up to 500MB (AWS limit)

---

## 8. Security and Privacy

### Data Handling

- Documents stored in S3 with lifecycle tags for auto-cleanup
- Documents automatically deleted after 7 days
- S3 bucket access restricted via IAM roles

### Sensitive Data

- Account numbers, names, and transaction data stored in database
- Encrypted at rest (database encryption)
- Access controlled via application authentication

### Audit Trail

- All OCR processing events logged in audit table
- Includes: job start, completion, failures, income verification results
- Tracks actor, action, resource, and metadata

---

## 9. Monitoring and Debugging

### Logging

Key log messages:
- `[OCR] Starting processing for document {id} with mode QUERIES`
- `[OCR] Started async document analysis job {jobId}`
- `[Textract Polling] Job {jobId} completed`
- `[INCOME_VERIFY] Completed for application {id}: {status}`

### Debug Mode

When `KYC_DEBUG=true`:
- Raw Textract responses saved to `storage/textract-*.json`
- Full block structure logged for troubleshooting

### Database Queries

Check OCR status:
```sql
SELECT id, status, job_id, query_results, processed_at
FROM document_ocr
WHERE application_document_id = {docId}
```

Check income verification:
```sql
SELECT status, declared_income, extracted_average, variance_percent, flags
FROM income_verifications
WHERE application_id = {appId}
ORDER BY created_at DESC
```

---

## Summary

Bank statements and payslips use AWS Textract's **QUERIES** mode to extract structured data:

1. **What Goes to AWS:**
   - PDF document uploaded to S3
   - Natural language queries sent via StartDocumentAnalysis API
   - QUERIES + TABLES feature types enabled

2. **What Comes Back:**
   - JobId initially, then blocks containing:
     - QUERY_RESULT blocks with answers and confidence scores
     - TABLE blocks with transaction data
     - WORD, CELL blocks for text reconstruction

3. **What We Do:**
   - Extract query answers (bank name, account holder, etc.)
   - Parse transaction tables using bank-specific parsers
   - Verify income by comparing extracted vs declared income
   - Validate statement period, recency, names, account numbers
   - Store results for underwriter review

This automated OCR and verification process significantly reduces manual review time while ensuring accurate income verification for loan applications.
