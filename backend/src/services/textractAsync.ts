/**
 * Async Textract Operations (AWS Best Practices)
 * 
 * Uses async Textract API for all document processing to avoid sync timeouts
 * and support multi-page documents
 */

import {
  StartDocumentTextDetectionCommand,
  GetDocumentTextDetectionCommand,
  StartDocumentAnalysisCommand,
  GetDocumentAnalysisCommand,
  type Block,
  type DocumentMetadata,
} from '@aws-sdk/client-textract';
import { getTextract } from '../config/aws';
import type { S3Reference } from './s3Lifecycle';
import { pollTextractJob, pollTextractJobWithPagination } from './textractPoller';
import { retryWithBackoff, getAwsErrorMessage } from '../utils/awsErrorHandler';
import { config } from '../config/config';
import fs from 'fs';
import path from 'path';

export type OcrResult = {
  text: string;
  pages: number;
  kv?: Record<string, string>;
  raw?: any;
  documentMetadata?: DocumentMetadata;
};

/**
 * Start async document text detection
 * 
 * @param s3Ref - S3 reference (bucket and key)
 * @returns Job ID
 */
export async function startDocumentTextDetection(s3Ref: S3Reference): Promise<string> {
  console.log(`[Textract Async] Starting text detection for s3://${s3Ref.bucket}/${s3Ref.key}`);

  try {
    const textract = await getTextract();

    const result = await retryWithBackoff(
      async () => {
        return await textract.send(new StartDocumentTextDetectionCommand({
          DocumentLocation: {
            S3Object: {
              Bucket: s3Ref.bucket,
              Name: s3Ref.key,
            }
          },
          // Optional: Add SNS notification for completion
          // NotificationChannel: { SNSTopicArn: '...', RoleArn: '...' }
        }));
      },
      { maxAttempts: 3 }
    );

    if (!result.JobId) {
      throw new Error('Textract did not return a JobId');
    }

    console.log(`✅ [Textract Async] Text detection job started: ${result.JobId}`);
    return result.JobId;
  } catch (error: any) {
    console.error(`❌ [Textract Async] Failed to start text detection:`, getAwsErrorMessage(error));
    throw new Error(`Failed to start Textract job: ${getAwsErrorMessage(error)}`);
  }
}

/**
 * Get results from async text detection job
 * 
 * @param jobId - Textract job ID
 * @param options - Polling options
 * @returns OCR result with text and metadata
 */
export async function getDocumentTextDetection(
  jobId: string,
  options: {
    maxAttempts?: number;
    withPagination?: boolean;
  } = {}
): Promise<OcrResult> {
  const { withPagination = true } = options;

  console.log(`[Textract Async] Getting text detection results for job ${jobId}`);

  try {
    const textract = await getTextract();

    // Poll for completion
    const result = withPagination
      ? await pollTextractJobWithPagination(
          jobId,
          async (nextToken?: string) => {
            const response = await textract.send(new GetDocumentTextDetectionCommand({
              JobId: jobId,
              NextToken: nextToken,
            }));

            const result: any = {
              jobId,
              status: response.JobStatus as any,
              blocks: response.Blocks,
              nextToken: response.NextToken,
              warnings: response.Warnings,
            };
            if (response.StatusMessage !== undefined) {
              result.statusMessage = response.StatusMessage;
            }
            return result;
          },
          options
        )
      : await pollTextractJob(
          jobId,
          async () => {
            const response = await textract.send(new GetDocumentTextDetectionCommand({
              JobId: jobId,
            }));

            const result: any = {
              jobId,
              status: response.JobStatus as any,
            };
            if (response.StatusMessage !== undefined) {
              result.statusMessage = response.StatusMessage;
            }
            if (response.Blocks) result.blocks = response.Blocks;
            if (response.NextToken) result.nextToken = response.NextToken;
            if (response.Warnings) result.warnings = response.Warnings;
            return result;
          },
          options
        );

    // Debug logging
    if (config.kyc.debug) {
      console.log('[KYC_DEBUG] Textract DetectDocumentText (async) raw:', JSON.stringify(result, null, 2));
      try {
        const debugPath = path.join(process.cwd(), 'storage', `textract-detect-async-${Date.now()}.json`);
        fs.writeFileSync(debugPath, JSON.stringify(result, null, 2), 'utf8');
      } catch {}
    }

    // Extract text from blocks
    const text = extractTextFromBlocks(result.blocks || []);
    const pages = estimatePageCount(result.blocks || []);

    console.log(`✅ [Textract Async] Text detection complete: ${text.length} chars, ${pages} pages`);

    return {
      text,
      pages,
      raw: result,
    };
  } catch (error: any) {
    console.error(`❌ [Textract Async] Failed to get text detection results:`, getAwsErrorMessage(error));
    throw new Error(`Failed to get Textract results: ${getAwsErrorMessage(error)}`);
  }
}

/**
 * Start async document analysis (FORMS, TABLES)
 * 
 * @param s3Ref - S3 reference
 * @param features - Textract features to extract (FORMS, TABLES)
 * @returns Job ID
 */
export async function startDocumentAnalysis(
  s3Ref: S3Reference,
  features: ('FORMS' | 'TABLES')[] = ['FORMS', 'TABLES']
): Promise<string> {
  console.log(`[Textract Async] Starting document analysis for s3://${s3Ref.bucket}/${s3Ref.key} with features: ${features.join(', ')}`);

  try {
    const textract = await getTextract();

    const result = await retryWithBackoff(
      async () => {
        return await textract.send(new StartDocumentAnalysisCommand({
          DocumentLocation: {
            S3Object: {
              Bucket: s3Ref.bucket,
              Name: s3Ref.key,
            }
          },
          FeatureTypes: features,
        }));
      },
      { maxAttempts: 3 }
    );

    if (!result.JobId) {
      throw new Error('Textract did not return a JobId');
    }

    console.log(`✅ [Textract Async] Document analysis job started: ${result.JobId}`);
    return result.JobId;
  } catch (error: any) {
    console.error(`❌ [Textract Async] Failed to start document analysis:`, getAwsErrorMessage(error));
    throw new Error(`Failed to start Textract analysis: ${getAwsErrorMessage(error)}`);
  }
}

