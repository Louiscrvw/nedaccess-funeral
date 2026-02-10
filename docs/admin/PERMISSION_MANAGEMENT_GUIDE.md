# Permission Management User Guide

This guide explains how to use the permission management system as an administrator.

## Table of Contents

- [Overview](#overview)
- [Managing Permissions](#managing-permissions)
- [Managing Roles](#managing-roles)
- [Assigning Permissions to Roles](#assigning-permissions-to-roles)
- [Managing User Permissions](#managing-user-permissions)
- [Viewing Audit Log](#viewing-audit-log)
- [Best Practices](#best-practices)
- [Common Scenarios](#common-scenarios)

---

## Overview

The permission system provides:

- **50+ Granular Permissions**: Fine-grained control over system features
- **4 System Roles**: Admin, Ops, Agent, User (cannot be deleted)
- **Custom Roles**: Create your own roles with specific permissions
- **Time-Limited Access**: Grant temporary permissions with expiry dates
- **Full Audit Trail**: Track all permission changes

### Accessing Permission Management

1. Log in as an admin user
2. Navigate to **Admin** section in sidebar
3. Access permission pages:
   - **Permissions**: View and manage all permissions
   - **Roles**: Create and manage roles
   - **Permission Audit**: View audit log

---

## Managing Permissions

### Viewing Permissions

**Navigate to:** Admin → Permissions

The Permissions page shows all available permissions grouped by resource type:

- **Applications** (10 permissions): View, create, update, delete, approve, reject, etc.
- **Products** (6 permissions): View, create, update, delete, manage, settings
- **Users** (8 permissions): View, create, update, delete, manage roles, etc.
- **Reports** (4 permissions): View, export, create, manage
- **KYC** (6 permissions): View, review, approve, reject, override, documents
- **System** (8 permissions): Settings, audit logs, API keys, configurations
- **Workflows** (4 permissions): View, manage, override, history
- **Documents** (4 permissions): View, upload, delete, OCR review

**Filters:**
- **Search**: Filter by permission key, name, or description
- **Resource Type**: Show only specific resource types

### Creating a Permission

1. Click **Create Permission** button
2. Fill in the form:
   - **Key**: Unique identifier (e.g., `reports.advanced_view`)
     - Format: `resource.action`
     - Lowercase, no spaces
   - **Name**: Human-readable name (e.g., "View Advanced Reports")
   - **Description**: What the permission allows
   - **Resource Type**: Category (e.g., `report`, `application`)
   - **Action**: Action type (e.g., `view`, `create`, `manage`)
3. Click **Create**

**Example:**
```
Key: reports.advanced_view
Name: View Advanced Reports
Description: Access to advanced reporting dashboards with sensitive data
Resource Type: report
Action: view
```

### Editing a Permission

1. Find the permission in the list
2. Click the **Edit** (pencil) icon
3. Update **Name** or **Description** (Key cannot be changed)
4. Click **Update**

### Deleting a Permission

⚠️ **Warning:** Deleting a permission affects all roles and users that have been granted it.

1. Find the permission in the list
2. Click the **Delete** (trash) icon
3. Review the warning
4. Click **Delete** to confirm

---

## Managing Roles

### Viewing Roles

**Navigate to:** Admin → Roles

The Roles page shows all roles with:
- **System Roles** (highlighted in yellow): Cannot be deleted
- **Custom Roles**: Can be edited or deleted

**System Roles:**
- **admin**: Full system access (all permissions)
- **ops**: Operations team (approval and review permissions)
- **agent**: Agent with client and application management
- **user**: Standard user with self-service access

### Creating a Role

1. Click **Create Role** button
2. Fill in the form:
   - **Key**: Unique identifier (e.g., `reviewer`, `approver`)
     - Lowercase, no spaces
   - **Name**: Human-readable name (e.g., "Application Reviewer")
   - **Description**: Role description
3. Click **Create**
4. You'll be redirected to assign permissions

**Example:**
```
Key: reviewer
Name: Application Reviewer
Description: Can review and approve applications but cannot delete or export data
```

### Editing a Role

1. Find the role in the list
2. Click the **Edit** (pencil) icon
3. Update **Name** or **Description** (Key cannot be changed)
4. Click **Update**

**Note:** System roles cannot be edited.

### Viewing Role Details

1. Find the role in the list
2. Click the **View** (eye) icon
3. See role details:
   - Key, name, description
   - List of assigned permissions
   - User count (future feature)
4. Click **Manage Permissions** to modify role permissions

### Deleting a Role

⚠️ **Warning:** Cannot delete if users have this role.

1. Find the custom role (not system role)
2. Click the **Delete** (trash) icon
3. Review the warning
4. Click **Delete** to confirm

**System roles cannot be deleted.**

---

## Assigning Permissions to Roles

### Managing Role Permissions

**Navigate to:** Admin → Roles → **Settings** icon → or Admin → Permission Management (from create role flow)

1. **Select Role**: Choose a role from the dropdown
2. **View Permissions**: See all permissions grouped by resource type
3. **Select Permissions**:
   - Check individual permissions
   - Use **Select All** to check all permissions in a group
4. **Save Changes**: Click **Save Changes** button

**Bulk Operations:**
- **Select All**: Checks all permissions in a group
- **Indeterminate State**: Shows when some (but not all) permissions in a group are selected

### Unsaved Changes Warning

If you navigate away with unsaved changes, you'll see:

> "You have unsaved changes. Discard?"

**Tip:** Save changes regularly to avoid losing work.

---

## Managing User Permissions

### Accessing User Permissions

**Option 1:** Admin → Users → Find user → **Manage Permissions** button

**Option 2:** Admin → Users → Click user → (future feature)

### User Permissions Tabs

#### Tab 1: Roles

View and manage roles assigned to the user.

**Assigning a Role:**
1. Click **Assign Role** button
2. Select role from dropdown
3. (Optional) Set expiry date:
   - Uncheck **No expiration** checkbox
   - Select expiry date (date-only, no time)
4. Click **Assign**

**Expiry Indicators:**
- **Never**: Role has no expiry date
- **Yellow warning icon**: Role expires within 7 days
- **Date**: Expiry date shown

**Revoking a Role:**
1. Find the role in the table
2. Click the **Delete** (X) icon
3. Confirm revocation

#### Tab 2: Direct Permissions

Grant permissions directly to a user (bypasses roles).

**Use Cases:**
- Temporary elevated access
- Exception to role-based permissions
- Testing new permissions

**Granting a Permission:**
1. Click **Grant Permission** button
2. Select permission from dropdown
3. (Optional) Set expiry date
4. Click **Grant**

**Revoking a Permission:**
1. Find the permission in the table
2. Click the **Delete** (X) icon
3. Confirm revocation

#### Tab 3: Effective Permissions (Read-Only)

View all permissions the user has from:
- Roles
- Direct permission grants
- Resource-specific permissions

**Columns:**
- **Permission Key**: Permission identifier
- **Source**: How user got the permission (e.g., "Role: agent", "Direct")
- **Expires**: Expiry date (if any)

**Use Case:** Troubleshooting why a user can or cannot access a feature.

---

## Viewing Audit Log

**Navigate to:** Admin → Permission Audit

The audit log shows all permission-related events.

### Filters

- **User**: Filter by specific user
- **Action**: Filter by action type
  - **Granted**: Permission or role granted
  - **Revoked**: Permission or role revoked
  - **Expired**: Permission or role expired (automatic cleanup)
- **Date Range**: Filter by start and end dates

### Audit Entry Details

Each entry shows:
- **Timestamp**: When the action occurred
- **Action Badge**: `GRANTED` (green), `REVOKED` (red), `EXPIRED` (orange)
- **Event Description**: Who performed what action on which user
- **Details**: Expiry date, IP address, additional info

**Example Entry:**
```
Feb 10, 2026 at 2:35 PM                   [GRANTED]
admin@example.com GRANTED role 'agent' to user@example.com
Expires: Dec 31, 2026 • IP: 192.168.1.1
```

### Exporting Audit Log

1. Apply desired filters
2. Click **Export CSV** button
3. Download CSV file with all matching entries

**CSV Columns:**
- Timestamp, Action, Performed By, User Affected, Entity Type, Entity Name, Expires At, IP Address, Details

---

## Best Practices

### 1. Use Roles, Not Direct Permissions

✅ **Good:**
```
Assign "agent" role to agent users
```

❌ **Bad:**
```
Grant individual permissions (applications.view, applications.create, ...) to each agent
```

**Why:** Roles are easier to manage and audit.

### 2. Set Expiry Dates for Temporary Access

✅ **Good:**
```
Grant "applications.approve" permission with expiry date: 2026-12-31
```

❌ **Bad:**
```
Grant "applications.approve" permission permanently, forget to revoke
```

**Why:** Expired permissions are automatically cleaned up.

### 3. Review Audit Log Regularly

✅ **Good:**
```
Review audit log weekly for suspicious activity
```

❌ **Bad:**
```
Never check audit log
```

**Why:** Detect unauthorized permission grants.

### 4. Create Custom Roles for Common Patterns

✅ **Good:**
```
Create "reviewer" role with: applications.view, applications.approve, applications.reject
Assign to 5 users
```

❌ **Bad:**
```
Grant same 3 permissions individually to 5 users
```

**Why:** Easier to modify permissions for all reviewers at once.

### 5. Test with Non-Admin Users

✅ **Good:**
```
Test new permission grants with ops or agent test accounts
```

❌ **Bad:**
```
Test only with admin account (admin bypass may hide issues)
```

**Why:** Admin users bypass all permission checks (fast-path).

### 6. Document Custom Roles

✅ **Good:**
```
Custom Role: "reviewer"
Description: "Can review and approve applications but cannot delete or export data. Used for external reviewers."
```

❌ **Bad:**
```
Custom Role: "reviewer"
Description: "" (empty)
```

**Why:** Helps future admins understand role purpose.

---

## Common Scenarios

### Scenario 1: Onboarding a New Agent

**Goal:** Grant agent access to create applications and manage clients.

**Steps:**
1. Navigate to Admin → Users
2. Find the new user
3. Click **Manage Permissions**
4. Go to **Roles** tab
5. Click **Assign Role**
6. Select role: `agent`
7. Leave expiry unchecked (permanent)
8. Click **Assign**

**Result:** User can now create applications, manage clients, and upload documents.

### Scenario 2: Granting Temporary Approval Rights

**Goal:** Allow a user to approve applications for 1 month.

**Steps:**
1. Navigate to Admin → Users → Find user → **Manage Permissions**
2. Go to **Direct Permissions** tab
3. Click **Grant Permission**
4. Select permission: `applications.approve`
5. Uncheck **No expiration**
6. Set expiry date: 30 days from now
7. Click **Grant**

**Result:** User can approve applications for 30 days, then permission expires automatically.

### Scenario 3: Creating a Custom "Reviewer" Role

**Goal:** Create a role for users who can review applications but not delete or export data.

**Steps:**
1. Navigate to Admin → Roles
2. Click **Create Role**
3. Fill in:
   - Key: `reviewer`
   - Name: Application Reviewer
   - Description: Can review and approve applications
4. Click **Create**
5. On the Role Permissions page:
   - Expand **Applications** section
   - Check: `applications.view`, `applications.approve`, `applications.reject`
   - Leave unchecked: `applications.delete`, `applications.export`
6. Click **Save Changes**

**Result:** New "reviewer" role created and ready to assign to users.

### Scenario 4: Investigating Unauthorized Access

**Goal:** Determine how a user got access to sensitive reports.

**Steps:**
1. Navigate to Admin → Users → Find user → **Manage Permissions**
2. Go to **Effective Permissions** tab
3. Look for `reports.view` or `reports.manage` in the list
4. Check the **Source** column:
   - If "Role: X": User has access via role X
   - If "Direct": User was granted permission directly
5. Navigate to Admin → Permission Audit
6. Filter by user
7. Review recent grants

**Result:** Identified how user obtained permission and who granted it.

### Scenario 5: Revoking Compromised User Access

**Goal:** Immediately revoke all permissions from a compromised user.

**Steps:**
1. Navigate to Admin → Users → Find user → **Manage Permissions**
2. Go to **Roles** tab
3. Revoke all roles (click X icon for each)
4. Go to **Direct Permissions** tab
5. Revoke all direct permissions
6. (Optional) Navigate to Admin → Users → **Delete User**

**Result:** User has no permissions. Account can be deleted or restored later.

---

## Troubleshooting

### User Says "I Can't Access X"

1. Navigate to Admin → Users → Find user → **Manage Permissions**
2. Go to **Effective Permissions** tab
3. Search for the permission they need (e.g., `applications.view`)
4. If missing:
   - Assign appropriate role (Tab: Roles → Assign Role)
   - OR grant direct permission (Tab: Direct Permissions → Grant Permission)

### Permission Not Taking Effect Immediately

**Cause:** Cache delay (max 5 minutes)

**Solutions:**
- Wait 5 minutes for cache to expire
- User can refresh their page
- Admin can invalidate cache (requires backend access)

### "Cannot Delete Role" Error

**Cause:** Users still have this role assigned.

**Solution:**
1. Navigate to Admin → Users
2. Find users with this role
3. Revoke role from all users
4. Then delete role

### Admin User Cannot Access Feature

**Cause:** Admin fast-path may be misconfigured OR route not migrated.

**Check:**
1. Verify user has `admin` role in database
2. Check route uses new permission middleware
3. Review backend logs for errors

---

## Keyboard Shortcuts

(Future feature)

---

## Support

For technical issues:
1. Check backend logs: `pm2 logs backend-staging`
2. Review `permission_audit_log` table for recent changes
3. Contact system administrator

For questions about this guide:
- Review `docs/PERMISSIONS_SYSTEM.md` for architecture details
- Review `docs/PERMISSIONS_API.md` for API reference
- Review `docs/PERMISSIONS_MIGRATION_GUIDE.md` for developer migration guide
