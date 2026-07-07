import { Request, Response, NextFunction } from 'express';
import { env } from '../config/env';

/**
 * Maintenance Mode Middleware
 * 
 * When MAINTENANCE_MODE=true in environment:
 * - Blocks all requests with 503 Service Unavailable
 * - Optionally allows admin/ops users to bypass maintenance mode
 * - Returns standardized maintenance response
 */
export function checkMaintenanceMode(options?: { allowAdmins?: boolean }) {
  const allowAdmins = options?.allowAdmins ?? true;

  return (req: Request, res: Response, next: NextFunction) => {
    // Check if maintenance mode is enabled
    if (!env.MAINTENANCE_MODE) {
      return next();
    }

    // Allow admins to bypass maintenance mode if configured
    if (allowAdmins && req.user) {
      const userRoles = req.user.roles || [];
      if (userRoles.includes('admin') || userRoles.includes('super_admin') || userRoles.includes('ops')) {
        console.log('[MAINTENANCE] Admin/Ops user bypassing maintenance mode', {
          userId: req.user.id,
          roles: userRoles
        });
        return next();
      }
    }

    // Allow health check endpoint to always work (for monitoring)
    if (req.path === '/healthz' || req.path === '/health') {
      return next();
    }

    // Block request with 503 Service Unavailable
    console.log('[MAINTENANCE] Request blocked due to maintenance mode', {
      method: req.method,
      path: req.path,
      userId: req.user?.id || null,
      ip: req.ip
    });

    return res.status(503).json({
      error: 'maintenance_mode',
      message: 'The system is currently under maintenance. Please try again later.',
      maintenanceMode: true,
      retryAfter: 3600 // Suggest retry after 1 hour (in seconds)
    });
  };
}

