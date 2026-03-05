import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { 
	kycSessions as QKycSessions,
	kycDocuments as QKycDocs,
	livenessVerifications as QLivenessVerifications
} from '../queries';
import { env } from '../config/env';
import { audit } from '../services/audit';
import { faceLivenessService } from '../services/faceLiveness';
import { getAwsConfig } from '../services/awsConfig';
import { compareFaceBytes } from '../services/rekognition';

const router = Router();

// In-flight deduplication per user (prevents double-session creation on fast re-renders)
const inFlightRequests = new Map<string, { promise: Promise<any>, timestamp: number }>();

setInterval(() => {
  const now = Date.now();
  for (const [userId, data] of inFlightRequests.entries()) {
    if (now - data.timestamp > 30000) {
      inFlightRequests.delete(userId);
    }
  }
}, 300000);

router.post('/kyc/liveness/start', requireAuth, async (req, res) => {
  try {
    const userId = String(req.user!.id);
    const now = Date.now();

    // Check for in-flight request (deduplication)
    const inFlight = inFlightRequests.get(userId);
    if (inFlight && (now - inFlight.timestamp) < 10000) {
      try {
        const result = await inFlight.promise;
        return res.status(201).json(result);
      } catch {
        inFlightRequests.delete(userId);
      }
    }

    const bypassLiveness = await getAwsConfig('BYPASS_LIVELINESS', env.BYPASS_LIVELINESS);
    const confidenceThreshold = await getAwsConfig('LIVENESS_CONFIDENCE_THRESHOLD', env.LIVENESS_CONFIDENCE_THRESHOLD);

    if (bypassLiveness) {
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
      const result = await QKycSessions.insertKycSessionForLiveness({
        userId,
        sessionId: `bypass-${Date.now()}`,
        status: 'PASSED',
        expiresAt
      });
      const kycSessionId = Number(result[0]?.id);

      await QLivenessVerifications.insertLivenessVerificationBypass({
        kycSessionId,
        confidenceScore: 100.0,
        confidenceThreshold
      });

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
        sessionId: null,
        region: env.AWS_REGION,
        credentials: null,
        reused: false,
      });
    }

    const requestPromise = (async () => {
      let livenessResult;
      try {
        livenessResult = await faceLivenessService.createSession(userId);
      } catch (awsError: any) {
        // eslint-disable-next-line no-console
        console.error(`[Liveness] AWS CreateFaceLivenessSession failed for user ${userId}:`, awsError.message);
        throw new Error('aws_session_creation_failed');
      }
      
      const sessionId = livenessResult.sessionId;

      const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
      const result = await QKycSessions.insertKycSessionForLiveness({
        userId,
        sessionId,
        status: 'CREATED',
        expiresAt
      });
      const kycSessionId = Number(result[0]?.id);
      
      await QLivenessVerifications.insertLivenessVerification({
        kycSessionId,
        awsSessionId: sessionId,
        confidenceThreshold
      });

      await audit({
        actorId: req.user!.id,
        action: 'kyc.liveness.start',
        resourceType: 'user',
        resourceId: userId,
        applicationId: null,
        ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
        meta: { kycSessionId, awsSessionId: sessionId, mode: 'rekognition' },
      });

      return { 
        kycSessionId, 
        sessionId,
        region: livenessResult.region, 
        credentials: livenessResult.credentials,
        reused: false
      };
    })();
    
    inFlightRequests.set(userId, { promise: requestPromise, timestamp: now });
    
    try {
      const responseData = await requestPromise;
      return res.status(201).json(responseData);
    } catch (error: any) {
      if (error.message === 'aws_session_creation_failed') {
        return res.status(500).json({ 
          error: 'aws_session_creation_failed',
          message: 'Failed to initialize face verification. Please try again.'
        });
      }
      throw error;
    } finally {
      inFlightRequests.delete(userId);
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'kyc_start_failed' });
  }
});

router.get('/kyc/liveness/:kycSessionId/result', requireAuth, async (req, res) => {
  const { kycSessionId } = req.params as { kycSessionId: string };
  try {
    const rowsResult = await QKycSessions.getKycSessionByIdAndUserId(kycSessionId, req.user!.id);
    const rows = rowsResult || [];
    if (!rows.length) return res.status(404).json({ error: 'session_not_found' });
    const kycRow = rows[0];

    const bypassLiveness = await getAwsConfig('BYPASS_LIVELINESS', env.BYPASS_LIVELINESS);
    const confidenceThreshold = await getAwsConfig('LIVENESS_CONFIDENCE_THRESHOLD', env.LIVENESS_CONFIDENCE_THRESHOLD);

    if (bypassLiveness) {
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

    let livenessResult;
    try {
      livenessResult = await faceLivenessService.getSessionResults(kycRow.session_id);
    } catch (error: any) {
      if (error.message?.includes('not found or expired')) {
        await QKycSessions.updateKycSessionStatusSimple(kycRow.id, 'FAILED');
        await QLivenessVerifications.updateLivenessVerificationExpired(kycRow.id);
        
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
          message: 'Liveness session has expired. Please start a new session.',
          status: 'FAILED'
        });
      }
      throw error;
    }

    const confidence = livenessResult.confidence;
    const statusRaw = livenessResult.status;
    const passed = statusRaw === 'SUCCEEDED' && typeof confidence === 'number' && confidence >= confidenceThreshold;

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
        // eslint-disable-next-line no-console
        console.error('[Liveness] Face comparison failed:', compError.message);
      }
    }

    const finalStatus = passed ? 'PASSED' : (statusRaw === 'FAILED' ? 'FAILED' : 'PROCESSING');
    await QKycSessions.updateKycSessionStatusSimple(kycRow.id, finalStatus);

    try {
      await faceLivenessService.saveLivenessVerification(
        kycRow.id,
        kycRow.session_id,
        livenessResult,
        comparisonResults
      );
    } catch (saveError: any) {
      // eslint-disable-next-line no-console
      console.error('[Liveness] Failed to save verification:', saveError.message);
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
      liveness: { status: statusRaw, confidence, threshold: confidenceThreshold },
      similaritySelfie,
      similarityIdFront,
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'kyc_result_failed' });
  }
});

