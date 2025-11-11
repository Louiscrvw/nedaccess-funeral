# Admin User Creation Implementation Progress

## Status: IN PROGRESS (3/13 Complete)

## Completed Tasks ✅

### 1. Frontend 403 Fix ✅
- **File**: `frontend/src/lib/api.ts`
  - Updated `RegisterBody` type to include `adminToken` and `createdByAdminId`
- **File**: `frontend/src/pages/admin/UsersPage.tsx`
  - Added `useAuthStore` import
  - Updated `createUser` mutation to include:
    - `adminToken` from environment variable
    - `createdByAdminId` from current admin user

### 2. Database Migration ✅
- **File**: `backend/src/migrations/ops/20251106000001-AddTempPasswordFields.ts`
  - Created migration with:
    - `requires_password_change` BIT column (default 0)
    - `created_by_admin_id` INT column (nullable)
    - Foreign key constraint to users table
    - Index on `created_by_admin_id`

### 3. Backend Registration Endpoint ✅
- **File**: `backend/src/routes/auth.ts`
  - Updated `registerSchema` to accept `createdByAdminId`
  - Added logic to detect admin-created users
  - Auto-verify email for admin-created users
  - Set `requires_password_change = 1` for admin-created users
  - Updated INSERT statement to include new fields
  - Added placeholder for admin-created user email (TODO)

## Remaining Tasks 📋

### 4. Email Service Functions (IN PROGRESS)
**File**: `backend/src/services/email.ts`

Need to add:
```typescript
export interface AdminCreatedUserData {
  email: string;
  tempPassword: string;
  loginUrl: string;
}

export async function sendAdminCreatedUserEmail(data: AdminCreatedUserData): Promise<void> {
  const template = await renderAdminCreatedUser(data);
  await sendMail({
    to: data.email,
    subject: template.subject,
    html: template.html,
    text: template.text,
    from: env.EMAIL_FROM_ADDRESS
  });
}

export function generateAutoLoginToken(userId: number): string {
  return jwt.sign({ userId, purpose: 'auto_login_temp_password' }, env.JWT_SECRET, { expiresIn: '24h' });
}

export function generateAutoLoginUrl(userId: number, token: string, baseUrl?: string): string {
  const base = baseUrl || env.FRONTEND_ORIGIN;
  return `${base}/auto-login?token=${token}`;
}
```

**File**: `backend/src/services/emailTemplates.ts`

Need to add:
```typescript
export interface AdminCreatedUserData {
  email: string;
  tempPassword: string;
  loginUrl: string;
  brandName?: string;
  footerText?: string;
}

export async function renderAdminCreatedUser(data: AdminCreatedUserData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('admin-created-user-content');
  const html = template({
    tempPassword: data.tempPassword,
    loginUrl: data.loginUrl,
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia'
  });
  
  return {
    subject: 'Your NedAccess Account Has Been Created',
    html,
    text: `Your account has been created. Temp password: ${data.tempPassword}. Login: ${data.loginUrl}`
  };
}
```

### 5. Email Template
**File**: `backend/src/services/emailservices/emails/admin-created-user-content.hbs`

Template content showing temporary password and auto-login link.

### 6. Auto-Login Endpoint
**File**: `backend/src/routes/auth.ts`

Add `GET /auth/auto-login` endpoint to:
- Verify JWT token with `auto_login_temp_password` purpose
- Check `requires_password_change` flag
- Issue access/refresh tokens
- Return user with `requiresPasswordChange: true`

### 7. Password Change Middleware
**File**: `backend/src/middleware/requirePasswordChange.ts` (NEW)

Create middleware to:
- Check if user has `requires_password_change = 1`
- Block all endpoints except `/auth/change-password`, `/auth/logout`, `/auth/me`
- Return 403 with `password_change_required` error

Apply in `backend/src/app.ts` after `requireAuth` middleware.

### 8. Password Change Endpoint
**File**: `backend/src/routes/auth.ts`

Add `POST /auth/change-password` endpoint:
- Accept `newPassword` (and optional `currentPassword`)
- Skip current password check if `requires_password_change = 1`
- Validate new password strength
- Update password and set `requires_password_change = 0`
- Create audit log

### 9. Frontend Auto-Login Page
**File**: `frontend/src/pages/AutoLoginPage.tsx` (NEW)

Create page that:
- Extracts token from URL params
- Calls `/auth/auto-login` API
- Sets user in auth store
- Redirects to `/change-password`

### 10. Frontend Password Change Page
**File**: `frontend/src/pages/ChangePasswordPage.tsx` (NEW)

Create page with:
- New password input
- Confirm password input
- Validation
- Call to `/auth/change-password`
- Redirect to dashboard on success

### 11. Frontend Routes
**File**: `frontend/src/app/router.tsx`

Add routes:
```typescript
<Route path="/auto-login" element={<AutoLoginPage />} />
<Route path="/change-password" element={<ChangePasswordPage />} />
```

### 12. Frontend 403 Interceptor
**File**: `frontend/src/lib/api.ts`

Update 403 handler to:
- Check for `password_change_required` error code
- Redirect to `/change-password` instead of `/login`
- Preserve user session

### 13. Testing
Test complete flow:
1. Admin creates user
2. User receives email with temp password
3. Auto-login link logs user in
4. User redirected to password change
5. User cannot access other routes until password changed
6. After password change, user has normal access
7. Self-signup users still work normally (email verification, no forced password change)

## Environment Variables Required

**Backend** (should already exist):
- `ADMIN_REGISTRATION_TOKEN`
- `FRONTEND_ORIGIN`
- `JWT_SECRET`

**Frontend** (needs to be added):
- `VITE_ADMIN_REGISTRATION_TOKEN` (same value as backend)

## Next Steps

1. Run the migration to add database fields
2. Complete email service implementation (#4-5)
3. Add auto-login endpoint (#6)
4. Add password change middleware and endpoint (#7-8)
5. Create frontend pages (#9-10)
6. Wire up routes and interceptor (#11-12)
7. Test end-to-end flow (#13)

## Testing Commands

```bash
# Run migration
cd backend
yarn typeorm migration:run -d dist/config/typeorm.ops.js

# Test admin user creation
# Login as admin
# Go to Users page
# Click "Create User"
# Fill in details and create

# Check email (or logs if email not configured)
# Click auto-login link
# Should be redirected to change password
# Change password
# Should be able to access dashboard
```

