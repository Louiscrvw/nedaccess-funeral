import { Router } from 'express';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { requireAuth } from '../middleware/auth';
import { requireMobileKycAuth } from '../middleware/mobileKycAuth';
import { mobileHandoff as QMobileHandoff } from '../queries';
import { env } from '../config/env';
import { logger } from '../utils/logger';
import { audit } from '../services/audit';

const router = Router();

const HANDOFF_TTL_MS = 15 * 60 * 1000; // 15 minutes
const MAX_PIN_ATTEMPTS = 3;
const MOBILE_JWT_EXPIRY = '15m';
const MOBILE_JWT_AUDIENCE = 'mobile_kyc';

// POST /kyc/mobile-handoff/create
// Authenticated (desktop user). Creates a short-lived token + PIN for the mobile handoff.
router.post('/kyc/mobile-handoff/create', requireAuth, async (req, res) => {
  try {
    const userId = String(req.user!.id);
    const { kycSessionId } = req.body as { kycSessionId: number };

    if (!kycSessionId) {
      return res.status(400).json({ error: 'kycSessionId_required' });
    }

    // Enforce 1 active token per user
    const existing = await QMobileHandoff.getActiveHandoffForUser(userId);
    if (existing.length > 0) {
      return res.status(409).json({ error: 'active_handoff_exists', message: 'A handoff session is already active. Please wait for it to expire or complete it.' });
    }

    const token = crypto.randomBytes(32).toString('hex');
    const pin = Math.floor(1000 + Math.random() * 9000).toString();
    const expiresAt = new Date(Date.now() + HANDOFF_TTL_MS);

    await QMobileHandoff.createHandoffToken({ userId, kycSessionId, token, pin, expiresAt });

    const frontendUrl = env.FRONTEND_URL || env.FRONTEND_ORIGIN || 'https://nedaccess.today-ww.net';
    const url = `${frontendUrl}/mobile-kyc?token=${token}`;

    await audit({
      actorId: userId,
      action: 'kyc.mobile_handoff.created',
      resourceType: 'kyc_session',
      resourceId: String(kycSessionId),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || (req.ip ?? null),
      meta: { expiresAt: expiresAt.toISOString() },
    });

    return res.status(201).json({ token, pin, url, expiresAt });
  } catch (err) {
    logger.error('Failed to create mobile handoff token', { error: err });
    return res.status(500).json({ error: 'handoff_create_failed' });
  }
});

// POST /kyc/mobile-handoff/authenticate
// Unauthenticated. Mobile device exchanges token + PIN for a scoped session cookie.
router.post('/kyc/mobile-handoff/authenticate', async (req, res) => {
  try {
    const { token, pin } = req.body as { token: string; pin: string };

    if (!token || !pin) {
      return res.status(400).json({ error: 'token_and_pin_required' });
    }

    const rows = await QMobileHandoff.getHandoffToken(token);
    if (!rows.length) {
      return res.status(404).json({ error: 'token_not_found' });
    }

    const row = rows[0];

    if (row.status !== 'PENDING') {
      return res.status(400).json({ error: 'token_already_used', status: row.status });
    }

    if (new Date(row.expires_at) < new Date()) {
      await QMobileHandoff.markHandoffExpired(token);
      return res.status(400).json({ error: 'token_expired' });
    }

    if (row.pin_attempts >= MAX_PIN_ATTEMPTS) {
      await QMobileHandoff.markHandoffExpired(token);
      return res.status(429).json({ error: 'too_many_attempts', message: 'Token locked after too many incorrect PIN attempts.' });
    }

    // Increment attempts before checking PIN (prevents timing attacks leaking attempt count)
    const afterIncrement = await QMobileHandoff.incrementPinAttempts(token);
    const newAttempts = afterIncrement[0]?.pin_attempts ?? row.pin_attempts + 1;

    if (pin !== String(row.pin)) {
      const remaining = MAX_PIN_ATTEMPTS - newAttempts;
      if (remaining <= 0) {
        await QMobileHandoff.markHandoffExpired(token);
        return res.status(429).json({ error: 'too_many_attempts', message: 'Token locked after too many incorrect PIN attempts.' });
      }
      return res.status(400).json({ error: 'invalid_pin', attemptsRemaining: remaining });
    }

    // PIN correct — atomically mark as authenticated
    await QMobileHandoff.markHandoffAuthenticated(token);

    const kycSessionId = Number(row.kyc_session_id);
    const userId = String(row.user_id);

    // Issue a scoped JWT (audience: mobile_kyc) as httpOnly cookie
    const mobileToken = jwt.sign(
      { sub: userId, kycSessionId, scope: MOBILE_JWT_AUDIENCE },
      env.JWT_SECRET,
      { expiresIn: MOBILE_JWT_EXPIRY, audience: MOBILE_JWT_AUDIENCE } as any
    );

    const cookieOptions = {
      httpOnly: true,
      secure: env.NODE_ENV === 'production',
      sameSite: 'lax' as const,
      path: '/',
      maxAge: HANDOFF_TTL_MS,
    };

    res.cookie('mobile_kyc_access', mobileToken, cookieOptions);

    await audit({
      actorId: userId,
      action: 'kyc.mobile_handoff.authenticated',
      resourceType: 'kyc_session',
      resourceId: String(kycSessionId),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || (req.ip ?? null),
      meta: {},
    });

    return res.status(200).json({ ok: true, kycSessionId, userId });
  } catch (err) {
    logger.error('Failed to authenticate mobile handoff token', { error: err });
    return res.status(500).json({ error: 'handoff_auth_failed' });
  }
});

