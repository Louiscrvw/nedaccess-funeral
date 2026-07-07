import { Request, Response, NextFunction } from 'express';
import * as QUserProductAccess from '../queries/userProductAccess';
import * as QApplications from '../queries/applications';
import { logger } from '../utils/logger';
import { INCOME_VERIFICATION_PRODUCT_KEYS } from '../constants/incomeVerificationProducts';

/**
 * Middleware to check if user has access to products
 * - Admins bypass (full access to all products)
 * - OPS users checked against user_product_access table
 * - Agents/users no product-level restriction (use existing target_audience logic)
 * 
 * This middleware attaches `req.authorizedProductIds` for list endpoints
 */
export async function requireProductAccess(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userRoles = req.user?.roles || [];
    const userId = req.user?.id;

    if (!userId) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    // Admins have full access - bypass check (no product restrictions)
    if (userRoles.includes('admin') || userRoles.includes('super_admin')) {
      // Don't set authorizedProductIds - means "all products"
      return next();
    }

    // For OPS users, attach authorized product IDs to request
    if (userRoles.includes('ops')) {
      const authorizedProductIds = await QUserProductAccess.getAuthorizedProductIds(userId);
      
      // If OPS user has no product access granted, they can't see anything
      if (authorizedProductIds.length === 0) {
        logger.warn('OPS user has no product access', { userId, email: req.user?.email });
      }
      
      req.authorizedProductIds = authorizedProductIds;
      return next();
    }

    // For agents/users, no product-level restriction
    // They use existing target_audience logic at the product listing level
    return next();
  } catch (error) {
    logger.error('Error in requireProductAccess middleware', { error, userId: req.user?.id });
    res.status(500).json({ error: 'Internal server error checking product access' });
    return;
  }
}

/**
 * Middleware to check access to a specific application
 * Fetches the application's product_id and checks authorization
 * - Admins bypass (full access)
 * - OPS users must have access to the application's product
 * - Returns 403 if access denied, 404 if application not found
 * 
 * This middleware should be used on detail endpoints like:
 * - GET /admin/applications/:id/full
 * - GET /admin/applications/:id/...
 */
export async function requireApplicationAccess(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const applicationId = req.params.id;
    const userRoles = req.user?.roles || [];
    const userId = req.user?.id;

    if (!userId) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    if (!applicationId) {
      res.status(400).json({ error: 'Application ID required' });
      return;
    }

    // Admins bypass - full access to all applications
    if (userRoles.includes('admin') || userRoles.includes('super_admin')) {
      return next();
    }

    // For OPS users, check product access
    if (userRoles.includes('ops')) {
      // Get the application's product_id
      const appRows = await QApplications.getApplicationProductId(applicationId);
      
      if (!appRows || appRows.length === 0 || !appRows[0]?.product_id) {
        logger.warn('Application not found', { applicationId, userId });
        res.status(404).json({ error: 'Application not found' });
        return;
      }

      const productId = Number(appRows[0].product_id);
      
      // Check if OPS user has access to this product
      const hasAccess = await QUserProductAccess.hasProductAccess(userId, productId);
      
      if (!hasAccess) {
        logger.warn('OPS user denied access to application', { 
          applicationId, 
          productId, 
          userId,
          email: req.user?.email 
        });
        res.status(403).json({ 
          error: 'Access denied to this product',
          message: 'You do not have permission to access applications for this product'
        });
        return;
      }

      // Access granted
      return next();
    }

    // For agents/users, no product-level access control at application detail level
    // They use ownership checks (existing middleware: requireOwnerOrRole)
    return next();
  } catch (error) {
    logger.error('Error in requireApplicationAccess middleware', { 
      error, 
      applicationId: req.params.id, 
      userId: req.user?.id 
    });
    res.status(500).json({ error: 'Internal server error checking application access' });
    return;
  }
}

/**
 * Middleware to gate access to the Income Verification feature.
 *
 * Rules:
 *  - admin: bypass, no `req.authorizedProductIds` set (means "all").
 *  - ops: must have at least one of INCOME_VERIFICATION_PRODUCT_KEYS in
 *    `user_product_access`. The intersection of granted products and
 *    INCOME_VERIFICATION_PRODUCT_KEYS is attached to `req.authorizedProductIds`
 *    so query functions can scope rows to those products.
 *  - any other role: 403.
 *
 * Apply this in place of `requireRole('admin', 'ops')` on every income
 * verification route. The product filter MUST be re-applied at the query
 * layer so that direct ID lookups can't bypass it.
 */
export async function requireIncomeVerificationAccess(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userRoles = req.user?.roles || [];
    const userId = req.user?.id;

    if (!userId) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }

    if (userRoles.includes('admin') || userRoles.includes('super_admin')) {
      return next();
    }

    if (!userRoles.includes('ops')) {
      logger.warn('Non-admin/ops user denied income verification access', {
        userId,
        roles: userRoles,
        email: req.user?.email,
      });
      res.status(403).json({ error: 'forbidden' });
      return;
    }

    const products = await QUserProductAccess.getAuthorizedProducts(userId);
    const allowedKeys = new Set<string>(INCOME_VERIFICATION_PRODUCT_KEYS);
    const authorizedProductIds = products
      .filter((p) => allowedKeys.has(p.key_slug))
      .map((p) => String(p.id));

    if (authorizedProductIds.length === 0) {
      logger.warn('OPS user denied income verification access (no eligible product grants)', {
        userId,
        email: req.user?.email,
        grantedKeys: products.map((p) => p.key_slug),
      });
      res.status(403).json({
        error: 'product_access_denied',
        message:
          'You do not have access to any product that uses income verification.',
      });
      return;
    }

    req.authorizedProductIds = authorizedProductIds;
    return next();
  } catch (error) {
    logger.error('Error in requireIncomeVerificationAccess middleware', {
      error,
      userId: req.user?.id,
    });
    res
      .status(500)
      .json({ error: 'Internal server error checking income verification access' });
    return;
  }
}

/**
 * Helper function to check document access via application
 * Used inline in document download routes
 * Returns the document with product_id or null if not found/no access
 */
export async function checkDocumentProductAccess(
  documentId: string | number,
  userId: string | number,
  userRoles: string[]
): Promise<{ hasAccess: boolean; productId?: string; error?: string }> {
  try {
    // Admins always have access
    if (userRoles.includes('admin') || userRoles.includes('super_admin')) {
      return { hasAccess: true };
    }

    // For OPS users, need to check via application -> product
    if (userRoles.includes('ops')) {
      // We'll need to query the document's application's product
      // This will be implemented in the route handler with document-specific queries
      return { hasAccess: true }; // Handled in route
    }

    // For others, no product-level restriction
    return { hasAccess: true };
  } catch (error) {
    logger.error('Error checking document product access', { error, documentId: String(documentId), userId: String(userId) });
    return { hasAccess: false, error: 'Internal error checking document access' };
  }
}