/**
 * Get results from async document analysis job
 * 
 * @param jobId - Textract job ID
 * @param options - Polling options
 * @returns OCR result with text, key-value pairs, and tables
 */
export async function getDocumentAnalysis(
  jobId: string,
  options: {
    maxAttempts?: number;
    withPagination?: boolean;
  } = {}
): Promise<OcrResult> {
  const { withPagination = true } = options;

  console.log(`[Textract Async] Getting document analysis results for job ${jobId}`);

  try {
    const textract = await getTextract();

    // Poll for completion
    const result = withPagination
      ? await pollTextractJobWithPagination(
          jobId,
          async (nextToken?: string) => {
            const response = await textract.send(new GetDocumentAnalysisCommand({
              JobId: jobId,
              NextToken: nextToken,
            }));

            const result: any = {
              jobId,
              status: response.JobStatus as any,
            };
            if (response.StatusMessage !== undefined) {
              result.statusMessage = response.StatusMessage;
            }
            if (response.Blocks) result.blocks = response.Blocks;
            if (response.NextToken) result.nextToken = response.NextToken;
            if (response.Warnings) result.warnings = response.Warnings;
            return result;
          },
          options
        )
      : await pollTextractJob(
          jobId,
          async () => {
            const response = await textract.send(new GetDocumentAnalysisCommand({
              JobId: jobId,
            }));

            const result: any = {
              jobId,
              status: response.JobStatus as any,
              blocks: response.Blocks,
              nextToken: response.NextToken,
              warnings: response.Warnings,
            };
            if (response.StatusMessage !== undefined) {
              result.statusMessage = response.StatusMessage;
            }
            return result;
          },
          options
        );

    // Debug logging
    if (config.kyc.debug) {
      console.log('[KYC_DEBUG] Textract AnalyzeDocument (async) raw:', JSON.stringify(result, null, 2));
      try {
        const debugPath = path.join(process.cwd(), 'storage', `textract-analyze-async-${Date.now()}.json`);
        fs.writeFileSync(debugPath, JSON.stringify(result, null, 2), 'utf8');
      } catch {}
    }

    // Extract text and key-value pairs
    const blocks = result.blocks || [];
    const text = extractTextFromBlocks(blocks);
    const kv = extractKeyValuePairs(blocks);
    const pages = estimatePageCount(blocks);

    console.log(`✅ [Textract Async] Document analysis complete: ${text.length} chars, ${Object.keys(kv).length} KV pairs, ${pages} pages`);

    return {
      text,
      pages,
      kv,
      raw: result,
    };
  } catch (error: any) {
    console.error(`❌ [Textract Async] Failed to get document analysis results:`, getAwsErrorMessage(error));
    throw new Error(`Failed to get Textract analysis results: ${getAwsErrorMessage(error)}`);
  }
}

/**
 * Extract plain text from Textract blocks
 */
function extractTextFromBlocks(blocks: Block[]): string {
  const lines = blocks
    .filter(b => b.BlockType === 'LINE' && typeof b.Text === 'string')
    .map(b => b.Text as string);

  return lines.join('\n');
}

/**
 * Extract key-value pairs from Textract blocks
 */
function extractKeyValuePairs(blocks: Block[]): Record<string, string> {
  const kv: Record<string, string> = {};
  const blockMap = new Map<string, Block>();

  // Build block map for lookups
  for (const block of blocks) {
    if (block.Id) {
      blockMap.set(block.Id, block);
    }
  }

  // Find KEY_VALUE_SET blocks
  for (const block of blocks) {
    if (block.BlockType === 'KEY_VALUE_SET' && block.EntityTypes?.includes('KEY')) {
      // Extract key text
      const keyTextParts: string[] = [];
      for (const rel of block.Relationships || []) {
        if (rel.Type === 'CHILD') {
          for (const childId of rel.Ids || []) {
            const childBlock = blockMap.get(childId);
            if (childBlock?.BlockType === 'WORD' && childBlock.Text) {
              keyTextParts.push(childBlock.Text);
            }
          }
        }

        // Extract value text
        if (rel.Type === 'VALUE') {
          for (const valueId of rel.Ids || []) {
            const valueBlock = blockMap.get(valueId);
            if (!valueBlock) continue;

            const valueParts: string[] = [];
            for (const valueRel of valueBlock.Relationships || []) {
              if (valueRel.Type === 'CHILD') {
                for (const valueChildId of valueRel.Ids || []) {
                  const valueChildBlock = blockMap.get(valueChildId);
                  if (valueChildBlock?.BlockType === 'WORD' && valueChildBlock.Text) {
                    valueParts.push(valueChildBlock.Text);
                  }
                }
              }
            }

            const key = keyTextParts.join(' ').trim();
            const value = valueParts.join(' ').trim();
            if (key) {
              kv[key] = value;
            }
          }
        }
      }
    }
  }

  return kv;
}

/**
 * Estimate page count from blocks
 */
function estimatePageCount(blocks: Block[]): number {
  if (!blocks || blocks.length === 0) return 1;

  // Count unique page numbers
  const pages = new Set<number>();
  for (const block of blocks) {
    if (block.Page) {
      pages.add(block.Page);
    }
  }

  return Math.max(1, pages.size);
}

