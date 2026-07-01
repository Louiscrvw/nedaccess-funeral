import crypto from 'crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { keycloakUserInfo } from './keycloak';
import { getKeycloakConfig } from './integrationConfig';
import { ssoCodes as QSSOCodes, users as QUsers } from '../queries';

const SSO_CODE_TTL_MS = 60_000; // 60 seconds

// JWKS verifier — built lazily and cached for the process lifetime.
// Keys are refreshed automatically by jose when they rotate.
let _jwks: ReturnType<typeof createRemoteJWKSet> | null = null;
let _issuer: string | null = null;

async function getJwksVerifier(): Promise<{ jwks: ReturnType<typeof createRemoteJWKSet>; issuer: string }> {
  if (_jwks && _issuer) return { jwks: _jwks, issuer: _issuer };

  const kc = await getKeycloakConfig();
  if (!kc.baseUrl || !kc.realm) {
    throw new Error('Keycloak not configured: missing KEYCLOAK_BASE_URL or KEYCLOAK_REALM');
  }

  const issuer = `${kc.baseUrl}/realms/${kc.realm}`;
  const jwksUri = `${issuer}/protocol/openid-connect/certs`;

  _jwks = createRemoteJWKSet(new URL(jwksUri), {
    cooldownDuration: 30_000,  // minimum 30s between JWKS re-fetches
    cacheMaxAge: 600_000,      // cache keys for 10 minutes
  });
  _issuer = issuer;

  return { jwks: _jwks, issuer: _issuer };
}

/**
 * Verifies a Keycloak access token cryptographically via JWKS.
 * Checks RS256 signature and issuer. Audience check is skipped intentionally —
 * the PayToday app may use different client IDs. Tighten later with an audience mapper.
 */
export async function verifyKeycloakToken(token: string): Promise<void> {
  const { jwks, issuer } = await getJwksVerifier();
  await jwtVerify(token, jwks, {
    issuer,
    algorithms: ['RS256'],
  });
}

/**
 * Resolves or creates a local NedAccess user from a verified Keycloak token.
 * Lookup order: paytoday_user_id (sub) → email → auto-create.
 * Returns the local user's id as a string.
 */
export async function findOrCreateUser(accessToken: string): Promise<{ userId: string; email: string; roles: string[] }> {
  const info = await keycloakUserInfo(accessToken);
  const sub = info.sub;
  const email = (info.email || '').toLowerCase().trim();

  if (!email) throw new Error('Keycloak userinfo is missing an email address');

  const kc = await getKeycloakConfig();

  const rows = await QUsers.findByPaytodayIdOrEmail(sub, email);

  if (rows.length > 0) {
    const user = rows[0];

    if (user.deleted_at !== null && user.deleted_at !== undefined) {
      throw new Error('account_deleted');
    }

    const roles: string[] = user.roles ? JSON.parse(user.roles) : ['user'];
    return { userId: String(user.id), email: user.email, roles };
  }

  // Auto-create a new user linked to PayToday
  const ins = await QUsers.insertUserFromPaytoday({
    email,
    rolesJson: JSON.stringify(['user']),
    paytodayUserId: sub,
    paytodayRealm: kc.realm || null,
    emailVerifiedAt: info.email_verified ? new Date() : null,
    cellPhone: null,
  });

  const userId = String(ins[0]?.id);
  return { userId, email, roles: ['user'] };
}

/**
 * Generates a single-use UUID code stored in the DB with a 60-second TTL.
 */
export async function generateSSOCode(userId: string): Promise<string> {
  const code = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + SSO_CODE_TTL_MS);
  await QSSOCodes.insertSSOCode(code, userId, expiresAt);
  return code;
}

/**
 * Atomically consumes an SSO code (SELECT + DELETE in a transaction).
 * Returns the userId as a number if the code is valid and unexpired, null otherwise.
 */
export async function consumeSSOCode(code: string): Promise<number | null> {
  const row = await QSSOCodes.findAndDeleteSSOCode(code);
  if (!row) return null;

  const expiresAt = new Date(row.expires_at);
  if (expiresAt < new Date()) return null;

  const userId = Number(row.user_id);
  if (!Number.isFinite(userId) || userId <= 0) return null;

  return userId;
}
