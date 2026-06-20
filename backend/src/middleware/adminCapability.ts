import { Request, Response, NextFunction } from 'express';
import { logSecurityEvent, SecurityEventType } from '../services/securityLogger';
import type { AdminCapability } from '../constants/adminCapabilities';

/**
 * Middleware: require the calling user to have a specific admin capability.
 *
 * - super_admin role: always bypasses (full access).
 * - admin role: must have the capability slug in req.user.adminCapabilities.
 * - All others: 403.
 */
export function requireCapability(capability: AdminCapability) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    // If req.user is not yet set, authentication hasn't run yet (this middleware
    // may be mounted at the router level, before each route's requireAuth).
    // Pass through — requireAuth on the route will return 401 if needed.
    if (!req.user) {
      next();
      return;
    }

    const userRoles = req.user.roles || [];

    // super_admin bypasses all capability checks
    if (userRoles.includes('super_admin')) {
      next();
      return;
    }

    const hasCapability = req.user.adminCapabilities?.includes(capability) ?? false;
    if (!hasCapability) {
      await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
        userId: req.user.id,
        ip: req.ip,
        path: req.path,
        method: req.method,
        requestId: req.id,
        reason: 'missing_admin_capability',
        metadata: { requiredCapability: capability, userCapabilities: req.user.adminCapabilities },
      });
      res.status(403).json({
        error: 'forbidden',
        message: `You do not have the '${capability}' capability required to perform this action.`,
      });
      return;
    }

    next();
  };
}
