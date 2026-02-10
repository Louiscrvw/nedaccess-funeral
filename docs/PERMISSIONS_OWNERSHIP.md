# Ownership vs Permission Pattern Guide

## Overview

The ownership + permission pattern solves a common authorization problem:

> "Users should be able to access their own resources, but admins and ops should be able to access any resource."

The new `requireOwnershipOrPermission` middleware provides a clean solution without hard-coding role checks.

---

## The Problem

### Old Approach (Anti-Pattern)

```typescript
router.get('/applications/:id', requireAuth, async (req, res) => {
  const userId = req.user.id;
  const userRoles = req.user.roles || [];
  const applicationId = req.params.id;
  
  // Get application
  const app = await getApplicationById(applicationId);
  
  // Authorization check (messy!)
  const isOwner = app.user_id === userId || app.created_by_agent_id === userId;
  const isAdmin = userRoles.includes('admin') || userRoles.includes('ops');
  
  if (!isOwner && !isAdmin) {
    return res.status(403).json({ error: 'forbidden' });
  }
  
  // ... rest of handler
});
```

**Problems:**
1. Hard-coded role checks (`admin`, `ops`)
2. Duplicate authorization logic in every route
3. Cannot customize per deployment
4. No audit trail
5. Difficult to add new privileged roles

---

## The Solution

### New Approach (Clean Pattern)

```typescript
router.get('/applications/:id',
  requireAuth,
  requireOwnershipOrPermission(
    'application',
    (req) => req.params.id,
    'applications.view_all'  // Database-driven permission
  ),
  handler
);
```

**Benefits:**
1. Database-driven permission (no code changes to add new roles)
2. Clean middleware pattern (reusable)
3. Admin fast-path optimization
4. Full audit trail
5. Consistent authorization logic

---

## How It Works

### Authorization Flow

```mermaid
graph TD
    Request[HTTP Request] --> Auth[requireAuth]
    Auth --> Middleware[requireOwnershipOrPermission]
    
    Middleware --> PermCheck{Has Permission?}
    PermCheck -->|Check| AdminFastPath{Is Admin/Ops?}
    AdminFastPath -->|Yes| Allow[Allow Access]
    AdminFastPath -->|No| CacheCheck{Cache Hit?}
    CacheCheck -->|Yes| CacheResult[Use Cached Result]
    CacheCheck -->|No| DatabaseQuery[Query Database]
    DatabaseQuery --> CacheResult
    CacheResult --> HasPerm{Has Permission?}
    
    HasPerm -->|Yes| Allow
    HasPerm -->|No| OwnerCheck{Check Ownership}
    
    OwnerCheck -->|Query DB| OwnershipDB[(Application DB)]
    OwnershipDB --> IsOwner{Is Owner?}
    IsOwner -->|Yes| Allow
    IsOwner -->|No| Deny[403 Forbidden]
    
    PermCheck -->|No Permission| OwnerCheck
```

### Implementation Details

```typescript
export function requireOwnershipOrPermission(
  resourceType: 'application' | 'document' | 'kyc_session',
  getResourceId: (req: Request) => string | number,
  permissionKey: string
) {
  return async (req: Request, res: Response, next: NextFunction) => {
    // 1. Extract user info
    const userId = req.user.id;
    const userRoles = req.user.roles || [];
    const resourceId = getResourceId(req);
    
    // 2. Check permission first (includes admin fast-path)
    const hasPermission = await PermissionService.hasPermission(
      userId,
      permissionKey,
      userRoles
    );
    
    if (hasPermission) {
      return next(); // Permission granted, skip ownership check
    }
    
    // 3. Check ownership (fallback)
    const isOwner = await checkOwnership(userId, resourceType, resourceId);
    
    if (isOwner) {
      return next(); // Owner access granted
    }
    
    // 4. Neither permission nor ownership
    return res.status(403).json({ error: 'forbidden' });
  };
}
```

---

## Supported Resource Types

### application

**Ownership Check:**
- `user_id` matches requesting user (user-submitted application)
- OR `created_by_agent_id` matches requesting user (agent-created application)

**Example Permissions:**
- `applications.view_all` - View any application
- `applications.update_all` - Update any application

**Example Routes:**
```typescript
// User views their own application, admin/ops can view any
router.get('/applications/:id',
  requireAuth,
  requireOwnershipOrPermission('application', (req) => req.params.id, 'applications.view_all'),
  handler
);

// User updates their own application, admin/ops can update any
router.put('/applications/:id',
  requireAuth,
  requireOwnershipOrPermission('application', (req) => req.params.id, 'applications.update_all'),
  handler
);
```

### document

**Ownership Check:**
- `user_id` matches requesting user

**Example Permissions:**
- `documents.view_all` - View any document

