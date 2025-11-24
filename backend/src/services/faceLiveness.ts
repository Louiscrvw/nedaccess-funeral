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
import { getRekognition, getSTS } from '../config/aws';
import { AssumeRoleCommand } from '@aws-sdk/client-sts';
import { env } from '../config/env';
import { retryWithBackoff, getAwsErrorMessage } from '../utils/awsErrorHandler';
import { compareFaceBytesToLocal } from './rekognition';
import { AppDataSource } from '../config/typeorm.ops';
import { decryptPath } from './paths';
import { getAwsConfig } from './awsConfig';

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
      // Get credentials for session creation
      const creationCreds = await this.getCreationCredentials();

      // Create Rekognition client with creation credentials
      const { RekognitionClient } = await import('@aws-sdk/client-rekognition');
      const tempRekognition = new RekognitionClient({
        region: env.AWS_REGION,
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
        region: env.AWS_REGION,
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

    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    const results: ComparisonResults = {};

    try {
      // Get user ID from KYC session
      const sessions = await AppDataSource.query(
        'SELECT TOP 1 user_id FROM kyc_sessions WHERE id=@0',
        [kycSessionId]
      );

      if (!sessions.length) {
        throw new Error(`KYC session ${kycSessionId} not found`);
      }

      const userId = sessions[0].user_id;

      // Compare against selfie
      const selfie = await AppDataSource.query(
        `SELECT TOP 1 file_path FROM kyc_documents WHERE user_id=@0 AND doc_key='kyc_selfie' ORDER BY created_at DESC`,
        [userId]
      );

      if (selfie.length) {
        const selfiePath = decryptPath(selfie[0].file_path);
        const comparison = await compareFaceBytesToLocal(
          referenceImageBytes,
          selfiePath,
          env.FACE_MATCH_THRESHOLD
        );

        results.selfie = {
          similarity: comparison.similarity,
          passed: comparison.passed,
        };

        // Store comparison result
        await AppDataSource.query(
          `INSERT INTO selfie_comparisons (kyc_session_id, compared_to, similarity, threshold, passed)
           VALUES (@0, 'liveness_reference', @1, @2, @3)`,
          [kycSessionId, comparison.similarity, env.FACE_MATCH_THRESHOLD, comparison.passed ? 1 : 0]
        );

        console.log(`✅ [Face Liveness] Selfie comparison: similarity=${comparison.similarity}%, passed=${comparison.passed}`);
      }

      // Compare against ID front
      const idFront = await AppDataSource.query(
        `SELECT TOP 1 kd.file_path
         FROM kyc_sessions ks
         JOIN kyc_documents kd ON kd.id = ks.id_front_doc_id
         WHERE ks.id=@0`,
        [kycSessionId]
      );

      if (idFront.length) {
        const idFrontPath = decryptPath(idFront[0].file_path);
        const comparison = await compareFaceBytesToLocal(
          referenceImageBytes,
          idFrontPath,
          env.FACE_MATCH_ID_THRESHOLD
        );

        results.idFront = {
          similarity: comparison.similarity,
          passed: comparison.passed,
        };

        // Store comparison result
        await AppDataSource.query(
          `INSERT INTO selfie_comparisons (kyc_session_id, compared_to, similarity, threshold, passed)
           VALUES (@0, 'id_front_liveness', @1, @2, @3)`,
          [kycSessionId, comparison.similarity, env.FACE_MATCH_ID_THRESHOLD, comparison.passed ? 1 : 0]
        );

        console.log(`✅ [Face Liveness] ID front comparison: similarity=${comparison.similarity}%, passed=${comparison.passed}`);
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

    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    try {
      const status = result.status;
      const confidence = result.confidence;
      const metadata = JSON.stringify({
        statusMessage: result.statusMessage,
        auditImageCount: result.auditImages?.length || 0,
      });

      const selfieSimilarity = comparisons?.selfie?.similarity || null;
      const idFrontSimilarity = comparisons?.idFront?.similarity || null;
      const verifiedAt = status === 'SUCCEEDED' ? 'GETUTCDATE()' : null;

      // Check if verification record already exists
      const existing = await AppDataSource.query(
        'SELECT TOP 1 id FROM liveness_verifications WHERE kyc_session_id=@0',
        [kycSessionId]
      );

      if (existing.length > 0) {
        // Update existing record
        await AppDataSource.query(
          `UPDATE liveness_verifications
           SET status=@0, confidence_score=@1, confidence_threshold=@2,
               selfie_similarity=@3, id_front_similarity=@4,
               liveness_metadata=@5, ${verifiedAt ? 'verified_at=GETUTCDATE(),' : ''}
               updated_at=GETUTCDATE()
           WHERE kyc_session_id=@6`,
          [
            status,
            confidence,
            env.LIVENESS_CONFIDENCE_THRESHOLD,
            selfieSimilarity,
            idFrontSimilarity,
            metadata,
            kycSessionId,
          ]
        );
        console.log(`✅ [Face Liveness] Updated liveness verification record for session ${kycSessionId}`);
      } else {
        // Insert new record
        await AppDataSource.query(
          `INSERT INTO liveness_verifications
           (kyc_session_id, aws_session_id, status, confidence_score, confidence_threshold,
            selfie_similarity, id_front_similarity, liveness_metadata, verified_at)
           VALUES (@0, @1, @2, @3, @4, @5, @6, @7, ${verifiedAt || 'NULL'})`,
          [
            kycSessionId,
            awsSessionId,
            status,
            confidence,
            env.LIVENESS_CONFIDENCE_THRESHOLD,
            selfieSimilarity,
            idFrontSimilarity,
            metadata,
          ]
        );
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
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    try {
      const rows = await AppDataSource.query(
        'SELECT TOP 1 * FROM liveness_verifications WHERE kyc_session_id=@0',
        [kycSessionId]
      );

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

      const result = await retryWithBackoff(
        async () => {
          return await sts.send(new AssumeRoleCommand({
            RoleArn: roleArn,
            RoleSessionName: `liveness-backend-create-${Date.now()}`,
            DurationSeconds: duration,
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

      const result = await retryWithBackoff(
        async () => {
          return await sts.send(new AssumeRoleCommand({
            RoleArn: roleArn,
            RoleSessionName: `liveness-${sessionId}`,
            DurationSeconds: duration,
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

