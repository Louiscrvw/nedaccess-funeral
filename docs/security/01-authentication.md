# Authentication & Identity Management

## Overview

NedAccess implements a robust, multi-layered authentication system supporting both local credentials and external identity providers. The system is designed to prevent common authentication vulnerabilities while providing a seamless user experience.

## Table of Contents

1. [Authentication Sources](#authentication-sources)
2. [Password Security](#password-security)
3. [Account Protection](#account-protection)
4. [Session Management](#session-management)
5. [JWT Token System](#jwt-token-system)
6. [Cookie Security](#cookie-security)
7. [Multi-Factor Authentication](#multi-factor-authentication)
8. [SSO Integration](#sso-integration)

---

## Authentication Sources

### Local Authentication

**Location**: `backend/src/routes/auth.ts`

Local authentication uses email/password credentials stored and managed within NedAccess.

#### Registration Process

```typescript
POST /auth/register
{
  "email": "user@example.com",
  "password": "SecurePassword123!",
  "firstName": "John",
  "lastName": "Doe"
}
```

**Security Features**:
- Password validation against policy before storage
- Common password check against database of 10,000+ weak passwords
- bcrypt hashing with cost factor 12 (4,096 rounds)
- Email verification token generation
- Automatic role assignment (`user` by default)
- Registration token required for privileged roles (`admin`, `agent`, `ops`)

#### Login Process

```typescript
POST /auth/login
{
  "email": "user@example.com",
  "password": "SecurePassword123!",
  "authSource": "local"
}
```

**Security Checks** (in order):
1. Email lookup (case-insensitive)
2. Account status check (active, not deleted)
3. Account lockout check
4. Password verification via bcrypt
5. Inactivity check (30+ days triggers OTP requirement)
6. JWT token generation
7. Secure cookie setting

**Anti-Enumeration**:
- Returns identical error message for invalid email or password
- Same response time regardless of failure reason
- Prevents username enumeration attacks

### PayToday (Keycloak) SSO

**Location**: `backend/src/services/keycloak.ts`

Integration with Nedbank's PayToday identity provider using Keycloak.

#### OAuth2 ROPC Flow

```typescript
POST /auth/login
{
  "email": "user@example.com",
  "password": "password",
  "authSource": "paytoday"
}
```

**Flow Diagram**:
```
User → NedAccess Backend → Keycloak
                ↓
        Exchange username/password
                ↓
        Receive access token
                ↓
        Fetch user info
                ↓
        Create/update local user
                ↓
        Issue NedAccess JWT tokens
```

**Configuration**:
- `KEYCLOAK_BASE_URL`: Keycloak server URL
- `KEYCLOAK_REALM`: Realm name (e.g., `paytoday`)
- `KEYCLOAK_FRONTEND_CLIENT_ID`: Client ID for frontend
- `KEYCLOAK_FRONTEND_CLIENT_SECRET`: Client secret (optional)

**Auto-Provisioning**:
When a user logs in via PayToday for the first time:
1. User record created in local database
2. `paytoday_user_id` field populated with Keycloak `sub` claim
3. Email verification status imported from Keycloak
4. Default role `user` assigned
5. Subsequent logins link via `paytoday_user_id`

**Security Features**:
- Timeout handling (503 on Keycloak timeout)
- Error handling (502 on service failure)
- Prevents password changes for PayToday users locally
- Session managed by NedAccess (not Keycloak)

---

## Password Security

### Hashing Algorithm

**Implementation**: `backend/src/routes/auth.ts`, `backend/src/services/passwordValidation.ts`

#### bcrypt with High Cost Factor

```typescript
import bcrypt from 'bcryptjs';

// Hashing (registration, password change, reset)
const passwordHash = await bcrypt.hash(password, 12);

// Verification (login, password change)
const isValid = await bcrypt.compare(password, hash);
```

**Why bcrypt?**
- Purpose-built for password hashing
- Computationally expensive (resists brute force)
- Automatic salt generation per password
- Cost factor adjustable as hardware improves
- Industry standard for password storage

**Cost Factor 12**:
- 2^12 = 4,096 iterations
- Takes ~100-200ms to hash (acceptable UX delay)
- Infeasible for brute force attacks
- Resistant to GPU/ASIC attacks

### Password Policy

**Location**: `backend/src/services/passwordValidation.ts`

#### Requirements

All passwords MUST meet these criteria:

```typescript
- Minimum length: 8 characters
- At least one uppercase letter (A-Z)
- At least one lowercase letter (a-z)
- At least one number (0-9)
- At least one special character (!@#$%^&*()_+{}[]|:;<>,.?/~`-)
```

#### Common Password Check

**Database**: `common_passwords` table (~10,000 entries)

The system validates passwords against a curated list of commonly used passwords:
- Top 10,000 most common passwords from data breaches
- Case-insensitive comparison
- Includes: "password", "123456", "qwerty", etc.
- Updated periodically from breach databases

**Example Validation**:
```typescript
async function validatePassword(password: string): Promise<ValidationResult> {
  // Length check
  if (password.length < 8) {
    return { valid: false, reason: 'Password too short' };
  }
  
  // Character type checks
  if (!/[A-Z]/.test(password)) {
    return { valid: false, reason: 'Missing uppercase letter' };
  }
  
  // Common password check
  const isCommon = await isPasswordCommon(password.toLowerCase());
  if (isCommon) {
    return { valid: false, reason: 'Password too common' };
  }
  
  return { valid: true };
}
```

### Password Operations

#### Registration

```typescript
POST /auth/register

Flow:
1. Validate password against policy
2. Check against common passwords
3. Hash with bcrypt (cost 12)
4. Store hash in users.password_hash
5. Generate email verification token
```

#### Password Change (Authenticated)

```typescript
POST /auth/password/change

Flow:
1. Require authentication (JWT)
2. Verify old password
3. Validate new password against policy
4. Check new password not same as old
5. Hash new password
6. Update users.password_hash
7. Log security event (PASSWORD_CHANGED)
8. Optionally revoke all sessions
```

#### Password Reset (Forgot Password)

```typescript
POST /auth/password/reset/request
{
  "email": "user@example.com"
}

Flow:
1. Look up user by email
2. Generate secure reset token (crypto.randomBytes)
3. Hash token before storage
4. Store token with expiration (1 hour)
5. Send reset email with token
6. Return success (even if email not found - anti-enumeration)
```

```typescript
POST /auth/password/reset/confirm
{
  "token": "abc123...",
  "newPassword": "NewSecurePassword456!"
}

Flow:
1. Look up hashed token
2. Check token not expired
3. Validate new password
4. Hash new password
5. Update password_hash
6. Clear reset token
7. Log security event
8. Optionally send confirmation email
```

---

## Account Protection

### Account Lockout

**Location**: `backend/src/services/accountSecurity.ts`

#### Lockout Policy

```typescript
Maximum Failed Attempts: 5
Lockout Duration: 15 minutes
Reset on Success: Yes
```

**Implementation**:

```typescript
async function checkAndIncrementLoginAttempts(userId: number): Promise<boolean> {
  const user = await getUserById(userId);
  
  // Check if account is locked
  if (user.locked_until && user.locked_until > new Date()) {
    throw new Error('Account locked');
  }
  
  // Clear lockout if expired
  if (user.locked_until && user.locked_until <= new Date()) {
    await clearAccountLockout(userId);
  }
  
  // Increment failed attempts
  const failedAttempts = (user.failed_login_attempts || 0) + 1;
  
  if (failedAttempts >= 5) {
    // Lock account for 15 minutes
    const lockedUntil = new Date(Date.now() + 15 * 60 * 1000);
    await lockAccount(userId, lockedUntil);
    
    // Log security event
    await logSecurityEvent('ACCOUNT_LOCKED', {
      userId,
      reason: 'Too many failed login attempts',
      lockedUntil
    });
    
    throw new Error('Account locked due to too many failed attempts');
  }
  
  await updateFailedAttempts(userId, failedAttempts);
  return true;
}
```

**Reset on Successful Login**:
```typescript
async function resetLoginAttempts(userId: number): Promise<void> {
  await AppDataSource.query(
    'UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = @0',
    [userId]
  );
}
```

### Rate Limiting

**Location**: `backend/src/app.ts`, route-specific limiters

#### Login Endpoint Rate Limit

```typescript
Rate: 10 attempts per minute per IP
Window: 60 seconds (sliding window)
Storage: In-memory (express-rate-limit)
```

**Configuration**:
```typescript
const loginLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 10, // 10 requests per window
  message: 'Too many login attempts, please try again later',
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false,
  keyGenerator: (req) => req.ip, // Per IP
});

app.use('/auth/login', loginLimiter);
```

**Why Both Account Lockout AND Rate Limiting?**
- **Account Lockout**: Prevents brute force on specific account
- **Rate Limiting**: Prevents distributed brute force across many accounts
- **Defense in Depth**: Multiple layers of protection

### Email Verification

**Purpose**: Confirm email ownership, prevent fake accounts

#### Registration Flow

```typescript
1. User registers → Email verification token generated
2. Token stored in users.email_verification_token (hashed)
3. Email sent with verification link
4. User clicks link → Token validated
5. users.email_verified = true
6. User can now log in
```

**Token Generation**:
```typescript
const token = crypto.randomBytes(32).toString('hex');
const hashedToken = crypto.createHash('sha256').update(token).digest('hex');

await AppDataSource.query(
  'UPDATE users SET email_verification_token = @0 WHERE id = @1',
  [hashedToken, userId]
);

// Send email with token (unhashed) in link
const verificationLink = `${FRONTEND_URL}/verify-email?token=${token}`;
```

**Security Features**:
- Token hashed before storage (prevents database leak attacks)
- Single-use tokens (cleared after verification)
- Expiration (configurable, default 24 hours)
- Rate-limited resend (prevents email spam)

---

## Session Management

### Session Lifecycle

**Location**: `backend/src/middleware/auth.ts`, `backend/src/routes/auth.ts`

#### Session Creation (Login)

```typescript
1. User authenticates successfully
2. Generate access token (1 hour expiry)
3. Generate refresh token (5 days expiry)
4. Both tokens include sessionCreatedAt timestamp
5. Set httpOnly secure cookies
6. Return tokens in response body (for mobile apps)
```

#### Session Refresh

```typescript
POST /auth/refresh

Flow:
1. Extract refresh token from cookie or header
2. Verify token signature
3. Check token not revoked
4. Check session age < 5 days absolute limit
5. Generate NEW access token with SAME sessionCreatedAt
6. Keep existing refresh token
7. Set new access token cookie
```

#### Session Expiration

**Two Types of Expiration**:

1. **Relative Expiration** (Token Expiry):
   - Access Token: 1 hour (configurable via `JWT_ACCESS_EXPIRES_IN`)
   - Refresh Token: 5 days (configurable via `JWT_REFRESH_EXPIRES_IN`)
   - Can be refreshed indefinitely within absolute limit

2. **Absolute Expiration** (Session Age):
   - Maximum session age: 5 days from initial login
   - Tracked via `sessionCreatedAt` claim in JWT
   - CANNOT be extended by refreshing
   - Forces re-authentication after 5 days

**Implementation**:
```typescript
async function validateSessionAge(sessionCreatedAt: number): Promise<boolean> {
  const now = Date.now();
  const sessionAge = now - (sessionCreatedAt * 1000); // JWT uses seconds
  const maxAge = 5 * 24 * 60 * 60 * 1000; // 5 days in milliseconds
  
  if (sessionAge > maxAge) {
    // Session expired - clear cookies
    res.clearCookie('accessToken');
    res.clearCookie('refreshToken');
    res.setHeader('Clear-Site-Data', '"cache", "cookies", "storage"');
    throw new Error('Session expired');
  }
  
  return true;
}
```

#### Session Termination (Logout)

```typescript
POST /auth/logout

Flow:
1. Extract access and refresh tokens
2. Add both tokens to revoked_tokens table
3. Clear accessToken cookie
4. Clear refreshToken cookie
5. Set Clear-Site-Data header
6. Log security event (LOGOUT)
```

---

## JWT Token System

### Token Structure

**Location**: `backend/src/services/jwt.ts`

#### Access Token

```typescript
Header:
{
  "alg": "HS256",
  "typ": "JWT"
}

Payload:
{
  "sub": "12345",                    // User ID
  "roles": ["user"],                 // User roles
  "sessionCreatedAt": 1704672000,    // Session start timestamp
  "iat": 1704672000,                 // Issued at
  "exp": 1704675600                  // Expires at (iat + 1 hour)
}

Signature:
HMACSHA256(
  base64UrlEncode(header) + "." + base64UrlEncode(payload),
  JWT_SECRET
)
```

**Claims Explanation**:
- `sub` (Subject): User ID for database lookup
- `roles`: Array of roles for authorization
- `sessionCreatedAt`: Absolute session timeout tracking
- `iat` (Issued At): Token creation time
- `exp` (Expiration): Token expiration time

#### Refresh Token

Same structure as access token, but:
- Longer expiration (5 days vs 1 hour)
- Used only for token refresh endpoint
- Not accepted for API authentication

### Token Generation

```typescript
import jwt from 'jsonwebtoken';

function signAccessToken(userId: number, roles: string[]): string {
  const sessionCreatedAt = Math.floor(Date.now() / 1000);
  
  return jwt.sign(
    {
      sub: userId.toString(),
      roles,
      sessionCreatedAt
    },
    process.env.JWT_SECRET!,
    {
      expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '1h'
    }
  );
}
```

### Token Verification

```typescript
function verifyAccessToken(token: string): JwtPayload {
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET!);
    return decoded as JwtPayload;
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      throw new Error('token_expired');
    }
    if (err.name === 'JsonWebTokenError') {
      throw new Error('token_invalid');
    }
    throw err;
  }
}
```

### Token Revocation

**Location**: `backend/src/services/tokenRevocation.ts`

**Why Server-Side Revocation?**
- JWTs are stateless - normally can't be invalidated before expiry
- Need ability to force logout (compromised account, user logout)
- Solution: Maintain revocation list

**Implementation**:

```sql
CREATE TABLE revoked_tokens (
  id INT IDENTITY(1,1) PRIMARY KEY,
  jti VARCHAR(255) NOT NULL,           -- Token ID (hash of token)
  revoked_at DATETIME2 DEFAULT GETDATE(),
  expires_at DATETIME2 NOT NULL,       -- Token's original expiration
  user_id INT,
  reason VARCHAR(255)
);

CREATE INDEX idx_revoked_tokens_jti ON revoked_tokens(jti);
CREATE INDEX idx_revoked_tokens_expires ON revoked_tokens(expires_at);
```

**Revocation Check** (on every authenticated request):
```typescript
async function isTokenRevoked(token: string): Promise<boolean> {
  const jti = crypto.createHash('sha256').update(token).digest('hex');
  
  const result = await AppDataSource.query(
    'SELECT 1 FROM revoked_tokens WHERE jti = @0',
    [jti]
  );
  
  return result.length > 0;
}
```

**Cleanup Job** (removes expired revoked tokens):
```typescript
async function cleanupExpiredRevokedTokens(): Promise<void> {
  await AppDataSource.query(
    'DELETE FROM revoked_tokens WHERE expires_at < GETDATE()'
  );
}

// Run daily
setInterval(cleanupExpiredRevokedTokens, 24 * 60 * 60 * 1000);
```

### Token Expiration Hints

**Header**: `X-Token-Expiring-Soon`

```typescript
if (tokenExpiresIn < 10 * 60) { // Less than 10 minutes
  res.setHeader('X-Token-Expiring-Soon', 'true');
  res.setHeader('X-Token-Expires-In', tokenExpiresIn.toString());
}
```

Frontend can use this to proactively refresh tokens before expiration.

---

## Cookie Security

### Cookie Configuration

**Location**: `backend/src/routes/auth.ts`

#### Access Token Cookie

```typescript
res.cookie('accessToken', token, {
  httpOnly: true,              // Prevents JavaScript access (XSS protection)
  secure: NODE_ENV === 'production',  // HTTPS only in production
  sameSite: 'lax',             // CSRF protection
  path: '/',                   // Available on all paths
  maxAge: 60 * 60 * 1000,      // 1 hour (milliseconds)
  domain: COOKIE_DOMAIN        // Optional domain restriction
});
```

#### Refresh Token Cookie

```typescript
res.cookie('refreshToken', token, {
  httpOnly: true,
  secure: NODE_ENV === 'production',
  sameSite: 'lax',
  path: '/',
  maxAge: 5 * 24 * 60 * 60 * 1000,  // 5 days
  domain: COOKIE_DOMAIN
});
```

#### CSRF Token Cookie

```typescript
res.cookie('XSRF-TOKEN', csrfToken, {
  httpOnly: false,             // Frontend NEEDS to read this
  secure: CSRF_COOKIE_SECURE,  // Configurable
  sameSite: 'lax',
  path: '/',
  maxAge: 60 * 60 * 1000
});
```

### Cookie Attributes Explained

#### httpOnly

**Purpose**: Prevents JavaScript from accessing cookie via `document.cookie`

**Protection**: XSS attacks cannot steal tokens

**Exception**: CSRF token cookie (`httpOnly: false`) - frontend needs to read it to set request header

#### secure

**Purpose**: Cookie only sent over HTTPS connections

**Configuration**: Enabled in production, disabled in development (localhost HTTP)

**Why**: Prevents man-in-the-middle attacks from stealing cookies

#### sameSite

**Values**:
- `strict`: Cookie never sent on cross-site requests
- `lax`: Cookie sent on top-level navigation (GET), not on POST/XHR
- `none`: Cookie sent on all requests (requires `secure: true`)

**NedAccess Uses `lax`**:
- Allows legitimate cross-origin navigation
- Prevents CSRF on state-changing operations
- Compatible with SSO flows

#### domain

**Purpose**: Restricts cookie to specific domain

**Configuration**:
- Development: Not set (defaults to exact domain)
- Production: Can be set to allow subdomains

```typescript
const COOKIE_DOMAIN = process.env.NODE_ENV === 'production' 
  ? '.nedaccess.today.com.na'  // Allows app.nedaccess, admin.nedaccess, etc.
  : undefined;                  // localhost only
```

#### path

**Purpose**: Restricts cookie to specific URL paths

**NedAccess Uses `/`**: Cookie available on all paths

### Cookie Clearing

**On Logout or Session Expiration**:

```typescript
function clearAuthCookies(res: Response): void {
  const cookieOptions = {
    httpOnly: true,
    secure: NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    expires: new Date(0),  // Expire immediately
    maxAge: 0              // Zero age
  };
  
  res.clearCookie('accessToken', cookieOptions);
  res.clearCookie('refreshToken', cookieOptions);
  
  // Clear all client-side storage
  res.setHeader('Clear-Site-Data', '"cache", "cookies", "storage"');
}
```

**Clear-Site-Data Header**:
- Instructs browser to clear cache, cookies, and local storage
- Provides complete session cleanup
- Supported by modern browsers

---

## Multi-Factor Authentication

### OTP for Inactive Users

**Location**: `backend/src/services/otpService.ts`

**Trigger**: User inactive for 30+ days

#### Why OTP for Inactivity?

Long inactive accounts are higher risk:
- User may have forgotten they had account
- Email may be compromised
- Password may have been leaked in breach
- Additional verification adds security layer

#### OTP Generation

```typescript
async function generateOtp(userId: number): Promise<string> {
  // Generate cryptographically secure 6-digit code
  const buffer = crypto.randomBytes(4);
  const number = buffer.readUInt32BE(0);
  const otp = (number % 1000000).toString().padStart(6, '0');
  
  // Hash before storage (bcrypt cost factor 10)
  const hashedOtp = await bcrypt.hash(otp, 10);
  
  // Store with expiration (10 minutes)
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  
  await AppDataSource.query(
    `UPDATE users 
     SET otp_code = @0, 
         otp_expires_at = @1, 
         otp_attempts = 0 
     WHERE id = @2`,
    [hashedOtp, expiresAt, userId]
  );
  
  return otp; // Return unhashed OTP to send via email
}
```

#### OTP Verification

```typescript
async function verifyOtp(userId: number, submittedOtp: string): Promise<boolean> {
  const user = await getUserById(userId);
  
  // Check OTP exists
  if (!user.otp_code) {
    throw new Error('No OTP requested');
  }
  
  // Check OTP not expired
  if (user.otp_expires_at < new Date()) {
    await clearOtp(userId);
    throw new Error('OTP expired');
  }
  
  // Check attempt limit
  if (user.otp_attempts >= 5) {
    await clearOtp(userId);
    throw new Error('Too many OTP attempts');
  }
  
  // Verify OTP
  const isValid = await bcrypt.compare(submittedOtp, user.otp_code);
  
  if (!isValid) {
    // Increment attempts
    await AppDataSource.query(
      'UPDATE users SET otp_attempts = otp_attempts + 1 WHERE id = @0',
      [userId]
    );
    throw new Error('Invalid OTP');
  }
  
  // Success - clear OTP and update last_login
  await clearOtp(userId);
  await updateLastLogin(userId);
  
  return true;
}
```

#### OTP Flow

```
1. User logs in after 30+ days inactive
   ↓
2. Backend detects inactivity (last_login > 30 days ago)
   ↓
3. Generate OTP, hash and store
   ↓
4. Send OTP via email
   ↓
5. Return special response: { requiresOtp: true, userId }
   ↓
6. Frontend shows OTP input screen
   ↓
7. User submits OTP via POST /auth/otp/verify
   ↓
8. Backend verifies OTP
   ↓
9. On success: Issue JWT tokens, clear OTP
   ↓
10. User logged in
```

#### OTP Security Features

- **Cryptographic Generation**: `crypto.randomBytes()` - unpredictable
- **Hashed Storage**: bcrypt prevents database leak attacks
- **Short Expiration**: 10 minutes forces timely use
- **Attempt Limiting**: Max 5 attempts prevents brute force
- **Single-Use**: Cleared after successful verification
- **Resend Rate Limiting**: Can't spam OTP requests

---

## SSO Integration

### PayToday (Keycloak) Details

**Location**: `backend/src/services/keycloak.ts`

#### Configuration

```typescript
KEYCLOAK_BASE_URL=https://keycloak.paytoday.com.na
KEYCLOAK_REALM=paytoday
KEYCLOAK_FRONTEND_CLIENT_ID=nedaccess-frontend
KEYCLOAK_FRONTEND_CLIENT_SECRET=<secret>  # Optional for public clients
```

#### Token Exchange Flow

```typescript
async function authenticateWithPayToday(
  email: string, 
  password: string
): Promise<KeycloakTokens> {
  const tokenUrl = `${KEYCLOAK_BASE_URL}/realms/${KEYCLOAK_REALM}/protocol/openid-connect/token`;
  
  const params = new URLSearchParams({
    grant_type: 'password',
    client_id: KEYCLOAK_FRONTEND_CLIENT_ID,
    client_secret: KEYCLOAK_FRONTEND_CLIENT_SECRET || '',
    username: email,
    password: password,
    scope: 'openid profile email'
  });
  
  try {
    const response = await axios.post(tokenUrl, params, {
      timeout: 10000,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
    });
    
    return {
      access_token: response.data.access_token,
      refresh_token: response.data.refresh_token,
      id_token: response.data.id_token
    };
  } catch (error) {
    if (error.code === 'ECONNABORTED') {
      throw new Error('Keycloak timeout');
    }
    throw error;
  }
}
```

#### User Info Retrieval

```typescript
async function getPayTodayUserInfo(accessToken: string): Promise<KeycloakUser> {
  const userInfoUrl = `${KEYCLOAK_BASE_URL}/realms/${KEYCLOAK_REALM}/protocol/openid-connect/userinfo`;
  
  const response = await axios.get(userInfoUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
    timeout: 10000
  });
  
  return {
    sub: response.data.sub,           // Keycloak user ID
    email: response.data.email,
    email_verified: response.data.email_verified,
    given_name: response.data.given_name,
    family_name: response.data.family_name,
    preferred_username: response.data.preferred_username
  };
}
```

#### Local User Sync

```typescript
async function syncPayTodayUser(keycloakUser: KeycloakUser): Promise<User> {
  // Check if user exists
  let user = await AppDataSource.query(
    'SELECT * FROM users WHERE paytoday_user_id = @0',
    [keycloakUser.sub]
  )[0];
  
  if (!user) {
    // Create new user
    user = await AppDataSource.query(
      `INSERT INTO users (
        email, 
        first_name, 
        last_name, 
        email_verified, 
        paytoday_user_id,
        roles,
        is_active
      ) OUTPUT INSERTED.*
      VALUES (@0, @1, @2, @3, @4, @5, @6)`,
      [
        keycloakUser.email,
        keycloakUser.given_name,
        keycloakUser.family_name,
        keycloakUser.email_verified,
        keycloakUser.sub,
        JSON.stringify(['user']),
        true
      ]
    )[0];
  } else {
    // Update existing user
    user = await AppDataSource.query(
      `UPDATE users 
       SET email = @0,
           first_name = @1,
           last_name = @2,
           email_verified = @3,
           updated_at = GETDATE()
       OUTPUT INSERTED.*
       WHERE id = @4`,
      [
        keycloakUser.email,
        keycloakUser.given_name,
        keycloakUser.family_name,
        keycloakUser.email_verified,
        user.id
      ]
    )[0];
  }
  
  return user;
}
```

#### Error Handling

```typescript
try {
  const tokens = await authenticateWithPayToday(email, password);
  const userInfo = await getPayTodayUserInfo(tokens.access_token);
  const user = await syncPayTodayUser(userInfo);
  
  // Issue NedAccess JWT tokens
  const accessToken = signAccessToken(user.id, user.roles);
  const refreshToken = signRefreshToken(user.id, user.roles);
  
  return { accessToken, refreshToken, user };
} catch (error) {
  if (error.message === 'Keycloak timeout') {
    return res.status(503).json({ error: 'Authentication service unavailable' });
  }
  if (error.response?.status === 401) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }
  return res.status(502).json({ error: 'Authentication service error' });
}
```

#### Security Considerations

**Password Management**:
- PayToday users CANNOT change password in NedAccess
- Password changes redirect to PayToday portal
- `password_hash` field NULL for PayToday users

**Session Management**:
- NedAccess manages sessions independently
- Keycloak tokens NOT stored
- NedAccess JWT tokens issued after Keycloak auth
- Logout only affects NedAccess session, not PayToday

**Account Linking**:
- Linked via `paytoday_user_id` field
- Prevents duplicate accounts
- Email changes in Keycloak sync to NedAccess

---

## Security Best Practices

### Authentication Checklist

- [x] Passwords never stored in plaintext
- [x] Strong hashing algorithm (bcrypt cost 12)
- [x] Password policy enforced
- [x] Common password check
- [x] Account lockout after failed attempts
- [x] Rate limiting on authentication endpoints
- [x] Email verification required
- [x] MFA for high-risk scenarios (inactive users)
- [x] Secure session management
- [x] Token revocation capability
- [x] Absolute session timeout
- [x] Secure cookie configuration
- [x] Anti-enumeration measures
- [x] Security event logging

### Configuration Requirements

**Environment Variables**:
```bash
# JWT Configuration
JWT_SECRET=<min-32-character-random-string>
JWT_ACCESS_EXPIRES_IN=1h
JWT_REFRESH_EXPIRES_IN=5d

# Keycloak (if using PayToday)
KEYCLOAK_BASE_URL=https://keycloak.paytoday.com.na
KEYCLOAK_REALM=paytoday
KEYCLOAK_FRONTEND_CLIENT_ID=nedaccess-frontend
KEYCLOAK_FRONTEND_CLIENT_SECRET=<secret>

# Cookie Configuration
NODE_ENV=production
COOKIE_DOMAIN=.nedaccess.today.com.na
CSRF_COOKIE_SECURE=true

# Frontend URL (for email links)
FRONTEND_URL=https://nedaccess.today.com.na
```

**Security Recommendations**:
- JWT_SECRET MUST be at least 32 characters
- JWT_SECRET MUST be cryptographically random
- Rotate JWT_SECRET periodically (forces re-authentication)
- Never commit secrets to version control
- Use environment-specific secrets

---

**Last Updated**: February 6, 2026  
**Next Review**: May 6, 2026  
**Document Owner**: Security Team
