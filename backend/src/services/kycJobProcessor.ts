import { Job } from 'bull';
import { AppDataSource } from '../config/typeorm.ops';
import { runKyc, type ManualIdentityData } from './kyc';
import { sendKycCompletionEmail } from './email';
import { KycSystemException, KycBusinessException, isSystemError } from './kycErrors';
import { shouldSendClientEmail } from './featureFlags';

/**
 * Serialises a KYC error into structured JSON so the frontend can render rich,
 * per-document failure details. Falls back to the plain error message for
 * non-document-validation errors or if JSON would exceed the DB column limit.
 */
function buildFailureNotes(error: any): string {
  if (error.code === 'document_validation_failed' && error.details) {
    const documents: Record<string, {
      confidence: number;
      errors: string[];
      warnings: string[];
      hints: string[];
      documentType?: string;
    }> = {};

    for (const [role, result] of Object.entries(error.details as Record<string, any>)) {
      documents[role] = {
        confidence: result.confidence ?? 0,
        errors: (result.errors as string[] | undefined) ?? [],
        warnings: (result.warnings as string[] | undefined) ?? [],
        hints: (result.hints as string[] | undefined) ?? [],
        ...(result.documentType ? { documentType: result.documentType } : {}),
      };
    }

    const json = JSON.stringify({ type: 'document_validation_failed', documents });
    if (json.length <= 1900) return json;
    // If the full details are too long, fall back to a short plain-text summary
    const roleList = Object.keys(documents).join(', ');
    return `Document validation failed for: ${roleList}. Check each document and re-upload.`;
  }
  return error.message || 'Verification failed';
}

export interface KycJobData {
  kycSessionId: number;
  userId: string;
  email: string;
  manualIdentityData?: ManualIdentityData;
}

/**
 * Process a KYC verification job
 * 
 * This function:
 * 1. Updates session status to PROCESSING
 * 2. Runs KYC verification (document validation, face comparison, etc.)
 * 3. Sends email notification on completion
 * 4. Handles errors appropriately (retry vs fail immediately)
 */