**Example Routes:**
```typescript
// User views their own document, admin/ops can view any
router.get('/documents/:id',
  requireAuth,
  requireOwnershipOrPermission('document', (req) => req.params.id, 'documents.view_all'),
  handler
);

// User deletes their own document, admin/ops can delete any
router.delete('/documents/:id',
  requireAuth,
  requireOwnershipOrPermission('document', (req) => req.params.id, 'documents.delete_all'),
  handler
);
```

### kyc_session

**Ownership Check:**
- `user_id` matches requesting user

**Example Permissions:**
- `kyc.view_all` - View any KYC session
- `kyc.review` - Review KYC submissions

**Example Routes:**
```typescript
// User views their own KYC session, admin/ops can view any
router.get('/kyc/sessions/:id',
  requireAuth,
  requireOwnershipOrPermission('kyc_session', (req) => req.params.id, 'kyc.view_all'),
  handler
);
```

---

## Adding New Resource Types

To support a new resource type (e.g., `report`):

### Step 1: Update Middleware

**File:** `backend/src/middleware/ownershipPermissions.ts`

```typescript
// Add to checkOwnership switch
case 'report':
  return checkReportOwnership(userId, resourceId);

// Add ownership check function
async function checkReportOwnership(
  userId: string | number,
  reportId: string | number
): Promise<boolean> {
  const report = await AppDataSource.query(
    'SELECT created_by FROM reports WHERE id = @0',
    [reportId]
  );
  
  return report.length > 0 && String(report[0].created_by) === String(userId);
}
```

### Step 2: Define Permission

Create permission in database:

```sql
INSERT INTO permissions ([key], [name], [description], resource_type, [action])
VALUES ('reports.view_all', 'View All Reports', 'View any user report', 'report', 'view');
```

### Step 3: Use in Routes

```typescript
router.get('/reports/:id',
  requireAuth,
  requireOwnershipOrPermission('report', (req) => req.params.id, 'reports.view_all'),
  handler
);
```

### Step 4: Grant Permission

Assign `reports.view_all` to admin and ops roles via admin UI or SQL:

```sql
INSERT INTO role_permissions (role_id, permission_id)
VALUES (
  (SELECT id FROM roles WHERE key = 'admin'),
  (SELECT id FROM permissions WHERE key = 'reports.view_all')
);
```

---

## When to Use Ownership + Permission

### ✅ Use `requireOwnershipOrPermission` When:

1. **Users own resources**: Applications, documents, KYC sessions, profiles
2. **Admin needs override**: Admin/ops should access any resource
3. **Ownership is simple**: Single user_id or created_by field

### ❌ Do NOT Use `requireOwnershipOrPermission` When:

1. **No ownership concept**: System settings, global configurations
2. **Complex ownership**: Multiple owners, hierarchical ownership
3. **Permission-only access**: Reports, audit logs (no user owns these)

For complex cases, implement custom middleware or use `checkPermission()` in handler.

---

## Performance Considerations

### Optimization 1: Admin Fast-Path

```typescript
// In PermissionService.hasPermission()
if (userRoles && (userRoles.includes('admin') || userRoles.includes('ops'))) {
  return true; // Skip all database queries
}
```

**Benefit:** 0 database queries for admin users.

### Optimization 2: Permission Check First

```typescript
// Check permission first (cached, fast)
const hasPermission = await PermissionService.hasPermission(...);
if (hasPermission) return next();

// Only check ownership if permission check fails (database query)
const isOwner = await checkOwnership(...);
```

**Benefit:** Ownership query skipped for admin/ops users.

### Optimization 3: Ownership Query Efficiency

```typescript
// ✅ GOOD: Single query with indexed columns
const app = await AppDataSource.query(
  'SELECT user_id, created_by_agent_id FROM applications WHERE id = @0',
  [applicationId]
);

// ❌ BAD: Multiple queries or unindexed columns
const app = await AppDataSource.query('SELECT * FROM applications WHERE id = @0', [applicationId]);
const user = await AppDataSource.query('SELECT * FROM users WHERE id = @0', [app.user_id]);
```

**Benefit:** Minimal database load, fast response.

---

## Code Examples

### Example 1: Application View (Ownership + Permission)

```typescript
// User can view their own application
// Admin/ops can view any application

router.get('/applications/:id',
  requireAuth,
  requireOwnershipOrPermission('application', (req) => req.params.id, 'applications.view_all'),
  async (req, res) => {
    const applicationId = parseInt(req.params.id as string, 10);
    const application = await getApplicationById(applicationId);
    return res.json({ application });
  }
);
```

### Example 2: Document Download (Ownership + Permission)

