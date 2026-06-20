import { Request, Response, NextFunction } from 'express';
import { logSecurityEvent, SecurityEventType } from '../services/securityLogger';

/**
 * Middleware: verify the calling agent is allowed to access a specific product.
 *
 * The productKey is resolved from req.params or req.body at call time via the
 * provided getter function (makes this reusable across different route shapes).
 *
 * - super_admin / admin: always bypass.
 * - agent: must have the product key slug in req.user.allowedProductSlugs.
 */
export function requireAgentProductAccess(getProductKey: (req: Request) => string | undefined) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }

    const userRoles = req.user.roles || [];

    // Admins and super_admins bypass product access checks
    if (userRoles.includes('admin') || userRoles.includes('super_admin')) {
      next();
      return;
    }

    if (!userRoles.includes('agent')) {
      next();
      return;
    }

    const productKey = getProductKey(req);
    if (!productKey) {
      // No product to check — let the route handler deal with the missing value
      next();
      return;
    }

    const allowed = req.user.allowedProductSlugs ?? [];
    if (!allowed.includes(productKey)) {
      await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
        userId: req.user.id,
        ip: req.ip,
        path: req.path,
        method: req.method,
        requestId: req.id,
        reason: 'product_not_in_agent_group',
        metadata: { productKey, allowedProductSlugs: allowed },
      });
      res.status(403).json({
        error: 'product_not_allowed',
        message: `Your agent group does not have access to the product '${productKey}'.`,
      });
      return;
    }

    next();
  };
}
