# Route Migration Plan - Permission System Implementation

**Version:** 1.0  
**Date:** 2026-02-09  
**Status:** Ready to Begin

---

## Overview

This document outlines the complete plan to migrate all existing routes from the legacy role-based system (`users.roles` JSON column) to the new granular permission system (`user_roles`, `user_permissions`, `permissions` tables).

### Current Status
✅ **New permission system fully built and deployed**
✅ **All users migrated to `user_roles` table** (via migration 20260210000004)
✅ **Admin UI for permission management available**
⚠️ **Routes still using old `requireRole` middleware**

### Goal
Migrate all routes to use new `requirePermission` middleware while maintaining backward compatibility during transition.

---

## Migration Strategy

### Approach: Gradual File-by-File Migration

We'll migrate one route file at a time, test thoroughly, then move to the next. This minimizes risk and allows rollback if issues arise.

### Rollback Plan
- Old `users.roles` column is preserved
- Can revert specific route files if needed
- Feature flags can disable new permissions per-route

---

## Priority Groups

### Priority 1: Applications (High Impact) 🔴
**Impact:** High - Most frequently used  
**Complexity:** Medium  
**Estimated Time:** 2-3 hours

**Files:**
- `src/routes/applications.ts` - Application CRUD and listing
- `src/routes/applications.dashboard.ts` - Dashboard views
- `src/routes/applications.approval.ts` - Approval workflows

**Permissions to Use:**
- `applications.view` - View own applications
- `applications.view_all` - View all applications (admin/ops)
- `applications.create` - Create new application
- `applications.update` - Update application details
- `applications.delete` - Delete application
- `applications.cancel` - Cancel application
- `applications.approve` - Approve application (ops)
- `applications.reject` - Reject application (ops)
- `applications.export` - Export application data

**Special Considerations:**
- Use `requireOwnershipOrPermission` for view routes
- Agents can view applications they created
- Ops/Admin can view all

---

### Priority 2: Agents, Products, Workflows (Medium Impact) 🟡
**Impact:** Medium  
**Complexity:** Low-Medium  
**Estimated Time:** 2-3 hours

**Files:**
- `src/routes/agents.ts` - Agent management
- `src/routes/products.ts` - Product configuration
- `src/routes/workflows.ts` - Workflow definitions

**Permissions to Use:**
- `agents.view` - View agents
- `agents.create` - Create agent accounts
- `agents.update` - Update agent details
- `agents.delete` - Delete agents
- `products.view` - View product catalog
- `products.create` - Create products
- `products.update` - Update products
- `products.settings` - Configure product settings
- `workflows.view` - View workflows
- `workflows.manage` - Create/update workflows
- `workflows.history` - View workflow history

---

### Priority 3: KYC & Documents (Complex) 🟠
**Impact:** Medium-High  
**Complexity:** High (ownership patterns)  
**Estimated Time:** 3-4 hours

**Files:**
- `src/routes/kyc.ts` - KYC sessions
- `src/routes/documents.ts` - Document management
- `src/routes/ocr.ts` - OCR processing

**Permissions to Use:**
- `kyc.view` - View own KYC sessions
- `kyc.view_all` - View all KYC sessions (ops)
- `kyc.create` - Initiate KYC session
- `kyc.review` - Review KYC results (ops)
- `kyc.approve` - Approve KYC (ops)
- `kyc.reject` - Reject KYC (ops)
- `kyc.documents` - Upload KYC documents
- `documents.view` - View own documents
- `documents.view_all` - View all documents (ops)
- `documents.upload` - Upload documents
- `documents.delete` - Delete documents
- `documents.ocr_review` - Review OCR extractions (ops)

**Special Considerations:**
- Heavy use of `requireOwnershipOrPermission`
- Resource-level permissions for sensitive documents
- Audit logging critical

---

### Priority 4: Remaining Routes (Lower Priority) 🟢
**Impact:** Low-Medium  
**Complexity:** Low  
**Estimated Time:** 2-3 hours