export async function processKycJob(job: Job<KycJobData>) {
  const { kycSessionId, userId, email, manualIdentityData } = job.data;
  
  console.log(`[KYC Job] Processing session ${kycSessionId} for user ${userId}`, {
    hasManualData: !!manualIdentityData
  });
  
  try {
    // Update to PROCESSING
    await AppDataSource.query(
      'UPDATE kyc_sessions SET status=@0, processed_at=@1 WHERE id=@2',
      ['PROCESSING', new Date(), kycSessionId]
    );
    
    console.log(`[KYC Job] Session ${kycSessionId} marked as PROCESSING`);
    
    // Run KYC verification with optional manual identity data
    await runKyc(kycSessionId, manualIdentityData);
    
    // Get the final status from database
    const statusResult = await AppDataSource.query(
      'SELECT TOP 1 status FROM kyc_sessions WHERE id=@0',
      [kycSessionId]
    );
    
    const finalStatus = statusResult[0]?.status || 'UNKNOWN';
    console.log(`[KYC Job] Session ${kycSessionId} completed with status: ${finalStatus}`);
    
    // Send completion email
    try {
      if (await shouldSendClientEmail(email)) {
        await sendKycCompletionEmail({
          email,
          kycSessionId,
          status: finalStatus,
          passed: finalStatus === 'PASSED'
        });
        console.log(`[KYC Job] Email sent to ${email} for session ${kycSessionId}`);
      } else {
        console.log(`[KYC Job] Client email suppressed (default address or toggle off) for session ${kycSessionId}`);
      }
    } catch (emailError) {
      // Don't fail the job if email fails
      console.error(`[KYC Job] Failed to send email for session ${kycSessionId}:`, emailError);
    }
    
    return { status: finalStatus, kycSessionId };
    
  } catch (error: any) {
    console.error(`[KYC Job] Error processing session ${kycSessionId}:`, error);
    
    // Business exceptions: fail immediately, no retry
    if (error instanceof KycBusinessException) {
      console.log(`[KYC Job] Business exception for session ${kycSessionId}, failing immediately`);
      
      const failureNotes = buildFailureNotes(error);
      await AppDataSource.query(
        'UPDATE kyc_sessions SET status=@0, notes=@1 WHERE id=@2',
        ['FAILED', failureNotes, kycSessionId]
      );
      
      try {
        if (await shouldSendClientEmail(email)) {
          await sendKycCompletionEmail({
            email,
            kycSessionId,
            status: 'FAILED',
            passed: false,
            reason: error.message
          });
          console.log(`[KYC Job] Failure email sent to ${email} for session ${kycSessionId}`);
        } else {
          console.log(`[KYC Job] Client email suppressed (default address or toggle off) for session ${kycSessionId}`);
        }
      } catch (emailError) {
        console.error(`[KYC Job] Failed to send failure email for session ${kycSessionId}:`, emailError);
      }
      
      // Don't throw - mark job as complete (no retry)
      return { status: 'FAILED', reason: error.message };
    }
    
    // System exceptions: retry with exponential backoff
    if (error instanceof KycSystemException) {
      console.log(`[KYC Job] System exception for session ${kycSessionId}, will retry (attempt ${job.attemptsMade + 1}/3)`);
      // Bull will handle retries automatically
      throw error;
    }
    
    // Unknown errors: classify and handle appropriately
    const isSystem = isSystemError(error);
    
    if (isSystem) {
      console.log(`[KYC Job] Classified as system error for session ${kycSessionId}, will retry (attempt ${job.attemptsMade + 1}/3)`);
      throw new KycSystemException(error.message || 'Unexpected system error', error);
    } else {
      console.log(`[KYC Job] Classified as business error for session ${kycSessionId}, failing immediately`);
      
      await AppDataSource.query(
        'UPDATE kyc_sessions SET status=@0, notes=@1 WHERE id=@2',
        ['FAILED', buildFailureNotes(error), kycSessionId]
      );
      
      try {
        if (await shouldSendClientEmail(email)) {
          await sendKycCompletionEmail({
            email,
            kycSessionId,
            status: 'FAILED',
            passed: false,
            reason: error.message || 'Verification failed'
          });
        } else {
          console.log(`[KYC Job] Client email suppressed (default address or toggle off) for session ${kycSessionId}`);
        }
      } catch (emailError) {
        console.error(`[KYC Job] Failed to send failure email for session ${kycSessionId}:`, emailError);
      }
      
      return { status: 'FAILED', reason: error.message };
    }
  }
}

/**
 * Handle job completion
 */
export function onJobCompleted(job: Job, result: any) {
  console.log(`[KYC Job] Job ${job.id} completed successfully:`, {
    kycSessionId: job.data.kycSessionId,
    status: result.status,
    attempts: job.attemptsMade
  });
}

/**
 * Handle job failure (after all retries exhausted)
 */
export async function onJobFailed(job: Job, err: Error) {
  console.error(`[KYC Job] Job ${job.id} failed after ${job.attemptsMade} attempts:`, {
    kycSessionId: job.data.kycSessionId,
    error: err.message,
    stack: err.stack
  });
  
  // Update session to FAILED if not already done
  try {
    await AppDataSource.query(
      `UPDATE kyc_sessions 
       SET status=@0, notes=@1 
       WHERE id=@2 AND status != 'FAILED'`,
      ['FAILED', buildFailureNotes({ message: `Processing failed after ${job.attemptsMade} attempts: ${err.message}`, code: (err as any).code, details: (err as any).details }), job.data.kycSessionId]
    );
    
    // Send failure email if not already sent
    try {
      if (await shouldSendClientEmail(job.data.email)) {
        await sendKycCompletionEmail({
          email: job.data.email,
          kycSessionId: job.data.kycSessionId,
          status: 'FAILED',
          passed: false,
          reason: `Verification failed after multiple attempts. Please try again or contact support.`
        });
      } else {
        console.log(`[KYC Job] Client email suppressed (default address or toggle off) for session ${job.data.kycSessionId}`);
      }
    } catch (emailError) {
      console.error(`[KYC Job] Failed to send final failure email:`, emailError);
    }
  } catch (updateError) {
    console.error(`[KYC Job] Failed to update session after job failure:`, updateError);
  }
}

