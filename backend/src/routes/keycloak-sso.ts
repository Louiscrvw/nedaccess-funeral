import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../config/env';
import { logger } from '../utils/logger';
import { audit } from '../services/audit';
import { getIntegrationConfig } from '../services/integrationConfig';
import { signAccessToken, signRefreshToken, parseJwtExpirationToMs } from '../services/jwt';
import { buildPermissionClaimsForSSO } from '../services/ssoPermissions';
import {
  verifyKeycloakToken,
  findOrCreateUser,
  generateSSOCode,
  consumeSSOCode,
} from '../services/KeycloakSSOService';
import { users as QUsers } from '../queries';
import { checkProfileCompleteness } from '../services/profileCompletenessService';
import { updateLastLogin } from '../services/otpService';

const router = Router();

// Rate limiter: 10 SSO initiations per minute per IP
const ssoRateLimiter = rateLimit({
  windowMs: 60_000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many SSO requests. Please try again shortly.' },
});

// Redirect destination allowlist — only these paths are valid SSO landing targets
const ALLOWED_REDIRECTS = [
  /^\/$/,
  /^\/dashboard$/,
  /^\/products$/,
  /^\/applications\/submitted$/,
  /^\/applications\/[^/]+\/submitted$/,
  /^\/applications\/[^/]+\/(submitted|approved|declined|pending|processing)$/,
];

function sanitizeRedirect(raw: unknown): string {
  const path = String(raw || '/dashboard').slice(0, 500);
  return ALLOWED_REDIRECTS.some((p) => p.test(path)) ? path : '/dashboard';
}

// ─── POST /auth/keycloak-sso ──────────────────────────────────────────────────
// Called by the PayToday mobile app. Verifies the Keycloak token, resolves the
// local user, generates a 60-second one-time code, and returns a redirect URL.
router.post('/auth/keycloak-sso', ssoRateLimiter, async (req, res) => {
  const clientIp = (req.headers['x-forwarded-for'] as string) || req.ip || 'unknown';

  try {
    // 1. Validate the shared app key
    const appKey = await getIntegrationConfig('keycloak_sso_app_key', env.KEYCLOAK_SSO_APP_KEY);
    const providedKey = req.headers['x-app-key'];

    if (!appKey || providedKey !== appKey) {
      logger.warn('[SSO] Invalid or missing X-App-Key', { ip: clientIp });
      return res.status(401).json({ error: 'unauthorized' });
    }

    // 2. Extract Bearer token
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'missing_token', message: 'Authorization: Bearer <token> required' });
    }
    const token = authHeader.slice(7);

    // 3. Verify Keycloak token signature and issuer via JWKS
    await verifyKeycloakToken(token);

    // 4. Find or auto-create the local user
    const { userId, email } = await findOrCreateUser(token);

    // 5. Generate a single-use 60-second code
    const code = await generateSSOCode(userId);

    // 6. Build redirect URL
    const redirectPath = sanitizeRedirect(req.body?.redirect);
    const frontendBase = (env.FRONTEND_ORIGIN || env.FRONTEND_URL || 'http://localhost:3000').replace(/\/$/, '');
    const redirectUrl = `${frontendBase}/auth/sso?code=${code}&redirect=${encodeURIComponent(redirectPath)}`;

    await audit({
      actorId: userId,
      action: 'auth.sso_initiate',
      resourceType: 'user',
      resourceId: userId,
      applicationId: null,
      ip: clientIp,
      meta: { email, redirectPath },
    });

    logger.info('[SSO] Code issued', { userId, redirectPath });
    return res.json({ success: true, redirectUrl });
  } catch (err: any) {
    const msg = err?.message || String(err);
    logger.error('[SSO] keycloak-sso error', { err: msg, ip: clientIp });

    if (msg === 'account_deleted') {
      return res.status(401).json({ error: 'account_deleted', message: 'This account has been deleted.' });
    }

    // JWKS / token errors surface as JWTExpired, JWSSignatureVerificationFailed, etc.
    return res.status(401).json({ error: 'token_verification_failed', message: msg });
  }
});