**Files:**
- `src/routes/reports.ts` - Report generation
- `src/routes/users.ts` - User management (admin)
- `src/routes/settings.ts` - System settings
- `src/routes/audit.ts` - Audit logs

**Permissions to Use:**
- `reports.view` - View reports
- `reports.generate` - Generate reports
- `reports.export` - Export reports
- `users.view` - View users
- `users.create` - Create users
- `users.update` - Update users
- `users.delete` - Delete users
- `users.manage` - Full user management
- `settings.view` - View settings
- `settings.update` - Update settings
- `audit.view` - View audit logs

---

## Migration Checklist Per Route File

### Pre-Migration
- [ ] Read current route file and identify all middleware
- [ ] List all role checks (`requireRole`, `requireAdmin`, inline role checks)
- [ ] Map each role check to appropriate permission(s)
- [ ] Identify ownership patterns (user owns resource)
- [ ] Check for inline `req.user.roles.includes()` checks

### During Migration
- [ ] Update imports (remove `requireRole`, add `requirePermission`)
- [ ] Replace route-level middleware
- [ ] Replace handler-level permission checks
- [ ] Add ownership middleware where applicable
- [ ] Update error messages (403 forbidden)
- [ ] Verify permission keys match seeded permissions

### Post-Migration
- [ ] Run TypeScript compiler (`yarn build`)
- [ ] Test as admin user
- [ ] Test as ops user
- [ ] Test as agent user
- [ ] Test as regular user
- [ ] Test unauthorized access
- [ ] Check permission audit log
- [ ] Deploy to staging
- [ ] Run staging tests
- [ ] Monitor logs for errors

---

## Code Examples

### Example 1: Simple Permission Replacement

**BEFORE:**
```typescript
import { requireAuth, requireRole } from '../middleware/auth';

router.get('/applications', requireAuth, requireRole('admin'), async (req, res) => {
  const apps = await QApplications.getAllApplications();
  res.json(apps);
});
```

**AFTER:**
```typescript
import { requireAuth } from '../middleware/auth';
import { requirePermission } from '../middleware/permissions';

router.get('/applications', requireAuth, requirePermission('applications.view_all'), async (req, res) => {
  const apps = await QApplications.getAllApplications();
  res.json(apps);
});
```

---

### Example 2: Multiple Roles to Single Permission

**BEFORE:**
```typescript
router.post('/applications/:id/approve', 
  requireAuth, 
  requireRole(['admin', 'ops']), 
  async (req, res) => {
    // Approve logic
  }
);
```

**AFTER:**
```typescript
router.post('/applications/:id/approve', 
  requireAuth, 
  requirePermission('applications.approve'), 
  async (req, res) => {
    // Approve logic (both admin and ops roles have this permission)
  }
);
```

---

### Example 3: Ownership Pattern

**BEFORE:**
```typescript
router.get('/applications/:id', requireAuth, async (req, res) => {
  const app = await QApplications.getApplicationById(req.params.id);
  
  // Inline ownership check
  if (app.user_id !== req.user.id && !req.user.roles.includes('admin')) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  
  res.json(app);
});
```

**AFTER:**
```typescript
import { requireOwnershipOrPermission } from '../middleware/ownershipPermissions';

router.get('/applications/:id', 
  requireAuth,
  requireOwnershipOrPermission({
    resourceType: 'application',
    ownerField: 'user_id',
    viewAllPermission: 'applications.view_all'
  }),
  async (req, res) => {
    const app = await QApplications.getApplicationById(req.params.id);
    res.json(app);
  }
);
```

---

### Example 4: Handler-Level Permission Check

**BEFORE:**
```typescript
router.delete('/applications/:id', requireAuth, async (req, res) => {
  const app = await QApplications.getApplicationById(req.params.id);
  
  // Can delete if owner or admin
  if (app.user_id !== req.user.id && !req.user.roles.includes('admin')) {
    return res.status(403).json({ error: 'Cannot delete this application' });
  }
  
  await QApplications.deleteApplication(req.params.id);
  res.json({ success: true });
});
```

