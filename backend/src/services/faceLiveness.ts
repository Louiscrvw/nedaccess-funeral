/**
 * Face Liveness Service (AWS Best Practices)
 * 
 * Implements AWS Rekognition Face Liveness using proper SDK patterns
 */

import {
  CreateFaceLivenessSessionCommand,
  GetFaceLivenessSessionResultsCommand,
  type CreateFaceLivenessSessionCommandOutput,
  type GetFaceLivenessSessionResultsCommandOutput,
} from '@aws-sdk/client-rekognition';
import { getRekognition, getSTS, getRegion } from '../config/aws';
import { AssumeRoleCommand } from '@aws-sdk/client-sts';
import { env } from '../config/env';
import { retryWithBackoff, getAwsErrorMessage } from '../utils/awsErrorHandler';
import { compareFaceBytes } from './rekognition';
import { getAwsConfig, getLivenessExternalId } from './awsConfig';

export interface LivenessCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken: string;
  expiration: string;
}

export interface LivenessSessionResult {
  sessionId: string;
  region: string;
  credentials: LivenessCredentials;
}

export interface LivenessResult {
  status: 'SUCCEEDED' | 'FAILED' | 'IN_PROGRESS';
  confidence: number | null;
  statusMessage?: string;
  referenceImage?: Uint8Array;
  auditImages?: Uint8Array[];
}

export interface ComparisonResults {
  selfie?: {
    similarity: number;
    passed: boolean;
  };
  idFront?: {
    similarity: number;
    passed: boolean;
  };
  idBack?: {
    similarity: number;
    passed: boolean;
  };
}

/**
 * Face Liveness Service Class
 */
export class FaceLivenessService {
  /**
   * Create a new liveness session
   * 
   * @param userId - User ID for tracking
   * @returns Session ID, region, and credentials for frontend
   */
  async createSession(userId: string): Promise<LivenessSessionResult> {
    console.log(`[Face Liveness] Creating session for user ${userId}`);

    try {
      // Get region from aws_credentials table (authoritative source)
      const region = await getRegion();

      // Get credentials for session creation
      const creationCreds = await this.getCreationCredentials();

      // Create Rekognition client with creation credentials
      const { RekognitionClient } = await import('@aws-sdk/client-rekognition');
      const tempRekognition = new RekognitionClient({
        region,
        credentials: {
          accessKeyId: creationCreds.accessKeyId,
          secretAccessKey: creationCreds.secretAccessKey,
          sessionToken: creationCreds.sessionToken,
        },
      });

      // Create liveness session
      const result = await retryWithBackoff(
        async () => {
          return await tempRekognition.send(new CreateFaceLivenessSessionCommand({
            Settings: {
              AuditImagesLimit: 2,
            },
          }));
        },
        { maxAttempts: 3 }
      );

      if (!result.SessionId) {
        throw new Error('AWS did not return a SessionId');
      }

      const sessionId = result.SessionId;
      console.log(`✅ [Face Liveness] Session created: ${sessionId}`);

      // Get scoped credentials for frontend (session-specific)
      const sessionCreds = await this.getSessionCredentials(sessionId);

      return {
        sessionId,
        region,
        credentials: sessionCreds,
      };

    } catch (error: any) {
      console.error(`❌ [Face Liveness] Session creation failed:`, getAwsErrorMessage(error));
      throw new Error(`Failed to create liveness session: ${getAwsErrorMessage(error)}`);
    }
  }

