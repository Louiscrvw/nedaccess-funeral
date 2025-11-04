import { Router } from 'express';
import { requireAuth, requireOwnerOrRole } from '../middleware/auth';
import { AppDataSource } from '../config/typeorm.ops';
import { getRekognition } from '../config/aws'; // Fixed: use async getter
import { CreateFaceLivenessSessionCommand, GetFaceLivenessSessionResultsCommand } from '@aws-sdk/client-rekognition';
import { env } from '../config/env';
import { audit } from '../services/audit';
import { faceLivenessService } from '../services/faceLiveness'; // New service
import { compareFaceBytesToLocal } from '../services/rekognition';
import { decryptPath } from '../services/paths';

const router = Router();

router.post('/kyc/liveness/start', requireAuth, async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const userId = String(req.user!.id);

    if (env.BYPASS_LIVELINESS) {
      // Create a synthetic session record marked as PASSED
      const result = await AppDataSource.query(
        `INSERT INTO kyc_sessions (user_id, session_id, kind, status, expires_at) OUTPUT INSERTED.id
         VALUES (@0, @1, 'LIVENESS', 'PASSED', DATEADD(MINUTE, 30, GETUTCDATE()))`,
        [userId, `bypass-${Date.now()}`]
      );
      const kycSessionId = Number(result[0]?.id);

      // Create liveness verification record (bypass mode)
      await AppDataSource.query(
        `INSERT INTO liveness_verifications (kyc_session_id, status, confidence_score, confidence_threshold, verified_at)
         VALUES (@0, 'SUCCEEDED', 100.0, @1, GETUTCDATE())`,
        [kycSessionId, env.LIVENESS_CONFIDENCE_THRESHOLD]
      );

      await audit({
        actorId: req.user!.id,
        action: 'kyc.liveness.bypass',
        resourceType: 'user',
        resourceId: userId,
        applicationId: null,
        ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
        meta: { kycSessionId, bypass: true },
      });
      return res.status(201).json({
        kycSessionId,
        awsSessionId: null,
        region: env.AWS_REGION,
        credentials: null,
        reused: false,
      });
    }

    // Use new Face Liveness Service (AWS best practices)
    let livenessResult;
    try {
      livenessResult = await faceLivenessService.createSession(userId);
    } catch (awsError: any) {
      console.error('❌ AWS CreateFaceLivenessSession failed:', awsError.message);
      return res.status(500).json({ 
        error: 'aws_session_creation_failed',
        details: awsError.message 
      });
    }
    
    const awsSessionId = livenessResult.sessionId;
    console.log(`✅ AWS SessionId received: ${awsSessionId}`);

    // Create new KYC session for liveliness
    const result = await AppDataSource.query(
      `INSERT INTO kyc_sessions (user_id, session_id, kind, status, expires_at) OUTPUT INSERTED.id
       VALUES (@0, @1, 'LIVENESS', 'CREATED', DATEADD(MINUTE, 30, GETUTCDATE()))`,
      [userId, awsSessionId]
    );
    const kycSessionId = Number(result[0]?.id);
    
    // Create initial liveness verification record
    await AppDataSource.query(
      `INSERT INTO liveness_verifications (kyc_session_id, aws_session_id, status, confidence_threshold)
       VALUES (@0, @1, 'IN_PROGRESS', @2)`,
      [kycSessionId, awsSessionId, env.LIVENESS_CONFIDENCE_THRESHOLD]
    );

    // Log session creation for debugging
    console.log(`🆕 Created new liveliness session: KYC=${kycSessionId}, AWS=${awsSessionId}`);

    await audit({
      actorId: req.user!.id,
      action: 'kyc.liveness.start',
      resourceType: 'user',
      resourceId: userId,
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { kycSessionId, awsSessionId, mode: 'rekognition', reused: false },
    });

    return res.status(201).json({ 
      kycSessionId, 
      awsSessionId, 
      region: livenessResult.region, 
      credentials: livenessResult.credentials,
      reused: false
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'kyc_start_failed' });
  }
});

