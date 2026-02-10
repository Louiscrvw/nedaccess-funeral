# Permission System Architecture

## Overview

The NedAccess permission system provides fine-grained access control with the following features:

- **Granular Permissions**: 50+ permissions grouped by resource type
- **Custom Roles**: Database-driven roles without code changes
- **Resource-Level Access**: Per-product, per-application permissions
- **Direct Permissions**: Bypass roles for specific user grants
- **Time-Limited Access**: Permissions with expiry dates and automatic cleanup
- **Full Audit Trail**: Dedicated audit table for permission grants/revocations
- **Smart Caching**: In-memory cache with event-based invalidation (no Redis)
- **Ownership Integration**: Combined permission + ownership checks
- **Admin Fast-Path**: Optimized admin bypass without database queries

## System Architecture

```
┌─────────────┐
│  HTTP Request│
└──────┬──────┘
       │
       ▼
┌──────────────────────┐
│  requireAuth         │
│  (sets req.user)     │
└──────┬───────────────┘
       │
       ▼
┌──────────────────────────────────────┐
│  Permission Middleware               │
│  (requirePermission /                │
│   requireOwnershipOrPermission)      │
└──────┬───────────────────────────────┘
       │
       ▼
┌──────────────────────┐      Yes
│  Admin Fast-Path?    ├──────────────────┐
│  (admin/ops role)    │                  │
└──────┬───────────────┘                  │
       │ No                               │
       ▼                                  │
┌──────────────────────┐      Hit        │
│  Check Cache         ├──────────────┐  │
└──────┬───────────────┘              │  │
       │ Miss                         │  │
       ▼                              │  │
┌──────────────────────┐              │  │
│  Query Database:     │              │  │
│  - User Roles        │              │  │
│  - Direct Perms      │              │  │
│  - Resource Perms    │              │  │
└──────┬───────────────┘              │  │
       │                              │  │
       ▼                              │  │
┌──────────────────────┐              │  │
│  Update Cache        │              │  │
└──────┬───────────────┘              │  │
       │                              │  │
       ▼                              ▼  ▼
┌────────────────────────────────────────┐
│  Has Permission?                       │
└──────┬─────────────────────────────────┘
       │ Yes                   │ No
       ▼                       ▼
┌──────────────┐       ┌──────────────┐
│  Allow       │       │  403 Forbidden│
│  next()      │       │              │
└──────────────┘       └──────────────┘
```

## Database Schema

### Core Tables

1. **permissions** - Permission definitions
   - `id` (PK)
   - `key` - Unique permission identifier (e.g., `applications.view`)
   - `name` - Human-readable name
   - `description` - Permission description
   - `resource_type` - Resource category (application, user, product, etc.)
   - `action` - Action type (view, create, update, delete, manage, etc.)

2. **roles** - Role definitions
   - `id` (PK)
   - `key` - Unique role identifier (e.g., `admin`, `agent`)
   - `name` - Human-readable name
   - `description` - Role description
   - `is_system_role` - Cannot be deleted if true
   - `created_at`, `updated_at`

3. **role_permissions** - Links roles to permissions
   - `id` (PK)
   - `role_id` (FK → roles)
   - `permission_id` (FK → permissions)
   - UNIQUE constraint on (role_id, permission_id)

4. **user_roles** - Links users to roles (with expiry)
   - `id` (PK)
   - `user_id` (FK → users)
   - `role_id` (FK → roles)
   - `granted_by` (FK → users, nullable)
   - `granted_at`
   - `expires_at` (nullable for permanent)
   - UNIQUE constraint on (user_id, role_id)

5. **user_permissions** - Direct permission grants
   - `id` (PK)
   - `user_id` (FK → users)
   - `permission_id` (FK → permissions)
   - `granted_by` (FK → users, nullable)
   - `granted_at`
   - `expires_at` (nullable)
   - UNIQUE constraint on (user_id, permission_id)

6. **resource_permissions** - Resource-specific permissions
   - `id` (PK)
   - `user_id` (FK → users)
   - `resource_type` - Resource category (product, application, etc.)
   - `resource_id` - Specific resource ID
   - `permission_id` (FK → permissions)
   - `granted_by` (FK → users, nullable)
   - `granted_at`
   - `expires_at` (nullable)