  /**
   * Get liveness session results
   * 
   * @param sessionId - AWS Rekognition session ID
   * @returns Liveness result with confidence and images
   */
  async getSessionResults(sessionId: string): Promise<LivenessResult> {
    console.log(`[Face Liveness] Getting results for session ${sessionId}`);

    try {
      const rekognition = await getRekognition();

      const awsResponse = await retryWithBackoff(
        async () => {
          return await rekognition.send(new GetFaceLivenessSessionResultsCommand({
            SessionId: sessionId,
          }));
        },
        { maxAttempts: 3 }
      );

      // Extract results
      const status = awsResponse.Status as 'SUCCEEDED' | 'FAILED' | 'IN_PROGRESS' | undefined;
      const confidence = awsResponse.Confidence ?? null;
      const statusMessage = awsResponse.Status || 'Unknown';

      // Extract reference image if available
      let referenceImage: Uint8Array | undefined;
      if (awsResponse.ReferenceImage?.Bytes) {
        const bytes = awsResponse.ReferenceImage.Bytes;
        if (typeof bytes === 'string') {
          // Base64 encoded
          referenceImage = new Uint8Array(Buffer.from(bytes, 'base64'));
        } else {
          referenceImage = bytes;
        }
      }

      // Extract audit images if available
      const auditImages: Uint8Array[] = [];
      if (awsResponse.AuditImages) {
        for (const auditImage of awsResponse.AuditImages) {
          if (auditImage.Bytes) {
            const bytes = auditImage.Bytes;
            if (typeof bytes === 'string') {
              auditImages.push(new Uint8Array(Buffer.from(bytes, 'base64')));
            } else {
              auditImages.push(bytes);
            }
          }
        }
      }

      console.log(`✅ [Face Liveness] Results retrieved: status=${status}, confidence=${confidence}`);

      const result: LivenessResult = {
        status: status || 'FAILED',
        confidence,
        statusMessage,
        auditImages,
      };
      if (referenceImage !== undefined && referenceImage !== null) {
        result.referenceImage = referenceImage;
      }
      return result;

    } catch (error: any) {
      // Check for session not found
      if (error.name === 'SessionNotFoundException' || error.code === 'SessionNotFoundException') {
        console.error(`❌ [Face Liveness] Session ${sessionId} not found or expired`);
        throw new Error('Liveness session not found or expired');
      }

      console.error(`❌ [Face Liveness] Failed to get results:`, getAwsErrorMessage(error));
      throw new Error(`Failed to get liveness results: ${getAwsErrorMessage(error)}`);
    }
  }

  /**
   * Compare reference image against stored documents
   * 
   * @param kycSessionId - Internal KYC session ID
   * @param referenceImageBytes - Reference image from liveness check
   * @returns Comparison results for selfie, ID front, and ID back
   */
  async compareReferenceImage(
    kycSessionId: number,
    referenceImageBytes: Uint8Array
  ): Promise<ComparisonResults> {
    console.log(`[Face Liveness] Comparing reference image for KYC session ${kycSessionId}`);

    const results: ComparisonResults = {};

    try {
      const { kycSessions: QKycSessions, kycDocuments: QKycDocs } = await import('../queries');
      const sessions = await QKycSessions.getKycSessionWithUserId(kycSessionId);

      if (!sessions.length) {
        throw new Error(`KYC session ${kycSessionId} not found`);
      }

      const userId = sessions[0].user_id;

      // Save reference image as a permanent KYC document record
      try {
        await QKycDocs.insertLivenessReferenceImage({
          userId,
          kycSessionId,
          fileContent: Buffer.from(referenceImageBytes),
        });
        console.log(`✅ [Face Liveness] Reference image saved for user ${userId}`);
      } catch (saveErr: any) {
        console.error(`⚠️ [Face Liveness] Failed to save reference image (non-fatal):`, saveErr.message);
      }

      // Compare reference image against selfie-holding-ID (kyc_id_hold)
      // Use Uint8Array copies — compareFaceBytes zeroes both buffers after use for security,
      // so we must not reuse the same referenceImageBytes object across multiple calls.
      const idHoldRows = await QKycDocs.getIdHoldContentByUserId(userId);
      if (idHoldRows.length && idHoldRows[0]?.file_content) {
        const targetBytes = Buffer.from(idHoldRows[0].file_content);
        const comparison = await compareFaceBytes(
          new Uint8Array(referenceImageBytes),
          targetBytes,
          env.FACE_MATCH_THRESHOLD
        );
        results.selfie = {
          similarity: comparison.similarity,
          passed: comparison.passed,
        };
        await QKycSessions.insertSelfieComparison(
          kycSessionId,
          'liveness_reference',
          comparison.similarity,
          env.FACE_MATCH_THRESHOLD,
          comparison.passed
        );
        console.log(`✅ [Face Liveness] id_hold comparison: similarity=${comparison.similarity}%, passed=${comparison.passed}`);
      } else {
        console.warn(`⚠️ [Face Liveness] No kyc_id_hold document found for user ${userId}`);
      }

      // Compare reference image against ID front (kyc_id_front)
      const idFrontRows = await QKycDocs.getIdFrontContentByUserId(userId);
      if (idFrontRows.length && idFrontRows[0]?.file_content) {
        const targetBytes = Buffer.from(idFrontRows[0].file_content);
        const comparison = await compareFaceBytes(
          new Uint8Array(referenceImageBytes),
          targetBytes,
          env.FACE_MATCH_ID_THRESHOLD
        );
        results.idFront = {
          similarity: comparison.similarity,
          passed: comparison.passed,
        };
        await QKycSessions.insertSelfieComparison(
          kycSessionId,
          'id_front_liveness',
          comparison.similarity,
          env.FACE_MATCH_ID_THRESHOLD,
          comparison.passed
        );
        console.log(`✅ [Face Liveness] id_front comparison: similarity=${comparison.similarity}%, passed=${comparison.passed}`);
      } else {
        console.warn(`⚠️ [Face Liveness] No kyc_id_front document found for user ${userId}`);
      }

      return results;

    } catch (error: any) {
      console.error(`❌ [Face Liveness] Comparison failed:`, error.message);
      throw new Error(`Failed to compare reference image: ${error.message}`);
    }
  }

