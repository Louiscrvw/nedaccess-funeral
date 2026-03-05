import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { logger } from '../utils/logger';

const MOBILE_JWT_AUDIENCE = 'mobile_kyc';

/**
 * Validates the scoped `mobile_kyc_access` httpOnly cookie issued during mobile handoff.
 * Attaches req.user and req.mobileKycSessionId for use in route handlers.
 * Only accepts mobile_kyc audience tokens — normal session tokens are rejected.
 */
export const requireMobileKycAuth = async (req: Request, res: Response, next: NextFunction) => {
  const token = req.cookies?.mobile_kyc_access as string | undefined;

  if (!token) {
    return res.status(401).json({ error: 'unauthorized' });
  }

  try {
    const claims = jwt.verify(token, env.JWT_SECRET, { audience: MOBILE_JWT_AUDIENCE }) as any;

    req.user = {
      id: String(claims.sub),
      roles: ['user'],
    };
    (req as any).mobileUserId = String(claims.sub);
    (req as any).mobileKycSessionId = claims.kycSessionId;

    return next();
  } catch (err) {
    logger.warn('Invalid or expired mobile_kyc_access token', { error: err });
    return res.status(401).json({ error: 'unauthorized' });
  }
};