7. **permission_audit_log** - Audit trail
   - `id` (PK)
   - `action` - `granted`, `revoked`, or `expired`
   - `entity_type` - `role`, `permission`, or `resource_permission`
   - `entity_id` - ID of the role/permission granted/revoked
   - `user_id` - User affected
   - `performed_by` - User who performed action (NULL for system)
   - `performed_at`
   - `ip_address`
   - `details` - JSON with additional context

## Permission Resolution Flow

When checking if a user has a permission:

1. **Admin Fast-Path**: Check if user has `admin` or `ops` role → Grant immediately
2. **Cache Check**: Look up user's permissions in cache (5-minute TTL)
3. **Database Query** (if cache miss):
   - Fetch all roles assigned to user (non-expired)
   - For each role, fetch all permissions
   - Fetch all direct permissions for user (non-expired)
   - Combine into effective permission set
4. **Cache Update**: Store effective permissions in cache
5. **Permission Check**: Does effective permission set include requested permission?

## Caching Strategy

### In-Memory Cache

- **Implementation**: `Map<userId, { permissions: string[], timestamp: number }>`
- **TTL**: 5 minutes
- **Invalidation**:
  - User-specific: When user's roles or permissions change
  - Role-based: When role permissions are modified (clears all cache)
  - Permission-based: When permission is deleted (clears all cache)

### Event-Based Invalidation

```typescript
// When granting a role to a user
await userPermissions.assignRoleToUser(userId, roleId, grantedBy);
PermissionService.clearUserCache(userId); // Invalidate user's cache

// When updating role permissions
await roles.updateRolePermissions(roleId, permissionIds);
PermissionService.clearRoleCache(roleKey); // Invalidate all users with this role
```

## Automatic Cleanup

A scheduled worker runs every 24 hours to:

1. Query all expired entries in `user_roles`, `user_permissions`, `resource_permissions`
2. Delete expired entries
3. Log deletions to `permission_audit_log` with action=`expired`
4. Invalidate cache for affected users

**Implementation**: `schedulePermissionCleanup(24)` in `server.ts`

## Admin Fast-Path Optimization

To reduce database load for high-privilege users:

```typescript
// In PermissionService.hasPermission()
if (userRoles && (userRoles.includes('admin') || userRoles.includes('ops'))) {
  return true; // Skip all database queries
}
```

This optimization:
- Bypasses cache checks
- Bypasses database queries
- Returns immediately with `true`
- Applies to ALL permission checks

## Best Practices

1. **Use Granular Permissions**: Prefer `applications.approve` over broad `applications.manage`
2. **Leverage Roles**: Assign roles to users, not individual permissions (unless temporary)
3. **Set Expiry Dates**: For temporary access, always set `expires_at`
4. **Audit Regularly**: Review `permission_audit_log` for suspicious activity
5. **Cache-Aware Changes**: When modifying permissions, consider cache invalidation impact
6. **Ownership + Permission**: Use `requireOwnershipOrPermission` for user-owned resources

## Performance Considerations

- **Cache Hit Rate**: Target >80% (monitored via `permissionCache.getStats()`)
- **Permission Check Latency**: <10ms with cache, <50ms without
- **Admin Bypass**: 0 database queries for admin users
- **Cleanup Worker**: Non-blocking, runs in main process (no separate PM2 worker)

## Security Considerations

1. **System Roles**: Cannot be deleted (protected by `is_system_role` flag)
2. **Audit Trail**: All permission changes logged with performer, timestamp, IP
3. **Expiry Enforcement**: Expired permissions automatically filtered in queries
4. **Cache Consistency**: Event-based invalidation ensures stale permissions don't linger
5. **SQL Injection**: All queries use parameterized statements (`@0`, `@1`, etc.)

## Migration from Old System

The old system used a `users.roles` JSON column. The new system:

1. **Preserves Compatibility**: `users.roles` column not dropped (yet)
2. **Migration Completed**: All users migrated to `user_roles` table
3. **Audit Trail**: Migration entries have `granted_by=NULL` to indicate system migration

To fully migrate:

1. Update all routes to use new middleware
2. Test thoroughly on staging
3. Deploy to production
4. Monitor for issues
5. (Optional) Drop `users.roles` column after 100% confidence
