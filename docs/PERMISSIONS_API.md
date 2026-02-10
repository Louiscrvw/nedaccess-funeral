# Permission System API Reference

## Table of Contents

- [Admin API Endpoints](#admin-api-endpoints)
- [Self-Service API Endpoints](#self-service-api-endpoints)
- [Middleware Reference](#middleware-reference)
- [Service Layer Reference](#service-layer-reference)

---

## Admin API Endpoints

All admin endpoints require `requireAuth` and `requireRole('admin')` middleware.

### Permissions CRUD

#### List All Permissions
```http
GET /admin/permissions
```

**Query Parameters:**
- `resourceType` (optional): Filter by resource type
- `action` (optional): Filter by action
- `searchQuery` (optional): Search in key, name, description

**Response:**
```json
{
  "permissions": [
    {
      "id": 1,
      "key": "applications.view",
      "name": "View Applications",
      "description": "View own applications",
      "resource_type": "application",
      "action": "view",
      "created_at": "2026-02-10T00:00:00.000Z"
    }
  ]
}
```

#### Create Permission
```http
POST /admin/permissions
```

**Body:**
```json
{
  "key": "reports.view",
  "name": "View Reports",
  "description": "Access report dashboards",
  "resource_type": "report",
  "action": "view"
}
```

**Response:**
```json
{
  "id": 51
}
```

#### Update Permission
```http
PUT /admin/permissions/:id
```

**Body:**
```json
{
  "name": "View All Reports",
  "description": "Updated description"
}
```

**Note:** Cannot update `key`, `resource_type`, or `action` after creation.

#### Delete Permission
```http
DELETE /admin/permissions/:id
```

**Response:** `204 No Content`

---

### Roles CRUD

#### List All Roles
```http
GET /admin/roles
```

**Response:**
```json
{
  "roles": [
    {
      "id": 1,
      "key": "admin",
      "name": "Administrator",
      "description": "Full system access",
      "is_system_role": true,
      "created_at": "2026-02-10T00:00:00.000Z",
      "updated_at": "2026-02-10T00:00:00.000Z"
    }
  ]
}
```

#### Get Role by ID
```http
GET /admin/roles/:id
```

**Response:**
```json
{
  "role": {
    "id": 1,
    "key": "admin",
    "name": "Administrator",
    "description": "Full system access",
    "is_system_role": true
  }
}
```

#### Create Role
```http
POST /admin/roles
```

**Body:**
```json
{
  "key": "reviewer",
  "name": "Reviewer",
  "description": "Can review applications"
}
```

**Response:**
```json
{
  "id": 5
}
```

#### Update Role
```http
PUT /admin/roles/:id
```

**Body:**
```json
{
  "name": "Senior Reviewer",
  "description": "Updated description"
}
```

**Note:** Cannot update `key` or `is_system_role` after creation.

#### Delete Role
```http
DELETE /admin/roles/:id
```

**Constraints:**
- Cannot delete system roles (`is_system_role=true`)
- Cannot delete if any users have this role

**Response:** `204 No Content`

---

### Role Permissions

#### Get Role Permissions
```http
GET /admin/roles/:roleId/permissions
```

**Response:**
```json
{
  "permissions": [
    {
      "id": 1,
      "key": "applications.view",
      "name": "View Applications",
      "description": "View own applications",
      "resource_type": "application",
      "action": "view"
    }
  ]
}
```

#### Update Role Permissions (Bulk)
```http
POST /admin/roles/:roleId/permissions
```

**Body:**
```json
{
  "permission_ids": [1, 2, 3, 5, 8]
}
```

**Note:** This replaces all permissions for the role. Omitted permissions are revoked.

**Response:** `200 OK`

#### Assign Single Permission to Role
```http
POST /admin/roles/:roleId/permissions/:permissionId
```

**Response:** `200 OK`

#### Revoke Permission from Role
```http
DELETE /admin/roles/:roleId/permissions/:permissionId
```

**Response:** `204 No Content`

---

### User Roles

#### Get User Roles
```http
GET /admin/users/:userId/roles
```

**Response:**
```json
{
  "roles": [
    {
      "id": 1,
      "role_id": 3,
      "role_key": "agent",
      "role_name": "Agent",
      "granted_by": 1,
      "granted_by_email": "admin@example.com",
      "granted_at": "2026-02-10T10:00:00.000Z",
      "expires_at": null
    }
  ]
}
```

#### Assign Role to User
```http
POST /admin/users/:userId/roles
```

**Body:**
```json
{
  "role_key": "agent",
  "expires_at": "2026-12-31T23:59:59.000Z"  // Optional
}
```

**Response:** `200 OK`

**Audit:** Logs to `permission_audit_log` with action=`granted`, entity_type=`role`.

#### Revoke Role from User
```http
DELETE /admin/users/:userId/roles/:roleId
```

**Response:** `204 No Content`

**Audit:** Logs to `permission_audit_log` with action=`revoked`, entity_type=`role`.

---

### User Permissions

#### Get User Direct Permissions
```http
GET /admin/users/:userId/permissions
```

**Response:**
```json
{
  "permissions": [
    {
      "id": 1,
      "permission_id": 5,
      "permission_key": "applications.approve",
      "permission_name": "Approve Applications",
      "granted_by": 1,
      "granted_by_email": "admin@example.com",
      "granted_at": "2026-02-10T10:00:00.000Z",
      "expires_at": "2026-03-10T10:00:00.000Z"
    }
  ]
}
```

#### Grant Permission to User
```http
POST /admin/users/:userId/permissions
```

**Body:**
```json
{
  "permission_key": "applications.approve",
  "expires_at": "2026-03-10T23:59:59.000Z"  // Optional
}
```

**Response:** `200 OK`

**Audit:** Logs to `permission_audit_log` with action=`granted`, entity_type=`permission`.

#### Revoke Permission from User
```http
DELETE /admin/users/:userId/permissions/:permissionId
```

**Response:** `204 No Content`

**Audit:** Logs to `permission_audit_log` with action=`revoked`, entity_type=`permission`.

---

### User Effective Permissions

#### Get User Effective Permissions
```http
GET /admin/users/:userId/effective-permissions
```

Returns all permissions from roles, direct grants, and resource permissions (non-expired only).

**Response:**
```json
{
  "permissions": [
    {
      "permission_key": "applications.view",
      "source": "Role: agent",
      "expires_at": null
    },
    {
      "permission_key": "applications.approve",
      "source": "Direct",
      "expires_at": "2026-03-10T10:00:00.000Z"
    }
  ],
  "roles": [
    {
      "role_key": "agent",
      "role_name": "Agent",
      "expires_at": null
    }
  ],
  "directPermissions": [
    {
      "permission_key": "applications.approve",
      "expires_at": "2026-03-10T10:00:00.000Z"
    }
  ]
}
```

---

### Permission Audit

#### Get Permission Audit Log
```http
GET /admin/permissions/audit
```

**Query Parameters:**
- `userId` (optional): Filter by user ID
- `action` (optional): Filter by action (`granted`, `revoked`, `expired`)
- `dateFrom` (optional): Filter by start date (YYYY-MM-DD)
- `dateTo` (optional): Filter by end date (YYYY-MM-DD)
- `offset` (optional): Pagination offset (default: 0)
- `limit` (optional): Results per page (default: 20)

**Response:**
```json
{
  "audit": [
    {
      "id": 1,
      "action": "granted",
      "entity_type": "role",
      "entity_id": 3,
      "user_id": 10,
      "user_email": "user@example.com",
      "performed_by": 1,
      "performer_email": "admin@example.com",
      "performed_at": "2026-02-10T10:00:00.000Z",
      "ip_address": "192.168.1.1",
      "details": "{\"role_key\":\"agent\",\"expires_at\":null}",
      "entity_name": "Agent"
    }
  ],
  "total": 150
}
```

#### Get User Permission History
```http
GET /admin/users/:userId/permission-history
```

**Response:**
```json
{
  "history": [
    {
      "id": 1,
      "action": "granted",
      "entity_type": "role",
      "entity_id": 3,
      "performed_by": 1,
      "performer_email": "admin@example.com",
      "performed_at": "2026-02-10T10:00:00.000Z",
      "details": "{\"role_key\":\"agent\"}"
    }
  ]
}
```

---

## Self-Service API Endpoints

Authenticated users can check their own permissions.

### Get My Permissions
```http
GET /permissions/me
```

**Auth:** `requireAuth` (any authenticated user)

**Response:**
```json
{
  "permissions": ["applications.view", "applications.create", "documents.upload"],
  "roles": [
    {
      "role_key": "user",
      "role_name": "User",
      "expires_at": null
    }
  ],
  "directPermissions": []
}
```

### Check My Permission
```http
GET /permissions/check/:permissionKey
```

**Auth:** `requireAuth`

**Response:**
```json
{
  "has_permission": true
}
```

### Check Resource Permission
```http
GET /permissions/check-resource/:resourceType/:resourceId/:permissionKey
```

**Auth:** `requireAuth`

**Response:**
```json
{
  "has_permission": false
}
```

---

## Middleware Reference

### requirePermission(...permissionKeys)

Requires user has ANY of the specified permissions (OR logic).

```typescript
import { requirePermission } from '../middleware/permissions';

router.get('/applications', 
  requireAuth, 
  requirePermission('applications.view', 'applications.view_all'),
  handler
);
```

**Admin Fast-Path:** Admin and ops users automatically granted.

### requireAllPermissions(...permissionKeys)

Requires user has ALL specified permissions (AND logic).

```typescript
import { requireAllPermissions } from '../middleware/permissions';

router.post('/applications/:id/approve', 
  requireAuth, 
  requireAllPermissions('applications.view', 'applications.approve'),
  handler
);
```

### requireResourcePermission(permissionKey, resourceType, getResourceId)

Checks resource-specific permission.

```typescript
import { requireResourcePermission } from '../middleware/permissions';

router.get('/products/:productId/forms', 
  requireAuth, 
  requireResourcePermission(
    'products.view',
    'product',
    (req) => req.params.productId
  ),
  handler
);
```

### requireOwnershipOrPermission(resourceType, getResourceId, permissionKey)

Requires EITHER ownership OR permission (combined check).

```typescript
import { requireOwnershipOrPermission } from '../middleware/ownershipPermissions';

router.get('/applications/:id',
  requireAuth,
  requireOwnershipOrPermission(
    'application',
    (req) => req.params.id,
    'applications.view_all'  // Admin/ops permission
  ),
  handler
);
```

**Logic:**
1. Check if user has global permission → Grant
2. Check if user owns the resource → Grant
3. Deny with 403

---

## Service Layer Reference

### PermissionService

```typescript
import { PermissionService } from '../services/permissionService';

// Check permission
const hasPermission = await PermissionService.hasPermission(
  userId, 
  'applications.view',
  userRoles // Optional, enables admin fast-path
);

// Check any permission (OR logic)
const hasAny = await PermissionService.hasAnyPermission(
  userId,
  ['applications.view', 'applications.view_all'],
  userRoles
);

// Check all permissions (AND logic)
const hasAll = await PermissionService.hasAllPermissions(
  userId,
  ['applications.view', 'applications.approve'],
  userRoles
);

// Get all permissions
const permissions = await PermissionService.getUserPermissions(userId, userRoles);

// Clear cache
PermissionService.clearUserCache(userId);
PermissionService.clearRoleCache('agent');
```

### RoleService

```typescript
import { RoleService } from '../services/roleService';

// Assign role
await RoleService.assignRole(
  userId,
  'agent',
  grantedBy,
  ipAddress,
  { expiresAt: new Date('2026-12-31') }
);

// Revoke role
await RoleService.revokeRole(
  userId,
  'agent',
  performedBy,
  ipAddress
);

// Check if role can be deleted
const canDelete = await RoleService.canDeleteRole(roleId);
```

### Permission Cache

```typescript
import { permissionCache } from '../services/permissionCache';

// Get cached permissions
const permissions = permissionCache.get(userId);

// Set cached permissions
permissionCache.set(userId, ['applications.view', 'documents.upload']);

// Invalidate cache
permissionCache.invalidate(userId);
permissionCache.invalidateRole('agent');
permissionCache.invalidatePermission('applications.view');

// Get stats
const stats = permissionCache.getStats();
// { size: 120 }
```

---

## Error Responses

### 401 Unauthorized
```json
{
  "error": "unauthorized"
}
```

### 403 Forbidden
```json
{
  "error": "forbidden",
  "message": "Insufficient permissions"
}
```

### 400 Bad Request
```json
{
  "error": "invalid_request",
  "details": [
    {
      "path": ["key"],
      "message": "Required"
    }
  ]
}
```

### 409 Conflict
```json
{
  "error": "permission_already_exists",
  "message": "Permission with key 'applications.view' already exists"
}
```

---

## Rate Limiting

No specific rate limits applied to permission checks, but general API rate limits apply (100 requests/minute per user).

## Audit Considerations

All permission grants and revocations are logged to `permission_audit_log` with:
- Action (`granted`, `revoked`, `expired`)
- Entity type and ID
- User affected
- Performer (user or system)
- Timestamp
- IP address
- Additional details (JSON)

Audit logs are retained indefinitely for compliance purposes.