**AFTER:**
```typescript
import { PermissionService } from '../services/permissions';

router.delete('/applications/:id', requireAuth, async (req, res) => {
  const app = await QApplications.getApplicationById(req.params.id);
  
  // Can delete if owner or has delete permission
  const isOwner = app.user_id === req.user.id;
  const hasDeletePerm = await PermissionService.hasPermission(req.user.id, 'applications.delete');
  
  if (!isOwner && !hasDeletePerm) {
    return res.status(403).json({ error: 'Cannot delete this application' });
  }
  
  await QApplications.deleteApplication(req.params.id);
  res.json({ success: true });
});
```

---

### Example 5: Multiple Permission Requirements

**BEFORE:**
```typescript
router.post('/reports/export', 
  requireAuth, 
  requireRole('admin'), 
  async (req, res) => {
    // Check multiple capabilities
    if (!req.user.roles.includes('admin') && !req.user.roles.includes('ops')) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }
    // Export logic
  }
);
```

**AFTER:**
```typescript
import { requireAllPermissions } from '../middleware/permissions';

router.post('/reports/export', 
  requireAuth,
  requireAllPermissions(['reports.view', 'reports.export']),
  async (req, res) => {
    // Export logic (user must have both permissions)
  }
);
```

---

## Testing Scenarios Per Priority Group

### Priority 1: Applications Testing

| Scenario | User Role | Permission | Expected Result |
|----------|-----------|------------|----------------|
| View all applications | Admin | `applications.view_all` | ✅ Success |
| View all applications | Ops | `applications.view_all` | ✅ Success |
| View all applications | Agent | None | ❌ 403 Forbidden |
| View own application | User | `applications.view` | ✅ Success |
| View other's application | User | `applications.view` | ❌ 403 Forbidden |
| Create application | Agent | `applications.create` | ✅ Success |
| Create application | User | `applications.create` | ✅ Success |
| Approve application | Ops | `applications.approve` | ✅ Success |
| Approve application | Agent | None | ❌ 403 Forbidden |
| Delete application | Admin | `applications.delete` | ✅ Success |
| Delete application | Owner | None (but owns) | ✅ Success |
| Delete application | Non-owner user | None | ❌ 403 Forbidden |

### Priority 2: Agents, Products, Workflows Testing

| Scenario | User Role | Permission | Expected Result |
|----------|-----------|------------|----------------|
| View agents list | Admin | `agents.view` | ✅ Success |
| View agents list | User | None | ❌ 403 Forbidden |
| Create agent | Admin | `agents.create` | ✅ Success |
| Create agent | Ops | None | ❌ 403 Forbidden |
| Update product settings | Admin | `products.settings` | ✅ Success |
| Update product settings | Agent | None | ❌ 403 Forbidden |
| View workflow history | Ops | `workflows.history` | ✅ Success |
| Manage workflows | Admin | `workflows.manage` | ✅ Success |

### Priority 3: KYC & Documents Testing

| Scenario | User Role | Permission | Expected Result |
|----------|-----------|------------|----------------|
| View own KYC session | User | `kyc.view` | ✅ Success |
| View all KYC sessions | Ops | `kyc.view_all` | ✅ Success |
| View all KYC sessions | User | None | ❌ 403 Forbidden |
| Review KYC | Ops | `kyc.review` | ✅ Success |
| Approve KYC | Ops | `kyc.approve` | ✅ Success |
| Approve KYC | Agent | None | ❌ 403 Forbidden |
| Upload document | User | `documents.upload` | ✅ Success |
| View own document | User | `documents.view` | ✅ Success |
| View other's document | User | None | ❌ 403 Forbidden |
| View all documents | Admin | `documents.view_all` | ✅ Success |

---

## Deployment Strategy

