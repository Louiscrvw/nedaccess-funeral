import { permissionCache } from './permissionCache';
import { userPermissions, resourcePermissions } from '../queries';

/**
 * Permission Service
 * 
 * Core permission checking logic with:
 * - Admin fast-path (bypasses database for admin/ops)
 * - Smart caching (5-minute TTL)
 * - Event-based cache invalidation
 * - Resource-specific permission support
 */
export class PermissionService {
  /**
   * Main permission check
   * 
   * @param userId - User ID to check
   * @param permissionKey - Permission key (e.g., 'applications.view')
   * @param userRoles - Optional user roles array for admin fast-path
   * @param resourceType - Optional resource type for resource-level permission
   * @param resourceId - Optional resource ID for resource-level permission
   * @returns true if user has permission, false otherwise
   * 
   * Optimization flow:
   * 1. Admin fast-path: Check userRoles first (no DB query)
   * 2. Resource permission: Check resource-specific permissions (not cached)
   * 3. Cache check: Return cached result if available
   * 4. Database query: Query and cache result
   */
  static async hasPermission(
    userId: string | number,
    permissionKey: string,
    userRoles?: string[],
    resourceType?: string,
    resourceId?: number
  ): Promise<boolean> {
    const userIdStr = String(userId);

    // ADMIN FAST-PATH: Skip database queries for admin/ops
    if (userRoles) {
      if (userRoles.includes('admin') || userRoles.includes('ops')) {
        return true; // Admin/ops bypass all permission checks
      }
    }

    // Resource-specific permission check (not cached)
    if (resourceType && resourceId) {
      return this.checkResourcePermission(
        userIdStr,
        permissionKey,
        resourceType,
        resourceId
      );
    }

    // Check cache first
    const cachedPerms = permissionCache.get(userIdStr);
    if (cachedPerms !== null) {
      return cachedPerms.includes(permissionKey);
    }

    // Cache miss: query database
    const permissions = await userPermissions.getUserEffectivePermissions(userIdStr);
    const permissionKeys = permissions.map(p => p.permission_key);

    // Update cache
    permissionCache.set(userIdStr, permissionKeys);

    return permissionKeys.includes(permissionKey);
  }

  /**
   * Check if user has ANY of the permissions (OR logic)
   */
  static async hasAnyPermission(
    userId: string | number,
    permissionKeys: string[],
    userRoles?: string[]
  ): Promise<boolean> {
    // Admin fast-path
    if (userRoles && (userRoles.includes('admin') || userRoles.includes('ops'))) {
      return true;
    }

    for (const key of permissionKeys) {
      if (await this.hasPermission(userId, key, userRoles)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Check if user has ALL permissions (AND logic)
   */
  static async hasAllPermissions(
    userId: string | number,
    permissionKeys: string[],
    userRoles?: string[]
  ): Promise<boolean> {
    // Admin fast-path
    if (userRoles && (userRoles.includes('admin') || userRoles.includes('ops'))) {
      return true;
    }

    for (const key of permissionKeys) {
      if (!(await this.hasPermission(userId, key, userRoles))) {
        return false;
      }
    }
    return true;
  }

  /**
   * Get all effective permissions for user (with caching)
   * Returns wildcard '*' for admin/ops users
   */
  static async getUserPermissions(
    userId: string | number,
    userRoles?: string[]
  ): Promise<string[]> {
    const userIdStr = String(userId);

    // Admin fast-path: Return wildcard indicator
    if (userRoles && (userRoles.includes('admin') || userRoles.includes('ops'))) {
      return ['*']; // Wildcard indicates all permissions
    }

    // Check cache
    const cachedPerms = permissionCache.get(userIdStr);
    if (cachedPerms !== null) {
      return cachedPerms;
    }

    // Query database
    const permissions = await userPermissions.getUserEffectivePermissions(userIdStr);
    const permissionKeys = permissions.map(p => p.permission_key);

    // Update cache
    permissionCache.set(userIdStr, permissionKeys);

    return permissionKeys;
  }

  /**
   * Check resource-specific permission (not cached)
   * Falls back to global permission if no resource permission found
   */
  private static async checkResourcePermission(
    userId: string,
    permissionKey: string,
    resourceType: string,
    resourceId: number
  ): Promise<boolean> {
    // Check resource-specific permissions
    const hasResourcePerm = await resourcePermissions.hasResourcePermission(
      userId,
      permissionKey,
      resourceType,
      resourceId
    );

    if (hasResourcePerm) return true;

    // Fall back to global permission
    return this.hasPermission(userId, permissionKey);
  }

  /**
   * Clear cache for user (call on permission change)
   */
  static clearUserCache(userId: string | number): void {
    permissionCache.invalidate(String(userId));
  }

  /**
   * Clear cache for all users with a role (call on role permission change)
   */
  static clearRoleCache(roleKey: string): void {
    permissionCache.invalidateRole(roleKey);
  }

  /**
   * Clear cache for all users with a permission (call on permission change)
   */
  static clearPermissionCache(permissionKey: string): void {
    permissionCache.invalidatePermission(permissionKey);
  }

  /**
   * Get cache statistics
   */
  static getCacheStats(): {
    size: number;
    entries: Array<{ userId: string; permissionCount: number; age: number }>;
  } {
    return permissionCache.getStats();
  }

  /**
   * Clear entire cache (testing/maintenance)
   */
  static clearAllCache(): void {
    permissionCache.clear();
  }
}
