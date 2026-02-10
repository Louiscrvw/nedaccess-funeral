# Permission System Test Pack

**Version:** 1.0  
**Date:** 2026-02-09  
**Tester:** _________________  
**Environment:** Staging (https://nedaccess.today-ww.net)

---

## Test Environment Setup

### Prerequisites
- [ ] Admin user account created and logged in
- [ ] At least 2 test users created for permission testing
- [ ] Browser DevTools open (Console + Network tabs)
- [ ] Access to staging server SSH for log verification

### Test Data Required
- Admin User: `admin@example.com`
- Test User 1: `testuser1@example.com`
- Test User 2: `testuser2@example.com`

---

## Test Suite 1: Permission Management (CRUD)

### Test 1.1: View Permissions List
**URL:** `/admin/permissions`

| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Navigate to Permissions page | Page loads without errors | ☐ |  |
| 2 | Verify permissions are grouped by resource type | Groups visible: `application`, `user`, `document`, `kyc`, `report`, `settings`, etc. | ☐ |  |
| 3 | Expand each resource group | All permissions listed with key, name, action | ☐ |  |
| 4 | Check permission count | Should see 50+ seed permissions | ☐ |  |

**Expected Permissions Sample:**
- `application:view` - View applications
- `application:create` - Create new applications
- `user:manage` - Manage users
- `report:export` - Export reports

### Test 1.2: Search Permissions
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Use search bar: "application" | Only application-related permissions shown | ☐ |  |
| 2 | Use search bar: "view" | All permissions with "view" in key/name/description shown | ☐ |  |
| 3 | Clear search | All permissions displayed again | ☐ |  |

### Test 1.3: Filter Permissions
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Filter by Resource Type: "application" | Only application permissions shown | ☐ |  |
| 2 | Filter by Action: "view" | Only "view" action permissions shown | ☐ |  |
| 3 | Combine filters | Both filters applied correctly | ☐ |  |
| 4 | Reset filters | All permissions shown | ☐ |  |

### Test 1.4: Create Custom Permission
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Click "Add Permission" | Dialog opens | ☐ |  |
| 2 | Fill form: key=`test:custom`, name="Test Custom", action="custom", resource_type="test" | Form accepts input | ☐ |  |
| 3 | Click Save | Success message shown | ☐ |  |
| 4 | Verify new permission appears | Listed under "test" resource group | ☐ |  |
| 5 | Check Network tab | POST `/admin/permissions` returns 201 | ☐ |  |

### Test 1.5: Edit Permission
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Click Edit on custom permission | Dialog opens with current data | ☐ |  |
| 2 | Change name to "Test Custom Updated" | Form accepts change | ☐ |  |
| 3 | Click Save | Success message shown | ☐ |  |
| 4 | Verify name updated | New name displayed | ☐ |  |

### Test 1.6: Delete Permission
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Click Delete on custom permission | Confirmation dialog shown | ☐ |  |
| 2 | Confirm deletion | Success message shown | ☐ |  |
| 3 | Verify permission removed | No longer in list | ☐ |  |

### Test 1.7: Validation Tests
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Try to create permission with duplicate key | Error message shown | ☐ |  |
| 2 | Try to create permission with empty key | Validation error | ☐ |  |
| 3 | Try to create permission with empty name | Validation error | ☐ |  |

---

## Test Suite 2: Role Management (CRUD)

### Test 2.1: View Roles List
**URL:** `/admin/roles`

| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Navigate to Roles page | Page loads without errors | ☐ |  |
| 2 | Verify system roles displayed | "Admin", "Ops", "Agent", "User" visible | ☐ |  |
| 3 | Check system role badge | System roles have badge/indicator | ☐ |  |
| 4 | Verify columns | Key, Name, Description, Permission Count, User Count, Actions | ☐ |  |

### Test 2.2: Create Custom Role
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Click "Add Role" | Dialog opens | ☐ |  |
| 2 | Fill form: key=`test_role`, name="Test Role", description="For testing" | Form accepts input | ☐ |  |
| 3 | Click Save | Success message shown | ☐ |  |
| 4 | Verify new role appears | Listed in custom roles section | ☐ |  |
| 5 | Check Network tab | POST `/admin/roles` returns 201 | ☐ |  |

### Test 2.3: Edit Custom Role
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Click Edit on custom role | Dialog opens with current data | ☐ |  |
| 2 | Change name to "Test Role Updated" | Form accepts change | ☐ |  |
| 3 | Click Save | Success message shown | ☐ |  |
| 4 | Verify name updated | New name displayed | ☐ |  |

### Test 2.4: Delete Custom Role (No Users)
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Click Delete on custom role (no users assigned) | Confirmation dialog shown | ☐ |  |
| 2 | Confirm deletion | Success message shown | ☐ |  |
| 3 | Verify role removed | No longer in list | ☐ |  |

### Test 2.5: Cannot Delete System Role
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Try to edit system role (Admin) | Edit button disabled or hidden | ☐ |  |
| 2 | Try to delete system role | Delete button disabled or error shown | ☐ |  |

### Test 2.6: Cannot Delete Role with Users
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Create a role and assign it to a user | Role assigned successfully | ☐ |  |
| 2 | Try to delete the role | Error: "Cannot delete role with assigned users" | ☐ |  |

---

## Test Suite 3: Role-Permission Assignment

### Test 3.1: View Role Permissions Page
**URL:** `/admin/role-permissions`

| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Navigate to Role Permissions page | Page loads without errors | ☐ |  |
| 2 | Select role from dropdown: "Admin" | Admin role selected | ☐ |  |
| 3 | Verify permissions loaded | Permissions grouped by resource type with checkboxes | ☐ |  |
| 4 | Check admin role permissions | Many/all permissions checked | ☐ |  |

### Test 3.2: Assign Permissions to Role
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Create a new custom role | Custom role created | ☐ |  |
| 2 | Select the custom role from dropdown | Custom role selected | ☐ |  |
| 3 | Verify no permissions checked | All checkboxes unchecked | ☐ |  |
| 4 | Check "application:view" permission | Checkbox checked | ☐ |  |
| 5 | Check "document:view" permission | Checkbox checked | ☐ |  |
| 6 | Click "Save Changes" | Success message shown | ☐ |  |
| 7 | Refresh page and select role again | Both permissions still checked | ☐ |  |

### Test 3.3: Bulk Assignment - Select All in Group
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Expand "application" resource group | All application permissions visible | ☐ |  |
| 2 | Check "Select All" for application group | All application permissions checked | ☐ |  |
| 3 | Click "Save Changes" | Success message shown | ☐ |  |
| 4 | Verify in Roles page | Permission count updated | ☐ |  |

### Test 3.4: Remove Permissions from Role
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Select role with permissions | Permissions displayed | ☐ |  |
| 2 | Uncheck "application:view" | Checkbox unchecked | ☐ |  |
| 3 | Click "Save Changes" | Success message shown | ☐ |  |
| 4 | Verify permission count decreased | Count decremented by 1 | ☐ |  |

### Test 3.5: Unsaved Changes Warning
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Make changes to permissions | Changes made | ☐ |  |
| 2 | Try to switch to different role | Warning: "Unsaved changes" | ☐ |  |
| 3 | Cancel switch | Stay on current role | ☐ |  |
| 4 | Try to navigate away | Browser beforeunload warning | ☐ |  |

---

## Test Suite 4: User Permission Management

### Test 4.1: Navigate to User Permissions
**URL:** `/admin/users/:userId/permissions`

| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Navigate to User Permissions page | User selector dropdown visible | ☐ |  |
| 2 | Search for "testuser1@example.com" | User appears in dropdown | ☐ |  |
| 3 | Select the user | Page loads user data | ☐ |  |
| 4 | Verify 3 tabs visible | "Roles", "Direct Permissions", "Effective Permissions" | ☐ |  |

### Test 4.2: Assign Role to User
**Tab:** Roles

| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Click "Assign Role" button | Dialog opens | ☐ |  |
| 2 | Select role: "Agent" | Role selected | ☐ |  |
| 3 | Leave expiry blank (permanent) | No expiry date set | ☐ |  |
| 4 | Click "Assign" | Success message shown | ☐ |  |
| 5 | Verify role appears in table | Role listed with "Permanent" expiry | ☐ |  |
| 6 | Check Network tab | POST `/admin/users/:id/roles` returns 201 | ☐ |  |

### Test 4.3: Assign Role with Expiry
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Click "Assign Role" button | Dialog opens | ☐ |  |
| 2 | Select role: "Ops" | Role selected | ☐ |  |
| 3 | Set expiry date: 7 days from now | Date selected | ☐ |  |
| 4 | Click "Assign" | Success message shown | ☐ |  |
| 5 | Verify role appears with expiry | Expiry date displayed correctly | ☐ |  |

### Test 4.4: Revoke Role from User
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Click "Revoke" on a user role | Confirmation dialog shown | ☐ |  |
| 2 | Confirm revocation | Success message shown | ☐ |  |
| 3 | Verify role removed from table | Role no longer listed | ☐ |  |
| 4 | Switch to "Effective Permissions" tab | Role's permissions removed | ☐ |  |

### Test 4.5: Grant Direct Permission to User
**Tab:** Direct Permissions

| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Switch to "Direct Permissions" tab | Tab content loads | ☐ |  |
| 2 | Click "Grant Permission" button | Dialog opens | ☐ |  |
| 3 | Search and select "report:export" | Permission selected | ☐ |  |
| 4 | Leave expiry blank | No expiry set | ☐ |  |
| 5 | Click "Grant" | Success message shown | ☐ |  |
| 6 | Verify permission appears in table | Permission listed as permanent | ☐ |  |

### Test 4.6: Grant Direct Permission with Expiry
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Click "Grant Permission" button | Dialog opens | ☐ |  |
| 2 | Select "user:delete" permission | Permission selected | ☐ |  |
| 3 | Set expiry: 30 days from now | Date selected | ☐ |  |
| 4 | Click "Grant" | Success message shown | ☐ |  |
| 5 | Verify permission with expiry displayed | Expiry date shown correctly | ☐ |  |

### Test 4.7: Revoke Direct Permission
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Click "Revoke" on a direct permission | Confirmation dialog shown | ☐ |  |
| 2 | Confirm revocation | Success message shown | ☐ |  |
| 3 | Verify permission removed | No longer in direct permissions list | ☐ |  |
| 4 | Check "Effective Permissions" tab | Permission removed if not from role | ☐ |  |

### Test 4.8: View Effective Permissions
**Tab:** Effective Permissions

| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Assign role "Agent" to user | Role assigned | ☐ |  |
| 2 | Grant direct permission "report:export" | Permission granted | ☐ |  |
| 3 | Switch to "Effective Permissions" tab | All permissions visible | ☐ |  |
| 4 | Verify permissions show source | "Agent" role permissions show "from role: Agent" | ☐ |  |
| 5 | Verify direct permission shows source | "report:export" shows "direct" source | ☐ |  |
| 6 | Check expiry dates displayed | Expiry dates (if any) shown correctly | ☐ |  |

### Test 4.9: No Duplicate Permissions in Effective
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Grant "application:view" directly to user | Permission granted | ☐ |  |
| 2 | Assign role that also has "application:view" | Role assigned | ☐ |  |
| 3 | Check "Effective Permissions" tab | "application:view" appears only once | ☐ |  |
| 4 | Verify source shows "direct" or "role" (not both) | Source indicates direct permission takes precedence | ☐ |  |

---

## Test Suite 5: Permission Audit Log

### Test 5.1: View Audit Log
**URL:** `/admin/permission-audit`

| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Navigate to Permission Audit page | Page loads without errors | ☐ |  |
| 2 | Verify audit entries displayed | Timeline of recent permission changes shown | ☐ |  |
| 3 | Check entry details | Each entry shows: user, action (granted/revoked/expired), performer, timestamp | ☐ |  |

### Test 5.2: Audit Entry Creation - Role Assignment
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Assign a role to test user | Role assigned successfully | ☐ |  |
| 2 | Go to Permission Audit page | New entry appears | ☐ |  |
| 3 | Verify entry details | Action: "granted", Entity Type: "role", User email shown, Your email as performer | ☐ |  |

### Test 5.3: Audit Entry Creation - Permission Grant
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Grant direct permission to test user | Permission granted | ☐ |  |
| 2 | Check audit log | New "granted" entry for permission | ☐ |  |
| 3 | Verify details include permission key | Details show which permission was granted | ☐ |  |

### Test 5.4: Audit Entry Creation - Revocation
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Revoke a permission from test user | Permission revoked | ☐ |  |
| 2 | Check audit log | New "revoked" entry appears | ☐ |  |
| 3 | Verify performer recorded | Your email shown as performer | ☐ |  |

### Test 5.5: Filter Audit Log by User
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Select test user from user filter | User selected | ☐ |  |
| 2 | Verify filtered results | Only entries for selected user shown | ☐ |  |
| 3 | Clear filter | All entries shown again | ☐ |  |

### Test 5.6: Filter Audit Log by Action
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Select "granted" from action filter | Filter applied | ☐ |  |
| 2 | Verify results | Only "granted" actions shown | ☐ |  |
| 3 | Change to "revoked" filter | Only "revoked" actions shown | ☐ |  |

### Test 5.7: Filter Audit Log by Date Range
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Set "From" date to today | Date selected | ☐ |  |
| 2 | Set "To" date to tomorrow | Date selected | ☐ |  |
| 3 | Verify results | Only today's entries shown | ☐ |  |

### Test 5.8: Pagination
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Create 50+ audit entries (assign/revoke multiple times) | Entries created | ☐ |  |
| 2 | Verify pagination controls appear | Next/Previous buttons visible | ☐ |  |
| 3 | Click "Next" | Next page of results loads | ☐ |  |
| 4 | Click "Previous" | Previous page loads | ☐ |  |

---

## Test Suite 6: Admin Navigation & Access Control

### Test 6.1: Admin Menu Visibility
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Log in as admin user | Logged in successfully | ☐ |  |
| 2 | Check admin sidebar | Permission menu items visible: Permissions, Roles, Permission Audit | ☐ |  |
| 3 | Verify menu order | Permission-related items grouped together | ☐ |  |

### Test 6.2: Non-Admin Access Restriction
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Log out and log in as regular user | Logged in as user | ☐ |  |
| 2 | Try to navigate to `/admin/permissions` | Redirected to home or access denied | ☐ |  |
| 3 | Try API call: GET `/admin/permissions` | 403 Forbidden response | ☐ |  |
| 4 | Check sidebar | Permission management items not visible | ☐ |  |

### Test 6.3: Direct URL Access Prevention
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | As non-admin, paste `/admin/roles` in address bar | Access denied / redirected | ☐ |  |
| 2 | As non-admin, paste `/admin/role-permissions` | Access denied / redirected | ☐ |  |
| 3 | As admin, access same URLs | Pages load successfully | ☐ |  |

---

## Test Suite 7: API Endpoint Testing (Manual via Network Tab)

### Test 7.1: Permissions API
| Endpoint | Method | Expected Status | Tested | Notes |
|----------|--------|----------------|--------|-------|
| `/admin/permissions` | GET | 200 | ☐ |  |
| `/admin/permissions` | POST | 201 | ☐ |  |
| `/admin/permissions/:id` | PUT | 200 | ☐ |  |
| `/admin/permissions/:id` | DELETE | 200 | ☐ |  |

### Test 7.2: Roles API
| Endpoint | Method | Expected Status | Tested | Notes |
|----------|--------|----------------|--------|-------|
| `/admin/roles` | GET | 200 | ☐ |  |
| `/admin/roles` | POST | 201 | ☐ |  |
| `/admin/roles/:id` | PUT | 200 | ☐ |  |
| `/admin/roles/:id` | DELETE | 200 | ☐ |  |
| `/admin/roles/:roleId/permissions` | GET | 200 | ☐ |  |
| `/admin/roles/:roleId/permissions` | PUT | 200 | ☐ |  |

### Test 7.3: User Permissions API
| Endpoint | Method | Expected Status | Tested | Notes |
|----------|--------|----------------|--------|-------|
| `/admin/users/:userId/roles` | GET | 200 | ☐ |  |
| `/admin/users/:userId/roles` | POST | 201 | ☐ |  |
| `/admin/users/:userId/roles/:roleId` | DELETE | 200 | ☐ |  |
| `/admin/users/:userId/permissions` | GET | 200 | ☐ |  |
| `/admin/users/:userId/permissions` | POST | 201 | ☐ |  |
| `/admin/users/:userId/permissions/:permId` | DELETE | 200 | ☐ |  |
| `/admin/users/:userId/permissions/effective` | GET | 200 | ☐ |  |

### Test 7.4: Audit API
| Endpoint | Method | Expected Status | Tested | Notes |
|----------|--------|----------------|--------|-------|
| `/admin/permissions/audit` | GET | 200 | ☐ |  |
| `/admin/users/:userId/permissions/history` | GET | 200 | ☐ |  |

---

## Test Suite 8: Backend Functionality (SSH Required)

### Test 8.1: Permission Cleanup Worker
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | SSH into staging server | Connected | ☐ |  |
| 2 | Check logs: `pm2 logs backend-staging --lines 50` | Logs displayed | ☐ |  |
| 3 | Search for "[PERMISSION CLEANUP] Scheduled" | Worker scheduled message found | ☐ |  |
| 4 | Verify next run time | Next run scheduled for +24 hours | ☐ |  |

### Test 8.2: Permission Expiry Cleanup
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Grant permission with expiry set to 1 minute ago (via DB update) | Permission expired | ☐ |  |
| 2 | Wait for cleanup worker or trigger manually | Cleanup runs | ☐ |  |
| 3 | Check audit log | "expired" entry created for permission | ☐ |  |
| 4 | Verify user no longer has permission | Permission removed from effective list | ☐ |  |

### Test 8.3: Role Expiry Cleanup
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Assign role with expiry set to 1 minute ago | Role expired | ☐ |  |
| 2 | Trigger cleanup worker | Cleanup runs | ☐ |  |
| 3 | Check logs for cleanup results | Log shows expired roles removed | ☐ |  |
| 4 | Verify role assignment removed | User no longer has role | ☐ |  |

### Test 8.4: Cache Functionality
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Grant permission to user | Permission granted | ☐ |  |
| 2 | Check logs for "[CACHE] Invalidating" | Cache invalidation logged | ☐ |  |
| 3 | Make API call to check user permissions | Correct permissions returned | ☐ |  |
| 4 | Check logs for "[CACHE] Hit" or "[CACHE] Miss" | Cache behavior logged | ☐ |  |

### Test 8.5: Database Queries - No SQL Errors
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Perform various permission operations | Operations succeed | ☐ |  |
| 2 | Check error logs: `pm2 logs backend-staging --err --lines 50` | No SQL syntax errors | ☐ |  |
| 3 | Specifically check for "Incorrect syntax near the keyword 'key'" | Error NOT present | ☐ |  |
| 4 | Check for "Incorrect syntax near the keyword 'action'" | Error NOT present | ☐ |  |

---

## Test Suite 9: Edge Cases & Error Handling

### Test 9.1: Duplicate Prevention
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Assign same role to user twice | Second attempt shows "already assigned" or is idempotent | ☐ |  |
| 2 | Grant same permission to user twice | Second attempt is idempotent | ☐ |  |
| 3 | Revoke non-existent permission | Error handled gracefully | ☐ |  |

### Test 9.2: Invalid Data Handling
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Try to assign non-existent role ID | 404 Not Found | ☐ |  |
| 2 | Try to grant non-existent permission | 404 Not Found | ☐ |  |
| 3 | Send malformed JSON to API | 400 Bad Request with validation errors | ☐ |  |

### Test 9.3: Concurrent Operations
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Open two browser tabs with same user permissions page | Both tabs loaded | ☐ |  |
| 2 | In tab 1: grant permission to user | Permission granted | ☐ |  |
| 3 | In tab 2: refresh effective permissions | New permission appears | ☐ |  |
| 4 | Verify no duplicate entries | Permission appears once | ☐ |  |

### Test 9.4: Network Error Handling
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Disconnect network | Network offline | ☐ |  |
| 2 | Try to save changes | Error message: "Network error" or similar | ☐ |  |
| 3 | Reconnect and retry | Operation succeeds | ☐ |  |

---

## Test Suite 10: Performance & UX

### Test 10.1: Page Load Performance
| Page | Expected Load Time | Actual Time | Status | Notes |
|------|-------------------|-------------|--------|-------|
| `/admin/permissions` | < 2s | _____ | ☐ |  |
| `/admin/roles` | < 2s | _____ | ☐ |  |
| `/admin/role-permissions` | < 2s | _____ | ☐ |  |
| `/admin/users/:id/permissions` | < 2s | _____ | ☐ |  |
| `/admin/permission-audit` | < 3s | _____ | ☐ |  |

### Test 10.2: Large Dataset Performance
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Load permissions page with 100+ permissions | Loads without lag | ☐ |  |
| 2 | Expand all resource groups | Opens smoothly | ☐ |  |
| 3 | Search with 50+ results | Search instant | ☐ |  |
| 4 | Load audit log with 500+ entries | Pagination works smoothly | ☐ |  |

### Test 10.3: UI Responsiveness
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Click buttons rapidly | No double-submissions | ☐ |  |
| 2 | Toggle checkboxes quickly | All changes registered | ☐ |  |
| 3 | Type in search fields | No lag in filtering | ☐ |  |

### Test 10.4: Loading States
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Load any page | Loading spinner shown briefly | ☐ |  |
| 2 | Submit form | Button shows "Saving..." or spinner | ☐ |  |
| 3 | After success | Success message appears, loading state cleared | ☐ |  |

---

## Test Suite 11: Data Integrity & Consistency

### Test 11.1: Cross-Page Consistency
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Assign role to user on User Permissions page | Role assigned | ☐ |  |
| 2 | Go to Roles page | User count incremented for that role | ☐ |  |
| 3 | Go to Audit page | Assignment logged | ☐ |  |

### Test 11.2: Permission Count Accuracy
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | On Roles page, note permission count for a role | Count recorded: _____ | ☐ |  |
| 2 | Go to Role Permissions page | Count checked permissions manually | ☐ |  |
| 3 | Compare counts | Counts match | ☐ |  |

### Test 11.3: User Count Accuracy
| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | On Roles page, note user count | Count recorded: _____ | ☐ |  |
| 2 | Check Users page or DB | Verify actual user count | ☐ |  |
| 3 | Compare counts | Counts match | ☐ |  |

---

## Test Suite 12: Self-Service Endpoints (User Perspective)

### Test 12.1: View Own Permissions
**Endpoint:** `GET /permissions/me`

| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | Log in as regular user | Logged in | ☐ |  |
| 2 | Make API call: GET `/permissions/me` | 200 OK | ☐ |  |
| 3 | Verify response contains all effective permissions | Permissions from roles + direct shown | ☐ |  |
| 4 | Check permission structure | Each includes: key, name, source, expires_at | ☐ |  |

### Test 12.2: View Own Permission History
**Endpoint:** `GET /permissions/me/history`

| Step | Action | Expected Result | Status | Notes |
|------|--------|----------------|--------|-------|
| 1 | As regular user, call GET `/permissions/me/history` | 200 OK | ☐ |  |
| 2 | Verify response shows historical changes | Audit entries for this user only | ☐ |  |
| 3 | Verify cannot see other users' history | Only own data returned | ☐ |  |

---

## Test Summary

### Overall Test Execution

**Date Started:** _________________  
**Date Completed:** _________________  
**Total Tests:** 150+  
**Tests Passed:** _____  
**Tests Failed:** _____  
**Tests Skipped:** _____  
**Pass Rate:** _____%

### Critical Issues Found

| # | Issue Description | Severity | Test Case | Status |
|---|-------------------|----------|-----------|--------|
| 1 |  | ☐ High ☐ Medium ☐ Low |  | ☐ Open ☐ Fixed |
| 2 |  | ☐ High ☐ Medium ☐ Low |  | ☐ Open ☐ Fixed |
| 3 |  | ☐ High ☐ Medium ☐ Low |  | ☐ Open ☐ Fixed |

### Sign-Off

**Tester:** _________________  
**Date:** _________________  
**Approved for Production:** ☐ Yes ☐ No (pending fixes)

**Notes:**
_______________________________________________________________________________
_______________________________________________________________________________
_______________________________________________________________________________

---

## Quick Reference

### Test URLs
- Permissions: https://nedaccess.today-ww.net/admin/permissions
- Roles: https://nedaccess.today-ww.net/admin/roles
- Role Permissions: https://nedaccess.today-ww.net/admin/role-permissions
- User Permissions: https://nedaccess.today-ww.net/admin/users/:userId/permissions
- Audit Log: https://nedaccess.today-ww.net/admin/permission-audit

### SSH Commands
```bash
# Check backend logs
ssh deployer@nedaccess.today-ww.net "pm2 logs backend-staging --lines 50"

# Check error logs only
ssh deployer@nedaccess.today-ww.net "pm2 logs backend-staging --err --lines 30"

# Check PM2 status
ssh deployer@nedaccess.today-ww.net "pm2 status"

# Restart backend
ssh deployer@nedaccess.today-ww.net "pm2 restart backend-staging"
```

### Useful Browser Console Commands
```javascript
// Check current user
console.log(localStorage.getItem('user'));

// Check API responses
// (Monitor Network tab → Filter by "admin/permissions")
```