  /**
   * Save liveness verification results to the database
   * 
   * @param kycSessionId - Internal KYC session ID
   * @param awsSessionId - AWS Rekognition session ID
   * @param result - Liveness check result
   * @param comparisons - Face comparison results (optional)
   */
  async saveLivenessVerification(
    kycSessionId: number,
    awsSessionId: string | null,
    result: LivenessResult,
    comparisons?: ComparisonResults
  ): Promise<void> {
    console.log(`[Face Liveness] Saving liveness verification for KYC session ${kycSessionId}`);
    const { kycSessions: QKycSessions } = await import('../queries');

    try{
      const status = result.status;
      const confidence = result.confidence ?? 0; // Default to 0 if null
      const metadata = JSON.stringify({
        statusMessage: result.statusMessage,
        auditImageCount: result.auditImages?.length || 0,
      });

      const selfieSimilarity = comparisons?.selfie?.similarity || null;
      const idFrontSimilarity = comparisons?.idFront?.similarity || null;
      const verifiedAt = status === 'SUCCEEDED';

      // Check if verification record already exists
      const existing = await QKycSessions.checkLivenessVerificationExists(kycSessionId);

      if (existing.length > 0) {
        // Update existing record
        const updateParams: any = {
          kycSessionId,
          status,
          confidenceScore: confidence,
          confidenceThreshold: env.LIVENESS_CONFIDENCE_THRESHOLD,
          selfieSimilarity,
          idFrontSimilarity,
          metadata,
        };
        if (verifiedAt) updateParams.verifiedAt = verifiedAt;
        await QKycSessions.updateLivenessVerification(updateParams);
        console.log(`✅ [Face Liveness] Updated liveness verification record for session ${kycSessionId}`);
      } else {
        // Insert new record
        await QKycSessions.insertLivenessVerification({
          kycSessionId,
          awsSessionId: awsSessionId || '',
          status,
          confidenceScore: confidence,
          confidenceThreshold: env.LIVENESS_CONFIDENCE_THRESHOLD,
          selfieSimilarity,
          idFrontSimilarity,
          metadata,
          verifiedAt
        });
        console.log(`✅ [Face Liveness] Created liveness verification record for session ${kycSessionId}`);
      }
    } catch (error: any) {
      console.error(`❌ [Face Liveness] Failed to save verification:`, error.message);
      throw new Error(`Failed to save liveness verification: ${error.message}`);
    }
  }

