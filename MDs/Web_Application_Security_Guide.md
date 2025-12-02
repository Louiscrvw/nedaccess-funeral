# Web Application Security Guide
## Preventing Common Vulnerabilities in Node.js/Express + Next.js Applications

**Version:** 1.0  
**Date:** November 26, 2025  
**Purpose:** Comprehensive security implementation guide for development teams

---

## Table of Contents

1. [Privilege Escalation Prevention](#1-privilege-escalation-prevention)
2. [Cross-Site Scripting (XSS) Prevention](#2-cross-site-scripting-xss-prevention)
3. [Account Lockout Implementation](#3-account-lockout-implementation)
4. [Email Enumeration Prevention](#4-email-enumeration-prevention)
5. [JWT/Session Security](#5-jwtsession-security)
6. [Multi-Factor Authentication (MFA)](#6-multi-factor-authentication-mfa)
7. [Input Validation Best Practices](#7-input-validation-best-practices)
8. [Security Checklist](#8-security-checklist)

---

## 1. Privilege Escalation Prevention

### The Vulnerability

**What is it?**  
Privilege escalation occurs when a user can elevate their permissions beyond what they should have. This typically happens when user-supplied data controls authorization decisions.

**How attackers exploit it:**  
Attackers intercept registration or profile update requests and modify fields like `role`, `isAdmin`, `permissions`, etc.

**Example attack:**
```http
POST /api/auth/register
Content-Type: application/json

{
  "name": "Attacker",
  "email": "attacker@example.com",
  "password": "Password123",
  "role": "admin"  // <-- Attacker adds this
}
```

### How to Fix It

#### Rule 1: NEVER Trust Client-Provided Role Data

```typescript
// ❌ VULNERABLE - Uses role from request body
async register(req, res) {
  const { name, email, password, role } = req.body;
  const user = await User.create({ name, email, password, role });
}

// ✅ SECURE - Ignores any role from request, hardcodes to 'user'
async register(req, res) {
  const { name, email, password } = req.body;
  // SECURITY: Role is ALWAYS 'user' for public registration
  const user = await User.create({ 
    name, 
    email, 
    password, 
    role: 'user'  // Hardcoded - never from request
  });
}
```

#### Rule 2: Validate and Reject Invalid Roles

Even if you hardcode the role, add validation as defense-in-depth:

```typescript
// Validation middleware
const registerValidation = [
  body('name').trim().notEmpty(),
  body('email').isEmail().normalizeEmail(),
  body('password').isLength({ min: 8 }),
  // SECURITY: Explicitly reject any role that isn't 'user'
  body('role').optional().custom((value) => {
    if (value && value !== 'user') {
      throw new Error('Invalid role specified');
    }
    return true;
  }),
];
```

#### Rule 3: Log Privilege Escalation Attempts

```typescript
async register(req, res) {
  const { role } = req.body;
  
  // SECURITY: Log potential attack attempts
  if (role && role !== 'user') {
    console.warn('SECURITY ALERT: Privilege escalation attempt', {
      attemptedRole: role,
      ip: req.ip,
      email: req.body.email,
      timestamp: new Date().toISOString()
    });
    return res.status(400).json({ error: 'Invalid registration data' });
  }
  
  // ... proceed with registration
}
```

#### Rule 4: Remove Role from Frontend Requests

```typescript
// ❌ VULNERABLE - Frontend sends role
const response = await api.post('/auth/register', {
  name: formData.name,
  email: formData.email,
  password: formData.password,
  role: 'user'  // Don't send this!
});

// ✅ SECURE - Frontend never sends role
const response = await api.post('/auth/register', {
  name: formData.name,
  email: formData.email,
  password: formData.password
  // No role field at all
});
```

### Files to Check in Your Application

- [ ] Registration controller/handler
- [ ] User update/profile endpoints
- [ ] Any endpoint that creates or modifies user records
- [ ] Frontend registration forms
- [ ] API client/service files

---

## 2. Cross-Site Scripting (XSS) Prevention

### The Vulnerability

**What is it?**  
XSS allows attackers to inject malicious scripts that execute in victims' browsers. There are three types:
- **Stored XSS:** Malicious script saved to database, affects all users who view it
- **Reflected XSS:** Script in URL parameters, affects users who click malicious link
- **DOM-based XSS:** Script manipulates client-side JavaScript

### Common XSS Attack Vectors

#### Attack Vector 1: javascript: URLs

```http
PUT /api/events/8
Content-Type: application/json

{
  "title": "Legitimate Event",
  "venueMapLink": "javascript:alert(document.cookie)"
}
```

When a user clicks "View on Map", the script executes.

#### Attack Vector 2: HTML Injection in PDFs/Emails

```http
POST /api/events
Content-Type: application/json

{
  "ticketTypes": [{
    "name": "<img src=x onerror='alert(1)'>"
  }]
}
```

When PDFs are generated, the HTML renders and scripts execute.

#### Attack Vector 3: Event Handlers

```http
POST /api/registrations
Content-Type: application/json

{
  "firstName": "John",
  "lastName": "Doe<img src=x onerror=alert('XSS')>"
}
```

### How to Fix It

#### Fix 1: URL Validation (Whitelist Protocol)

**Backend utility (`utils/urlValidation.ts`):**

```typescript
/**
 * Validates URL to prevent javascript: and other dangerous protocols
 * Only allows http:// and https:// URLs
 */
export function sanitizeUrl(url: string): string | null {
  if (!url || typeof url !== 'string') {
    return null;
  }

  const trimmedUrl = url.trim();
  
  // Must start with http:// or https://
  if (!trimmedUrl.match(/^https?:\/\//i)) {
    return null;
  }

  try {
    const parsedUrl = new URL(trimmedUrl);
    
    // Whitelist only http and https protocols
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      return null;
    }

    return trimmedUrl;
  } catch {
    return null;
  }
}

/**
 * Check if URL is valid without sanitizing
 */
export function isValidUrl(url: string): boolean {
  return sanitizeUrl(url) !== null;
}
```

**Usage in controller:**

```typescript
import { sanitizeUrl } from '../utils/urlValidation';

async createEvent(req, res) {
  const { venueMapLink, ...eventData } = req.body;

  // Validate URL
  if (venueMapLink) {
    const sanitized = sanitizeUrl(venueMapLink);
    if (!sanitized) {
      return res.status(400).json({
        error: 'Invalid map URL. Only http/https URLs are allowed.'
      });
    }
    eventData.venueMapLink = sanitized;
  }

  // ... create event
}
```

**Frontend validation (`lib/urlValidation.ts`):**

```typescript
export function isValidUrl(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function safeOpenUrl(url: string): void {
  if (isValidUrl(url)) {
    window.open(url, '_blank', 'noopener,noreferrer');
  } else {
    console.warn('Blocked unsafe URL:', url);
  }
}
```

**Usage in React component:**

```tsx
// ❌ VULNERABLE
<a href={event.venueMapLink} target="_blank">View on Map</a>

// ✅ SECURE
import { isValidUrl, safeOpenUrl } from '@/lib/urlValidation';

{isValidUrl(event.venueMapLink) && (
  <button onClick={() => safeOpenUrl(event.venueMapLink)}>
    View on Map
  </button>
)}
```

#### Fix 2: HTML Escaping for PDF/Email Generation

**Backend utility (`utils/htmlEscape.ts`):**

```typescript
/**
 * Escapes HTML special characters to prevent XSS
 */
export function escapeHtml(text: string): string {
  if (!text || typeof text !== 'string') return '';
  
  const htmlEntities: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
    '/': '&#x2F;',
    '`': '&#x60;',
    '=': '&#x3D;'
  };
  
  return text.replace(/[&<>"'`=/]/g, char => htmlEntities[char]);
}

/**
 * Strips all HTML tags from text
 */
export function stripHtml(text: string): string {
  if (!text || typeof text !== 'string') return '';
  return text.replace(/<[^>]*>/g, '');
}
```

**Usage when generating PDFs:**

```typescript
import { escapeHtml } from '../utils/htmlEscape';

function generateTicketPdf(ticket) {
  const html = `
    <div class="ticket">
      <h1>${escapeHtml(ticket.eventTitle)}</h1>
      <p>Ticket Type: ${escapeHtml(ticket.ticketTypeName)}</p>
      <p>Attendee: ${escapeHtml(ticket.firstName)} ${escapeHtml(ticket.lastName)}</p>
    </div>
  `;
  return generatePdfFromHtml(html);
}
```

**Frontend HTML escaping:**

```typescript
// lib/htmlEscape.ts
export function escapeHtml(text: string): string {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}
```

### Files to Check in Your Application

- [ ] Any field that accepts URLs (map links, website URLs, image URLs)
- [ ] PDF generation code
- [ ] Email template rendering
- [ ] Any place user content is rendered as HTML
- [ ] Rich text editors

---

## 3. Account Lockout Implementation

### The Vulnerability

**What is it?**  
Without account lockout, attackers can make unlimited password guessing attempts, eventually compromising accounts with weak passwords.

**Attack method:**
```bash
# Automated attack - thousands of attempts
for password in $(cat common-passwords.txt); do
  curl -X POST https://app.com/api/auth/login \
    -d '{"email":"victim@company.com","password":"'$password'"}'
done
```

### How to Fix It

#### Step 1: Database Schema

Add these fields to your User table:

```sql
ALTER TABLE users ADD COLUMN failed_login_attempts INT DEFAULT 0;
ALTER TABLE users ADD COLUMN locked_until TIMESTAMP NULL;
ALTER TABLE users ADD COLUMN lockout_count INT DEFAULT 0;
```

**TypeORM Entity:**

```typescript
@Entity('users')
export class User {
  // ... existing fields

  @Column({ default: 0 })
  failedLoginAttempts: number;

  @Column({ type: 'datetime2', nullable: true })
  lockedUntil: Date | null;

  @Column({ default: 0 })
  lockoutCount: number;
}
```

#### Step 2: Configuration

```typescript
// config.ts
export const config = {
  lockout: {
    maxAttempts: 5,           // Lock after 5 failed attempts
    baseMinutes: 15,          // Initial lockout: 15 minutes
    maxMinutes: 1440,         // Maximum lockout: 24 hours (1440 min)
    multiplier: 2             // Exponential backoff multiplier
  }
};
```

#### Step 3: Lockout Logic

```typescript
import { config } from '../config';

class AuthController {
  
  /**
   * Calculate lockout duration with exponential backoff
   */
  private calculateLockoutDuration(lockoutCount: number): number {
    const { baseMinutes, maxMinutes, multiplier } = config.lockout;
    const duration = baseMinutes * Math.pow(multiplier, lockoutCount);
    return Math.min(duration, maxMinutes);
  }

  /**
   * Handle failed login attempt
   */
  private async handleFailedLogin(user: User): Promise<void> {
    user.failedLoginAttempts += 1;

    if (user.failedLoginAttempts >= config.lockout.maxAttempts) {
      // Lock the account
      const lockoutMinutes = this.calculateLockoutDuration(user.lockoutCount);
      user.lockedUntil = new Date(Date.now() + lockoutMinutes * 60 * 1000);
      user.lockoutCount += 1;
      user.failedLoginAttempts = 0;

      // Send notification email
      await this.emailService.sendAccountLockedEmail(
        user.email,
        lockoutMinutes
      );
    }

    await this.userRepository.save(user);
  }

  /**
   * Reset login attempts on successful login
   */
  private async resetLoginAttempts(user: User): Promise<void> {
    user.failedLoginAttempts = 0;
    user.lockedUntil = null;
    // Note: lockoutCount is NOT reset - maintains exponential backoff history
    await this.userRepository.save(user);
  }

  /**
   * Check if account is currently locked
   */
  private isAccountLocked(user: User): boolean {
    if (!user.lockedUntil) return false;
    return new Date() < new Date(user.lockedUntil);
  }

  /**
   * Main login handler
   */
  async login(req, res) {
    const { email, password } = req.body;

    // Find user
    const user = await this.userRepository.findOne({ where: { email } });
    
    if (!user) {
      // SECURITY: Same message whether user exists or not
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    // Check if account is locked
    if (this.isAccountLocked(user)) {
      // SECURITY: Same message to prevent enumeration
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    // Verify password
    const isValid = await bcrypt.compare(password, user.password);
    
    if (!isValid) {
      await this.handleFailedLogin(user);
      // SECURITY: Same generic message
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    // Success - reset attempts
    await this.resetLoginAttempts(user);

    // Generate tokens and respond
    const token = this.generateToken(user);
    return res.json({ success: true, token });
  }
}
```

#### Step 4: Account Locked Email Template

```typescript
// services/emails/accountLockedEmail.ts
export function accountLockedEmail(lockoutMinutes: number, resetLink: string) {
  return {
    subject: 'Security Alert: Your Account Has Been Locked',
    html: `
      <h2>Account Security Alert</h2>
      <p>Your account has been temporarily locked due to multiple failed login attempts.</p>
      <p><strong>Lockout Duration:</strong> ${lockoutMinutes} minutes</p>
      
      <p>If this wasn't you, someone may be trying to access your account. 
         We recommend changing your password immediately:</p>
      
      <a href="${resetLink}" style="...">Reset Your Password</a>
      
      <p>If you made these attempts, you can wait ${lockoutMinutes} minutes 
         or reset your password to unlock your account immediately.</p>
    `
  };
}
```

### Important Security Considerations

1. **Same error message for all cases** - Prevents attackers from knowing if:
   - Email exists
   - Password is wrong
   - Account is locked

2. **Exponential backoff** - Each lockout doubles the duration:
   - 1st lockout: 15 min
   - 2nd lockout: 30 min
   - 3rd lockout: 60 min
   - Max: 24 hours

3. **Email notification** - Warns legitimate users of potential attack

4. **Password reset unlocks** - Provides legitimate users a way to regain access

---

## 4. Email Enumeration Prevention

### The Vulnerability

**What is it?**  
When an application returns different responses for existing vs non-existing email addresses, attackers can discover valid user accounts.

**Vulnerable responses:**

```
Email exists:     "Email already registered"
Email not exist:  "Registration successful"
```

Attacker can automate this to build a list of valid emails.

### How to Fix It

#### Rule 1: Same Response Regardless of Email Status

**Registration endpoint:**

```typescript
async register(req, res) {
  const { name, email, password } = req.body;

  // Check if user exists
  const existingUser = await this.userRepository.findOne({ 
    where: { email } 
  });

  if (existingUser) {
    // SECURITY: Send email privately, return same message
    await this.emailService.sendAccountExistsEmail(email);
    
    // Return SAME success response
    return res.status(200).json({
      success: true,
      message: 'Please check your email to continue registration.'
    });
  }

  // Create new user
  const user = await this.userRepository.create({ name, email, password });
  await this.emailService.sendVerificationEmail(email);

  // Return SAME success response
  return res.status(200).json({
    success: true,
    message: 'Please check your email to continue registration.'
  });
}
```

#### Rule 2: Account Exists Email Template

```typescript
// services/emails/accountExistsEmail.ts
export function accountExistsEmail(email: string, loginUrl: string, resetUrl: string) {
  return {
    subject: 'Account Registration Attempt',
    html: `
      <h2>Registration Attempt Detected</h2>
      <p>Someone tried to create an account with this email address, 
         but you already have an account.</p>
      
      <p>If this was you, you can:</p>
      <ul>
        <li><a href="${loginUrl}">Log in to your existing account</a></li>
        <li><a href="${resetUrl}">Reset your password if you forgot it</a></li>
      </ul>
      
      <p>If this wasn't you, someone may have your email address. 
         No action is needed - they cannot access your account.</p>
    `
  };
}
```

#### Rule 3: Password Reset Same Response

```typescript
async forgotPassword(req, res) {
  const { email } = req.body;

  const user = await this.userRepository.findOne({ where: { email } });

  if (user) {
    // Generate reset token and send email
    const token = this.generateResetToken();
    user.resetToken = token;
    await this.userRepository.save(user);
    await this.emailService.sendPasswordResetEmail(email, token);
  }
  // If user doesn't exist, do nothing

  // ALWAYS return same response
  return res.json({
    success: true,
    message: 'If an account exists with this email, you will receive a reset link.'
  });
}
```

### Endpoints to Check

- [ ] User registration
- [ ] Password reset/forgot password
- [ ] Email change/verification
- [ ] Username availability check
- [ ] Any endpoint that takes email as input

---

## 5. JWT/Session Security

### The Vulnerability

**What is it?**  
If JWT tokens aren't properly invalidated on logout, attackers who capture tokens can continue to use them even after the user has logged out.

### How to Fix It

#### Rule 1: Revoke All Tokens on Logout

**Token revocation service:**

```typescript
// services/TokenRevocationService.ts
@Entity('revoked_tokens')
export class RevokedToken {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  tokenId: string;  // JWT jti claim

  @Column()
  userId: number;

  @Column({ type: 'datetime2' })
  revokedAt: Date;

  @Column({ type: 'datetime2' })
  expiresAt: Date;  // For cleanup
}

class TokenRevocationService {
  async revokeToken(tokenId: string, userId: number, expiresAt: Date) {
    await this.repository.save({
      tokenId,
      userId,
      revokedAt: new Date(),
      expiresAt
    });
  }

  async isTokenRevoked(tokenId: string): Promise<boolean> {
    const revoked = await this.repository.findOne({ 
      where: { tokenId } 
    });
    return !!revoked;
  }
}
```

#### Rule 2: Revoke Refresh Token on Logout

```typescript
async logout(req, res) {
  const userId = req.user.id;
  const accessToken = req.headers.authorization?.split(' ')[1];
  const refreshToken = req.cookies.refreshToken;

  try {
    // Revoke access token
    if (accessToken) {
      const decoded = jwt.verify(accessToken, config.jwtSecret);
      await this.tokenService.revokeToken(
        decoded.jti, 
        userId, 
        new Date(decoded.exp * 1000)
      );
    }

    // CRITICAL: Also revoke refresh token
    if (refreshToken) {
      await this.refreshTokenRepository.update(
        { token: refreshToken, userId },
        { revokedAt: new Date() }
      );
    }

    // Clear cookies
    res.clearCookie('refreshToken', {
      httpOnly: true,
      secure: true,
      sameSite: 'strict'
    });

    return res.json({ success: true, message: 'Logged out successfully' });
  } catch (error) {
    // Still clear cookies even if token operations fail
    res.clearCookie('refreshToken');
    return res.json({ success: true, message: 'Logged out' });
  }
}
```

#### Rule 3: Check Token Revocation in Middleware

```typescript
// middleware/auth.ts
async function authMiddleware(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1];
  
  if (!token) {
    return res.status(401).json({ error: 'No token provided' });
  }

  try {
    const decoded = jwt.verify(token, config.jwtSecret);
    
    // Check if token has been revoked
    const isRevoked = await tokenService.isTokenRevoked(decoded.jti);
    if (isRevoked) {
      return res.status(401).json({ error: 'Token has been revoked' });
    }

    req.user = decoded;
    next();
  } catch (error) {
    return res.status(401).json({ error: 'Invalid token' });
  }
}
```

#### Rule 4: Use Short-Lived Access Tokens

```typescript
// Token generation
function generateAccessToken(user) {
  return jwt.sign(
    { 
      id: user.id, 
      email: user.email,
      jti: crypto.randomUUID()  // Unique token ID for revocation
    },
    config.jwtSecret,
    { expiresIn: '15m' }  // Short-lived: 15 minutes
  );
}

function generateRefreshToken(user) {
  return jwt.sign(
    { 
      id: user.id,
      jti: crypto.randomUUID()
    },
    config.refreshSecret,
    { expiresIn: '7d' }  // Longer: 7 days (stored in httpOnly cookie)
  );
}
```

---

## 6. Multi-Factor Authentication (MFA)

### Implementation: OTP for Inactive Users

Rather than requiring MFA on every login (poor UX), implement OTP verification for users who haven't logged in recently.

#### Step 1: Database Schema

```sql
ALTER TABLE users ADD COLUMN last_login_at TIMESTAMP NULL;
ALTER TABLE users ADD COLUMN otp_code VARCHAR(6) NULL;
ALTER TABLE users ADD COLUMN otp_expires_at TIMESTAMP NULL;
```

#### Step 2: Configuration

```typescript
// config.ts
export const config = {
  otp: {
    inactiveDays: 30,      // Require OTP after 30 days inactive
    expiryMinutes: 2,      // OTP valid for 2 minutes
    length: 6              // 6-digit code
  }
};
```

#### Step 3: OTP Generation

```typescript
import crypto from 'crypto';

function generateOtp(): string {
  // Generate cryptographically secure 6-digit code
  const bytes = crypto.randomBytes(4);
  const number = bytes.readUInt32BE(0) % 1000000;
  return number.toString().padStart(6, '0');
}
```

#### Step 4: Login with OTP Check

```typescript
async login(req, res) {
  const { email, password } = req.body;
  
  const user = await this.userRepository.findOne({ where: { email } });
  
  // ... password verification ...
  
  // Check if user has been inactive for 30+ days
  const inactiveDays = config.otp.inactiveDays;
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - inactiveDays);
  
  const needsOtp = !user.lastLoginAt || user.lastLoginAt < cutoffDate;
  
  if (needsOtp) {
    // Generate and send OTP
    const otp = generateOtp();
    user.otpCode = otp;
    user.otpExpiresAt = new Date(Date.now() + config.otp.expiryMinutes * 60 * 1000);
    await this.userRepository.save(user);
    
    await this.emailService.sendLoginOtpEmail(user.email, otp);
    
    // Return indicator that OTP is required
    return res.json({
      success: false,
      requiresOtp: true,
      userId: user.id,
      message: 'Verification code sent to your email'
    });
  }
  
  // Update last login
  user.lastLoginAt = new Date();
  await this.userRepository.save(user);
  
  // Generate tokens and respond
  return res.json({ success: true, token: this.generateToken(user) });
}
```

#### Step 5: OTP Verification Endpoint

```typescript
async verifyLoginOtp(req, res) {
  const { userId, otp } = req.body;
  
  const user = await this.userRepository.findOne({ where: { id: userId } });
  
  if (!user || !user.otpCode || !user.otpExpiresAt) {
    return res.status(400).json({ error: 'Invalid verification request' });
  }
  
  // Check expiry
  if (new Date() > new Date(user.otpExpiresAt)) {
    return res.status(400).json({ error: 'Verification code has expired' });
  }
  
  // Verify OTP (timing-safe comparison)
  const isValid = crypto.timingSafeEqual(
    Buffer.from(otp),
    Buffer.from(user.otpCode)
  );
  
  if (!isValid) {
    return res.status(400).json({ error: 'Invalid verification code' });
  }
  
  // Clear OTP and update last login
  user.otpCode = null;
  user.otpExpiresAt = null;
  user.lastLoginAt = new Date();
  await this.userRepository.save(user);
  
  // Generate tokens and respond
  return res.json({ 
    success: true, 
    token: this.generateToken(user),
    user: { id: user.id, email: user.email, role: user.role }
  });
}
```

#### Step 6: Frontend OTP Flow

```tsx
// components/auth/LoginForm.tsx
function LoginForm() {
  const [showOtpInput, setShowOtpInput] = useState(false);
  const [pendingUserId, setPendingUserId] = useState(null);
  const [otp, setOtp] = useState('');

  async function handleLogin(e) {
    e.preventDefault();
    
    const response = await api.login(email, password);
    
    if (response.requiresOtp) {
      // Show OTP input
      setPendingUserId(response.userId);
      setShowOtpInput(true);
      return;
    }
    
    // Normal login success
    handleLoginSuccess(response);
  }

  async function handleOtpSubmit(e) {
    e.preventDefault();
    
    const response = await api.verifyOtp(pendingUserId, otp);
    
    if (response.success) {
      handleLoginSuccess(response);
    } else {
      setError(response.error);
    }
  }

  if (showOtpInput) {
    return (
      <form onSubmit={handleOtpSubmit}>
        <p>Enter the 6-digit code sent to your email</p>
        <input
          type="text"
          inputMode="numeric"
          maxLength={6}
          value={otp}
          onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
          className="text-center tracking-widest"
        />
        <button type="submit" disabled={otp.length !== 6}>
          Verify
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={handleLogin}>
      {/* Normal login form */}
    </form>
  );
}
```

---

## 7. Input Validation Best Practices

### The Principle

**Defense in Depth:** Validate input at entry AND sanitize output when rendering.

### Validation Utility

```typescript
// utils/inputValidation.ts

/**
 * Safe pattern for names and titles
 * Allows: letters, numbers, spaces, common punctuation
 */
const SAFE_NAME_PATTERN = /^[a-zA-Z0-9\s\-\_\.\,\!\?\'\"\(\)\&\+\:\;\/\@\#\$\%]+$/;

/**
 * Dangerous patterns to detect
 */
const DANGEROUS_PATTERNS = [
  /<script/i,
  /javascript:/i,
  /on\w+\s*=/i,        // onclick=, onerror=, etc.
  /data:text\/html/i,
  /<iframe/i,
  /<object/i,
  /<embed/i,
  /<link/i,
  /<style/i,
  /expression\s*\(/i,  // CSS expression
  /url\s*\(/i,         // CSS url()
];

/**
 * Check if text contains dangerous patterns
 */
export function containsDangerousPatterns(text: string): boolean {
  if (!text) return false;
  return DANGEROUS_PATTERNS.some(pattern => pattern.test(text));
}

/**
 * Validate name/title fields
 */
export function isValidName(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  if (text.length > 200) return false;
  if (!SAFE_NAME_PATTERN.test(text)) return false;
  if (containsDangerousPatterns(text)) return false;
  return true;
}

/**
 * Sanitize text by removing HTML tags
 */
export function sanitizeText(text: string): string {
  if (!text) return '';
  return text
    .replace(/<[^>]*>/g, '')           // Remove HTML tags
    .replace(/javascript:/gi, '')       // Remove javascript:
    .replace(/on\w+\s*=/gi, '')        // Remove event handlers
    .trim();
}

/**
 * Validate and return error message or null
 */
export function validateEventTitle(title: string): string | null {
  if (!title) return 'Title is required';
  if (title.length > 200) return 'Title must be less than 200 characters';
  if (containsDangerousPatterns(title)) {
    return 'Title contains invalid characters';
  }
  return null;
}
```

### Usage in Controllers

```typescript
import { 
  validateEventTitle, 
  containsDangerousPatterns, 
  sanitizeText 
} from '../utils/inputValidation';

async createEvent(req, res) {
  const { title, description, venueName, ticketTypes } = req.body;

  // VALIDATE critical fields (reject if invalid)
  const titleError = validateEventTitle(title);
  if (titleError) {
    return res.status(400).json({ error: titleError });
  }

  if (venueName && containsDangerousPatterns(venueName)) {
    return res.status(400).json({ error: 'Venue name contains invalid characters' });
  }

  // Validate ticket type names
  if (ticketTypes) {
    for (const ticket of ticketTypes) {
      if (containsDangerousPatterns(ticket.name)) {
        return res.status(400).json({ 
          error: `Ticket type "${ticket.name}" contains invalid characters` 
        });
      }
    }
  }

  // SANITIZE description fields (clean, don't reject)
  const sanitizedDescription = sanitizeText(description);

  // Create event with validated/sanitized data
  const event = await this.eventRepository.create({
    title,
    description: sanitizedDescription,
    venueName,
    ticketTypes
  });

  return res.json({ success: true, event });
}
```

### Validation Strategy Matrix

| Field Type | Validation Action | Examples |
|------------|-------------------|----------|
| Names/Titles | **Reject** if invalid | Event title, ticket name, user name |
| URLs | **Reject** if not http/https | Map links, website URLs |
| Descriptions | **Sanitize** (remove HTML) | Event description, bio |
| Email | **Validate** format | User email |
| Numbers | **Validate** range | Price, quantity |
| Dates | **Validate** format + logic | Start/end dates |

---

## 8. Security Checklist

### Pre-Launch Security Review

#### Authentication & Authorization
- [ ] Registration cannot set admin/elevated roles
- [ ] Role changes require admin authentication
- [ ] Password hashing uses bcrypt/argon2 with appropriate cost
- [ ] Account lockout after failed attempts
- [ ] Generic error messages (no enumeration)

#### Session/Token Security
- [ ] JWTs have short expiration (15-30 min)
- [ ] Refresh tokens stored in httpOnly cookies
- [ ] All tokens invalidated on logout
- [ ] Token revocation is checked on each request

#### Input Validation
- [ ] All user input validated server-side
- [ ] URLs validated for safe protocols only
- [ ] File uploads validated for type and size
- [ ] SQL queries use parameterized statements

#### Output Encoding
- [ ] HTML content escaped before rendering
- [ ] JSON responses properly encoded
- [ ] PDFs/emails sanitize user content
- [ ] URLs in links are validated

#### API Security
- [ ] CORS properly configured
- [ ] Rate limiting on sensitive endpoints
- [ ] CSRF protection enabled
- [ ] Request size limits configured

#### Error Handling
- [ ] No stack traces in production responses
- [ ] Generic error messages to users
- [ ] Detailed errors logged server-side
- [ ] Security events logged and monitored

### Code Review Checklist

When reviewing code changes:

```
[ ] Does this endpoint accept user role/permissions?
    → Reject or ignore, never trust client

[ ] Does this endpoint accept URLs?
    → Validate protocol (http/https only)

[ ] Does this render user content as HTML?
    → Escape/sanitize before rendering

[ ] Does this query the database with user input?
    → Use parameterized queries

[ ] Does this return different errors for different states?
    → Ensure same message for security-sensitive operations

[ ] Does this handle authentication tokens?
    → Ensure proper validation and revocation
```

---

## Quick Reference

### Critical Security Patterns

```typescript
// NEVER trust client role
const user = { ...req.body, role: 'user' };

// ALWAYS validate URLs
if (!url.match(/^https?:\/\//)) reject();

// ALWAYS escape HTML output
const safe = escapeHtml(userInput);

// ALWAYS use same error message
return res.status(401).json({ error: 'Invalid credentials' });

// ALWAYS revoke all tokens on logout
await revokeAccessToken();
await revokeRefreshToken();

// ALWAYS validate input
if (containsDangerousPatterns(input)) reject();
```

### Files That Need Security Review

1. **Authentication:**
   - `controllers/AuthController.ts`
   - `middleware/auth.ts`
   - `routes/auth.ts`

2. **User Management:**
   - `controllers/UserController.ts`
   - `entities/User.ts`

3. **Content with User Input:**
   - All controllers that save user data
   - PDF generation services
   - Email template services

4. **Frontend Forms:**
   - Registration forms
   - Login forms
   - Content creation forms

---

## Resources

- [OWASP Top 10](https://owasp.org/www-project-top-ten/)
- [OWASP Cheat Sheet Series](https://cheatsheetseries.owasp.org/)
- [Node.js Security Best Practices](https://nodejs.org/en/docs/guides/security/)
- [Express.js Security Best Practices](https://expressjs.com/en/advanced/best-practice-security.html)

---

**Document Version:** 1.0  
**Last Updated:** November 26, 2025  
**Author:** Security Team