```typescript
// User can download their own document
// Admin/ops can download any document

router.get('/documents/:id/download',
  requireAuth,
  requireOwnershipOrPermission('document', (req) => req.params.id, 'documents.download_all'),
  async (req, res) => {
    const documentId = parseInt(req.params.id as string, 10);
    const document = await getDocumentById(documentId);
    // ... send file
  }
);
```

### Example 3: KYC Session Access (Ownership + Permission)

```typescript
// User can view their own KYC session
// Admin/ops can view any KYC session

router.get('/kyc/sessions/:id',
  requireAuth,
  requireOwnershipOrPermission('kyc_session', (req) => req.params.id, 'kyc.view_all'),
  async (req, res) => {
    const sessionId = parseInt(req.params.id as string, 10);
    const session = await getKycSessionById(sessionId);
    return res.json({ session });
  }
);
```

### Example 4: Admin-Only (Permission-Only)

```typescript
// No ownership concept - permission only

router.get('/admin/reports/summary',
  requireAuth,
  requirePermission('reports.view'),
  async (req, res) => {
    const summary = await getReportSummary();
    return res.json({ summary });
  }
);
```

### Example 5: Complex Logic (Handler Check)

```typescript
router.post('/applications/:id/submit',
  requireAuth,
  async (req, res) => {
    const userId = req.user.id;
    const userRoles = req.user.roles || [];
    const applicationId = parseInt(req.params.id as string, 10);
    
    // Get application
    const app = await getApplicationById(applicationId);
    
    // Complex authorization logic
    const canSubmit = 
      // Owner can submit
      (app.user_id === userId || app.created_by_agent_id === userId) ||
      // OR user has submit permission
      await PermissionService.hasPermission(userId, 'applications.submit_any', userRoles);
    
    if (!canSubmit) {
      return res.status(403).json({ error: 'forbidden' });
    }
    
    // ... rest of handler
  }
);
```

---

## Testing Ownership + Permission

### Unit Tests

```typescript
import { requireOwnershipOrPermission } from '../middleware/ownershipPermissions';

describe('requireOwnershipOrPermission', () => {
  it('should allow admin user (fast-path)', async () => {
    const req = { user: { id: 1, roles: ['admin'] }, params: { id: '123' } };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();
    
    const middleware = requireOwnershipOrPermission('application', (req) => req.params.id, 'applications.view_all');
    await middleware(req as any, res as any, next);
    
    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });

  it('should allow owner user', async () => {
    // Mock database to return application owned by user
    jest.spyOn(AppDataSource, 'query').mockResolvedValue([{ user_id: 5 }]);
    
    const req = { user: { id: 5, roles: ['user'] }, params: { id: '123' } };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();
    
    const middleware = requireOwnershipOrPermission('application', (req) => req.params.id, 'applications.view_all');
    await middleware(req as any, res as any, next);
    
    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });

  it('should deny non-owner without permission', async () => {
    // Mock: User doesn't own, doesn't have permission
    jest.spyOn(AppDataSource, 'query').mockResolvedValue([{ user_id: 10 }]);
    jest.spyOn(PermissionService, 'hasPermission').mockResolvedValue(false);
    
    const req = { user: { id: 5, roles: ['user'] }, params: { id: '123' } };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();
    
    const middleware = requireOwnershipOrPermission('application', (req) => req.params.id, 'applications.view_all');
    await middleware(req as any, res as any, next);
    
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });
});
```

### Integration Tests

```typescript
describe('Application Routes with Ownership', () => {
  it('should allow user to view their own application', async () => {
    // Create user and their application
    const user = await createUser({ email: 'user@test.com', roles: ['user'] });
    const app = await createApplication({ user_id: user.id });
    const token = generateToken(user);
    
    const res = await request(app)
      .get(`/applications/${app.id}`)
      .set('Authorization', `Bearer ${token}`);
    
    expect(res.status).toBe(200);
    expect(res.body.application.id).toBe(app.id);
  });

  it('should deny user viewing others application', async () => {
    // Create two users and application owned by user1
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
    // Create user application and admin user
    const user = await createUser({ email: 'user@test.com', roles: ['user'] });
    const admin = await createUser({ email: 'admin@test.com', roles: ['admin'] });
    const app = await createApplication({ user_id: user.id });
    const token = generateToken(admin);
    
    const res = await request(app)
      .get(`/applications/${app.id}`)
      .set('Authorization', `Bearer ${token}`);
    
    expect(res.status).toBe(200);
    expect(res.body.application.id).toBe(app.id);
  });
});
```

---

## Common Use Cases

### Use Case 1: User-Submitted Applications

