import jwt, { SignOptions, Secret } from 'jsonwebtoken';
import { env } from '../config/env';

export type SessionClaims = { sub: string; roles?: string[] };

export function signAccessToken(claims: SessionClaims): string {
  const options: SignOptions = { expiresIn: env.JWT_ACCESS_EXPIRES_IN as any };
  return jwt.sign(claims as object, env.JWT_SECRET as Secret, options);
}

export function verifyAccessToken(token: string): SessionClaims | null {
  try {
    return jwt.verify(token, env.JWT_SECRET) as SessionClaims;
  } catch {
    return null;
  }
}

export function signRefreshToken(claims: SessionClaims): string {
  const options: SignOptions = { expiresIn: env.JWT_REFRESH_EXPIRES_IN as any };
  return jwt.sign(claims as object, env.JWT_SECRET as Secret, options);
}

export function verifyRefreshToken(token: string): SessionClaims | null {
  try {
    return jwt.verify(token, env.JWT_SECRET) as SessionClaims;
  } catch {
    return null;
  }
}