// GET /kyc/mobile-handoff/:token/status
// Authenticated (desktop user polls this to know when mobile is done).
router.get('/kyc/mobile-handoff/:token/status', requireAuth, async (req, res) => {
  try {
    const token = req.params.token as string;
    const rows = await QMobileHandoff.getHandoffToken(token);

    if (!rows.length) {
      return res.status(404).json({ error: 'token_not_found' });
    }

    const row = rows[0];

    // Verify the polling user owns this token
    if (String(row.user_id) !== String(req.user!.id)) {
      return res.status(403).json({ error: 'forbidden' });
    }

    let status = row.status as string;

    // Auto-expire if past expiry
    if (status === 'PENDING' || status === 'AUTHENTICATED') {
      if (new Date(row.expires_at) < new Date()) {
        await QMobileHandoff.markHandoffExpired(token);
        status = 'EXPIRED';
      }
    }

    return res.status(200).json({ status, expiresAt: row.expires_at });
  } catch (err) {
    logger.error('Failed to get mobile handoff status', { error: err });
    return res.status(500).json({ error: 'handoff_status_failed' });
  }
});

// POST /kyc/mobile-handoff/:token/complete
// Mobile device calls this after all photos + liveness are done.
router.post('/kyc/mobile-handoff/:token/complete', requireMobileKycAuth, async (req, res) => {
  try {
    const token = req.params.token as string;
    const rows = await QMobileHandoff.getHandoffToken(token);

    if (!rows.length) {
      return res.status(404).json({ error: 'token_not_found' });
    }

    const row = rows[0];

    // Ensure the mobile JWT belongs to this token's session
    const mobileUserId = String((req as any).mobileUserId);
    if (String(row.user_id) !== mobileUserId) {
      return res.status(403).json({ error: 'forbidden' });
    }

    if (row.status !== 'AUTHENTICATED') {
      return res.status(400).json({ error: 'token_not_authenticated', status: row.status });
    }

    await QMobileHandoff.markHandoffCompleted(token);

    // Clear the mobile session cookie
    res.clearCookie('mobile_kyc_access', { httpOnly: true, path: '/' });

    await audit({
      actorId: mobileUserId,
      action: 'kyc.mobile_handoff.completed',
      resourceType: 'kyc_session',
      resourceId: String(row.kyc_session_id),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || (req.ip ?? null),
      meta: {},
    });

    return res.status(200).json({ ok: true });
  } catch (err) {
    logger.error('Failed to complete mobile handoff', { error: err });
    return res.status(500).json({ error: 'handoff_complete_failed' });
  }
});

export default router;