/**
 * POST /kyc/sessions/:kycSessionId/precompute-face-match
 *
 * Fire-and-forget endpoint called immediately after liveness passes.
 * Runs selfie vs id_front and selfie vs id_hold comparisons from DB file_content
 * while the user fills in their identity details, so processIdentity can reuse
 * the cached results instead of re-running Rekognition at submit time.
 *
 * Returns 202 immediately; work runs in background.
 * Idempotent: if valid cached results already exist for the current doc IDs, does nothing.
 */
router.post('/kyc/sessions/:kycSessionId/precompute-face-match', requireAuth, async (req, res) => {
  const kycSessionId = Number(req.params.kycSessionId);
  if (isNaN(kycSessionId)) {
    return res.status(400).json({ error: 'invalid_session_id' });
  }

  // Respond immediately — caller must not await this
  res.status(202).json({ ok: true });

  // Run comparisons in background (errors are logged but not surfaced to caller)
  setImmediate(async () => {
    try {
      // Get session to confirm ownership and get document IDs
      const sessionRows = await QKycSessions.getKycSessionWithDocuments(kycSessionId);
      if (!sessionRows.length) {
        console.warn(`[Precompute] Session ${kycSessionId} not found — skipping`);
        return;
      }
      const session = sessionRows[0];
      if (Number(session.user_id) !== Number(req.user!.id)) {
        console.warn(`[Precompute] Session ${kycSessionId} ownership mismatch — skipping`);
        return;
      }

      const selfieDocId = session.selfie_doc_id;
      const idFrontDocId = session.id_front_doc_id;
      const idHoldDocId = session.id_hold_doc_id;

      if (!selfieDocId || !idFrontDocId || !idHoldDocId) {
        console.warn(`[Precompute] Session ${kycSessionId} missing document IDs — skipping`);
        return;
      }

      // Fetch document content for all three
      const docIds = [selfieDocId, idFrontDocId, idHoldDocId];
      const docRows = await QKycDocs.getKycDocumentsByIds(docIds);
      const getDoc = (id: number) => docRows.find((r: any) => Number(r.id) === Number(id));

      const selfieDoc = getDoc(selfieDocId);
      const idFrontDoc = getDoc(idFrontDocId);
      const idHoldDoc = getDoc(idHoldDocId);

      if (!selfieDoc?.file_content || !idFrontDoc?.file_content || !idHoldDoc?.file_content) {
        console.warn(`[Precompute] Session ${kycSessionId} has documents with missing file_content — skipping`);
        return;
      }

      const selfieBytes = Buffer.from(selfieDoc.file_content);
      const idFrontBytes = Buffer.from(idFrontDoc.file_content);
      const idHoldBytes = Buffer.from(idHoldDoc.file_content);
      const threshold = env.FACE_MATCH_THRESHOLD;

      // Check if valid cached results already exist for these exact doc IDs
      const [cachedFront, cachedHold] = await Promise.all([
        QKycSessions.getCachedSelfieComparison(kycSessionId, 'id_front', selfieDocId, idFrontDocId),
        QKycSessions.getCachedSelfieComparison(kycSessionId, 'id_hold', selfieDocId, idHoldDocId),
      ]);

      const tasks: Promise<void>[] = [];

      if (!cachedFront.length) {
        tasks.push((async () => {
          const result = await compareFaceBytes(selfieBytes, idFrontBytes, threshold);
          await QKycSessions.insertSelfieComparisonWithDocIds(
            kycSessionId, 'id_front', result.similarity, threshold, result.passed,
            selfieDocId, idFrontDocId
          );
          console.log(`[Precompute] id_front: ${result.similarity.toFixed(1)}% (session ${kycSessionId})`);
        })());
      }

      if (!cachedHold.length) {
        tasks.push((async () => {
          const result = await compareFaceBytes(selfieBytes, idHoldBytes, threshold);
          await QKycSessions.insertSelfieComparisonWithDocIds(
            kycSessionId, 'id_hold', result.similarity, threshold, result.passed,
            selfieDocId, idHoldDocId
          );
          console.log(`[Precompute] id_hold: ${result.similarity.toFixed(1)}% (session ${kycSessionId})`);
        })());
      }

      if (tasks.length > 0) {
        await Promise.all(tasks);
        console.log(`✅ [Precompute] Face comparisons cached for session ${kycSessionId}`);
      } else {
        console.log(`[Precompute] Already cached for session ${kycSessionId}`);
      }
    } catch (err: any) {
      // Non-fatal: processIdentity will re-run comparisons at submit time
      console.error(`⚠️ [Precompute] Failed for session ${kycSessionId}:`, err.message);
    }
  });
});

export default router;
