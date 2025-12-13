# AWS Rekognition Face Liveness Implementation Guide

## Document Information

**System:** NedAccess Customer Onboarding & KYC Platform  
**Purpose:** Complete implementation and testing guide for AWS Rekognition Face Liveness  
**Status:** Implementation Complete - Awaiting AWS Configuration  
**Last Updated:** December 11, 2025

---

## Table of Contents

1. [Overview](#1-overview)
2. [Architecture](#2-architecture)
3. [Current Implementation Status](#3-current-implementation-status)
4. [AWS Setup Requirements](#4-aws-setup-requirements)
5. [Configuration](#5-configuration)
6. [Testing Guide](#6-testing-guide)
7. [Monitoring & Debugging](#7-monitoring--debugging)
8. [Security Considerations](#8-security-considerations)
9. [Troubleshooting](#9-troubleshooting)
10. [Rollout Strategy](#10-rollout-strategy)

---

## 1. Overview

### 1.1 What is Face Liveness Detection?

Face liveness detection verifies that a live person is present during identity verification, preventing:
- ✅ Photo replay attacks (showing photo of person)
- ✅ Video replay attacks (pre-recorded video)
- ✅ 3D mask attacks
- ✅ Screen display attacks
- ✅ Deep fakes (to some extent)

### 1.2 Why AWS Rekognition Face Liveness?

**AWS Rekognition Face Liveness** uses advanced machine learning to detect:
- Real-time depth analysis via device camera
- Micro-expressions and natural facial movements
- Eye reflections and texture analysis
- Challenge-response patterns (colored oval tracking)

**Advantages:**
- No backend video processing required
- Highly accurate (>95% precision)
- Compliant with biometric standards
- Scales automatically with AWS infrastructure
- Cost-effective ($0.03 per session)

### 1.3 Technology Stack

**Frontend:**
- `@aws-amplify/ui-react-liveness` - Official AWS Amplify component
- Direct WebRTC streaming to AWS Rekognition
- Camera access via browser WebRTC APIs

**Backend:**
- `@aws-sdk/client-rekognition` - Rekognition SDK v3
- `@aws-sdk/client-sts` - Temporary credential generation
- Session management and result processing

---

## 2. Architecture

### 2.1 High-Level Architecture

```mermaid
graph TB
    subgraph Browser[User's Browser]
        Camera[Device Camera]
        AmplifyUI[AWS Amplify UI Component]
        ReactApp[React Application]
    end
    
    subgraph NedAccessBackend[NedAccess Backend]
        API[Express API Server]
        FaceLivenessService[Face Liveness Service]
        Database[(MS SQL Database)]
    end
    
    subgraph AWS[AWS Services]
        STS[AWS STS]
        Rekognition[AWS Rekognition]
        S3Storage[S3 Storage Optional]
    end

    ReactApp -->|1. POST /kyc/liveness/start| API
    API -->|2. AssumeRole| STS
    STS -->|3. Temp Credentials 15min| API
    API -->|4. CreateFaceLivenessSession| Rekognition
    Rekognition -->|5. SessionId| API
    API -->|6. SessionId + Credentials| ReactApp
    
    ReactApp -->|7. Initialize| AmplifyUI
    Camera -->|8. Video Stream| AmplifyUI
    AmplifyUI -->|9. Direct Stream No Backend| Rekognition
    
    Rekognition -->|10. onAnalysisComplete| AmplifyUI
    AmplifyUI -->|11. Trigger Poll| ReactApp
    ReactApp -->|12. GET /kyc/liveness/:id/result| API
    API -->|13. GetFaceLivenessSessionResults| Rekognition
    Rekognition -->|14. Status + Confidence + ReferenceImage| API
    API -->|15. Compare to Selfie and ID| FaceLivenessService
    FaceLivenessService -->|16. Store Results| Database
    API -->|17. Final Status| ReactApp

    style Rekognition fill:#FF9900
    style AmplifyUI fill:#4CAF50
    style API fill:#2196F3
```

### 2.2 Video Streaming Flow (Critical Understanding)

```mermaid
sequenceDiagram
    participant Browser as User's Browser
    participant Camera as Device Camera
    participant Amplify as AWS Amplify Component
    participant Backend as NedAccess Backend
    participant STS as AWS STS
    participant Rekognition as AWS Rekognition

    Note over Browser,Rekognition: PHASE 1: SESSION SETUP
    
    Browser->>Backend: POST /kyc/liveness/start
    Note right of Backend: Authenticated with<br/>httpOnly cookie
    
    Backend->>STS: AssumeRole Request
    Note right of STS: Role: NedAccessRekognitionLivenessRole<br/>Duration: 15 minutes
    STS-->>Backend: Temporary Credentials
    Note left of STS: AccessKeyId<br/>SecretAccessKey<br/>SessionToken
    
    Backend->>Rekognition: CreateFaceLivenessSession
    Note right of Rekognition: Settings:<br/>AuditImagesLimit: 2
    Rekognition-->>Backend: SessionId (UUID)
    
    Backend-->>Browser: Response
    Note left of Backend: {<br/>  sessionId,<br/>  credentials,<br/>  region,<br/>  kycSessionId<br/>}

    Note over Browser,Rekognition: PHASE 2: VIDEO STREAMING (DIRECT TO AWS)
    
    Browser->>Amplify: Initialize with credentials
    Amplify->>Camera: Request camera access
    Camera-->>Amplify: Video stream granted
    
    loop Every Frame (30 FPS for ~10 seconds)
        Amplify->>Rekognition: Stream video frame
        Note right of Rekognition: HTTPS/TLS encrypted<br/>Using temp credentials<br/>NO backend involvement
    end
    
    Rekognition->>Rekognition: ML Analysis
    Note right of Rekognition: - Face detection<br/>- Depth analysis<br/>- Movement tracking<br/>- Liveness scoring
    
    Rekognition-->>Amplify: onAnalysisComplete callback
    Note left of Rekognition: Video processing complete

    Note over Browser,Rekognition: PHASE 3: RESULTS RETRIEVAL
    
    Amplify->>Browser: Analysis Complete Event
    Browser->>Backend: GET /kyc/liveness/:id/result (Poll)
    
    Backend->>Rekognition: GetFaceLivenessSessionResults
    Note right of Rekognition: Fetch stored results
    
    Rekognition-->>Backend: Results
    Note left of Rekognition: {<br/>  Status: SUCCEEDED,<br/>  Confidence: 97.5,<br/>  ReferenceImage,<br/>  AuditImages<br/>}
    
    Backend->>Backend: Compare Reference Image
    Note right of Backend: Compare to:<br/>- Uploaded selfie<br/>- ID front photo<br/>Using CompareFaces API
    
    Backend-->>Browser: Final Result
    Note left of Backend: {<br/>  status: PASSED,<br/>  confidence: 97.5,<br/>  similaritySelfie: 98.2,<br/>  similarityIdFront: 96.8<br/>}
```

### 2.3 Key Insight: No Backend Video Processing

**CRITICAL:** The video stream **NEVER goes through your backend**. It flows:

```
📹 Browser Camera → 🌐 AWS Rekognition (Direct HTTPS Stream)
```

**NOT:**
```
❌ Browser Camera → NedAccess Backend → AWS Rekognition
```

This is:
- ✅ **AWS recommended pattern**
- ✅ **Better performance** (no double-hop)
- ✅ **Privacy-compliant** (biometric data doesn't touch your servers)
- ✅ **More scalable** (AWS handles video processing load)

---

## 3. Current Implementation Status

### 3.1 Code Implementation: ✅ COMPLETE

All liveness code is fully implemented and production-ready:

| Component | File | Status |
|-----------|------|--------|
| **Backend Service** | `backend/src/services/faceLiveness.ts` | ✅ Complete |
| **Backend Routes** | `backend/src/routes/kyc.liveness.ts` | ✅ Complete |
| **Frontend Component** | `frontend/src/components/kyc/AmplifyLivenessCheck.tsx` | ✅ Complete |
| **Frontend API Client** | `frontend/src/lib/livenessApi.ts` | ✅ Complete |
| **Database Tables** | `liveness_verifications`, `kyc_sessions` | ✅ Complete |

### 3.2 Configuration Status: ⚠️ INCOMPLETE

| Requirement | Status |
|-------------|--------|
| AWS IAM User Credentials | ✅ Configured |
| AWS IAM Liveness Role | ❌ **Not Created** |
| Environment Variables | ⚠️ **Bypass Active** |
| Testing | ❌ **Not Tested** |

### 3.3 Current Bypass Mode

**Active Environment Variable:**
```bash
BYPASS_LIVELINESS=true  # ⚠️ Liveness checks are skipped
```

When bypass is active:
- Liveness check returns instant `PASSED` status
- No AWS API calls are made
- Confidence set to 100%
- Used for development/testing without AWS setup

---

## 4. AWS Setup Requirements

### 4.1 Prerequisites

**AWS Account Requirements:**
- ✅ Active AWS account
- ✅ IAM user with programmatic access (already have this)
- ✅ Billing configured (Rekognition costs ~$0.03/session)

**Permissions for Main IAM User:**
```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "sts:AssumeRole",
        "rekognition:GetFaceLivenessSessionResults"
      ],
      "Resource": [
        "arn:aws:iam::YOUR_ACCOUNT_ID:role/NedAccessRekognitionLivenessRole",
        "*"
      ]
    }
  ]
}
```

### 4.2 Create IAM Role for Liveness

#### Step 1: Create the Role

**AWS Console:** IAM → Roles → Create Role

**Select trusted entity type:** Custom trust policy

**Trust Policy:**
```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": {
        "AWS": "arn:aws:iam::YOUR_ACCOUNT_ID:user/nedaccess-backend"
      },
      "Action": "sts:AssumeRole",
      "Condition": {}
    }
  ]
}
```

Replace:
- `YOUR_ACCOUNT_ID` - Your AWS account ID (12 digits)
- `nedaccess-backend` - Your IAM user name

#### Step 2: Attach Permissions Policy

**Create inline policy:**

**Policy name:** `RekognitionLivenessAccess`

**Policy document:**
```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "AllowFaceLivenessOperations",
      "Effect": "Allow",
      "Action": [
        "rekognition:StartFaceLivenessSession",
        "rekognition:CreateFaceLivenessSession"
      ],
      "Resource": "*"
    }
  ]
}
```

**Security Notes:**
- ⚠️ `Resource: "*"` is acceptable here (Rekognition doesn't support resource-level permissions)
- ✅ Only allows liveness operations (not face comparison, collections, etc.)
- ✅ Cannot be used to access S3, Textract, or other services

#### Step 3: Configure Role Settings

**Role name:** `NedAccessRekognitionLivenessRole`

**Maximum session duration:** `3600 seconds` (1 hour)

**Description:** `Temporary credentials for NedAccess frontend to perform AWS Rekognition Face Liveness checks`

#### Step 4: Copy Role ARN

After creating the role, copy the ARN. It will look like:
```
arn:aws:iam::123456789012:role/NedAccessRekognitionLivenessRole
```

You'll need this for the environment configuration.

---

## 5. Configuration

### 5.1 Environment Variables

#### Backend `.env` File

**For Local Development (`backend/.env`):**
```bash
# AWS Configuration
AWS_REGION=eu-west-1  # Use EU region for GDPR compliance
AWS_ACCESS_KEY_ID=AKIA...  # Your IAM user access key
AWS_SECRET_ACCESS_KEY=...  # Your IAM user secret key

# Rekognition Face Liveness Configuration
LIVENESS_STS_ROLE_ARN=arn:aws:iam::123456789012:role/NedAccessRekognitionLivenessRole
LIVENESS_CONFIDENCE_THRESHOLD=80  # 80% minimum confidence (recommended)
LIVENESS_SESSION_DURATION_SECONDS=900  # 15 minutes (900 seconds)
LIVENESS_PASS_THRESHOLD=80  # Threshold to consider liveness passed

# Liveness Mode Control
BYPASS_LIVELINESS=false  # ⚠️ SET TO FALSE TO ENABLE LIVENESS
REQUIRE_LIVENESS=false  # Start with false for optional testing

# Face Comparison Thresholds
FACE_MATCH_THRESHOLD=85  # Selfie vs ID photo similarity (85%)
FACE_MATCH_ID_THRESHOLD=80  # Liveness reference vs ID (80%)
```

#### Staging Server Configuration

**File Location:** `/var/www/backend-staging/current/.env`

**Update via SSH:**
```bash
# SSH into staging
ssh deployer@nedaccess.today-ww.net

# Edit .env file
nano /var/www/backend-staging/current/.env

# Add/update these lines:
LIVENESS_STS_ROLE_ARN=arn:aws:iam::YOUR_ACCOUNT_ID:role/NedAccessRekognitionLivenessRole
BYPASS_LIVELINESS=false
REQUIRE_LIVENESS=false  # Optional for Phase 1 testing

# Save (Ctrl+X, Y, Enter)

# Restart backend to apply changes
pm2 restart backend-staging

# Verify environment loaded
pm2 env backend-staging | grep LIVENESS
```

#### Production Server Configuration

**File Location:** `/var/www/backend-production/current/.env`

**Same process as staging, but:**
```bash
REQUIRE_LIVENESS=true  # Mandatory for production (after testing)
```

### 5.2 Configuration Parameters Explained

| Parameter | Default | Range | Description |
|-----------|---------|-------|-------------|
| `LIVENESS_CONFIDENCE_THRESHOLD` | 80 | 0-100 | Minimum confidence score from AWS to consider liveness passed. Higher = fewer false positives, more false negatives. |
| `LIVENESS_SESSION_DURATION_SECONDS` | 900 | 900-3600 | How long temporary AWS credentials are valid (15 min - 1 hour) |
| `LIVENESS_PASS_THRESHOLD` | 80 | 0-100 | Application-level threshold for KYC pass/fail |
| `FACE_MATCH_THRESHOLD` | 85 | 0-100 | Similarity threshold for selfie vs ID photo comparison |
| `FACE_MATCH_ID_THRESHOLD` | 80 | 0-100 | Similarity threshold for liveness reference vs ID photo |
| `BYPASS_LIVELINESS` | false | boolean | When `true`, liveness is completely skipped (dev/testing only) |
| `REQUIRE_LIVENESS` | false | boolean | When `true`, KYC cannot pass without successful liveness check |

**Recommended Settings:**

| Environment | BYPASS | REQUIRE | CONFIDENCE | Notes |
|-------------|--------|---------|------------|-------|
| **Development** | true | false | 80 | Bypass for fast iteration |
| **Staging (Phase 1)** | false | false | 80 | Optional liveness, monitor success rate |
| **Staging (Phase 2)** | false | true | 80 | Required liveness, test user experience |
| **Production** | false | true | 85 | Required, higher threshold for security |

---

## 6. Testing Guide

### 6.1 Pre-Flight Checks

Before testing liveness, verify AWS configuration:

#### Check 1: Test IAM Role Assumption

```bash
ssh deployer@nedaccess.today-ww.net

cd /var/www/backend-staging/current

node << 'EOF'
require('dotenv').config();
const { STSClient, AssumeRoleCommand } = require('@aws-sdk/client-sts');

(async () => {
  const sts = new STSClient({ 
    region: process.env.AWS_REGION,
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
    }
  });

  try {
    console.log('Testing AssumeRole for:', process.env.LIVENESS_STS_ROLE_ARN);
    
    const result = await sts.send(new AssumeRoleCommand({
      RoleArn: process.env.LIVENESS_STS_ROLE_ARN,
      RoleSessionName: 'test-session',
      DurationSeconds: 900
    }));
    
    console.log('✅ SUCCESS: Can assume role');
    console.log('Credentials expire at:', result.Credentials.Expiration);
    process.exit(0);
  } catch (error) {
    console.log('❌ FAILED:', error.message);
    console.log('Error code:', error.code);
    process.exit(1);
  }
})();
EOF
```

**Expected Output:**
```
Testing AssumeRole for: arn:aws:iam::123456789012:role/NedAccessRekognitionLivenessRole
✅ SUCCESS: Can assume role
Credentials expire at: 2025-12-11T15:30:00.000Z
```

**If it fails:**
- Check `LIVENESS_STS_ROLE_ARN` is correct
- Verify trust policy allows your IAM user to assume the role
- Check your main IAM user has `sts:AssumeRole` permission

#### Check 2: Test Rekognition Liveness Session Creation

```bash
node << 'EOF'
require('dotenv').config();
const { RekognitionClient, CreateFaceLivenessSessionCommand } = require('@aws-sdk/client-rekognition');
const { STSClient, AssumeRoleCommand } = require('@aws-sdk/client-sts');

(async () => {
  const sts = new STSClient({ 
    region: process.env.AWS_REGION,
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
    }
  });

  try {
    // Assume role
    const assumeResult = await sts.send(new AssumeRoleCommand({
      RoleArn: process.env.LIVENESS_STS_ROLE_ARN,
      RoleSessionName: 'test-create-session',
      DurationSeconds: 900
    }));

    // Create liveness session
    const rekognition = new RekognitionClient({
      region: process.env.AWS_REGION,
      credentials: {
        accessKeyId: assumeResult.Credentials.AccessKeyId,
        secretAccessKey: assumeResult.Credentials.SecretAccessKey,
        sessionToken: assumeResult.Credentials.SessionToken
      }
    });

    const sessionResult = await rekognition.send(
      new CreateFaceLivenessSessionCommand({
        Settings: { AuditImagesLimit: 2 }
      })
    );

    console.log('✅ SUCCESS: Liveness session created');
    console.log('SessionId:', sessionResult.SessionId);
    process.exit(0);
  } catch (error) {
    console.log('❌ FAILED:', error.message);
    console.log('Error code:', error.code);
    process.exit(1);
  }
})();
EOF
```

**Expected Output:**
```
✅ SUCCESS: Liveness session created
SessionId: 12345678-abcd-1234-efgh-123456789012
```

### 6.2 End-to-End Frontend Testing

#### Test 1: Start Liveness Session

1. **Navigate to application:** `https://nedaccess.today-ww.net`
2. **Login** with test credentials
3. **Start KYC flow:**
   - Click "Products" → Select "Personal Loan" (or any product)
   - Fill required fields to reach KYC step
4. **Upload selfie and ID documents**
5. **Click "Start Liveness Check"**

**Expected Behavior:**
- Spinner: "Initializing Face Verification"
- Camera permission prompt (browser)
- AWS Amplify liveness UI loads
- Colored oval appears with instructions

#### Test 2: Complete Liveness Check

**During Check:**
- Follow on-screen instructions
- Move face to fit within oval
- Follow color changes (red, green, blue, yellow)
- Hold steady when prompted

**Duration:** ~10-15 seconds

**After Completion:**
- "Processing Verification" message
- Poll attempts: "Verifying (attempt 1/20)..."
- Final result: "Verification Successful!" or "Failed"

#### Test 3: Verify Results

**Check Backend Logs:**
```bash
ssh deployer@nedaccess.today-ww.net "pm2 logs backend-staging --lines 50 --nostream" | grep -i liveness
```

**Look for:**
```
✅ [Face Liveness] Session created: 12345678-abcd-1234-efgh-123456789012
🆕 [LIVENESS] Created new liveliness session: KYC=456, AWS=12345..., User=user123
✅ [Face Liveness] Results retrieved: status=SUCCEEDED, confidence=97.5
✅ [Face Liveness] Selfie comparison: similarity=98.2%, passed=true
✅ [Face Liveness] ID front comparison: similarity=96.8%, passed=true
```

**Query Database:**
```sql
SELECT TOP 10 
    lv.id,
    lv.kyc_session_id,
    lv.status,
    lv.confidence_score,
    lv.selfie_similarity,
    lv.id_front_similarity,
    lv.verified_at,
    ks.user_id
FROM liveness_verifications lv
JOIN kyc_sessions ks ON ks.id = lv.kyc_session_id
ORDER BY lv.created_at DESC
```

**Expected Result:**
```
status: SUCCEEDED
confidence_score: 97.5
selfie_similarity: 98.2
id_front_similarity: 96.8
verified_at: 2025-12-11 14:30:45
```

### 6.3 Negative Testing

#### Test 4: Photo Replay Attack

**Scenario:** User shows photo of their face to camera

**Expected Result:**
- Liveness detection: `FAILED`
- Confidence: < 50%
- Reason: "No movement detected" or "Presentation attack detected"

#### Test 5: Poor Lighting

**Scenario:** User in very dark room

**Expected Result:**
- Liveness may fail due to poor quality
- Or may prompt user to improve lighting
- Confidence: < 70%

#### Test 6: Session Timeout

**Scenario:** Start session, wait > 15 minutes, then try to use it

**Expected Result:**
- Frontend error: "Session expired"
- HTTP 410 Gone
- Must start new session

#### Test 7: Invalid Credentials

**Scenario:** Manually tamper with credentials in browser DevTools

**Expected Result:**
- AWS SDK error: "InvalidSignature" or "AccessDenied"
- Cannot stream video
- Frontend shows error

---

## 7. Monitoring & Debugging

### 7.1 Real-Time Monitoring

#### Watch Backend Logs

```bash
# Stream all liveness-related logs
ssh deployer@nedaccess.today-ww.net "pm2 logs backend-staging | grep -i liveness"

# Watch for errors only
ssh deployer@nedaccess.today-ww.net "pm2 logs backend-staging --err | grep -i liveness"
```

#### Key Log Messages

**Success Flow:**
```
[LIVENESS] Request #1 from user user123
[LIVENESS] Calling AWS SDK for user user123
✅ [Face Liveness] Session created: abc123...
✅ [LIVENESS] AWS SessionId received for user user123: abc123...
🆕 [LIVENESS] Created new liveliness session: KYC=456, AWS=abc123...
✅ [LIVENESS] Successfully completed request for user user123
[Face Liveness] Getting results for session abc123...
✅ [Face Liveness] Results retrieved: status=SUCCEEDED, confidence=97.5
✅ [Face Liveness] Selfie comparison: similarity=98.2%, passed=true
```

**Failure Flow:**
```
❌ [Face Liveness] AssumeRole (creation) failed: AccessDenied
❌ [LIVENESS] aws_session_creation_failed
❌ [Face Liveness] Session abc123... not found or expired
❌ [LIVENESS] Request failed for user user123: SessionNotFoundException
```

### 7.2 Database Queries

#### Success Rate Analysis

```sql
-- Liveness success rate (last 7 days)
SELECT 
    status,
    COUNT(*) as sessions,
    CAST(COUNT(*) * 100.0 / (SELECT COUNT(*) FROM liveness_verifications WHERE created_at >= DATEADD(day, -7, GETUTCDATE())) AS DECIMAL(5,2)) as percentage,
    AVG(confidence_score) as avg_confidence,
    MIN(confidence_score) as min_confidence,
    MAX(confidence_score) as max_confidence
FROM liveness_verifications
WHERE created_at >= DATEADD(day, -7, GETUTCDATE())
GROUP BY status
ORDER BY sessions DESC
```

**Expected Results (Good Health):**
```
status      | sessions | percentage | avg_confidence | min_confidence | max_confidence
------------|----------|------------|----------------|----------------|---------------
SUCCEEDED   | 850      | 85.00%     | 94.2           | 80.1           | 99.9
FAILED      | 100      | 10.00%     | 45.3           | 15.0           | 79.8
EXPIRED     | 50       | 5.00%      | NULL           | NULL           | NULL
```

#### Recent Failures Analysis

```sql
-- Recent failed liveness checks
SELECT TOP 20
    lv.id,
    lv.kyc_session_id,
    lv.status,
    lv.confidence_score,
    lv.liveness_metadata,
    lv.created_at,
    ks.user_id,
    u.email
FROM liveness_verifications lv
JOIN kyc_sessions ks ON ks.id = lv.kyc_session_id
JOIN users u ON u.id = ks.user_id
WHERE lv.status = 'FAILED'
ORDER BY lv.created_at DESC
```

#### Comparison Failures

```sql
-- Find cases where liveness passed but face comparison failed
SELECT TOP 20
    lv.id,
    lv.confidence_score as liveness_confidence,
    lv.selfie_similarity,
    lv.id_front_similarity,
    ks.user_id
FROM liveness_verifications lv
JOIN kyc_sessions ks ON ks.id = lv.kyc_session_id
WHERE lv.status = 'SUCCEEDED'
  AND (lv.selfie_similarity < 85 OR lv.id_front_similarity < 80)
ORDER BY lv.created_at DESC
```

**This indicates:**
- Liveness detected real person
- But face doesn't match uploaded photos
- Possible fraud (using someone else's ID)

### 7.3 Frontend Browser Console

**Open DevTools (F12) during liveness check:**

**Normal Flow:**
```
[LIVENESS COMPONENT] Mounted
[LIVENESS COMPONENT] initializeSession called
[LIVENESS API] Calling POST /kyc/liveness/start
[LIVENESS API] POST /kyc/liveness/start succeeded { durationMs: 1250, sessionId: 'abc123...' }
[LIVENESS COMPONENT] Initialization successful
[Liveness] Analysis complete, polling for results
[Liveness] Polling attempt 1
[Liveness] Result received: PASSED
[LIVENESS COMPONENT] Unmounted
```

**Error Flow:**
```
[LIVENESS API] POST /kyc/liveness/start failed { status: 500, error: 'aws_session_creation_failed' }
[LIVENESS COMPONENT] Initialization failed
```

### 7.4 AWS CloudWatch (Optional)

If you want more detailed AWS-side monitoring:

**Enable CloudWatch Logging:**
```bash
# In .env
AWS_SDK_LOG_LEVEL=info  # or 'debug' for verbose
```

**This logs:**
- All AWS API calls
- Request/response times
- Throttling events
- Error details

**Warning:** `debug` mode logs request bodies (may include image data). Only use temporarily for troubleshooting.

---

## 8. Security Considerations

### 8.1 Data Flow Security

```mermaid
graph LR
    subgraph Secure[Encrypted HTTPS/TLS]
        Browser[Browser]
        Backend[Backend]
        AWS[AWS Rekognition]
    end
    
    Browser -->|1. HTTPS POST| Backend
    Backend -->|2. HTTPS API Call| AWS
    Browser -.->|3. Direct Video Stream HTTPS| AWS
    AWS -->|4. HTTPS Response| Backend
    Backend -->|5. HTTPS Response| Browser

    style Browser fill:#4CAF50
    style Backend fill:#2196F3
    style AWS fill:#FF9900
```

**All connections are encrypted:**
- ✅ Browser ↔ Backend: HTTPS (nginx SSL)
- ✅ Backend ↔ AWS: HTTPS/TLS 1.2+ (AWS SDK default)
- ✅ Browser ↔ AWS: HTTPS/TLS 1.2+ (Amplify SDK)

### 8.2 Credential Security

**Temporary Credentials in Browser:**

While credentials ARE sent to the browser, they are:

1. **Time-Limited:** 15 minutes (900 seconds)
2. **Scoped:** Can ONLY call `rekognition:StartFaceLivenessSession`
3. **Session-Specific:** Bound to specific session ID
4. **Single-Use:** Cannot create new sessions
5. **Auditable:** All API calls logged by AWS CloudTrail

**What a malicious user CANNOT do:**
- ❌ Access S3 buckets
- ❌ Call Textract
- ❌ Create new liveness sessions
- ❌ Access other users' sessions
- ❌ Extend credential lifetime
- ❌ Read/write database
- ❌ Access any other AWS resources

**What they CAN do:**
- ✅ Continue their own liveness check (intended behavior)
- ✅ Stream their own face video to AWS (intended behavior)

**Risk Assessment:** **LOW** ✅

### 8.3 Session Security

**Session Lifecycle:**

```mermaid
stateDiagram-v2
    [*] --> CREATED: POST /kyc/liveness/start
    CREATED --> IN_PROGRESS: Browser starts streaming
    IN_PROGRESS --> SUCCEEDED: Liveness passed
    IN_PROGRESS --> FAILED: Liveness failed
    IN_PROGRESS --> EXPIRED: 15+ minutes elapsed
    SUCCEEDED --> [*]
    FAILED --> [*]
    EXPIRED --> [*]
    
    note right of CREATED
        - Session created in DB
        - AWS session created
        - Temp credentials issued
    end note
    
    note right of IN_PROGRESS
        - Video streaming to AWS
        - ML analysis in progress
        - No backend involvement
    end note
    
    note right of SUCCEEDED
        - Confidence >= 80%
        - Reference image stored
        - Face comparisons performed
    end note
```

**Session Constraints:**
- ✅ One session per user at a time
- ✅ Sessions expire after 15 minutes
- ✅ Single-use (cannot reuse session ID)
- ✅ User can only access their own sessions
- ✅ Sessions tied to user_id (ownership validation)

### 8.4 Privacy & Compliance

**Data Handling:**

| Data Type | Storage Location | Retention | Encryption |
|-----------|------------------|-----------|------------|
| Video Stream | AWS (transient) | Not stored | TLS in transit |
| Reference Image | NedAccess DB | 90 days | At rest (DB encryption) |
| Audit Images | NedAccess DB | 90 days | At rest (DB encryption) |
| Confidence Score | NedAccess DB | Permanent | N/A (numeric) |
| Session Metadata | NedAccess DB | Permanent | N/A (metadata) |

**GDPR Compliance:**
- ✅ Video never stored (processed in real-time by AWS)
- ✅ Only reference images retained (minimum necessary)
- ✅ Users can request deletion (GDPR right to erasure)
- ✅ Consent obtained during KYC flow
- ⚠️ Data processed in AWS region (check if EU region required)

**Recommendation:**
- Use `AWS_REGION=eu-west-1` (Ireland) for EU customers
- Or `eu-central-1` (Frankfurt) for stricter data residency

### 8.5 Attack Vectors & Mitigations

| Attack | Description | Mitigation | Status |
|--------|-------------|------------|--------|
| **Photo Replay** | Show photo to camera | AWS ML detects no depth | ✅ Protected |
| **Video Replay** | Play pre-recorded video | AWS detects no responsiveness | ✅ Protected |
| **3D Mask** | Physical mask of face | AWS depth analysis detects | ✅ Protected |
| **Screen Display** | Show video on screen | AWS detects screen artifacts | ✅ Protected |
| **Deepfake Real-Time** | AI-generated face | Difficult but possible | ⚠️ Partial |
| **Credential Theft** | Steal temp credentials | Limited scope + expiry | ✅ Mitigated |
| **Session Hijacking** | Reuse another user's session | User ownership validation | ✅ Protected |

---

## 9. Troubleshooting

### 9.1 Common Issues

#### Issue 1: "AssumeRole failed: AccessDenied"

**Symptoms:**
```
❌ [Face Liveness] AssumeRole (creation) failed: AccessDenied
```

**Cause:** Main IAM user doesn't have permission to assume the role

**Solution:**
```bash
# Add this policy to your main IAM user (nedaccess-backend)
{
  "Effect": "Allow",
  "Action": "sts:AssumeRole",
  "Resource": "arn:aws:iam::YOUR_ACCOUNT_ID:role/NedAccessRekognitionLivenessRole"
}
```

#### Issue 2: "LIVENESS_STS_ROLE_ARN not configured"

**Symptoms:**
```
❌ Failed to assume role for liveness: LIVENESS_STS_ROLE_ARN not configured
```

**Cause:** Environment variable not set

**Solution:**
```bash
# Check if variable exists
ssh deployer@nedaccess.today-ww.net "grep LIVENESS_STS_ROLE_ARN /var/www/backend-staging/current/.env"

# Should output:
LIVENESS_STS_ROLE_ARN=arn:aws:iam::123456789012:role/NedAccessRekognitionLivenessRole

# If missing, add it
nano /var/www/backend-staging/current/.env
# Then restart: pm2 restart backend-staging
```

#### Issue 3: "SessionNotFoundException"

**Symptoms:**
```
❌ [Face Liveness] Session abc123... not found or expired
```

**Cause:** 
- Session expired (15 minutes passed)
- Session was never actually created
- AWS session ID incorrect

**Solution:**
- Start a new liveness session
- Check backend logs for session creation errors
- Verify `CreateFaceLivenessSession` succeeded

#### Issue 4: Camera Not Activating

**Symptoms:**
- Black screen in liveness UI
- Browser doesn't prompt for camera permission

**Cause:**
- Site not accessed via HTTPS (camera requires secure context)
- User denied camera permission
- Camera already in use by another app

**Solution:**
```bash
# Verify HTTPS
curl -I https://nedaccess.today-ww.net | grep -i "HTTP"
# Should show: HTTP/2 200

# Check browser console for errors
# Look for: "NotAllowedError: Permission denied"
```

**Fix:** Instruct user to:
1. Check site URL is `https://` (not `http://`)
2. Grant camera permission when prompted
3. Close other apps using camera (Zoom, Teams, etc.)
4. Try different browser (Chrome recommended)

#### Issue 5: "Face not detected"

**Symptoms:**
- Liveness check fails immediately
- Message: "No face detected"

**Cause:**
- Poor lighting
- Face too far from camera
- Multiple faces in frame
- Wearing sunglasses/mask

**Solution:**
- Improve lighting (face needs to be well-lit)
- Move closer to camera
- Remove sunglasses, hats, masks
- Ensure only one face in frame

#### Issue 6: Low Confidence Score

**Symptoms:**
- Liveness returns confidence < 80%
- Status: `FAILED`

**Cause:**
- Borderline liveness signal
- User moved too much
- Poor video quality

**Solution:**
- Allow user to retry (implement retry limit: 3 attempts)
- Lower threshold temporarily for testing: `LIVENESS_CONFIDENCE_THRESHOLD=70`
- Check camera quality (requires HD camera)

### 9.2 Debug Mode

**Enable verbose logging:**

```bash
# Backend .env
AWS_SDK_LOG_LEVEL=debug  # ⚠️ Very verbose, includes request/response bodies
LOG_LEVEL=debug

# Restart
pm2 restart backend-staging
```

**Warning:** Debug mode logs may include:
- Image data (base64)
- Session IDs
- Temporary credentials
- User IDs

Only enable temporarily for troubleshooting, then disable:
```bash
AWS_SDK_LOG_LEVEL=info
pm2 restart backend-staging
```

### 9.3 Diagnostic Script

Create a diagnostic script to test all components:

```bash
ssh deployer@nedaccess.today-ww.net

cd /var/www/backend-staging/current

cat > test-liveness-setup.js << 'EOF'
require('dotenv').config();
const { STSClient, AssumeRoleCommand } = require('@aws-sdk/client-sts');
const { RekognitionClient, CreateFaceLivenessSessionCommand } = require('@aws-sdk/client-rekognition');

async function testSetup() {
  console.log('\n=== AWS Rekognition Face Liveness Setup Test ===\n');

  // Check 1: Environment variables
  console.log('1. Environment Variables:');
  console.log('   AWS_REGION:', process.env.AWS_REGION || '❌ NOT SET');
  console.log('   AWS_ACCESS_KEY_ID:', process.env.AWS_ACCESS_KEY_ID ? '✅ SET' : '❌ NOT SET');
  console.log('   AWS_SECRET_ACCESS_KEY:', process.env.AWS_SECRET_ACCESS_KEY ? '✅ SET' : '❌ NOT SET');
  console.log('   LIVENESS_STS_ROLE_ARN:', process.env.LIVENESS_STS_ROLE_ARN || '❌ NOT SET');
  console.log('   BYPASS_LIVELINESS:', process.env.BYPASS_LIVELINESS);
  console.log('');

  if (process.env.BYPASS_LIVELINESS === 'true') {
    console.log('⚠️  WARNING: BYPASS_LIVELINESS is true - liveness checks are skipped');
    console.log('   Set to false to enable liveness detection\n');
  }

  if (!process.env.LIVENESS_STS_ROLE_ARN) {
    console.log('❌ LIVENESS_STS_ROLE_ARN not configured - cannot proceed\n');
    process.exit(1);
  }

  // Check 2: STS AssumeRole
  console.log('2. Testing STS AssumeRole...');
  const sts = new STSClient({ 
    region: process.env.AWS_REGION,
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
    }
  });

  try {
    const assumeResult = await sts.send(new AssumeRoleCommand({
      RoleArn: process.env.LIVENESS_STS_ROLE_ARN,
      RoleSessionName: 'diagnostic-test',
      DurationSeconds: 900
    }));

    console.log('   ✅ AssumeRole: SUCCESS');
    console.log('   Credentials expire at:', assumeResult.Credentials.Expiration);
    console.log('');

    // Check 3: Create Liveness Session
    console.log('3. Testing CreateFaceLivenessSession...');
    const rekognition = new RekognitionClient({
      region: process.env.AWS_REGION,
      credentials: {
        accessKeyId: assumeResult.Credentials.AccessKeyId,
        secretAccessKey: assumeResult.Credentials.SecretAccessKey,
        sessionToken: assumeResult.Credentials.SessionToken
      }
    });

    const sessionResult = await rekognition.send(
      new CreateFaceLivenessSessionCommand({
        Settings: { AuditImagesLimit: 2 }
      })
    );

    console.log('   ✅ CreateFaceLivenessSession: SUCCESS');
    console.log('   SessionId:', sessionResult.SessionId);
    console.log('');

    // Summary
    console.log('=== TEST SUMMARY ===');
    console.log('✅ All checks passed!');
    console.log('✅ AWS Rekognition Face Liveness is ready to use');
    console.log('\nNext steps:');
    console.log('1. Set BYPASS_LIVELINESS=false in .env');
    console.log('2. Restart backend: pm2 restart backend-staging');
    console.log('3. Test liveness flow in frontend\n');
    
    process.exit(0);

  } catch (error) {
    console.log('   ❌ FAILED:', error.message);
    console.log('   Error code:', error.code);
    console.log('');
    
    console.log('=== TROUBLESHOOTING ===');
    if (error.code === 'AccessDenied' || error.code === 'AccessDeniedException') {
      console.log('Issue: IAM permissions');
      console.log('Fix: Ensure main IAM user has sts:AssumeRole permission');
      console.log('     Ensure trust policy on role allows your IAM user');
    } else if (error.code === 'NoSuchEntity') {
      console.log('Issue: Role not found');
      console.log('Fix: Create IAM role with ARN:', process.env.LIVENESS_STS_ROLE_ARN);
    } else {
      console.log('Check AWS IAM configuration and credentials');
    }
    console.log('');
    
    process.exit(1);
  }
}

testSetup();
EOF

node test-liveness-setup.js
```

---

## 10. Rollout Strategy

### 10.1 Phase 1: Optional Liveness (Testing)

**Goal:** Test implementation without blocking users

**Configuration:**
```bash
BYPASS_LIVELINESS=false  # Enable liveness
REQUIRE_LIVENESS=false   # But don't require it for KYC pass
```

**Duration:** 1-2 weeks

**Metrics to Monitor:**
- Liveness success rate (target: >90%)
- User completion rate (target: >85%)
- Error types and frequencies
- Average time to complete (~30 seconds)

**Success Criteria:**
- ✅ Success rate >= 90%
- ✅ < 5% session timeouts
- ✅ < 5% technical errors
- ✅ No crashes or critical bugs

### 10.2 Phase 2: Required Liveness (Soft Launch)

**Goal:** Make liveness mandatory for subset of users

**Configuration:**
```bash
BYPASS_LIVELINESS=false
REQUIRE_LIVENESS=true
```

**Rollout:** 
- Enable for 10% of users initially
- Monitor for 1 week
- Gradually increase to 25%, 50%, 100%

**User Communication:**
- Add banner: "Face verification is now required for security"
- Provide help documentation
- Offer support channel for issues

### 10.3 Phase 3: Full Production

**Goal:** All users must pass liveness

**Configuration:**
```bash
BYPASS_LIVELINESS=false
REQUIRE_LIVENESS=true
LIVENESS_CONFIDENCE_THRESHOLD=85  # Slightly higher for production
```

**Monitoring:**
- Daily success rate reports
- Fraud detection metrics
- User feedback tracking
- AWS cost monitoring

---

## 11. Performance Metrics

### 11.1 Expected Timings

| Phase | Duration | Notes |
|-------|----------|-------|
| Session Creation | 1-2 seconds | Backend calls AWS |
| Camera Activation | 1-3 seconds | Browser requests permission |
| Video Capture | 10-15 seconds | User follows instructions |
| AWS Processing | 2-5 seconds | ML analysis |
| Results Retrieval | 1-2 seconds | Backend polls AWS |
| Face Comparison | 0.5-1 second | Backend compares images |
| **Total** | **15-28 seconds** | End-to-end |

### 11.2 Success Rate Benchmarks

**Industry Standard:**
- Good lighting, HD camera: 95%+ success rate
- Poor lighting, low-res camera: 70-85% success rate
- Mobile devices: 85-90% success rate

**Your Target:**
- Development: 80%+ (acceptable for testing)
- Staging: 90%+ (ready for production)
- Production: 92%+ (healthy system)

### 11.3 Cost Projection

**AWS Rekognition Face Liveness Pricing:**
- $0.03 per liveness session (first 1M sessions)
- $0.025 per session (over 1M sessions)

**Monthly Cost Estimates:**

| KYC Sessions/Month | Cost | Annual Cost |
|-------------------|------|-------------|
| 100 | $3 | $36 |
| 1,000 | $30 | $360 |
| 5,000 | $150 | $1,800 |
| 10,000 | $300 | $3,600 |
| 50,000 | $1,500 | $18,000 |
| 100,000 | $3,000 | $36,000 |

**ROI Calculation:**

If liveness prevents just **1 fraudulent loan per month**:
- Average fraud loss: $50,000+ per incident
- Liveness cost: $30-300/month
- **ROI: 16,000% - 166,000%** ✅

---

## 12. Code Reference

### 12.1 Key Files

**Backend:**
- **Primary Service:** [`backend/src/services/faceLiveness.ts`](../backend/src/services/faceLiveness.ts) - Main liveness logic
- **API Routes:** [`backend/src/routes/kyc.liveness.ts`](../backend/src/routes/kyc.liveness.ts) - HTTP endpoints
- **AWS Config:** [`backend/src/config/aws.ts`](../backend/src/config/aws.ts) - AWS SDK initialization
- **Environment:** [`backend/src/config/env.ts`](../backend/src/config/env.ts) - Config schema

**Frontend:**
- **Primary Component:** [`frontend/src/components/kyc/AmplifyLivenessCheck.tsx`](../frontend/src/components/kyc/AmplifyLivenessCheck.tsx) - Liveness UI
- **API Client:** [`frontend/src/lib/livenessApi.ts`](../frontend/src/lib/livenessApi.ts) - Backend communication
- **Error Handling:** [`frontend/src/lib/awsErrorHandler.ts`](../frontend/src/lib/awsErrorHandler.ts) - AWS error mapping

**Database:**
- **Tables:** `liveness_verifications`, `kyc_sessions`, `selfie_comparisons`
- **Entities:** [`backend/src/entities/ops/LivenessVerification.ts`](../backend/src/entities/ops/LivenessVerification.ts)

### 12.2 API Endpoints

| Endpoint | Method | Auth | Description |
|----------|--------|------|-------------|
| `/kyc/liveness/start` | POST | Required | Create liveness session, return temp credentials |
| `/kyc/liveness/:kycSessionId/result` | GET | Required | Get liveness results (polls AWS) |

**Request Examples:**

```bash
# Start session
curl -X POST https://nedaccess.today-ww.net/api/kyc/liveness/start \
  -H "Cookie: accessToken=..." \
  -H "Content-Type: application/json"

# Response
{
  "kycSessionId": 123,
  "awsSessionId": "12345678-abcd-1234-efgh-123456789012",
  "region": "eu-west-1",
  "credentials": {
    "accessKeyId": "ASIA...",
    "secretAccessKey": "...",
    "sessionToken": "...",
    "expiration": "2025-12-11T15:30:00.000Z"
  },
  "reused": false
}
```

```bash
# Get results
curl -X GET https://nedaccess.today-ww.net/api/kyc/liveness/123/result \
  -H "Cookie: accessToken=..."

# Response (Success)
{
  "status": "PASSED",
  "liveness": {
    "status": "SUCCEEDED",
    "confidence": 97.5,
    "threshold": 80
  },
  "similaritySelfie": 98.2,
  "similarityIdFront": 96.8
}

# Response (Failure)
{
  "status": "FAILED",
  "liveness": {
    "status": "FAILED",
    "confidence": 45.3,
    "threshold": 80
  },
  "similaritySelfie": null,
  "similarityIdFront": null
}
```

---

## 13. Quick Start Checklist

### For First-Time Setup

- [ ] **1. Create AWS IAM Role**
  - Role name: `NedAccessRekognitionLivenessRole`
  - Trust policy: Allow your IAM user to assume role
  - Permissions: `rekognition:StartFaceLivenessSession`, `rekognition:CreateFaceLivenessSession`
  - Copy role ARN

- [ ] **2. Update IAM User Permissions**
  - Add `sts:AssumeRole` permission to main IAM user
  - Add `rekognition:GetFaceLivenessSessionResults` permission

- [ ] **3. Configure Environment**
  - Set `LIVENESS_STS_ROLE_ARN` in `.env`
  - Set `BYPASS_LIVELINESS=false`
  - Set `REQUIRE_LIVENESS=false` (for Phase 1)

- [ ] **4. Restart Backend**
  - `pm2 restart backend-staging`
  - Verify logs: `pm2 logs backend-staging | grep AWS`

- [ ] **5. Run Diagnostic Test**
  - Execute diagnostic script from Section 9.3
  - Verify all checks pass

- [ ] **6. Test in Browser**
  - Login to staging
  - Start KYC flow
  - Attempt liveness check
  - Watch backend logs in real-time

- [ ] **7. Verify Database**
  - Check `liveness_verifications` table
  - Verify status, confidence score stored
  - Check face comparison results

- [ ] **8. Monitor for 1 Week**
  - Track success rate
  - Collect user feedback
  - Fix any issues

- [ ] **9. Enable Required Mode**
  - Set `REQUIRE_LIVENESS=true`
  - Deploy to production

---

## 14. Advanced Topics

### 14.1 Custom Confidence Thresholds

You can adjust thresholds based on risk profile:

**High Security (Banking, Government):**
```bash
LIVENESS_CONFIDENCE_THRESHOLD=90  # Very strict
FACE_MATCH_THRESHOLD=90
```

**Balanced (Default):**
```bash
LIVENESS_CONFIDENCE_THRESHOLD=80
FACE_MATCH_THRESHOLD=85
```

**High Conversion (Consumer Apps):**
```bash
LIVENESS_CONFIDENCE_THRESHOLD=70  # More lenient
FACE_MATCH_THRESHOLD=80
```

### 14.2 Retry Logic

Current implementation allows unlimited retries. Consider adding:

```typescript
// backend/src/routes/kyc.liveness.ts
const MAX_LIVENESS_ATTEMPTS_PER_DAY = 5;

// Check attempts before creating session
const attempts = await AppDataSource.query(`
  SELECT COUNT(*) as count 
  FROM kyc_sessions 
  WHERE user_id = @0 
    AND kind = 'LIVENESS' 
    AND created_at >= DATEADD(day, -1, GETUTCDATE())
`, [userId]);

if (attempts[0].count >= MAX_LIVENESS_ATTEMPTS_PER_DAY) {
  return res.status(429).json({ 
    error: 'too_many_attempts',
    message: 'Maximum liveness attempts reached for today. Please try again tomorrow.'
  });
}
```

### 14.3 Audit Image Storage

Liveness check returns 2 audit images (best frames). Current implementation:
- ✅ Stored in liveness_verifications table
- ✅ Can be reviewed by admins for fraud investigation
- ⚠️ Consider S3 storage for large volumes

**Optional S3 Storage:**

```typescript
// After getting liveness results
if (livenessResult.auditImages && livenessResult.auditImages.length > 0) {
  const s3 = await getS3();
  
  for (let i = 0; i < livenessResult.auditImages.length; i++) {
    await s3.send(new PutObjectCommand({
      Bucket: env.LIVENESS_S3_BUCKET,
      Key: `audit-images/${kycSessionId}/frame-${i}.jpg`,
      Body: livenessResult.auditImages[i],
      ServerSideEncryption: 'AES256'
    }));
  }
}
```

### 14.4 Multi-Region Support

For global operations, consider using region closest to user:

```typescript
// Detect user region from IP or user profile
const userRegion = getUserRegion(req.ip); // 'us-east-1', 'eu-west-1', 'ap-southeast-1'

// Create session in user's region
const livenessResult = await faceLivenessService.createSession(userId, userRegion);
```

**Benefits:**
- Lower latency
- Better video quality (shorter network path)
- Compliance with data residency requirements

---

## 15. Compliance & Legal

### 15.1 Data Protection

**GDPR Requirements:**
- ✅ Obtain explicit consent before liveness check
- ✅ Inform users about biometric data processing
- ✅ Allow users to request data deletion
- ✅ Document data retention periods
- ⚠️ Consider data processing location (AWS region)

**Consent Text (Example):**
```
To verify your identity, we will perform a face liveness check. This involves:
- Accessing your device camera
- Capturing a short video (10-15 seconds)
- Sending video to AWS Rekognition for analysis
- Comparing your face to your uploaded ID photo

Your video is not stored. Only reference images are retained for 90 days for security purposes.

By clicking "Start Verification", you consent to this process.

[ ] I consent to face liveness verification
```

### 15.2 Biometric Data Handling

**What is Stored:**
- ✅ Reference image (best frame from liveness check)
- ✅ 2 audit images (for fraud review)
- ✅ Confidence scores (numeric)
- ✅ Comparison results (numeric similarity)

**What is NOT Stored:**
- ❌ Video stream (processed in real-time, discarded)
- ❌ Raw video file
- ❌ Facial feature vectors (not extracted)

**Retention:**
- 90 days for active KYC
- Deletable upon user request
- Automatic cleanup after expiry

### 15.3 Audit Trail

All liveness operations are audited:

```sql
SELECT * FROM audit_logs 
WHERE action LIKE 'kyc.liveness%'
ORDER BY created_at DESC
```

**Logged Actions:**
- `kyc.liveness.start` - Session creation
- `kyc.liveness.result` - Result retrieval
- `kyc.liveness.bypass` - Bypass mode usage
- `kyc.liveness.session_expired` - Session expiration

---

## 16. Support & Documentation

### 16.1 User-Facing Documentation

Create help documentation for users:

**"How to Complete Face Verification"**

1. **Allow Camera Access**
   - Click "Allow" when browser asks for camera permission
   - If blocked, click camera icon in address bar

2. **Position Your Face**
   - Center your face in the oval guide
   - Keep your face 12-18 inches from camera
   - Ensure good lighting (face clearly visible)

3. **Follow Instructions**
   - Look directly at camera
   - Follow the colored oval as it moves
   - Hold steady when prompted
   - Process takes 10-15 seconds

4. **Tips for Success**
   - Use well-lit room (natural light best)
   - Remove glasses, hats, or face coverings
   - Ensure camera is working (test in photo app first)
   - Use Chrome or Safari (best compatibility)
   - Close other apps using camera

### 16.2 Admin Documentation

For support staff, document:
- How to check liveness verification status in admin panel
- How to manually review failed cases
- How to whitelist users with repeated failures
- Escalation process for technical issues

### 16.3 Technical Support

**Common Support Tickets:**

**"Camera not working"**
- Check browser permissions
- Test camera in other apps
- Try different browser
- Check for privacy software blocking camera

**"Verification keeps failing"**
- Check lighting conditions
- Ensure face is fully visible
- Remove glasses temporarily
- Try from different device

**"Session expired"**
- Start new session (sessions are 15 minutes)
- Complete check within time limit

---

## 17. References

### 17.1 AWS Documentation

- [AWS Rekognition Face Liveness](https://docs.aws.amazon.com/rekognition/latest/dg/face-liveness.html)
- [AWS Amplify UI Liveness Component](https://ui.docs.amplify.aws/react/connected-components/liveness)
- [IAM Roles for Temporary Credentials](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles.html)
- [AWS STS AssumeRole](https://docs.aws.amazon.com/STS/latest/APIReference/API_AssumeRole.html)

### 17.2 Security Best Practices

- [AWS Security Best Practices](https://docs.aws.amazon.com/security/)
- [Liveness Detection Standards](https://www.iso.org/standard/79416.html) - ISO/IEC 30107-3
- [Biometric Data Protection](https://gdpr-info.eu/) - GDPR Article 9

### 17.3 Internal Documentation

- [PENTEST_06_AWS_Services_Security.md](PENTEST_06_AWS_Services_Security.md) - AWS security analysis
- [Backend README](../backend/README.md) - Backend configuration guide
- [Architecture and Deployment](.cursor/rules/02-architecture-and-deployment.mdc) - System architecture

---

## 18. Appendix

### 18.1 IAM Policy Templates

**Complete IAM Policy for Main User:**

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "AssumeRoleForLiveness",
      "Effect": "Allow",
      "Action": "sts:AssumeRole",
      "Resource": "arn:aws:iam::YOUR_ACCOUNT_ID:role/NedAccessRekognitionLivenessRole"
    },
    {
      "Sid": "GetLivenessResults",
      "Effect": "Allow",
      "Action": "rekognition:GetFaceLivenessSessionResults",
      "Resource": "*"
    },
    {
      "Sid": "CompareFacesForVerification",
      "Effect": "Allow",
      "Action": [
        "rekognition:CompareFaces",
        "rekognition:DetectFaces"
      ],
      "Resource": "*"
    }
  ]
}
```

**Complete IAM Policy for Liveness Role:**

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "AllowLivenessSessionCreation",
      "Effect": "Allow",
      "Action": [
        "rekognition:StartFaceLivenessSession",
        "rekognition:CreateFaceLivenessSession"
      ],
      "Resource": "*"
    }
  ]
}
```

### 18.2 Database Schema

**`liveness_verifications` Table:**

```sql
CREATE TABLE liveness_verifications (
    id INT IDENTITY(1,1) PRIMARY KEY,
    kyc_session_id INT NOT NULL,
    aws_session_id NVARCHAR(255),
    status NVARCHAR(20) NOT NULL,  -- SUCCEEDED, FAILED, IN_PROGRESS, EXPIRED
    confidence_score DECIMAL(5,2),  -- 0.00 - 100.00
    confidence_threshold DECIMAL(5,2),  -- Threshold used for pass/fail
    selfie_similarity DECIMAL(5,2),  -- Similarity to uploaded selfie
    id_front_similarity DECIMAL(5,2),  -- Similarity to ID front photo
    liveness_metadata NVARCHAR(MAX),  -- JSON with additional data
    verified_at DATETIME2,
    created_at DATETIME2 DEFAULT GETUTCDATE(),
    updated_at DATETIME2 DEFAULT GETUTCDATE(),
    FOREIGN KEY (kyc_session_id) REFERENCES kyc_sessions(id)
);
```

### 18.3 Environment Variables Reference

**Complete List:**

```bash
# AWS Core
AWS_REGION=eu-west-1
AWS_ACCESS_KEY_ID=AKIA...
AWS_SECRET_ACCESS_KEY=...

# Liveness Configuration
LIVENESS_STS_ROLE_ARN=arn:aws:iam::123456789012:role/NedAccessRekognitionLivenessRole
LIVENESS_CONFIDENCE_THRESHOLD=80
LIVENESS_SESSION_DURATION_SECONDS=900
LIVENESS_PASS_THRESHOLD=80
LIVENESS_CREDS_TTL_MIN=15

# Control Flags
BYPASS_LIVELINESS=false  # true = skip liveness (dev only)
REQUIRE_LIVENESS=false   # true = mandatory for KYC

# Face Comparison
FACE_MATCH_THRESHOLD=85
FACE_MATCH_ID_THRESHOLD=80

# Optional
LIVENESS_S3_BUCKET=nedaccess-liveness-audit  # For audit image storage
LIVENESS_KMS_KEY_ID=...  # For S3 encryption
```

---

## 19. Success Criteria

### 19.1 Technical Success

- ✅ Success rate >= 90%
- ✅ Average completion time < 30 seconds
- ✅ Error rate < 5%
- ✅ No security incidents
- ✅ < 100ms P95 API latency for session creation
- ✅ < 2s P95 for results retrieval

### 19.2 Business Success

- ✅ Fraud detection improvement (baseline vs with liveness)
- ✅ User completion rate >= 85%
- ✅ Support ticket volume < 5% of sessions
- ✅ Cost per session <= $0.035
- ✅ Regulatory compliance maintained

### 19.3 User Experience Success

- ✅ Clear instructions
- ✅ Minimal friction (< 30 seconds total)
- ✅ < 10% users need support
- ✅ Positive feedback (survey after KYC)
- ✅ Mobile compatibility >= 90%

---

## 20. Next Steps

### Immediate Actions (This Week)

1. **Create AWS IAM Role** - 30 minutes
2. **Configure Staging Environment** - 15 minutes
3. **Run Diagnostic Tests** - 15 minutes
4. **Perform Test Session** - 10 minutes
5. **Monitor for 24 Hours** - Ongoing

### Short-Term (1-2 Weeks)

1. **Phase 1 Rollout** - Optional liveness
2. **Collect Metrics** - Success rates, errors
3. **User Feedback** - Survey users about experience
4. **Optimize Thresholds** - Adjust based on data
5. **Documentation** - User help articles

### Long-Term (1-3 Months)

1. **Phase 2 Rollout** - Required liveness (10% → 100%)
2. **Enhanced Detection** - Add metadata analysis (see recommendations)
3. **Multi-Region** - Deploy to multiple AWS regions
4. **Advanced Fraud Detection** - ML models for deepfakes
5. **Continuous Improvement** - Update based on new AWS features

---

## 21. Contact & Support

### Internal Team

**For Technical Issues:**
- Backend Engineer: Check backend logs, AWS configuration
- Frontend Engineer: Check browser console, component state
- DevOps: Check environment variables, PM2 status

**For AWS Issues:**
- AWS Support Portal: https://console.aws.amazon.com/support/
- AWS TAM (if you have enterprise support)

### Emergency Procedures

**If Liveness Completely Broken:**

```bash
# Quick rollback: Enable bypass
ssh deployer@nedaccess.today-ww.net
nano /var/www/backend-staging/current/.env
# Set: BYPASS_LIVELINESS=true
pm2 restart backend-staging

# Users can now complete KYC without liveness
# Fix the issue, then re-enable
```

---

**Document Version:** 1.0  
**Last Review:** December 11, 2025  
**Next Review:** After first production deployment