```typescript
// GET /applications/:id - View application
requireOwnershipOrPermission('application', (req) => req.params.id, 'applications.view_all')

// PUT /applications/:id - Update application
requireOwnershipOrPermission('application', (req) => req.params.id, 'applications.update_all')

// DELETE /applications/:id - Delete application (before submission)
requireOwnershipOrPermission('application', (req) => req.params.id, 'applications.delete_all')
```

### Use Case 2: Agent-Created Applications

Agents create applications on behalf of clients. The agent should be able to:
- View their client's applications
- Update their client's applications
- But NOT view/update other agents' client applications

**Ownership Logic:**
```typescript
// In checkApplicationOwnership
const isOwner = app.user_id === userId;  // User owns it
const isCreatingAgent = app.created_by_agent_id === userId;  // Agent created it

return isOwner || isCreatingAgent;
```

**Route:**
```typescript
router.get('/applications/:id',
  requireAuth,
  requireOwnershipOrPermission('application', (req) => req.params.id, 'applications.view_all'),
  handler
);
```

**Result:**
- User can view their own application
- Agent can view applications they created
- Admin/ops can view any application

### Use Case 3: Document Access

```typescript
// User views their own document, admin/ops can view any
router.get('/documents/:id',
  requireAuth,
  requireOwnershipOrPermission('document', (req) => req.params.id, 'documents.view_all'),
  handler
);

// User uploads document to their application
router.post('/applications/:appId/documents',
  requireAuth,
  requireOwnershipOrPermission('application', (req) => req.params.appId, 'applications.update_all'),
  handler
);
```

### Use Case 4: KYC Sessions

```typescript
// User views their own KYC session, admin/ops can review any
router.get('/kyc/sessions/:id',
  requireAuth,
  requireOwnershipOrPermission('kyc_session', (req) => req.params.id, 'kyc.view_all'),
  handler
);

// Only admin/ops can approve KYC (no ownership, permission-only)
router.post('/kyc/sessions/:id/approve',
  requireAuth,
  requirePermission('kyc.approve'),  // No ownership check
  handler
);
```

---

## Admin Fast-Path in Ownership Pattern

The `requireOwnershipOrPermission` middleware includes admin fast-path optimization:

```typescript
// Inside requireOwnershipOrPermission
const hasPermission = await PermissionService.hasPermission(
  userId,
  permissionKey,
  userRoles  // ← Enables fast-path
);

// In PermissionService.hasPermission()
if (userRoles && (userRoles.includes('admin') || userRoles.includes('ops'))) {
  return true; // ← Admin bypass (0 database queries)
}
```

**Result:** Admin users bypass both permission and ownership checks with 0 database queries.

---

## Audit Trail

All ownership checks that succeed via permission (not ownership) are implicitly logged:

1. When admin grants `applications.view_all` to ops role → Logged
2. When ops user accesses application via permission → Logged in access logs

Ownership-based access is not logged to `permission_audit_log` (it's inherent user access).

---

## Troubleshooting

### User Cannot Access Their Own Resource

**Symptoms:**
- User gets 403 Forbidden when accessing their own application/document
- Ownership check should allow access but doesn't

**Diagnosis:**
1. Check ownership logic in `ownershipPermissions.ts`
2. Verify resource ownership in database:
   ```sql
   SELECT user_id, created_by_agent_id FROM applications WHERE id = 123;
   ```
3. Check if user IDs match

**Solution:**
- Fix ownership check logic
- Update application ownership if incorrect

### Admin Cannot Access Resource

**Symptoms:**
- Admin user gets 403 Forbidden

**Diagnosis:**
1. Verify user has `admin` role:
   ```sql
   SELECT key FROM roles r
   JOIN user_roles ur ON ur.role_id = r.id
   WHERE ur.user_id = 1;
   ```
2. Check if admin fast-path is working:
   - Review `PermissionService.hasPermission()` implementation
   - Verify `userRoles` is passed to middleware

**Solution:**
- Ensure `req.user.roles` is populated by auth middleware
- Verify admin fast-path code is correct

### Ownership Check Too Slow

**Symptoms:**
- Route with ownership check has high latency (>100ms)

**Diagnosis:**
1. Check database query plan
2. Verify indexes exist on ownership columns:
   ```sql
   -- Check indexes
   SELECT name, type_desc FROM sys.indexes WHERE object_id = OBJECT_ID('applications');
   ```

**Solution:**
- Add index on `user_id` and `created_by_agent_id` columns
- Consider caching ownership results (advanced)

---

## Summary

The `requireOwnershipOrPermission` pattern provides:

✅ Clean separation of concerns
✅ Database-driven permissions (no code changes)
✅ Admin fast-path optimization
✅ Full audit trail
✅ Consistent authorization logic
✅ Easy testing and maintenance

Use it for all user-owned resources to simplify authorization logic and improve maintainability.