### Stage 1: Development Testing
1. Migrate route file
2. Test locally with all user roles
3. Fix issues
4. Commit changes

### Stage 2: Staging Deployment
1. Deploy to staging
2. Run full test suite
3. Check logs for permission errors
4. Verify audit log entries
5. Get sign-off

### Stage 3: Production Deployment
1. Deploy during low-traffic window
2. Monitor logs in real-time
3. Watch for 403 errors
4. Have rollback plan ready

### Stage 4: Post-Deployment
1. Monitor for 24 hours
2. Check permission audit log
3. Gather user feedback
4. Fix any edge cases

---

## Risk Mitigation

### High-Risk Routes
These routes require extra caution:
- **Payment/Financial routes** - Approval workflows
- **User management routes** - Account access control
- **KYC approval routes** - Compliance critical

### Rollback Procedures

**If issues occur after migration:**

1. **Immediate:** Revert specific route file
   ```bash
   git revert <commit-hash>
   yarn build
   ./deploy-staging.ps1
   ```

2. **Emergency:** Revert entire permission system (use old roles)
   ```bash
   # In route file
   # Re-enable old middleware
   import { requireRole } from '../middleware/auth';
   ```

3. **Database:** Old roles column still exists
   - No data loss
   - Can re-migrate later

---

## Progress Tracking

### Priority 1: Applications
- [ ] `src/routes/applications.ts` - Migrated, Tested, Deployed
- [ ] `src/routes/applications.dashboard.ts` - Migrated, Tested, Deployed
- [ ] `src/routes/applications.approval.ts` - Migrated, Tested, Deployed

### Priority 2: Agents, Products, Workflows
- [ ] `src/routes/agents.ts` - Migrated, Tested, Deployed
- [ ] `src/routes/products.ts` - Migrated, Tested, Deployed
- [ ] `src/routes/workflows.ts` - Migrated, Tested, Deployed

### Priority 3: KYC & Documents
- [ ] `src/routes/kyc.ts` - Migrated, Tested, Deployed
- [ ] `src/routes/documents.ts` - Migrated, Tested, Deployed
- [ ] `src/routes/ocr.ts` - Migrated, Tested, Deployed

### Priority 4: Remaining
- [ ] `src/routes/reports.ts` - Migrated, Tested, Deployed
- [ ] `src/routes/users.ts` - Migrated, Tested, Deployed
- [ ] `src/routes/settings.ts` - Migrated, Tested, Deployed
- [ ] `src/routes/audit.ts` - Migrated, Tested, Deployed

---

## Success Criteria

### Technical
✅ All routes use `requirePermission` middleware  
✅ No `requireRole` imports remain  
✅ All tests pass (manual + automated)  
✅ No 403 errors in production logs  
✅ Audit log shows permission checks

### Business
✅ Users can access appropriate features  
✅ Admins/Ops have correct elevated access  
✅ Agents have proper customer management access  
✅ Regular users restricted to self-service  
✅ No unauthorized access incidents

---

## Estimated Timeline

| Phase | Duration | Notes |
|-------|----------|-------|
| Priority 1 | 2-3 hours | High impact, test thoroughly |
| Priority 2 | 2-3 hours | Moderate complexity |
| Priority 3 | 3-4 hours | Complex ownership patterns |
| Priority 4 | 2-3 hours | Low risk |
| **Total** | **9-13 hours** | Spread over 2-3 days |

---

## Next Steps

1. **Review this plan** - Ensure alignment with business requirements
2. **Choose starting route** - Recommend `src/routes/applications.ts`
3. **Set up testing environment** - Admin, Ops, Agent, User accounts ready
4. **Begin migration** - Start with Priority 1, route by route
5. **Track progress** - Check off completed routes above

---

## Questions Before Starting?

- Which route should we start with?
- Should we migrate all Priority 1 routes together or one at a time?
- Any specific permission requirements not covered?
- Special access patterns needed for certain users?

Ready to begin when you are! 🚀
