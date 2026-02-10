import { AppDataSource } from '../config/typeorm.ops';
import { logger } from '../utils/logger';
import { permissionAudit } from '../queries';
import { permissionCache } from './permissionCache';

/**
 * Permission Cleanup Service
 * 
 * Automatically deletes expired permissions and roles
 * 
 * Features:
 * - Runs on schedule (default: every 24 hours)
 * - Deletes expired user roles
 * - Deletes expired user permissions
 * - Deletes expired resource permissions
 * - Logs all deletions to permission_audit_log
 * - Invalidates cache for affected users
 * - Non-blocking: failures are logged but don't crash server
 */

export interface CleanupResult {
  expiredRoles: number;
  expiredPermissions: number;
  expiredResourcePermissions: number;
  errors: number;
}

/**
 * Cleanup expired permissions and roles
 * Can be called manually or on schedule
 */
export async function cleanupExpiredPermissions(): Promise<CleanupResult> {
  const now = new Date();
  let expiredRoles = 0;
  let expiredPermissions = 0;
  let expiredResourcePermissions = 0;
  let errors = 0;

  logger.info('[PERMISSION CLEANUP] Starting expired permission cleanup', {
    timestamp: now.toISOString()
  });

  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    // 1. Clean up expired user roles
    try {
      const rolesResult = await AppDataSource.query(
        `SELECT id, user_id, role_id 
         FROM user_roles 
         WHERE expires_at IS NOT NULL AND expires_at <= @0`,
        [now]
      );

      for (const roleAssignment of rolesResult) {
        try {
          // Delete expired role
          await AppDataSource.query(
            'DELETE FROM user_roles WHERE id = @0',
            [roleAssignment.id]
          );

          // Audit log
          await permissionAudit.logPermissionExpired(
            String(roleAssignment.user_id),
            'role',
            roleAssignment.role_id,
            JSON.stringify({ expired_at: now.toISOString() })
          );

          // Invalidate cache
          permissionCache.invalidate(String(roleAssignment.user_id));

          expiredRoles++;
        } catch (err) {
          logger.error('[PERMISSION CLEANUP] Failed to delete expired role', {
            roleAssignmentId: roleAssignment.id,
            error: err instanceof Error ? err.message : String(err)
          });
          errors++;
        }
      }
    } catch (err) {
      logger.error('[PERMISSION CLEANUP] Failed to query expired roles', {
        error: err instanceof Error ? err.message : String(err)
      });
      errors++;
    }

    // 2. Clean up expired user permissions
    try {
      const permsResult = await AppDataSource.query(
        `SELECT id, user_id, permission_id 
         FROM user_permissions 
         WHERE expires_at IS NOT NULL AND expires_at <= @0`,
        [now]
      );

      for (const permAssignment of permsResult) {
        try {
          await AppDataSource.query(
            'DELETE FROM user_permissions WHERE id = @0',
            [permAssignment.id]
          );

          await permissionAudit.logPermissionExpired(
            String(permAssignment.user_id),
            'permission',
            permAssignment.permission_id,
            JSON.stringify({ expired_at: now.toISOString() })
          );

          permissionCache.invalidate(String(permAssignment.user_id));

          expiredPermissions++;
        } catch (err) {
          logger.error('[PERMISSION CLEANUP] Failed to delete expired permission', {
            permissionAssignmentId: permAssignment.id,
            error: err instanceof Error ? err.message : String(err)
          });
          errors++;
        }
      }
    } catch (err) {
      logger.error('[PERMISSION CLEANUP] Failed to query expired permissions', {
        error: err instanceof Error ? err.message : String(err)
      });
      errors++;
    }

    // 3. Clean up expired resource permissions
    try {
      const resourcePermsResult = await AppDataSource.query(
        `SELECT id, user_id, resource_type, resource_id, permission_id 
         FROM resource_permissions 
         WHERE expires_at IS NOT NULL AND expires_at <= @0`,
        [now]
      );

      for (const resourcePerm of resourcePermsResult) {
        try {
          await AppDataSource.query(
            'DELETE FROM resource_permissions WHERE id = @0',
            [resourcePerm.id]
          );

          await permissionAudit.logPermissionExpired(
            String(resourcePerm.user_id),
            'resource_permission',
            resourcePerm.permission_id,
            JSON.stringify({
              expired_at: now.toISOString(),
              resource_type: resourcePerm.resource_type,
              resource_id: resourcePerm.resource_id
            })
          );

          expiredResourcePermissions++;
        } catch (err) {
          logger.error('[PERMISSION CLEANUP] Failed to delete expired resource permission', {
            resourcePermId: resourcePerm.id,
            error: err instanceof Error ? err.message : String(err)
          });
          errors++;
        }
      }
    } catch (err) {
      logger.error('[PERMISSION CLEANUP] Failed to query expired resource permissions', {
        error: err instanceof Error ? err.message : String(err)
      });
      errors++;
    }

    logger.info('[PERMISSION CLEANUP] Expired permission cleanup complete', {
      expiredRoles,
      expiredPermissions,
      expiredResourcePermissions,
      errors,
      duration: Date.now() - now.getTime()
    });

    return {
      expiredRoles,
      expiredPermissions,
      expiredResourcePermissions,
      errors
    };
  } catch (err) {
    logger.error('[PERMISSION CLEANUP] Fatal error during permission cleanup', {
      error: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack : undefined
    });
    throw err;
  }
}

/**
 * Schedule periodic cleanup
 * 
 * @param intervalHours - Hours between cleanup runs (default: 24)
 * @returns Timer ID (can be used to cancel with clearInterval)
 */
export function schedulePermissionCleanup(intervalHours: number = 24): NodeJS.Timeout {
  const intervalMs = intervalHours * 60 * 60 * 1000;

  // Run immediately after short delay (10 seconds after startup)
  setTimeout(() => {
    cleanupExpiredPermissions().catch(err => {
      logger.error('[PERMISSION CLEANUP] Startup cleanup failed', {
        error: err instanceof Error ? err.message : String(err)
      });
    });
  }, 10000);

  // Schedule periodic cleanup
  const timerId = setInterval(() => {
    cleanupExpiredPermissions().catch(err => {
      logger.error('[PERMISSION CLEANUP] Scheduled cleanup failed', {
        error: err instanceof Error ? err.message : String(err)
      });
    });
  }, intervalMs);

  logger.info('[PERMISSION CLEANUP] Scheduled permission cleanup', {
    intervalHours,
    nextRun: new Date(Date.now() + intervalMs).toISOString()
  });

  return timerId;
}

/**
 * Run cleanup manually (for testing or manual trigger)
 */
export async function runCleanupNow(): Promise<CleanupResult> {
  logger.info('[PERMISSION CLEANUP] Manual cleanup triggered');
  return cleanupExpiredPermissions();
}
