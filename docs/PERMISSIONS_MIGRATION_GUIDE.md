# Permission System Migration Guide

This guide helps developers migrate routes from the old role-based system to the new granular permission system.

## Table of Contents

- [Migration Overview](#migration-overview)
- [Migration Patterns](#migration-patterns)
- [Priority Groups](#priority-groups)
- [Testing Guidelines](#testing-guidelines)
- [Rollback Plan](#rollback-plan)

---

## Migration Overview

### Old System (Role-Based)

```typescript
router.get('/applications', 
  requireAuth, 
  requireRole('admin', 'ops'),  // Hard-coded roles
  handler
);
```

**Limitations:**
- Roles hard-coded in middleware
- No fine-grained control
- Cannot grant temporary access
- No audit trail
- Difficult to customize per user

### New System (Permission-Based)

```typescript
router.get('/applications', 
  requireAuth, 
  requirePermission('applications.view_all'),  // Granular permission
  handler
);
```

**Benefits:**
- Database-driven permissions
- Granular control
- Time-limited access
- Full audit trail
- Easy customization

---

## Migration Patterns

### Pattern 1: Simple Role Replacement

**Before:**
```typescript
router.get('/admin/reports', 
  requireAuth, 
  requireRole('admin', 'ops'),
  handler
);
```

**After:**
```typescript
router.get('/admin/reports', 
  requireAuth, 
  requirePermission('reports.view'),
  handler
);
```

**Steps:**
1. Identify which permission matches the route's function
2. Replace `requireRole` with `requirePermission`
3. Admin/ops users automatically have all permissions (fast-path)

---

### Pattern 2: Multiple Permissions (OR Logic)

When ANY of several permissions should grant access:

**Before:**
```typescript
router.post('/applications/:id/approve', 
  requireAuth, 
  requireRole('admin', 'ops'),
  handler
);
```

**After:**
```typescript
router.post('/applications/:id/approve', 
  requireAuth, 
  requirePermission('applications.approve', 'applications.manage'),
  handler
);
```

**Note:** `requirePermission` accepts multiple permission keys. User needs only ONE of them.

---

### Pattern 3: Multiple Permissions (AND Logic)

When ALL permissions are required:

**Before:**
```typescript
router.post('/users/:id/delete', 
  requireAuth, 
  requireRole('admin'),
  handler
);
```

**After:**
```typescript
router.post('/users/:id/delete', 
  requireAuth, 
  requireAllPermissions('users.view', 'users.delete'),
  handler
);
```

---

### Pattern 4: Ownership + Permission

**Before:**
```typescript
router.get('/applications/:id', 
  requireAuth, 
  requireOwnerOrRole(),  // Custom middleware checking ownership or admin
  handler
);
```

**After:**
```typescript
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
1. Check if user has global `applications.view_all` permission → Grant
2. Check if user owns application (user_id match or created_by_agent_id match) → Grant
3. Deny with 403

**Resources Supported:**
- `application` - Checks `user_id` or `created_by_agent_id`
- `document` - Checks `user_id`
- `kyc_session` - Checks `user_id`

---

### Pattern 5: Resource-Level Permission

For per-resource access (e.g., per-product access):

**Before:**
```typescript
router.get('/products/:productId/forms', 
  requireAuth, 
  requireRole('admin', 'ops', 'agent'),
  handler
);
```

**After (Option A - Global Permission):**
```typescript
router.get('/products/:productId/forms', 
  requireAuth, 
  requirePermission('products.view'),
  handler
);
```

**After (Option B - Resource Permission):**
```typescript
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

Option B allows granting permission to specific products, not all products.

---

### Pattern 6: Handler-Level Checks (Complex Logic)

For complex authorization logic:

**Before:**
```typescript
const isAuthorized = isOwner || isCreatingAgent || isAdmin;
if (!isAuthorized) {
  return res.status(403).json({ error: 'forbidden' });
}
```

**After:**
```typescript
import { checkPermission } from '../middleware/permissions';

// Use combined middleware (preferred)
router.get('/...',
  requireAuth,
  requireOwnershipOrPermission('application', (req) => req.params.id, 'applications.view_all'),
  handler
);

// OR check permission in handler (if complex logic required)
const hasPermission = await checkPermission(req, 'applications.view_all');
const isOwner = await checkApplicationOwnership(req.user.id, applicationId);

if (!hasPermission && !isOwner) {
  return res.status(403).json({ error: 'forbidden' });
}
```

---

## Priority Groups

Migrate routes in priority order to minimize risk.

### Priority 1: Applications (Week 1)

**Files:**
- `backend/src/routes/admin.ts` - Admin endpoints
- `backend/src/routes/applications.*.ts` - Application routes

**Permissions:**
- `applications.view`
- `applications.create`
- `applications.update`
- `applications.delete`
- `applications.approve`
- `applications.reject`
- `applications.reassign`
- `applications.view_all`
- `applications.export`
- `applications.cancel`

**Example Routes:**
```typescript
// View own applications
router.get('/applications', 
  requireAuth, 
  requirePermission('applications.view'),
  handler
);

// View all applications (admin/ops)
router.get('/admin/applications', 
  requireAuth, 
  requirePermission('applications.view_all'),
  handler
);

// View specific application (ownership or permission)
router.get('/applications/:id', 
  requireAuth, 
  requireOwnershipOrPermission('application', (req) => req.params.id, 'applications.view_all'),
  handler
);

// Approve application
router.post('/admin/applications/:id/approve', 
  requireAuth, 
  requirePermission('applications.approve'),
  handler
);
```

### Priority 2: Agents, Products, Workflows (Week 2)

**Files:**
- `backend/src/routes/agents.ts`
- `backend/src/routes/products.ts`
- `backend/src/routes/workflow.*.ts`

**Permissions:**
- `users.view`, `users.create`, `users.update`, `users.delete`, `users.manage_roles`, `users.manage_permissions`
- `products.view`, `products.create`, `products.update`, `products.delete`, `products.manage`, `products.settings`
- `workflows.view`, `workflows.manage`, `workflows.override`, `workflows.history`

### Priority 3: KYC, Documents (Week 3)

**Files:**
- `backend/src/routes/kyc*.ts`
- `backend/src/routes/documents.ts`
- Admin KYC routes (15 files)

**Permissions:**
- `kyc.view`, `kyc.review`, `kyc.approve`, `kyc.reject`, `kyc.override`, `kyc.documents`
- `documents.view`, `documents.upload`, `documents.delete`, `documents.ocr_review`

### Priority 4: Remaining Routes (Week 4)

**Files:**
- Profile, notifications, reports, etc.

**Permissions:**
- `reports.view`, `reports.export`, `reports.create`, `reports.manage`
- `system.settings`, `system.audit_logs`, `system.api_keys`, etc.

---

## Testing Guidelines

### Pre-Deployment Checklist

Before migrating a route:

1. ✅ Identify current authorization logic
2. ✅ Map to appropriate permission(s)
3. ✅ Verify permission exists in database
4. ✅ Update route middleware
5. ✅ Test with multiple user roles:
   - Admin (should always pass)
   - Ops (should pass for most operations)
   - Agent (limited permissions)
   - User (minimal permissions)
   - Unauthenticated (should fail)

### Testing Scenarios

#### Test 1: Admin Fast-Path
```bash
# Admin user should bypass all permission checks
curl -H "Authorization: Bearer $ADMIN_TOKEN" \
  http://localhost:4001/admin/applications
# Expected: 200 OK
```

#### Test 2: Permission Check
```bash
# Ops user with applications.view_all permission
curl -H "Authorization: Bearer $OPS_TOKEN" \
  http://localhost:4001/admin/applications
# Expected: 200 OK

# User without permission
curl -H "Authorization: Bearer $USER_TOKEN" \
  http://localhost:4001/admin/applications
# Expected: 403 Forbidden
```

#### Test 3: Ownership Check
```bash
# User viewing their own application
curl -H "Authorization: Bearer $USER_TOKEN" \
  http://localhost:4001/applications/123
# Expected: 200 OK (if owns application)
# Expected: 403 Forbidden (if doesn't own)
```

#### Test 4: Cache Performance
```bash
# First request (cache miss)
time curl -H "Authorization: Bearer $USER_TOKEN" \
  http://localhost:4001/permissions/me

# Second request (cache hit, should be faster)
time curl -H "Authorization: Bearer $USER_TOKEN" \
  http://localhost:4001/permissions/me
```

### Integration Testing

```typescript
describe('Application Routes with Permissions', () => {
  it('should allow admin to view all applications', async () => {
    const res = await request(app)
      .get('/admin/applications')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
  });

  it('should deny user without permission', async () => {
    const res = await request(app)
      .get('/admin/applications')
      .set('Authorization', `Bearer ${userToken}`);
    expect(res.status).toBe(403);
  });

  it('should allow user to view their own application', async () => {
    const res = await request(app)
      .get(`/applications/${ownApplicationId}`)
      .set('Authorization', `Bearer ${userToken}`);
    expect(res.status).toBe(200);
  });

  it('should deny user viewing others application', async () => {
    const res = await request(app)
      .get(`/applications/${othersApplicationId}`)
      .set('Authorization', `Bearer ${userToken}`);
    expect(res.status).toBe(403);
  });
});
```

---

## Rollback Plan

If issues arise during migration:

### Step 1: Identify Issue
- Check error logs
- Identify which route is failing
- Determine if it's a permission issue or implementation bug

### Step 2: Immediate Fix

**Option A: Revert Route**
```typescript
// Revert to old middleware
router.get('/applications', 
  requireAuth, 
  requireRole('admin', 'ops'),  // Restored
  handler
);
```

**Option B: Quick Permission Grant**
```sql
-- Grant missing permission to role
INSERT INTO role_permissions (role_id, permission_id)
VALUES (
  (SELECT id FROM roles WHERE key = 'ops'),
  (SELECT id FROM permissions WHERE key = 'applications.view_all')
);

-- Clear cache
-- Happens automatically on next permission check
```

### Step 3: Deploy Fix
```bash
cd backend
yarn build
yarn migration:run  # If database changes needed
./deploy-staging.ps1
```

### Step 4: Verify Fix
```bash
# Test the problematic route
curl -H "Authorization: Bearer $TOKEN" \
  http://nedaccess.today-ww.net/api/admin/applications

# Check logs
ssh deployer@nedaccess.today-ww.net "pm2 logs backend-staging --lines 50"
```

### Step 5: Root Cause Analysis
- Why did the migration fail?
- Was the permission mapping incorrect?
- Was the middleware misconfigured?
- Update documentation and tests to prevent recurrence

---

## Common Pitfalls

### Pitfall 1: Forgetting Admin Fast-Path

**Problem:** Testing only with admin users masks permission issues.

**Solution:** Test with ops, agent, and user roles.

### Pitfall 2: Cache Invalidation

**Problem:** Permission changes not reflected immediately.

**Solution:** Cache auto-invalidates on permission changes. Max delay: 5 minutes (TTL).

### Pitfall 3: Resource Permission Confusion

**Problem:** Using resource permissions when global permissions are sufficient.

**Solution:** Use resource permissions only for per-resource access (e.g., per-product).

### Pitfall 4: Ownership Check Ordering

**Problem:** Checking ownership before permission (inefficient).

**Solution:** `requireOwnershipOrPermission` checks permission first (faster for admin/ops).

---

## Migration Checklist Template

```markdown
## Route: [METHOD /path]

- [ ] Current authorization: requireRole(...roles)
- [ ] Mapped permission: permission.key
- [ ] Migration pattern: [1-6]
- [ ] Updated route file
- [ ] Tested with admin
- [ ] Tested with ops
- [ ] Tested with agent
- [ ] Tested with user
- [ ] Tested ownership check (if applicable)
- [ ] Cache performance verified
- [ ] Deployed to staging
- [ ] Verified on staging
- [ ] Deployed to production
```

---

## Support

For questions or issues during migration:
1. Check this guide
2. Review `docs/PERMISSIONS_SYSTEM.md` for architecture
3. Review `docs/PERMISSIONS_API.md` for API reference
4. Check `permission_audit_log` table for recent changes
5. Review backend logs: `pm2 logs backend-staging`
