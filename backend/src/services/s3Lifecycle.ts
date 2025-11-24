/**
 * S3 Lifecycle Management Service
 * 
 * Manages temporary S3 uploads for Textract processing with auto-cleanup
 */

import { PutObjectCommand, DeleteObjectCommand, HeadBucketCommand, PutObjectTaggingCommand } from '@aws-sdk/client-s3';
import { getS3 } from '../config/aws';
import { env } from '../config/env';
import { retryWithBackoff, getAwsErrorMessage } from '../utils/awsErrorHandler';
import { getAwsConfig } from './awsConfig';

export interface S3Reference {
  bucket: string;
  key: string;
  cleanupAfter?: Date;
}

/**
 * Get the S3 bucket for Textract processing
 * Loads from database config with env fallback
 */
async function getTextractBucket(): Promise<string> {
  const bucket = await getAwsConfig('AWS_TEXTRACT_S3_BUCKET', env.AWS_TEXTRACT_S3_BUCKET);
  if (!bucket) {
    throw new Error('AWS_TEXTRACT_S3_BUCKET not configured in database or environment');
  }
  return bucket;
}

/**
 * Get the S3 prefix for Textract processing
 */
async function getTextractPrefix(): Promise<string> {
  return await getAwsConfig('AWS_TEXTRACT_S3_PREFIX', env.AWS_TEXTRACT_S3_PREFIX || 'textract-processing/');
}

/**
 * Validate S3 bucket exists and is accessible
 */
export async function validateTextractBucket(): Promise<boolean> {
  try {
    const bucket = await getTextractBucket();
    const s3 = await getS3();
    
    await retryWithBackoff(
      async () => {
        await s3.send(new HeadBucketCommand({ Bucket: bucket }));
      },
      { maxAttempts: 3 }
    );
    
    console.log(`✅ S3 bucket validated: ${bucket}`);
    return true;
  } catch (error: any) {
    console.error(`❌ S3 bucket validation failed: ${getAwsErrorMessage(error)}`);
    return false;
  }
}

/**
 * Upload document to S3 for Textract processing
 * 
 * @param buffer - Document content as Buffer
 * @param documentId - Application document ID for tracking
 * @param mimeType - MIME type of the document
 * @returns S3 reference with bucket, key, and cleanup date
 */
export async function uploadForTextractProcessing(
  buffer: Buffer,
  documentId: number,
  mimeType: string
): Promise<S3Reference> {
  const bucket = await getTextractBucket();
  const prefix = await getTextractPrefix();
  const timestamp = Date.now();
  const key = `${prefix}${timestamp}-${documentId}`;
  
  console.log(`[S3] Uploading document ${documentId} to s3://${bucket}/${key}`);

  try {
    const s3 = await getS3();

    // Upload document
    await retryWithBackoff(
      async () => {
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
      },
      {
        maxAttempts: 3,
        onRetry: (attempt, error) => {
          console.log(`[S3] Upload retry ${attempt} for document ${documentId}`);
        }
      }
    );

    // Add lifecycle tag for auto-cleanup (7 days)
    const cleanupAfter = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    
    try {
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
    } catch (tagError) {
      // Tagging failure is not critical
      console.warn(`[S3] Failed to add tags to ${key}:`, tagError);
    }

    console.log(`✅ [S3] Document ${documentId} uploaded successfully`);

    return {
      bucket,
      key,
      cleanupAfter,
    };
  } catch (error: any) {
    console.error(`❌ [S3] Upload failed for document ${documentId}:`, getAwsErrorMessage(error));
    throw new Error(`S3 upload failed: ${getAwsErrorMessage(error)}`);
  }
}

/**
 * Delete document from S3 after processing is complete
 * 
 * @param s3Ref - S3 reference (bucket and key)
 */
export async function cleanupProcessedDocument(s3Ref: S3Reference): Promise<void> {
  // Check if cleanup is enabled
  const cleanupEnabled = env.AWS_TEXTRACT_CLEANUP_ENABLED !== false;
  
  if (!cleanupEnabled) {
    console.log(`[S3] Cleanup disabled, keeping s3://${s3Ref.bucket}/${s3Ref.key}`);
    return;
  }

  console.log(`[S3] Cleaning up s3://${s3Ref.bucket}/${s3Ref.key}`);

  try {
    const s3 = await getS3();

    await retryWithBackoff(
      async () => {
        await s3.send(new DeleteObjectCommand({
          Bucket: s3Ref.bucket,
          Key: s3Ref.key,
        }));
      },
      { maxAttempts: 2 } // Lower retries for cleanup
    );

    console.log(`✅ [S3] Cleanup successful for s3://${s3Ref.bucket}/${s3Ref.key}`);
  } catch (error: any) {
    // Cleanup failures are logged but not thrown
    console.error(`⚠️ [S3] Cleanup failed for s3://${s3Ref.bucket}/${s3Ref.key}:`, getAwsErrorMessage(error));
  }
}

/**
 * Build S3 reference from bucket and key
 */
export function buildS3Reference(bucket: string, key: string): S3Reference {
  return { bucket, key };
}

/**
 * Parse S3 URI (s3://bucket/key) to S3 reference
 */
export function parseS3Uri(uri: string): S3Reference | null {
  const match = uri.match(/^s3:\/\/([^/]+)\/(.+)$/);
  if (!match || !match[1] || !match[2]) return null;
  
  return {
    bucket: match[1],
    key: match[2],
  };
}

/**
 * Format S3 reference as URI
 */
export function formatS3Uri(s3Ref: S3Reference): string {
  return `s3://${s3Ref.bucket}/${s3Ref.key}`;
}