// ─── POST /auth/keycloak-callback ────────────────────────────────────────────
// Called by the browser (/auth/sso page) to exchange the one-time code for
// httpOnly session cookies — identical to what a normal login issues.
const callbackSchema = z.object({ code: z.string().uuid() });

router.post('/auth/keycloak-callback', async (req, res) => {
  const clientIp = (req.headers['x-forwarded-for'] as string) || req.ip || 'unknown';

  const parsed = callbackSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'invalid_code', message: 'Missing or malformed code' });
  }
  const { code } = parsed.data;

  try {
    // 1. Consume the one-time code
    const userIdNum = await consumeSSOCode(code);
    if (!userIdNum) {
      return res.status(401).json({ error: 'SSO_CODE_INVALID', message: 'SSO code expired or already used' });
    }

    // 2. Load the user — pass as number so tedious sends bigint, not nvarchar
    const userId = String(userIdNum);
    const userRows = await QUsers.getUserByIdForRefresh(userIdNum);
    const user = userRows[0];

    if (!user || user.deleted_at) {
      return res.status(401).json({ error: 'USER_NOT_FOUND', message: 'User not found or inactive' });
    }

    const roles: string[] = user.roles ? JSON.parse(user.roles) : ['user'];
    const permissionClaims = await buildPermissionClaimsForSSO(userId, roles);

    // 3. Issue JWT cookies — identical to normal login
    const accessToken = signAccessToken({ sub: userId, roles, ...permissionClaims });
    const refreshToken = signRefreshToken({ sub: userId, roles, ...permissionClaims });

    const accessTokenMaxAge = parseJwtExpirationToMs(env.JWT_ACCESS_EXPIRES_IN);
    const refreshTokenMaxAge = parseJwtExpirationToMs(env.JWT_REFRESH_EXPIRES_IN);

    const cookieBase = {
      httpOnly: true,
      secure: env.NODE_ENV === 'production',
      sameSite: 'lax' as const,
      path: '/',
      ...(env.NODE_ENV === 'production' && env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
    };

    res.cookie('accessToken', accessToken, { ...cookieBase, maxAge: accessTokenMaxAge });
    res.cookie('refreshToken', refreshToken, { ...cookieBase, maxAge: refreshTokenMaxAge });

    // 4. Update last login
    try { await updateLastLogin(userId); } catch { /* non-fatal */ }

    // 5. Audit
    await audit({
      actorId: userId,
      action: 'auth.sso_login',
      resourceType: 'user',
      resourceId: userId,
      applicationId: null,
      ip: clientIp,
      meta: { method: 'keycloak_sso' },
    });

    const profileCheck = await checkProfileCompleteness(userId);

    logger.info('[SSO] Session issued', { userId });
    return res.json({
      success: true,
      token: accessToken,
      expiresIn: 3600,
      user: {
        id: user.id,
        email: user.email,
        cellPhone: user.cell_phone ?? null,
        roles,
        kycStatus: user.kyc_status || 'NONE',
        profileComplete: profileCheck.isComplete,
        profileCompletionPercentage: profileCheck.completionPercentage,
        requiredSteps: profileCheck.requiredSteps,
        agentGroupId: permissionClaims.agentGroupId ?? null,
        agentGroupActive: permissionClaims.agentGroupActive ?? null,
        allowedProductSlugs: permissionClaims.allowedProductSlugs ?? null,
        adminCapabilities: permissionClaims.adminCapabilities ?? null,
      },
    });
  } catch (err: any) {
    logger.error('[SSO] keycloak-callback error', { err: err?.message || String(err), ip: clientIp });
    return res.status(500).json({ error: 'sso_session_failed', message: 'SSO session creation failed' });
  }
});

export default router;
