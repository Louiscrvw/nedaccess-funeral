import jwt, { SignOptions, Secret, VerifyOptions } from 'jsonwebtoken';
import { env } from '../config/env';

export type SessionClaims = {
  sub: string;
  roles?: string[];
  sessionCreatedAt?: number; // Unix timestamp when session was first created
  /** Agent-only: product key slugs the agent is allowed to sell (from their group). */
  allowedProductSlugs?: string[];
  /** Agent-only: the agent's group ID. */
  agentGroupId?: string;
  /** Agent-only: whether the agent's group is currently active. */
  agentGroupActive?: boolean;
  /** Admin-only (non-super_admin): capability slugs granted to this admin. */
  adminCapabilities?: string[];
};

/**
 * Verify a JWT using the current secret, falling back to JWT_SECRET_PREVIOUS
 * if set. This enables zero-downtime key rotation: old tokens signed with
 * the previous key continue to verify during the grace period.
 */
export function verifyWithFallback(token: string, options?: VerifyOptions): any {
  try {
    return jwt.verify(token, env.JWT_SECRET as Secret, options);
  } catch (err) {
    if (env.JWT_SECRET_PREVIOUS) {
      return jwt.verify(token, env.JWT_SECRET_PREVIOUS as Secret, options);
    }
    throw err;
  }
}

/**
 * Parse JWT expiration string (e.g., '1h', '5d', '30m') to milliseconds
 * Supports: s (seconds), m (minutes), h (hours), d (days)
 */
export function parseJwtExpirationToMs(expiration: string): number {
  const match = expiration.match(/^(\d+)([smhd])$/);
  if (!match || !match[1] || !match[2]) {
    // Default to 1 hour if format is invalid
    return 60 * 60 * 1000;
  }
  
  const value = parseInt(match[1], 10);
  const unit = match[2];
  
  const multipliers: Record<string, number> = {
    s: 1000,           // seconds to milliseconds
    m: 60 * 1000,      // minutes to milliseconds
    h: 60 * 60 * 1000, // hours to milliseconds
    d: 24 * 60 * 60 * 1000, // days to milliseconds
  };
  
  return value * (multipliers[unit] || 1000);
}

export function signAccessToken(claims: SessionClaims): string {
  // If sessionCreatedAt doesn't exist, set it now (first token in session)
  const sessionCreatedAt = claims.sessionCreatedAt || Math.floor(Date.now() / 1000);
  
  const options: SignOptions = { expiresIn: env.JWT_ACCESS_EXPIRES_IN as any };
  return jwt.sign(
    { ...claims, sessionCreatedAt } as object, 
    env.JWT_SECRET as Secret, 
    options
  );
}

export function verifyAccessToken(token: string): SessionClaims | null {
  try {
    return verifyWithFallback(token) as SessionClaims;
  } catch {
    return null;
  }
}

export function signRefreshToken(claims: SessionClaims): string {
  // If sessionCreatedAt doesn't exist, set it now (first token in session)
  const sessionCreatedAt = claims.sessionCreatedAt || Math.floor(Date.now() / 1000);
  
  const options: SignOptions = { expiresIn: env.JWT_REFRESH_EXPIRES_IN as any };
  return jwt.sign(
    { ...claims, sessionCreatedAt } as object, 
    env.JWT_SECRET as Secret, 
    options
  );
}

export function verifyRefreshToken(token: string): SessionClaims | null {
  try {
    return verifyWithFallback(token) as SessionClaims;
  } catch {
    return null;
  }
}


