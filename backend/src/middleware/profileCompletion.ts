/**
 * Profile Completion Middleware
 * 
 * Enforces that users have completed their profile before accessing protected routes.
 * Users who have passed KYC but haven't completed their profile will be blocked
 * from accessing certain features (e.g., creating applications).
 */

import type { Request, Response, NextFunction } from 'express';
import { checkProfileCompleteness } from '../services/profileCompletenessService';

export interface RequireCompleteProfileOptions {
  exemptPaths?: string[];
  exemptRoles?: string[];
  redirectPath?: string;
}

/**
 * Middleware to require complete profile
 * 
 * Blocks access to routes if user's profile is incomplete.
 * Returns 403 with details about what's missing.
 */
export function requireCompleteProfile(options?: RequireCompleteProfileOptions) {
  const exemptPaths = options?.exemptPaths || [
    '/profile',
    '/complete-profile',
    '/auth/logout',
    '/auth/refresh',
    '/healthz',
    '/readyz',
    '/cert/',
    '/kyc/',
  ];

  const exemptRoles = options?.exemptRoles || ['admin', 'agent', 'ops'];

  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      // Skip if no user (will be caught by requireAuth)
      if (!(req as any).user?.id) {
        return next();
      }

      const user = (req as any).user;

      // Exempt admins and agents
      if (user.roles && Array.isArray(user.roles)) {
        const hasExemptRole = user.roles.some((role: string) => 
          exemptRoles.includes(role)
        );
        if (hasExemptRole) {
          return next();
        }
      }

      // Exempt certain paths
      const isExemptPath = exemptPaths.some(path => req.path.startsWith(path));
      if (isExemptPath) {
        return next();
      }

      // Check if profile is complete
      const check = await checkProfileCompleteness(user.id);

      if (!check.isComplete) {
        return res.status(403).json({
          error: 'profile_incomplete',
          message: 'Please complete your profile to access this feature',
          completionPercentage: check.completionPercentage,
          missingFields: check.missingFields,
          requiredSteps: check.requiredSteps,
          redirectTo: options?.redirectPath || '/complete-profile'
        });
      }

      // Profile is complete, allow access
      next();
    } catch (error) {
      console.error('[requireCompleteProfile] Error checking profile completeness:', error);
      // On error, allow access (fail open to avoid blocking users)
      next();
    }
  };
}

/**
 * Middleware variant that only checks without enforcing
 * Adds profile completeness info to request object
 */
export function checkProfileCompletion() {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if ((req as any).user?.id) {
        const check = await checkProfileCompleteness((req as any).user.id);
        (req as any).profileCompleteness = check;
      }
      next();
    } catch (error) {
      console.error('[checkProfileCompletion] Error:', error);
      next();
    }
  };
}

