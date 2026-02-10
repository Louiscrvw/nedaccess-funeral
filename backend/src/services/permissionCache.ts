/**
 * Permission Cache Service
 * 
 * In-memory cache for user permissions with:
 * - 5-minute TTL as safety net
 * - Event-based invalidation when permissions change
 * - Multi-instance support via listener pattern
 * - No Redis required
 */

interface CachedPermissions {
  permissions: string[];
  timestamp: number;
}

class PermissionCacheService {
  private cache = new Map<string, CachedPermissions>();
  private CACHE_TTL = 5 * 60 * 1000; // 5 minutes
  private listeners = new Set<(userId: string) => void>();

  /**
   * Get cached permissions for user
   * Returns null if not cached or expired
   */
  get(userId: string): string[] | null {
    const cached = this.cache.get(userId);
    if (!cached) return null;

    // Check TTL
    if (Date.now() - cached.timestamp > this.CACHE_TTL) {
      this.cache.delete(userId);
      return null;
    }

    return cached.permissions;
  }

  /**
   * Set cached permissions for user
   */
  set(userId: string, permissions: string[]): void {
    this.cache.set(userId, {
      permissions,
      timestamp: Date.now()
    });
  }

  /**
   * Invalidate cache for specific user
   * Called when user's permissions change (role/permission grant/revoke)
   */
  invalidate(userId: string): void {
    this.cache.delete(userId);
    this.notifyListeners(userId);
  }

  /**
   * Invalidate cache for all users with a specific role
   * Called when role permissions are modified
   */
  invalidateRole(roleKey: string): void {
    // Since we don't track role memberships in cache, clear all
    this.cache.clear();
    
    // In multi-instance setup, this would publish to message queue
    // For now, just notify local listeners
    this.notifyListeners('*'); // Wildcard for all users
  }

  /**
   * Invalidate cache for all users with a specific permission
   * Called when permission is deleted or modified
   */
  invalidatePermission(permissionKey: string): void {
    // Clear all cache entries
    this.cache.clear();
    
    // Notify listeners
    this.notifyListeners('*');
  }

  /**
   * Register listener for cache invalidation events
   * Used for multi-instance coordination (e.g., via IPC or database polling)
   * 
   * Example usage for multi-instance:
   * ```
   * permissionCache.onInvalidate((userId) => {
   *   // Publish to message queue or database
   *   publishCacheInvalidation(userId);
   * });
   * ```
   */
  onInvalidate(callback: (userId: string) => void): void {
    this.listeners.add(callback);
  }

  /**
   * Remove invalidation listener
   */
  offInvalidate(callback: (userId: string) => void): void {
    this.listeners.delete(callback);
  }

  /**
   * Notify all listeners of cache invalidation
   * @private
   */
  private notifyListeners(userId: string): void {
    this.listeners.forEach(listener => {
      try {
        listener(userId);
      } catch (err) {
        console.error('Cache invalidation listener error:', err);
      }
    });
  }

  /**
   * Get cache statistics
   * Useful for monitoring and performance tuning
   */
  getStats(): {
    size: number;
    entries: Array<{ userId: string; permissionCount: number; age: number }>;
  } {
    const now = Date.now();
    const entries: Array<{ userId: string; permissionCount: number; age: number }> = [];

    this.cache.forEach((value, key) => {
      entries.push({
        userId: key,
        permissionCount: value.permissions.length,
        age: Math.floor((now - value.timestamp) / 1000) // age in seconds
      });
    });

    return {
      size: this.cache.size,
      entries: entries.sort((a, b) => b.age - a.age) // Sort by age descending
    };
  }

  /**
   * Clear entire cache
   * Used for testing or maintenance
   */
  clear(): void {
    this.cache.clear();
    this.notifyListeners('*');
  }

  /**
   * Cleanup expired entries
   * Can be called periodically to prevent memory growth
   */
  cleanup(): number {
    const now = Date.now();
    let removedCount = 0;

    this.cache.forEach((value, key) => {
      if (now - value.timestamp > this.CACHE_TTL) {
        this.cache.delete(key);
        removedCount++;
      }
    });

    return removedCount;
  }
}

// Export singleton instance
export const permissionCache = new PermissionCacheService();