// Get liveliness results for a user's session
router.get('/kyc/liveness/:kycSessionId/result', requireAuth, async (req, res) => {
  const { kycSessionId } = req.params as { kycSessionId: string };
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const rows = await AppDataSource.query('SELECT TOP 1 * FROM kyc_sessions WHERE id=@0 AND user_id=@1 AND kind=\'LIVENESS\'', [kycSessionId, req.user!.id]);
    if (!rows.length) return res.status(404).json({ error: 'session_not_found' });
    const kycRow = rows[0];

    if (env.BYPASS_LIVELINESS) {
      // Immediately return a PASSED result when bypassing
      await audit({
        actorId: req.user!.id,
        action: 'kyc.liveness.result.bypass',
        resourceType: 'user',
        resourceId: String(req.user!.id),
        applicationId: null,
        ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
        meta: { kycSessionId, bypass: true },
      });
      return res.json({
        status: 'PASSED',
        liveness: { status: 'SUCCEEDED', confidence: 100, threshold: env.LIVENESS_PASS_THRESHOLD },
        similaritySelfie: null,
        similarityIdFront: null,
      });
    }

    // Query AWS for final result using new service
    let livenessResult;
    try {
      livenessResult = await faceLivenessService.getSessionResults(kycRow.session_id);
    } catch (error: any) {
      if (error.message?.includes('not found or expired')) {
        // AWS session expired or was never started
        await AppDataSource.query('UPDATE kyc_sessions SET status=@0, updated_at=GETUTCDATE() WHERE id=@1', ['FAILED', kycRow.id]);
        
        // Update liveness verification record
        await AppDataSource.query(
          `UPDATE liveness_verifications SET status='EXPIRED', updated_at=GETUTCDATE() WHERE kyc_session_id=@0`,
          [kycRow.id]
        );
        
        await audit({
          actorId: req.user!.id,
          action: 'kyc.liveness.session_expired',
          resourceType: 'user',
          resourceId: String(req.user!.id),
          applicationId: null,
          ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
          meta: { kycSessionId, awsSessionId: kycRow.session_id, error: 'SessionNotFoundException' },
        });
        
        return res.status(410).json({ 
          error: 'session_expired',
          message: 'Liveliness session has expired. Please start a new session.',
          status: 'FAILED'
        });
      }
      throw error; // Re-throw other errors
    }
    const { config } = await import('../config/config');
    if (config.kyc.debug) {
      // eslint-disable-next-line no-console
      console.log('[KYC_DEBUG] Liveness Results:', JSON.stringify(livenessResult, null, 2));
    }
    
    const confidence = livenessResult.confidence;
    const statusRaw = livenessResult.status;
    const passed = statusRaw === 'SUCCEEDED' && typeof confidence === 'number' && confidence >= env.LIVENESS_CONFIDENCE_THRESHOLD;

    // Optional selfie comparison using reference frame
    let similaritySelfie: number | null = null;
    let similarityIdFront: number | null = null;
    let comparisonResults;
    
    if (passed && livenessResult.referenceImage) {
      try {
        comparisonResults = await faceLivenessService.compareReferenceImage(
          kycRow.id,
          livenessResult.referenceImage
        );

        if (comparisonResults.selfie) {
          similaritySelfie = comparisonResults.selfie.similarity;
        }

        if (comparisonResults.idFront) {
          similarityIdFront = comparisonResults.idFront.similarity;
        }
      } catch (compError: any) {
        console.error('[Liveness] Face comparison failed:', compError.message);
        // Don't fail the whole request if comparison fails
      }
    }

    const finalStatus = passed ? 'PASSED' : (statusRaw === 'FAILED' ? 'FAILED' : 'PROCESSING');
    await AppDataSource.query('UPDATE kyc_sessions SET status=@0, updated_at=GETUTCDATE() WHERE id=@1', [finalStatus, kycRow.id]);

    // Save liveness verification results to normalized table
    try {
      await faceLivenessService.saveLivenessVerification(
        kycRow.id,
        kycRow.session_id,
        livenessResult,
        comparisonResults
      );
    } catch (saveError: any) {
      console.error('[Liveness] Failed to save verification:', saveError.message);
      // Don't fail the request if saving fails
    }

    await audit({
      actorId: req.user!.id,
      action: 'kyc.liveness.result',
      resourceType: 'user',
      resourceId: String(req.user!.id),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { kycSessionId, awsSessionId: kycRow.session_id, status: finalStatus, confidence, similaritySelfie, similarityIdFront },
    });

    return res.json({
      status: finalStatus,
      liveness: { status: statusRaw, confidence, threshold: env.LIVENESS_CONFIDENCE_THRESHOLD },
      similaritySelfie,
      similarityIdFront,
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'kyc_result_failed' });
  }
});

export default router;


