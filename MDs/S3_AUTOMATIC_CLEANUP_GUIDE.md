# S3 Automatic OCR Document Cleanup Guide

## Document Information

**System:** NedAccess Customer Onboarding Platform  
**Purpose:** Automatic cleanup of temporary OCR documents from S3 buckets  
**Target:** AWS Textract processing documents  
**Retention:** 24 hours (configurable)  
**Last Updated:** December 12, 2025

---

## Table of Contents

1. [Overview](#1-overview)
2. [Current Implementation](#2-current-implementation)
3. [Cleanup Strategies](#3-cleanup-strategies)
4. [Recommended Solution: S3 Lifecycle Policy](#4-recommended-solution-s3-lifecycle-policy)
5. [Alternative: Scheduled Worker Cleanup](#5-alternative-scheduled-worker-cleanup)
6. [Alternative: Immediate Post-Processing Cleanup](#6-alternative-immediate-post-processing-cleanup)
7. [Configuration](#7-configuration)
8. [Monitoring & Verification](#8-monitoring--verification)
9. [Cost Analysis](#9-cost-analysis)
10. [Troubleshooting](#10-troubleshooting)

---

## 1. Overview

### 1.1 The Problem

When NedAccess processes documents for income verification:

```mermaid
graph LR
    A[User Uploads Document] --> B[Store in Database as BLOB]
    B --> C[Upload to S3 for Textract]
    C --> D[AWS Textract Processes Document]
    D --> E[Extract Tables/Text]
    E --> F[Store Results in Database]
    F --> G[🗑️ S3 File No Longer Needed]
    
    style G fill:#ff9800
```

**Issue:** S3 files remain indefinitely, accumulating storage costs and sensitive data.

**Goal:** Automatically delete S3 objects after 24 hours (or configurable period).

### 1.2 What Gets Uploaded to S3?

| Document Type | Purpose | Typical Size | Sensitivity |
|---------------|---------|--------------|-------------|
| Bank Statements | Income verification (Textract table extraction) | 500KB - 5MB | 🔴 HIGH |
| Payslips | Income verification (Textract text extraction) | 100KB - 1MB | 🔴 HIGH |
| ID Documents | Identity verification (Rekognition) | 200KB - 2MB | 🔴 CRITICAL |
| Proof of Address | Address verification (Textract) | 300KB - 2MB | 🟡 MEDIUM |

**All these documents contain PII (Personally Identifiable Information) and must be securely deleted after processing.**

---

## 2. Current Implementation

### 2.1 Existing Code Structure

**File:** `backend/src/services/s3Lifecycle.ts`

**Current Features:**
- ✅ Upload documents to S3 with timestamped keys
- ✅ Add metadata tags (`Purpose`, `DocumentId`, `AutoCleanup`, `CleanupAfter`)
- ✅ Manual cleanup function `cleanupProcessedDocument()`
- ⚠️ **No automatic deletion** - files remain until manually deleted

**Current Upload Flow:**

```typescript
// backend/src/services/s3Lifecycle.ts:69-138

export async function uploadForTextractProcessing(
  buffer: Buffer,
  documentId: number,
  mimeType: string
): Promise<S3Reference> {
  const bucket = await getTextractBucket();
  const prefix = await getTextractPrefix();
  const timestamp = Date.now();
  const key = `${prefix}${timestamp}-${documentId}`;
  
  // Upload to S3
  await s3.send(new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    Body: buffer,
    ContentType: mimeType,
    Metadata: {
      documentId: String(documentId),
      uploadedAt: new Date().toISOString(),
    },
  }));

  // Add lifecycle tags
  const cleanupAfter = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
  
  await s3.send(new PutObjectTaggingCommand({
    Bucket: bucket,
    Key: key,
    Tagging: {
      TagSet: [
        { Key: 'Purpose', Value: 'textract-processing' },
        { Key: 'DocumentId', Value: String(documentId) },
        { Key: 'AutoCleanup', Value: 'true' },
        { Key: 'CleanupAfter', Value: cleanupAfter.toISOString() },
      ]
    }
  }));

  return { bucket, key, cleanupAfter };
}
```

**Current Cleanup Function:**

```typescript
// backend/src/services/s3Lifecycle.ts:145-174

export async function cleanupProcessedDocument(s3Ref: S3Reference): Promise<void> {
  const cleanupEnabled = env.AWS_TEXTRACT_CLEANUP_ENABLED !== false;
  
  if (!cleanupEnabled) {
    console.log(`[S3] Cleanup disabled, keeping s3://${s3Ref.bucket}/${s3Ref.key}`);
    return;
  }

  await s3.send(new DeleteObjectCommand({
    Bucket: s3Ref.bucket,
    Key: s3Ref.key,
  }));

  console.log(`✅ [S3] Cleanup successful for s3://${s3Ref.bucket}/${s3Ref.key}`);
}
```

### 2.2 Current Issues

| Issue | Impact | Severity |
|-------|--------|----------|
| **No automatic cleanup** | Files remain indefinitely | 🔴 HIGH |
| **Manual cleanup required** | Developer must call `cleanupProcessedDocument()` | 🟡 MEDIUM |
| **7-day default retention** | Too long for temporary processing files | 🟡 MEDIUM |
| **Tags not enforced** | S3 doesn't automatically act on tags | 🟢 LOW |

---

## 3. Cleanup Strategies

### 3.1 Comparison Matrix

| Strategy | Complexity | Reliability | Cost | Best For |
|----------|------------|-------------|------|----------|
| **S3 Lifecycle Policy** | 🟢 Low | 🟢 High | 🟢 Free | **Recommended** |
| **Scheduled Worker** | 🟡 Medium | 🟡 Medium | 🟡 Compute cost | Large-scale or complex rules |
| **Immediate Cleanup** | 🟢 Low | 🔴 Low | 🟢 Free | Simple, immediate deletion |

### 3.2 Strategy Details

#### Option 1: S3 Lifecycle Policy ⭐ **RECOMMENDED**

**How it works:**
- AWS automatically deletes objects based on bucket-level rules
- No code changes required (configuration only)
- Runs daily (not real-time)
- 100% reliable

**Pros:**
- ✅ Native AWS feature (no infrastructure)
- ✅ Zero maintenance
- ✅ Works even if app is down
- ✅ Free (no extra charges)
- ✅ Can be configured per prefix or tag

**Cons:**
- ⚠️ Not instant (runs once per day, typically midnight UTC)
- ⚠️ All-or-nothing per rule (can't conditionally skip)

---

#### Option 2: Scheduled Worker

**How it works:**
- PM2/cron job runs periodically
- Lists S3 objects with specific tags
- Deletes objects older than threshold

**Pros:**
- ✅ More control (can skip specific files)
- ✅ Can run more frequently (every hour)
- ✅ Can add custom logic (e.g., check if processing completed)

**Cons:**
- ⚠️ Requires worker process (more infrastructure)
- ⚠️ Fails if worker is down
- ⚠️ More code to maintain

---

#### Option 3: Immediate Post-Processing Cleanup

**How it works:**
- Delete S3 file immediately after Textract finishes
- Call `cleanupProcessedDocument()` in OCR service

**Pros:**
- ✅ Instant deletion (no 24-hour wait)
- ✅ Minimal S3 storage usage

**Cons:**
- ⚠️ If processing fails mid-way, file stays forever
- ⚠️ Can't re-process document from S3 (must re-upload)
- ⚠️ Debugging issues harder (evidence is gone)

---

## 4. Recommended Solution: S3 Lifecycle Policy

### 4.1 Implementation Steps

#### Step 1: AWS Console Configuration

**Navigate to S3:**
1. AWS Console → S3 → Select your Textract bucket
2. Go to **Management** tab
3. Click **Create lifecycle rule**

#### Step 2: Configure Lifecycle Rule

**Rule Configuration:**

| Setting | Value |
|---------|-------|
| **Rule name** | `delete-textract-temp-files` |
| **Rule scope** | Limited to prefix or tags |
| **Prefix** | `textract-processing/` (or your configured prefix) |
| **Alternative: Filter by tags** | `Purpose=textract-processing` AND `AutoCleanup=true` |

**Lifecycle Action:**
- ✅ **Expire current versions of objects**
- Days after object creation: **1** (for 24 hours)

**Other Actions (Optional):**
- ❌ Transition to Intelligent-Tiering (not needed for temp files)
- ❌ Permanently delete noncurrent versions (if versioning enabled)

#### Step 3: Review and Create

**Expected Behavior:**
- Objects older than 1 day (24 hours) are **automatically deleted**
- Deletion runs **once per day** (typically midnight UTC)
- **No cost** for lifecycle operations

### 4.2 AWS CLI Configuration

If you prefer CLI/IaC:

```bash
# Create lifecycle configuration JSON
cat > lifecycle-config.json << 'EOF'
{
  "Rules": [
    {
      "Id": "DeleteTextractTempFiles",
      "Status": "Enabled",
      "Filter": {
        "Prefix": "textract-processing/"
      },
      "Expiration": {
        "Days": 1
      }
    }
  ]
}
EOF

# Apply to bucket
aws s3api put-bucket-lifecycle-configuration \
  --bucket YOUR_TEXTRACT_BUCKET_NAME \
  --lifecycle-configuration file://lifecycle-config.json

# Verify
aws s3api get-bucket-lifecycle-configuration \
  --bucket YOUR_TEXTRACT_BUCKET_NAME
```

### 4.3 Tag-Based Lifecycle Rule (More Precise)

If you want to target **only** tagged objects:

```json
{
  "Rules": [
    {
      "Id": "DeleteAutoCleanupFiles",
      "Status": "Enabled",
      "Filter": {
        "And": {
          "Prefix": "textract-processing/",
          "Tags": [
            {
              "Key": "AutoCleanup",
              "Value": "true"
            }
          ]
        }
      },
      "Expiration": {
        "Days": 1
      }
    }
  ]
}
```

**Benefits:**
- Only deletes files explicitly tagged with `AutoCleanup=true`
- Can keep specific files longer if needed (by not tagging them)

### 4.4 Verification

**Test the Rule:**

```bash
# Upload a test file
echo "test content" > test.txt
aws s3 cp test.txt s3://YOUR_BUCKET/textract-processing/test-file.txt \
  --metadata "Purpose=test"

# Add tag
aws s3api put-object-tagging \
  --bucket YOUR_BUCKET \
  --key textract-processing/test-file.txt \
  --tagging 'TagSet=[{Key=AutoCleanup,Value=true}]'

# Check if it exists
aws s3 ls s3://YOUR_BUCKET/textract-processing/test-file.txt

# Wait 24+ hours, then check again
# Should return 404: aws s3 ls s3://YOUR_BUCKET/textract-processing/test-file.txt
```

---

## 5. Alternative: Scheduled Worker Cleanup

If you need more control or can't use S3 Lifecycle Policies:

### 5.1 Create Cleanup Worker

**File:** `backend/src/workers/s3Cleanup.ts` (NEW)

```typescript
/**
 * S3 Cleanup Worker
 * 
 * Periodically deletes old Textract processing files from S3
 */

import { ListObjectsV2Command, DeleteObjectsCommand, GetObjectTaggingCommand } from '@aws-sdk/client-s3';
import { getS3 } from '../config/aws';
import { env } from '../config/env';
import { getAwsConfig } from '../services/awsConfig';

interface CleanupStats {
  scanned: number;
  deleted: number;
  errors: number;
  skipped: number;
}

/**
 * Get S3 bucket and prefix for Textract
 */
async function getTextractConfig() {
  const bucket = await getAwsConfig('AWS_TEXTRACT_S3_BUCKET', env.AWS_TEXTRACT_S3_BUCKET);
  const prefix = await getAwsConfig('AWS_TEXTRACT_S3_PREFIX', env.AWS_TEXTRACT_S3_PREFIX || 'textract-processing/');
  
  if (!bucket) {
    throw new Error('AWS_TEXTRACT_S3_BUCKET not configured');
  }
  
  return { bucket, prefix };
}

/**
 * Check if object should be deleted
 */
async function shouldDelete(bucket: string, key: string, ageThresholdHours: number): Promise<boolean> {
  try {
    const s3 = await getS3();
    
    // Get object tags
    const tagging = await s3.send(new GetObjectTaggingCommand({
      Bucket: bucket,
      Key: key,
    }));
    
    // Check for AutoCleanup tag
    const autoCleanup = tagging.TagSet?.find(tag => tag.Key === 'AutoCleanup');
    if (autoCleanup?.Value !== 'true') {
      console.log(`[S3 Cleanup] Skipping ${key} - AutoCleanup not enabled`);
      return false;
    }
    
    // Check CleanupAfter date
    const cleanupAfterTag = tagging.TagSet?.find(tag => tag.Key === 'CleanupAfter');
    if (cleanupAfterTag?.Value) {
      const cleanupDate = new Date(cleanupAfterTag.Value);
      const now = new Date();
      
      if (now > cleanupDate) {
        console.log(`[S3 Cleanup] ${key} expired at ${cleanupAfterTag.Value}`);
        return true;
      }
    }
    
    // Fallback: check object age from key (timestamp-documentId format)
    const match = key.match(/(\d{13})-(\d+)$/);
    if (match && match[1]) {
      const timestamp = parseInt(match[1], 10);
      const ageHours = (Date.now() - timestamp) / (1000 * 60 * 60);
      
      if (ageHours >= ageThresholdHours) {
        console.log(`[S3 Cleanup] ${key} is ${ageHours.toFixed(1)} hours old (threshold: ${ageThresholdHours})`);
        return true;
      }
    }
    
    return false;
  } catch (error: any) {
    console.error(`[S3 Cleanup] Error checking ${key}:`, error.message);
    return false; // Don't delete if we can't verify
  }
}

/**
 * Clean up old Textract files from S3
 */
export async function cleanupS3TextractFiles(ageThresholdHours: number = 24): Promise<CleanupStats> {
  const stats: CleanupStats = {
    scanned: 0,
    deleted: 0,
    errors: 0,
    skipped: 0,
  };
  
  console.log(`[S3 Cleanup] Starting cleanup (age threshold: ${ageThresholdHours} hours)`);
  
  try {
    const { bucket, prefix } = await getTextractConfig();
    const s3 = await getS3();
    
    let continuationToken: string | undefined;
    
    do {
      // List objects in bucket
      const listResult = await s3.send(new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
        MaxKeys: 1000,
        ContinuationToken: continuationToken,
      }));
      
      const objects = listResult.Contents || [];
      stats.scanned += objects.length;
      
      console.log(`[S3 Cleanup] Found ${objects.length} objects in batch`);
      
      // Check each object
      const toDelete: string[] = [];
      
      for (const obj of objects) {
        if (!obj.Key) continue;
        
        const shouldDeleteObj = await shouldDelete(bucket, obj.Key, ageThresholdHours);
        
        if (shouldDeleteObj) {
          toDelete.push(obj.Key);
        } else {
          stats.skipped++;
        }
      }
      
      // Delete objects in batch (max 1000 per request)
      if (toDelete.length > 0) {
        console.log(`[S3 Cleanup] Deleting ${toDelete.length} objects`);
        
        try {
          await s3.send(new DeleteObjectsCommand({
            Bucket: bucket,
            Delete: {
              Objects: toDelete.map(key => ({ Key: key })),
              Quiet: true,
            },
          }));
          
          stats.deleted += toDelete.length;
          console.log(`✅ [S3 Cleanup] Deleted ${toDelete.length} objects`);
        } catch (deleteError: any) {
          console.error(`❌ [S3 Cleanup] Batch delete failed:`, deleteError.message);
          stats.errors += toDelete.length;
        }
      }
      
      continuationToken = listResult.NextContinuationToken;
      
    } while (continuationToken);
    
    console.log(`[S3 Cleanup] Complete:`, stats);
    
  } catch (error: any) {
    console.error(`❌ [S3 Cleanup] Fatal error:`, error.message);
    throw error;
  }
  
  return stats;
}

/**
 * Main worker entry point
 */
async function main() {
  const ageThresholdHours = parseInt(process.env.S3_CLEANUP_AGE_HOURS || '24', 10);
  
  console.log(`[S3 Cleanup Worker] Starting (age threshold: ${ageThresholdHours} hours)`);
  
  try {
    const stats = await cleanupS3TextractFiles(ageThresholdHours);
    
    console.log(`[S3 Cleanup Worker] Cleanup complete:`, {
      scanned: stats.scanned,
      deleted: stats.deleted,
      skipped: stats.skipped,
      errors: stats.errors,
    });
    
    process.exit(0);
  } catch (error: any) {
    console.error(`[S3 Cleanup Worker] Failed:`, error.message);
    process.exit(1);
  }
}

// Run if executed directly
if (require.main === module) {
  main();
}
```

### 5.2 PM2 Configuration

**Add to ecosystem.config.js:**

```javascript
module.exports = {
  apps: [
    // ... existing apps ...
    
    // S3 Cleanup Worker (runs every 6 hours)
    {
      name: 's3-cleanup-worker-staging',
      script: 'node',
      args: 'dist/workers/s3Cleanup.js',
      cron_restart: '0 */6 * * *', // Every 6 hours
      autorestart: false, // Don't restart after completion
      watch: false,
      env: {
        NODE_ENV: 'production',
        S3_CLEANUP_AGE_HOURS: '24', // Delete files older than 24 hours
      },
    },
  ],
};
```

### 5.3 Cron Job Alternative

If you prefer system cron:

```bash
# Add to deployer user crontab
crontab -e

# Run every 6 hours
0 */6 * * * cd /var/www/backend-staging/current && NODE_ENV=production node dist/workers/s3Cleanup.js >> /home/deployer/.pm2/logs/s3-cleanup.log 2>&1
```

---

## 6. Alternative: Immediate Post-Processing Cleanup

### 6.1 Modify OCR Service

**File:** `backend/src/services/documentOcrService.ts`

**Add cleanup after Textract processing:**

```typescript
// Around line 200 (after Textract processing completes)

import { cleanupProcessedDocument } from './s3Lifecycle';

// After successful Textract processing
if (s3Ref) {
  console.log(`[OCR] Textract processing complete for document ${docId}`);
  
  // Delete S3 file immediately
  try {
    await cleanupProcessedDocument(s3Ref);
    console.log(`[OCR] Cleaned up S3 file: s3://${s3Ref.bucket}/${s3Ref.key}`);
  } catch (cleanupError: any) {
    // Log but don't fail the operation
    console.warn(`[OCR] Failed to cleanup S3 file:`, cleanupError.message);
  }
}
```

**Pros:**
- ✅ Instant cleanup (no 24-hour wait)
- ✅ Minimal code change

**Cons:**
- ⚠️ Can't reprocess from S3 (must re-upload document)
- ⚠️ If processing fails partway, file may not be deleted

---

## 7. Configuration

### 7.1 Environment Variables

**For S3 Lifecycle Policy:** (No code changes needed)

```bash
# Enable/disable manual cleanup (if using immediate cleanup)
AWS_TEXTRACT_CLEANUP_ENABLED=true
```

**For Scheduled Worker:**

```bash
# Cleanup age threshold (hours)
S3_CLEANUP_AGE_HOURS=24

# S3 bucket and prefix (reuse existing)
AWS_TEXTRACT_S3_BUCKET=nedaccess-textract-staging
AWS_TEXTRACT_S3_PREFIX=textract-processing/
```

### 7.2 Update Existing Code

**Modify cleanup period from 7 days to 1 day:**

```typescript
// backend/src/services/s3Lifecycle.ts:107

// BEFORE:
const cleanupAfter = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

// AFTER:
const cleanupAfter = new Date(Date.now() + 1 * 24 * 60 * 60 * 1000); // 1 day (24 hours)
```

Or make it configurable:

```typescript
// backend/src/services/s3Lifecycle.ts:107

const cleanupDays = parseInt(process.env.S3_CLEANUP_DAYS || '1', 10);
const cleanupAfter = new Date(Date.now() + cleanupDays * 24 * 60 * 60 * 1000);
```

---

## 8. Monitoring & Verification

### 8.1 Check S3 Bucket Size

**AWS Console:**
- S3 → Select bucket → Metrics tab → Storage metrics

**CLI:**

```bash
# Get total bucket size
aws s3 ls s3://YOUR_BUCKET --recursive --summarize | grep "Total Size"

# Count objects in prefix
aws s3 ls s3://YOUR_BUCKET/textract-processing/ --recursive | wc -l

# Check oldest file
aws s3 ls s3://YOUR_BUCKET/textract-processing/ --recursive | sort | head -1
```

### 8.2 Verify Lifecycle Policy

```bash
# Check current lifecycle configuration
aws s3api get-bucket-lifecycle-configuration \
  --bucket YOUR_BUCKET

# Expected output:
{
  "Rules": [
    {
      "Id": "DeleteTextractTempFiles",
      "Status": "Enabled",
      "Filter": {
        "Prefix": "textract-processing/"
      },
      "Expiration": {
        "Days": 1
      }
    }
  ]
}
```

### 8.3 Monitor Deletion Activity

**CloudTrail (if enabled):**

```bash
# Check for DeleteObject API calls
aws cloudtrail lookup-events \
  --lookup-attributes AttributeKey=EventName,AttributeValue=DeleteObject \
  --max-results 50
```

**S3 Server Access Logging (if enabled):**

```bash
# Parse access logs for DELETE operations
aws s3 cp s3://YOUR_LOG_BUCKET/logs/ . --recursive
grep DELETE *.log | grep textract-processing
```

### 8.4 Worker Cleanup Stats

If using scheduled worker:

```bash
# View cleanup worker logs
pm2 logs s3-cleanup-worker-staging

# Expected output:
[S3 Cleanup Worker] Starting (age threshold: 24 hours)
[S3 Cleanup] Found 150 objects in batch
[S3 Cleanup] Deleting 42 objects
✅ [S3 Cleanup] Deleted 42 objects
[S3 Cleanup] Complete: { scanned: 150, deleted: 42, skipped: 108, errors: 0 }
```

---

## 9. Cost Analysis

### 9.1 S3 Storage Costs

**Pricing (AWS Africa - Cape Town region):**
- Standard Storage: **$0.023 per GB/month**
- PUT/POST requests: **$0.005 per 1,000 requests**
- GET requests: **$0.0004 per 1,000 requests**
- DELETE requests: **FREE**

### 9.2 Scenario: 1,000 Documents/Month

**Without Cleanup:**

| Month | Documents | Avg Size | Total Storage | Monthly Cost | Cumulative Cost |
|-------|-----------|----------|---------------|--------------|-----------------|
| 1 | 1,000 | 1 MB | 1 GB | $0.02 | $0.02 |
| 6 | 6,000 | 1 MB | 6 GB | $0.14 | $0.52 |
| 12 | 12,000 | 1 MB | 12 GB | $0.28 | $1.82 |
| 24 | 24,000 | 1 MB | 24 GB | $0.55 | $7.26 |

**With 24-Hour Cleanup:**

| Month | Active Documents (24h) | Storage | Monthly Cost | Annual Cost |
|-------|------------------------|---------|--------------|-------------|
| Any | ~33 | 33 MB | $0.0008 | **$0.01** |

**Savings: $7.25 in 2 years** (for 1,000 docs/month)

**Scaled to 10,000 documents/month:**
- Without cleanup: **$72.60** over 2 years
- With cleanup: **$0.10** over 2 years
- **Savings: $72.50** ✅

### 9.3 Cleanup Cost

**S3 Lifecycle Policy:**
- ✅ **$0.00** (free)

**Scheduled Worker (PM2/cron):**
- S3 LIST requests: ~$0.01/month (10,000 objects)
- S3 DELETE requests: $0.00 (free)
- Compute: Already running (negligible)
- **Total: ~$0.01/month**

**Winner:** S3 Lifecycle Policy (free + zero maintenance)

---

## 10. Troubleshooting

### 10.1 Files Not Being Deleted

**Check 1: Lifecycle Rule Active?**

```bash
aws s3api get-bucket-lifecycle-configuration --bucket YOUR_BUCKET
# Should show: "Status": "Enabled"
```

**Fix:** Enable the rule in AWS Console

---

**Check 2: Correct Prefix?**

```bash
# List objects under prefix
aws s3 ls s3://YOUR_BUCKET/textract-processing/ --recursive

# Should match lifecycle rule prefix
```

**Fix:** Update lifecycle rule prefix to match actual upload path

---

**Check 3: Object Age?**

```bash
# Check LastModified date of objects
aws s3api list-objects-v2 \
  --bucket YOUR_BUCKET \
  --prefix textract-processing/ \
  --query 'Contents[*].[Key,LastModified]'
```

**Fix:** Wait 24+ hours after LastModified date

---

**Check 4: Versioning Conflict?**

```bash
# Check if versioning is enabled
aws s3api get-bucket-versioning --bucket YOUR_BUCKET

# If versioning enabled, old versions may remain
aws s3api list-object-versions --bucket YOUR_BUCKET --prefix textract-processing/
```

**Fix:** Add lifecycle rule to permanently delete noncurrent versions

---

### 10.2 Too Many Files Being Deleted

**Check 1: Lifecycle Rule Scope Too Broad?**

```bash
# Check current rules
aws s3api get-bucket-lifecycle-configuration --bucket YOUR_BUCKET
```

**Fix:** Narrow the prefix or add tag filters:

```json
{
  "Filter": {
    "And": {
      "Prefix": "textract-processing/",
      "Tags": [
        { "Key": "AutoCleanup", "Value": "true" }
      ]
    }
  }
}
```

---

### 10.3 Cleanup Worker Errors

**Error: `Access Denied` when listing objects**

```bash
# Check IAM permissions
aws iam get-user-policy --user-name nedaccess-backend --policy-name S3Access
```

**Fix:** Ensure IAM user has these permissions:

```json
{
  "Action": [
    "s3:ListBucket",
    "s3:GetObject",
    "s3:GetObjectTagging",
    "s3:DeleteObject"
  ],
  "Resource": [
    "arn:aws:s3:::YOUR_BUCKET",
    "arn:aws:s3:::YOUR_BUCKET/*"
  ]
}
```

---

**Error: `NoSuchBucket`**

**Check:** Verify bucket name in environment

```bash
ssh deployer@nedaccess.today-ww.net
grep AWS_TEXTRACT_S3_BUCKET /var/www/backend-staging/current/.env
```

**Fix:** Set correct bucket name in `.env`

---

## 11. Recommendations

### 11.1 Recommended Approach

**For NedAccess:**

1. ✅ **Use S3 Lifecycle Policy** (primary)
   - Set expiration to **1 day**
   - Filter by prefix: `textract-processing/`
   - Zero code changes
   - Zero maintenance

2. ✅ **Keep manual cleanup function** (backup)
   - Keep `cleanupProcessedDocument()` in code
   - Call immediately after processing (optional)
   - Safety net if lifecycle policy fails

3. ✅ **Update cleanup period in tags**
   - Change from 7 days to 1 day in `s3Lifecycle.ts:107`
   - Tags don't enforce deletion but help with tracking

### 11.2 Configuration Steps (Quick Start)

```bash
# 1. Update cleanup period in code
# Edit backend/src/services/s3Lifecycle.ts:107
# Change: const cleanupAfter = new Date(Date.now() + 1 * 24 * 60 * 60 * 1000);

# 2. Create S3 lifecycle rule (AWS Console or CLI)
aws s3api put-bucket-lifecycle-configuration \
  --bucket YOUR_TEXTRACT_BUCKET \
  --lifecycle-configuration file://- << 'EOF'
{
  "Rules": [
    {
      "Id": "DeleteTextractTempFiles24h",
      "Status": "Enabled",
      "Filter": {
        "Prefix": "textract-processing/"
      },
      "Expiration": {
        "Days": 1
      }
    }
  ]
}
EOF

# 3. Verify
aws s3api get-bucket-lifecycle-configuration --bucket YOUR_TEXTRACT_BUCKET

# 4. Monitor after 24 hours
aws s3 ls s3://YOUR_TEXTRACT_BUCKET/textract-processing/ --recursive
```

**Done! Objects will be automatically deleted after 24 hours.** ✅

---

## 12. Summary

| Requirement | Solution | Status |
|-------------|----------|--------|
| **Delete after 24 hours** | S3 Lifecycle Policy (1 day expiration) | ✅ Recommended |
| **Zero maintenance** | AWS handles deletion automatically | ✅ Achieved |
| **Secure deletion** | Sensitive PII removed after processing | ✅ Achieved |
| **Cost-effective** | Free (S3 lifecycle operations) | ✅ Achieved |
| **Reliable** | Native AWS feature (99.9% SLA) | ✅ Achieved |

**Action Items:**
1. Create S3 lifecycle rule (5 minutes)
2. Update cleanup period in code (1 minute)
3. Deploy to staging (5 minutes)
4. Monitor for 48 hours
5. Apply to production

**Total Time: 15 minutes** ⏱️

---

**Document Version:** 1.0  
**Last Review:** December 12, 2025  
**Next Review:** After first production deployment