  /**
   * Get liveness verification record for a KYC session
   * 
   * @param kycSessionId - Internal KYC session ID
   * @returns Liveness verification record or null if not found
   */
  async getLivenessVerification(kycSessionId: number): Promise<any | null> {
    const { kycSessions: QKycSessions } = await import('../queries');

    try {
      const rows = await QKycSessions.getLivenessVerificationBySessionId(kycSessionId);

      return rows.length > 0 ? rows[0] : null;
    } catch (error: any) {
      console.error(`❌ [Face Liveness] Failed to get verification:`, error.message);
      return null;
    }
  }

  /**
   * Get credentials for creating liveness sessions (backend-only)
   */
  private async getCreationCredentials(): Promise<LivenessCredentials> {
    // Try to get role ARN from database first, fallback to env
    const roleArn = await getAwsConfig('LIVENESS_STS_ROLE_ARN', env.LIVENESS_STS_ROLE_ARN);
    
    if (!roleArn) {
      throw new Error('LIVENESS_STS_ROLE_ARN not configured in database or environment variables');
    }

    try {
      const sts = await getSTS();
      const duration = env.LIVENESS_SESSION_DURATION_SECONDS;

      console.log(`[Face Liveness] Assuming role ${roleArn} for session creation`);
      const externalId = await getLivenessExternalId();

      const result = await retryWithBackoff(
        async () => {
          return await sts.send(new AssumeRoleCommand({
            RoleArn: roleArn,
            RoleSessionName: `liveness-backend-create-${Date.now()}`,
            DurationSeconds: duration,
            ...(externalId && { ExternalId: externalId }),
          }));
        },
        { maxAttempts: 3 }
      );

      if (!result.Credentials) {
        throw new Error('STS did not return credentials');
      }

      return {
        accessKeyId: result.Credentials.AccessKeyId!,
        secretAccessKey: result.Credentials.SecretAccessKey!,
        sessionToken: result.Credentials.SessionToken!,
        expiration: result.Credentials.Expiration!.toISOString(),
      };

    } catch (error: any) {
      console.error(`❌ [Face Liveness] AssumeRole (creation) failed:`, getAwsErrorMessage(error));
      throw new Error(`Failed to assume role for liveness: ${getAwsErrorMessage(error)}`);
    }
  }

  /**
   * Get scoped credentials for frontend (session-specific)
   */
  private async getSessionCredentials(sessionId: string): Promise<LivenessCredentials> {
    // Try to get role ARN from database first, fallback to env
    const roleArn = await getAwsConfig('LIVENESS_STS_ROLE_ARN', env.LIVENESS_STS_ROLE_ARN);
    
    if (!roleArn) {
      throw new Error('LIVENESS_STS_ROLE_ARN not configured in database or environment variables');
    }

    try {
      const sts = await getSTS();
      const duration = env.LIVENESS_SESSION_DURATION_SECONDS;

      // Scope down frontend credentials to StartFaceLivenessSession only.
      // Even if these credentials leak (XSS / devtools), the attacker can only
      // call StartFaceLivenessSession — not CompareFaces, SearchFaces, etc.
      const scopedPolicy = JSON.stringify({
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Action: 'rekognition:StartFaceLivenessSession',
            Resource: '*',
          },
        ],
      });
      const externalId = await getLivenessExternalId();

      const result = await retryWithBackoff(
        async () => {
          return await sts.send(new AssumeRoleCommand({
            RoleArn: roleArn,
            RoleSessionName: `liveness-${sessionId}`,
            DurationSeconds: duration,
            Policy: scopedPolicy,
            ...(externalId && { ExternalId: externalId }),
          }));
        },
        { maxAttempts: 3 }
      );

      if (!result.Credentials) {
        throw new Error('STS did not return credentials');
      }

      return {
        accessKeyId: result.Credentials.AccessKeyId!,
        secretAccessKey: result.Credentials.SecretAccessKey!,
        sessionToken: result.Credentials.SessionToken!,
        expiration: result.Credentials.Expiration!.toISOString(),
      };

    } catch (error: any) {
      console.error(`❌ [Face Liveness] AssumeRole (session) failed:`, getAwsErrorMessage(error));
      throw new Error(`Failed to assume role for session: ${getAwsErrorMessage(error)}`);
    }
  }
}

// Export singleton instance
export const faceLivenessService = new FaceLivenessService();

