# Permission System Code Examples

This document provides practical code examples for using the permission system.

## Table of Contents

- [Route Examples](#route-examples)
- [Service Layer Examples](#service-layer-examples)
- [Admin UI Examples](#admin-ui-examples)
- [Testing Examples](#testing-examples)
- [Database Query Examples](#database-query-examples)

---

## Route Examples

### Example 1: Simple Permission Check

```typescript
import { requireAuth } from '../middleware/auth';
import { requirePermission } from '../middleware/permissions';

// Only users with 'reports.view' permission can access
router.get('/admin/reports', 
  requireAuth, 
  requirePermission('reports.view'),
  async (req, res) => {
    const reports = await getReports();
    return res.json({ reports });
  }
);
```

### Example 2: Multiple Permissions (OR Logic)

```typescript
// User needs 'applications.approve' OR 'applications.manage'
router.post('/admin/applications/:id/approve', 
  requireAuth, 
  requirePermission('applications.approve', 'applications.manage'),
  async (req, res) => {
    const applicationId = parseInt(req.params.id as string, 10);
    await approveApplication(applicationId, req.user.id);
    return res.json({ success: true });
  }
);
```

### Example 3: Multiple Permissions (AND Logic)

```typescript
import { requireAllPermissions } from '../middleware/permissions';

// User needs BOTH permissions
router.delete('/admin/users/:id', 
  requireAuth, 
  requireAllPermissions('users.view', 'users.delete'),
  async (req, res) => {
    const userId = parseInt(req.params.id as string, 10);
    await deleteUser(userId);
    return res.json({ success: true });
  }
);
```

### Example 4: Ownership + Permission

```typescript
import { requireOwnershipOrPermission } from '../middleware/ownershipPermissions';

// User can view their own application OR has view_all permission
router.get('/applications/:id',
  requireAuth,
  requireOwnershipOrPermission(
    'application',
    (req) => req.params.id,
    'applications.view_all'
  ),
  async (req, res) => {
    const applicationId = parseInt(req.params.id as string, 10);
    const application = await getApplicationById(applicationId);
    return res.json({ application });
  }
);
```

### Example 5: Resource-Level Permission

```typescript
import { requireResourcePermission } from '../middleware/permissions';

// Check permission for specific product
router.get('/products/:productId/forms',
  requireAuth,
  requireResourcePermission(
    'products.view',
    'product',
    (req) => parseInt(req.params.productId as string, 10)
  ),
  async (req, res) => {
    const productId = parseInt(req.params.productId as string, 10);
    const forms = await getProductForms(productId);
    return res.json({ forms });
  }
);
```

### Example 6: Handler-Level Permission Check

```typescript
import { checkPermission } from '../middleware/permissions';

router.get('/applications', 
  requireAuth,
  async (req, res) => {
    const userId = req.user.id;
    
    // Check permission in handler for complex logic
    const canViewAll = await checkPermission(req, 'applications.view_all');
    
    if (canViewAll) {
      // Admin/ops: return all applications
      const applications = await getAllApplications();
      return res.json({ applications });
    } else {
      // User: return only their applications
      const applications = await getUserApplications(userId);
      return res.json({ applications });
    }
  }
);
```

### Example 7: Attach Permissions to Request

```typescript
import { attachUserPermissions } from '../middleware/permissions';

// Attach permissions to req.user for later checks
router.get('/dashboard',
  requireAuth,
  attachUserPermissions(),  // ← Adds req.user.permissions
  async (req, res) => {
    const permissions = req.user.permissions;
    
    // Build dashboard based on permissions
    const dashboard = {
      canViewReports: permissions.includes('reports.view'),
      canManageUsers: permissions.includes('users.manage_roles'),
      canApproveApps: permissions.includes('applications.approve'),
    };
    
    return res.json({ dashboard });
  }
);
```

---

## Service Layer Examples

### Example 1: Check Permission in Service

```typescript
import { PermissionService } from '../services/permissionService';

export class ApplicationService {
  static async getApplications(userId: string, userRoles: string[]) {
    // Check if user can view all applications
    const canViewAll = await PermissionService.hasPermission(
      userId,
      'applications.view_all',
      userRoles
    );
    
    if (canViewAll) {
      return getAllApplications();
    } else {
      return getUserApplications(userId);
    }
  }
}
```

### Example 2: Assign Role with Audit

```typescript
import { RoleService } from '../services/roleService';

export async function promoteToAgent(
  userId: string,
  promotedBy: string,
  ipAddress: string
) {
  // Assign agent role
  await RoleService.assignRole(
    userId,
    'agent',
    promotedBy,
    ipAddress,
    { expiresAt: new Date('2026-12-31') }  // Expires end of year
  );
  
  // Cache is automatically invalidated
  // Audit log is automatically created
}
```

### Example 3: Grant Temporary Permission

```typescript
import { RoleService } from '../services/roleService';

export async function grantTemporaryApprovalAccess(
  userId: string,
  grantedBy: string,
  ipAddress: string,
  days: number = 30
) {
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + days);
  
  await RoleService.grantPermission(
    userId,
    'applications.approve',
    grantedBy,
    ipAddress,
    { expiresAt }
  );
}
```

### Example 4: Clear Cache on Permission Change

```typescript
import { PermissionService } from '../services/permissionService';

export async function updateRolePermissions(roleId: number, permissionIds: number[]) {
  // Update role permissions
  await roles.updateRolePermissions(roleId, permissionIds);
  
  // Invalidate cache for all users with this role
  const role = await roles.getRoleById(roleId);
  PermissionService.clearRoleCache(role.key);
}
```

---

## Admin UI Examples

### Example 1: Check User Permissions

```typescript
import { useQuery } from '@tanstack/react-query';
import { AdminApi } from '../../lib/api';

function UserPermissionsView({ userId }: { userId: number }) {
  const { data, isLoading } = useQuery({
    queryKey: ['userEffectivePermissions', userId],
    queryFn: async () => {
      const { data } = await AdminApi.getUserEffectivePermissions(userId);
      return data;
    },
  });

  if (isLoading) return <CircularProgress />;

  return (
    <Box>
      <Typography variant="h6">Effective Permissions</Typography>
      <Stack spacing={1}>
        {data.permissions.map((perm: string) => (
          <Chip key={perm} label={perm} size="small" />
        ))}
      </Stack>
    </Box>
  );
}
```

### Example 2: Assign Role with Expiry

```typescript
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AdminApi } from '../../lib/api';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';

function AssignRoleDialog({ userId, onClose }: { userId: number; onClose: () => void }) {
  const [roleKey, setRoleKey] = useState('');
  const [expiresAt, setExpiresAt] = useState<Date | null>(null);
  const [noExpiration, setNoExpiration] = useState(true);
  
  const queryClient = useQueryClient();

  const assignMutation = useMutation({
    mutationFn: () => AdminApi.assignRoleToUser(userId, {
      role_key: roleKey,
      expires_at: noExpiration ? undefined : expiresAt?.toISOString(),
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['userRoles'] });
      onClose();
    },
  });

  return (
    <Dialog open onClose={onClose}>
      <DialogTitle>Assign Role</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <FormControl fullWidth>
            <InputLabel>Role</InputLabel>
            <Select value={roleKey} onChange={(e) => setRoleKey(e.target.value)}>
              <MenuItem value="agent">Agent</MenuItem>
              <MenuItem value="ops">Operations</MenuItem>
              <MenuItem value="user">User</MenuItem>
            </Select>
          </FormControl>
          
          <FormControlLabel
            control={
              <Checkbox
                checked={noExpiration}
                onChange={(e) => setNoExpiration(e.target.checked)}
              />
            }
            label="No expiration"
          />
          
          {!noExpiration && (
            <LocalizationProvider dateAdapter={AdapterDateFns}>
              <DatePicker
                label="Expires On"
                value={expiresAt}
                onChange={(date) => setExpiresAt(date)}
              />
            </LocalizationProvider>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button onClick={() => assignMutation.mutate()} variant="contained">
          Assign
        </Button>
      </DialogActions>
    </Dialog>
  );
}
```

### Example 3: View Audit Log

```typescript
import { useQuery } from '@tanstack/react-query';
import { AdminApi } from '../../lib/api';

function PermissionAuditLog({ userId }: { userId?: number }) {
  const [page, setPage] = useState(1);
  
  const { data, isLoading } = useQuery({
    queryKey: ['permissionAudit', userId, page],
    queryFn: async () => {
      const { data } = await AdminApi.getPermissionAuditLog({
        userId,
        offset: (page - 1) * 20,
        limit: 20,
      });
      return data;
    },
  });

  if (isLoading) return <CircularProgress />;

  return (
    <Box>
      <Typography variant="h6">Audit Log</Typography>
      <Stack spacing={2}>
        {data.audit.map((entry: any) => (
          <Card key={entry.id}>
            <CardContent>
              <Stack direction="row" justifyContent="space-between">
                <Typography variant="caption" color="text.secondary">
                  {format(new Date(entry.performed_at), 'MMM d, yyyy \'at\' h:mm a')}
                </Typography>
                <Chip label={entry.action.toUpperCase()} size="small" />
              </Stack>
              <Typography variant="body2" sx={{ mt: 1 }}>
                {entry.performer_email} {entry.action} {entry.entity_type} for {entry.user_email}
              </Typography>
            </CardContent>
          </Card>
        ))}
      </Stack>
      <Pagination count={Math.ceil(data.total / 20)} page={page} onChange={(_, v) => setPage(v)} />
    </Box>
  );
}
```

---

## Testing Examples

### Example 1: Unit Test for PermissionService

```typescript
import { PermissionService } from '../permissionService';
import { permissionCache } from '../permissionCache';

describe('PermissionService', () => {
  beforeEach(() => {
    permissionCache.clear();
  });

  describe('hasPermission', () => {
    it('should return true for admin users (fast-path)', async () => {
      const result = await PermissionService.hasPermission(
        1,
        'applications.view',
        ['admin']  // Admin role
      );
      expect(result).toBe(true);
    });

    it('should use cache on second call', async () => {
      const userIdStr = '5';
      
      // First call (cache miss)
      const spy = jest.spyOn(userPermissions, 'getUserEffectivePermissions');
      const result1 = await PermissionService.hasPermission(5, 'applications.view');
      expect(spy).toHaveBeenCalledTimes(1);
      
      // Second call (cache hit)
      const result2 = await PermissionService.hasPermission(5, 'applications.view');
      expect(spy).toHaveBeenCalledTimes(1);  // No additional call
      
      spy.mockRestore();
    });

    it('should return false for missing permission', async () => {
      jest.spyOn(userPermissions, 'getUserEffectivePermissions').mockResolvedValue([]);
      
      const result = await PermissionService.hasPermission(5, 'applications.delete');
      expect(result).toBe(false);
    });
  });

  describe('clearUserCache', () => {
    it('should invalidate user cache', () => {
      permissionCache.set('5', ['applications.view']);
      expect(permissionCache.get('5')).not.toBeNull();
      
      PermissionService.clearUserCache(5);
      expect(permissionCache.get('5')).toBeNull();
    });
  });
});
```

### Example 2: Integration Test for Route

```typescript
import request from 'supertest';
import app from '../server';
import { createUser, generateToken } from './helpers';

describe('GET /applications/:id', () => {
  it('should allow owner to view their application', async () => {
    const user = await createUser({ email: 'user@test.com', roles: ['user'] });
    const app = await createApplication({ user_id: user.id });
    const token = generateToken(user);
    
    const res = await request(app)
      .get(`/applications/${app.id}`)
      .set('Authorization', `Bearer ${token}`);
    
    expect(res.status).toBe(200);
    expect(res.body.application.id).toBe(app.id);
  });

  it('should deny non-owner without permission', async () => {
    const user1 = await createUser({ email: 'user1@test.com', roles: ['user'] });
    const user2 = await createUser({ email: 'user2@test.com', roles: ['user'] });
    const app = await createApplication({ user_id: user1.id });
    const token = generateToken(user2);
    
    const res = await request(app)
      .get(`/applications/${app.id}`)
      .set('Authorization', `Bearer ${token}`);
    
    expect(res.status).toBe(403);
  });

  it('should allow admin to view any application', async () => {
    const user = await createUser({ email: 'user@test.com', roles: ['user'] });
    const admin = await createUser({ email: 'admin@test.com', roles: ['admin'] });
    const app = await createApplication({ user_id: user.id });
    const token = generateToken(admin);
    
    const res = await request(app)
      .get(`/applications/${app.id}`)
      .set('Authorization', `Bearer ${token}`);
    
    expect(res.status).toBe(200);
  });
});
```

### Example 3: Test Cache Performance

```typescript
describe('Permission Cache Performance', () => {
  it('should cache user permissions', async () => {
    const userId = 5;
    const spy = jest.spyOn(userPermissions, 'getUserEffectivePermissions')
      .mockResolvedValue([{ permission_key: 'applications.view' }]);
    
    // First call - cache miss
    const start1 = Date.now();
    await PermissionService.hasPermission(userId, 'applications.view');
    const duration1 = Date.now() - start1;
    
    // Second call - cache hit
    const start2 = Date.now();
    await PermissionService.hasPermission(userId, 'applications.view');
    const duration2 = Date.now() - start2;
    
    expect(spy).toHaveBeenCalledTimes(1);  // Only one database query
    expect(duration2).toBeLessThan(duration1);  // Second call faster
    
    spy.mockRestore();
  });
});
```

---

## Service Layer Examples

### Example 1: Programmatic Permission Check

```typescript
import { PermissionService } from '../services/permissionService';

async function sendNotificationToAdmins(notification: Notification) {
  // Get all users
  const users = await getAllUsers();
  
  // Filter users with notification permission
  const recipients = [];
  for (const user of users) {
    const canReceive = await PermissionService.hasPermission(
      user.id,
      'system.notifications',
      user.roles
    );
    
    if (canReceive) {
      recipients.push(user);
    }
  }
  
  // Send notification
  await sendNotifications(recipients, notification);
}
```

### Example 2: Batch Permission Check

```typescript
import { PermissionService } from '../services/permissionService';

async function getUserDashboardData(userId: string, userRoles: string[]) {
  // Check multiple permissions in parallel
  const [canViewApps, canViewReports, canManageUsers] = await Promise.all([
    PermissionService.hasPermission(userId, 'applications.view', userRoles),
    PermissionService.hasPermission(userId, 'reports.view', userRoles),
    PermissionService.hasPermission(userId, 'users.manage_roles', userRoles),
  ]);
  
  return {
    showApplications: canViewApps,
    showReports: canViewReports,
    showUserManagement: canManageUsers,
  };
}
```

### Example 3: Custom Role Assignment Logic

```typescript
import { RoleService } from '../services/roleService';

export async function onboardNewAgent(
  email: string,
  createdBy: string,
  ipAddress: string
) {
  // Create user
  const user = await createUser({ email, roles: [] });
  
  // Assign agent role with expiry (trial period)
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + 90);  // 90-day trial
  
  await RoleService.assignRole(
    user.id,
    'agent',
    createdBy,
    ipAddress,
    { expiresAt }
  );
  
  return user;
}
```

---

## Database Query Examples

### Example 1: Find Users with Permission

```sql
-- Find all users with 'applications.approve' permission
SELECT DISTINCT u.id, u.email
FROM users u
LEFT JOIN user_roles ur ON ur.user_id = u.id AND (ur.expires_at IS NULL OR ur.expires_at > GETUTCDATE())
LEFT JOIN role_permissions rp ON rp.role_id = ur.role_id
LEFT JOIN permissions p1 ON p1.id = rp.permission_id
LEFT JOIN user_permissions up ON up.user_id = u.id AND (up.expires_at IS NULL OR up.expires_at > GETUTCDATE())
LEFT JOIN permissions p2 ON p2.id = up.permission_id
WHERE (p1.key = 'applications.approve' OR p2.key = 'applications.approve')
  AND u.deleted_at IS NULL;
```

### Example 2: Find Roles with Permission

```sql
-- Find all roles that have 'applications.approve'
SELECT r.id, r.key, r.name
FROM roles r
JOIN role_permissions rp ON rp.role_id = r.id
JOIN permissions p ON p.id = rp.permission_id
WHERE p.key = 'applications.approve';
```

### Example 3: Find Expiring Permissions (Next 7 Days)

```sql
-- Find all permissions expiring in next 7 days
SELECT 
  u.email,
  r.name as role_name,
  ur.expires_at,
  DATEDIFF(day, GETUTCDATE(), ur.expires_at) as days_until_expiry
FROM user_roles ur
JOIN users u ON u.id = ur.user_id
JOIN roles r ON r.id = ur.role_id
WHERE ur.expires_at IS NOT NULL
  AND ur.expires_at > GETUTCDATE()
  AND ur.expires_at <= DATEADD(day, 7, GETUTCDATE())
ORDER BY ur.expires_at ASC;
```

### Example 4: Audit Recent Permission Changes

```sql
-- Find all permission changes in last 24 hours
SELECT 
  pal.action,
  pal.entity_type,
  u1.email as affected_user,
  u2.email as performed_by,
  pal.performed_at,
  pal.details
FROM permission_audit_log pal
LEFT JOIN users u1 ON u1.id = pal.user_id
LEFT JOIN users u2 ON u2.id = pal.performed_by
WHERE pal.performed_at >= DATEADD(hour, -24, GETUTCDATE())
ORDER BY pal.performed_at DESC;
```

### Example 5: Count Permissions by Role

```sql
-- Count permissions for each role
SELECT 
  r.key,
  r.name,
  COUNT(rp.permission_id) as permission_count
FROM roles r
LEFT JOIN role_permissions rp ON rp.role_id = r.id
GROUP BY r.id, r.key, r.name
ORDER BY permission_count DESC;
```

---

## Advanced Examples

### Example 1: Multi-Tenant Resource Permissions

```typescript
// Grant user access to specific product
import { resourcePermissions } from '../queries';

async function grantProductAccess(
  userId: number,
  productId: number,
  grantedBy: number,
  ipAddress: string
) {
  // Get permission ID for products.view
  const permission = await permissions.getPermissionByKey('products.view');
  
  // Grant resource-specific permission
  await resourcePermissions.grantResourcePermission({
    userId,
    resourceType: 'product',
    resourceId: productId,
    permissionId: permission.id,
    grantedBy,
    expiresAt: null,  // Permanent
  });
  
  // Audit log
  await permissionAudit.logPermissionGrant(
    String(userId),
    'resource_permission',
    permission.id,
    String(grantedBy),
    ipAddress,
    JSON.stringify({ resource_type: 'product', resource_id: productId })
  );
}
```

### Example 2: Conditional Permissions

```typescript
// Grant permission only if user meets criteria
async function grantConditionalPermission(
  userId: string,
  permissionKey: string,
  grantedBy: string,
  ipAddress: string
) {
  // Check prerequisites
  const user = await getUserById(userId);
  
  if (user.kyc_status !== 'APPROVED') {
    throw new Error('User must complete KYC before receiving this permission');
  }
  
  if (!user.email_verified) {
    throw new Error('User must verify email');
  }
  
  // Grant permission
  await RoleService.grantPermission(
    userId,
    permissionKey,
    grantedBy,
    ipAddress
  );
}
```

### Example 3: Permission Dependency Check

```typescript
// Check if user has required permissions before granting new one
async function grantAdvancedPermission(
  userId: string,
  grantedBy: string,
  ipAddress: string
) {
  // Check prerequisites
  const hasBasic = await PermissionService.hasPermission(userId, 'reports.view');
  const hasExport = await PermissionService.hasPermission(userId, 'reports.export');
  
  if (!hasBasic || !hasExport) {
    throw new Error('User must have reports.view and reports.export before receiving reports.manage');
  }
  
  // Grant advanced permission
  await RoleService.grantPermission(
    userId,
    'reports.manage',
    grantedBy,
    ipAddress
  );
}
```

---

## Performance Tips

### Tip 1: Batch Permission Checks

```typescript
// ✅ GOOD: Parallel checks
const [canView, canEdit, canDelete] = await Promise.all([
  PermissionService.hasPermission(userId, 'applications.view', userRoles),
  PermissionService.hasPermission(userId, 'applications.update', userRoles),
  PermissionService.hasPermission(userId, 'applications.delete', userRoles),
]);

// ❌ BAD: Sequential checks
const canView = await PermissionService.hasPermission(userId, 'applications.view', userRoles);
const canEdit = await PermissionService.hasPermission(userId, 'applications.update', userRoles);
const canDelete = await PermissionService.hasPermission(userId, 'applications.delete', userRoles);
```

### Tip 2: Use Middleware for Common Checks

```typescript
// ✅ GOOD: Middleware handles permission check
router.get('/applications',
  requireAuth,
  requirePermission('applications.view'),
  handler
);

// ❌ BAD: Manual check in every handler
router.get('/applications',
  requireAuth,
  async (req, res) => {
    const hasPermission = await PermissionService.hasPermission(...);
    if (!hasPermission) return res.status(403).json({ error: 'forbidden' });
    // ... handler logic
  }
);
```

### Tip 3: Pass userRoles for Fast-Path

```typescript
// ✅ GOOD: Enables admin fast-path
const hasPermission = await PermissionService.hasPermission(
  userId,
  'applications.view',
  userRoles  // ← Enables optimization
);

// ❌ BAD: Misses fast-path optimization
const hasPermission = await PermissionService.hasPermission(
  userId,
  'applications.view'
  // userRoles not passed - always queries database
);
```

---

## Summary

The permission system provides flexible, auditable, and performant access control. Use these examples as reference when implementing permission checks in your code.

For more information:
- `docs/PERMISSIONS_SYSTEM.md` - Architecture overview
- `docs/PERMISSIONS_API.md` - API reference
- `docs/PERMISSIONS_MIGRATION_GUIDE.md` - Migration guide
- `docs/PERMISSIONS_OWNERSHIP.md` - Ownership pattern guide
