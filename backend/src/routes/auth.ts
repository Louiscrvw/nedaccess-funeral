import { Router, type Router as RouterType } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { AppDataSource } from '../config/typeorm.ops';
import { env } from '../config/env';
import { config } from '../config/config';
import { audit } from '../services/audit';
import { idempotency } from '../middleware/idempotency';
import { keycloakToken, keycloakUserInfo } from '../services/keycloak';
import { signAccessToken, signRefreshToken, verifyRefreshToken, parseJwtExpirationToMs } from '../services/jwt';
import { requireAuth } from '../middleware/auth';
import { sendEmailVerification, generateVerificationToken, generateVerificationUrl, sendPasswordReset, generatePasswordResetUrl, sendAccountExistsEmail } from '../services/email';
import { validatePassword } from '../services/passwordValidation';
import { parsePhoneNumber, validatePhoneNumber } from '../utils/phoneValidation';
import { trackFailedLogin, resetFailedLoginAttempts, isAccountLocked } from '../services/accountSecurity';
import { checkProfileCompleteness } from '../services/profileCompletenessService';
import { revokeToken } from '../services/tokenRevocation';
import { isUserInactiveByEmail, generateAndStoreOtp, sendOtpEmail, verifyOtp, updateLastLogin, clearOtp } from '../services/otpService';
import jwt, { Secret, SignOptions } from 'jsonwebtoken';
import { users as QUsers, userConsents as QUserConsents, userPermissions as QUserPermissions } from '../queries';

const router: RouterType = Router();

// Unified auth error response (prevents username enumeration)
// Same response for ALL failure cases: no user, wrong password, account locked
const AUTH_ERROR = {
  error: 'invalid_credentials',
  message: 'Invalid email or password. Multiple failed attempts may result in temporary account lockout.',
};

// In-memory rate limiter for login attempts (since Redis not available)
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function checkLoginRateLimit(ip: string): boolean {
  const now = Date.now();
  const record = loginAttempts.get(ip);

  if (!record || now > record.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + 60000 }); // 1 min window
    return true;
  }

  if (record.count >= 10) {
    return false; // Blocked
  }

  record.count++;
  return true;
}

// Cleanup old entries periodically (every 5 minutes)
setInterval(() => {
  const now = Date.now();
  for (const [ip, record] of loginAttempts.entries()) {
    if (now > record.resetAt) {
      loginAttempts.delete(ip);
    }
  }
}, 5 * 60 * 1000);

// Whitelisted IPs (skip rate limiting entirely)
const RATE_LIMIT_WHITELIST = [
  '163.201.226.52', // Nedbank corporate network
];

// Rate limiter: More permissive for shared corporate IPs
// Sensitive endpoints like login/register have their own additional protections
// (account lockout, email verification, etc.)
const limiter = rateLimit({ 
  windowMs: 60_000, // 1 minute
  max: 200, // Increased for corporate networks with shared IPs
  standardHeaders: true, 
  legacyHeaders: false,
  message: 'Too many requests, please try again in a moment.',
  skip: (req) => {
    // Skip rate limiting for token refresh (high-frequency legitimate use)
    if (req.path === '/auth/refresh') return true;
    // Skip rate limiting for whitelisted IPs
    const clientIp = req.ip || req.socket.remoteAddress || '';
    return RATE_LIMIT_WHITELIST.some(ip => clientIp.includes(ip));
  }
});

// GET /auth/public-config - Public configuration for frontend (no auth required)
router.get('/auth/public-config', (_req, res) => {
  res.json({
    paytodayForgotPasswordUrl: config.keycloak.forgotPasswordUrl || null,
  });
});

const registerSchema = z.object({
  email: z.string().email(),
  username: z.string().min(3).max(80).optional(),
  password: z.string().min(8),
  cellPhone: z.string().min(10).max(20).regex(/^[\+]?[0-9\s\-\(\)]+$/, 'Invalid phone number format').optional().or(z.literal('')).transform(val => val === '' ? undefined : val),
  privacyPolicyAccepted: z.boolean().refine(val => val === true, { message: 'Privacy policy acceptance is required' }),
  awsConsentAccepted: z.boolean().refine(val => val === true, { message: 'AWS data processing consent is required' }),
  role: z.enum(['admin','agent','user','ops']).default('user'),
  adminToken: z.string().optional(),
  createdByAdminId: z.number().optional(),
});

router.post('/auth/register', idempotency(), limiter, async (req, res) => {
  const parse = registerSchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  const { email, username, password, cellPhone, privacyPolicyAccepted, awsConsentAccepted, role, adminToken, createdByAdminId } = parse.data;
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Validate password strength and common passwords
    const passwordValidation = await validatePassword(password);
    if (!passwordValidation.isValid) {
      return res.status(400).json({ 
        error: 'password_validation_failed', 
        reason: passwordValidation.reason 
      });
    }
    
    // Validate phone number if provided
    if (cellPhone) {
      const parsed = parsePhoneNumber(cellPhone);
      if (!parsed) {
        return res.status(400).json({
          error: 'phone_validation_failed',
          reason: 'Phone number must be in E.164 format (e.g., +264812345678)',
        });
      }
      
      const phoneValidation = validatePhoneNumber(parsed.countryCode, parsed.number);
      if (!phoneValidation.valid) {
        return res.status(400).json({
          error: 'phone_validation_failed',
          reason: phoneValidation.error,
        });
      }
    }
    
    const existing = await QUsers.checkEmailExists(email);
    if (existing.length) {
      // SECURITY: Don't reveal that email exists - prevent enumeration attacks
      // Send notification to existing account owner instead
      const baseUrl = env.FRONTEND_ORIGIN || 'http://localhost:3000';
      try {
        await sendAccountExistsEmail({
          email: email.toLowerCase(),
          loginUrl: `${baseUrl}/login`,
          resetPasswordUrl: `${baseUrl}/forgot-password`,
        });
      } catch (emailErr) {
        // Log but don't fail - we still return success message
        console.error('[AUTH] Failed to send account exists email:', emailErr);
      }
      
      // Return same success message as normal registration
      // This prevents attackers from knowing if an email is registered
      return res.status(200).json({ 
        success: true,
        message: 'Registration initiated. Please check your email to continue.' 
      });
    }

    // Guard admin/agent/ops registration - allow if:
    // 1. Valid ADMIN_REGISTRATION_TOKEN is provided, OR
    // 2. Request comes from an authenticated admin user (creating users via admin panel)
    if ((role === 'admin' || role === 'agent' || role === 'ops')) {
      const hasValidAdminToken = env.ADMIN_REGISTRATION_TOKEN && adminToken === env.ADMIN_REGISTRATION_TOKEN;
      
      // Check if request is from an authenticated admin
      let isAuthenticatedAdmin = false;
      // Check for token in Authorization header OR accessToken cookie (for admin panel)
      const authHeader = req.headers.authorization;
      const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : null;
      const cookieToken = req.cookies?.accessToken as string | undefined;
      const token = bearerToken || cookieToken;

      if (token) {
        try {
          const decoded = jwt.verify(token, env.JWT_SECRET as Secret) as any;
          const userRoles = decoded.roles || [];
          isAuthenticatedAdmin = userRoles.includes('admin');
          if (isAuthenticatedAdmin) {
            // Store the admin ID for audit trail
            (req as any).creatingAdminId = decoded.sub || decoded.id;
          }
        } catch {
          // Token verification failed - not authenticated
        }
      }
      // Also check for cookie-based auth
      if (!isAuthenticatedAdmin && (req as any).user?.roles?.includes('admin')) {
        isAuthenticatedAdmin = true;
        (req as any).creatingAdminId = (req as any).user.id;
      }
      
      if (!hasValidAdminToken && !isAuthenticatedAdmin) {
        // SECURITY: Log privilege escalation attempt
        const clientIp = (req.headers['x-forwarded-for'] as string) || req.ip || 'unknown';
        console.error('[SECURITY_ALERT] Privilege escalation attempt:', {
          attemptedRole: role,
          email: email.toLowerCase(),
          ip: clientIp,
          userAgent: req.headers['user-agent'],
          timestamp: new Date().toISOString(),
          adminTokenProvided: !!adminToken,
        });
        
        // Log to audit trail for security review
        try {
          await audit({
            actorId: 'anonymous',
            action: 'security.privilege_escalation_attempt',
            resourceType: 'registration',
            resourceId: email.toLowerCase(),
            applicationId: null,
            ip: clientIp,
            meta: {
              attemptedRole: role,
              email: email.toLowerCase(),
              userAgent: req.headers['user-agent'],
              adminTokenProvided: !!adminToken,
            }
          });
        } catch (auditErr) {
          console.error('[AUDIT] Failed to log privilege escalation attempt:', auditErr);
        }
        
        return res.status(403).json({ error: 'admin_registration_forbidden' });
      }
      
      // Log successful admin user creation
      if (isAuthenticatedAdmin) {
        console.log('[AUTH] Admin creating elevated role user:', {
          creatingAdminId: (req as any).creatingAdminId,
          newUserEmail: email.toLowerCase(),
          newUserRole: role,
          timestamp: new Date().toISOString(),
        });
      }
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const roles = JSON.stringify([role]);
    
    // Check if user is created by admin (either via createdByAdminId in body or authenticated admin)
    const creatingAdminId = (req as any).creatingAdminId || createdByAdminId;
    const isCreatedByAdmin = !!creatingAdminId;
    const requiresPasswordChange = isCreatedByAdmin;
    
    // Generate email verification token (auto-verify admin-created users, agents, and ops)
    const verificationToken = (role === 'agent' || role === 'ops' || isCreatedByAdmin) ? null : generateVerificationToken();
    const verificationExpiresAt = (role === 'agent' || role === 'ops' || isCreatedByAdmin) ? null : new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours
    const emailVerifiedAt = (role === 'agent' || role === 'ops' || isCreatedByAdmin) ? new Date() : null; // Auto-verify agents, ops, and admin-created users
    
    // Generate a unique username if none provided
    let finalUsername: string = username || '';
    if (!finalUsername) {
      const baseUsername = email.split('@')[0] || email.substring(0, 20);
      let counter = 1;
      finalUsername = baseUsername;
      
      // Check if username exists and generate a unique one
      while (true) {
        const existing = await QUsers.findUserIdByUsername(finalUsername);
        if (!existing.length) break;
        finalUsername = `${baseUsername}${counter}`;
        counter++;
      }
    }
    
    // Use transaction for atomic user creation + audit log
    const qr = AppDataSource.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();
    
    try {
      const ins = await QUsers.insertUserRegistration({
        email: email.toLowerCase(),
        username: finalUsername!,
        passwordHash,
        rolesJson: roles,
        cellPhone: cellPhone || null,
        verificationToken,
        verificationExpiresAt,
        emailVerifiedAt,
        requiresPasswordChange,
        createdByAdminId: createdByAdminId || null,
      }, qr);
      const userId = Number(ins[0]?.id);
      
      // Create audit log within transaction
      await audit({ 
        actorId: String(userId), 
        action: 'user.register', 
        resourceType: 'user', 
        resourceId: String(userId), 
        applicationId: null, 
        ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, 
        meta: { role } 
      });
      
      // Store consents if provided
      if (privacyPolicyAccepted) {
        const clientIp = (req.headers['x-forwarded-for'] as string) || req.ip || null;
        const userAgent = req.headers['user-agent'] || null;
        const consentVersion = '2025-01-29'; // Match PrivacyPolicyPage effective date
        
        await QUserConsents.createConsent({
          userId: String(userId),
          consentType: 'privacy_policy',
          consentGiven: true,
          consentVersion: consentVersion,
          ipAddress: clientIp,
          userAgent: userAgent,
          queryRunner: qr,
        });
        
        // Also store cookie essential consent (required for login)
        await QUserConsents.createConsent({
          userId: String(userId),
          consentType: 'cookie_essential',
          consentGiven: true,
          consentVersion: consentVersion,
          ipAddress: clientIp,
          userAgent: userAgent,
          queryRunner: qr,
        });
      }
      
      // Store AWS consent if provided
      if (awsConsentAccepted) {
        const clientIp = (req.headers['x-forwarded-for'] as string) || req.ip || null;
        const userAgent = req.headers['user-agent'] || null;
        const consentVersion = '2025-01-29';
        
        await QUserConsents.createConsent({
          userId: String(userId),
          consentType: 'third_party_aws',
          consentGiven: true,
          consentVersion: consentVersion,
          ipAddress: clientIp,
          userAgent: userAgent,
          queryRunner: qr,
        });
      }
      
      // Add user to new roles system (user_roles table)
      const { roles: QRoles } = await import('../queries');
      const roleRow = await QRoles.getRoleByKey(role);
      if (roleRow) {
        await qr.query(
          `INSERT INTO user_roles (user_id, role_id, granted_by, granted_at) 
           VALUES (@0, @1, @2, GETUTCDATE())`,
          [userId, roleRow.id, createdByAdminId || null]
        );
      }
      
      await qr.commitTransaction();
      
      // Send appropriate email based on user creation method
      if (isCreatedByAdmin) {
        // Send welcome email with the temporary password to admin-created users
        try {
          const baseUrl = env.FRONTEND_ORIGIN || 'http://localhost:3000';
          const resetUrl = `${baseUrl}/login`;
          await sendPasswordReset({
            email: email.toLowerCase(),
            resetUrl,
            temporaryPassword: password, // Send the password that was provided
          });
          console.log('[AUTH] Admin-created user - welcome email sent with temp password');
        } catch (emailError) {
          console.error('[AUTH] Failed to send welcome email:', emailError);
          // Don't fail registration if email fails
        }
      } else if (role !== 'agent' && role !== 'ops' && verificationToken) {
        // Send verification email for self-signup users
        try {
          const verificationUrl = generateVerificationUrl(verificationToken);
          await sendEmailVerification({
            email: email.toLowerCase(),
            verificationUrl
          });
        } catch (emailError) {
          console.error('Failed to send verification email:', emailError);
          // Don't fail registration if email fails, but log it
        }
      }
      
      // SECURITY: Return same structure as "email exists" case for consistency
      // Note: For admin/agent/ops users, we still return details for immediate login
      if (role === 'admin' || role === 'agent' || role === 'ops' || isCreatedByAdmin) {
        return res.status(201).json({ 
          id: userId, 
          email, 
          cellPhone: cellPhone || null,
          roles: [role], 
          message: 'Registration successful.' 
        });
      }
      
      // For normal user self-registration, return minimal info to prevent enumeration
      return res.status(200).json({ 
        success: true,
        message: 'Registration initiated. Please check your email to continue.' 
      });
    } catch (err) {
      await qr.rollbackTransaction();
      throw err;
    } finally {
      await qr.release();
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'register_failed' });
  }
});

// POST /auth/verify-email - Verify email address with token
router.post('/auth/verify-email', limiter, async (req, res) => {
  const verifySchema = z.object({
    token: z.string().min(1)
  });
  
  const parse = verifySchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  const { token } = parse.data;
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Find user with valid verification token
    const users = await QUsers.findUserForVerification(token);
    
    if (!users.length) {
      // Log invalid verification token attempt
      const { logger } = await import('../utils/logger');
      logger.warn('Email verification failed: invalid or expired token', {
        requestId: req.id,
        tokenPrefix: token.substring(0, 10) + '...',
        path: req.path,
      });
      return res.status(400).json({ error: 'invalid_or_expired_token' });
    }
    
    const user = users[0];
    
    // Check if token is expired
    if (new Date() > new Date(user.email_verification_expires_at)) {
      // Log expired verification token
      const { logger } = await import('../utils/logger');
      logger.warn('Email verification failed: expired token', {
        userId: String(user.id),
        email: user.email,
        requestId: req.id,
        path: req.path,
        expiresAt: user.email_verification_expires_at,
      });
      return res.status(400).json({ error: 'verification_token_expired' });
    }
    
    // Update user to mark email as verified
    await QUsers.markEmailVerified(user.id);
    
    await audit({ 
      actorId: String(user.id), 
      action: 'user.email_verified', 
      resourceType: 'user', 
      resourceId: String(user.id), 
      applicationId: null, 
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, 
      meta: { email: user.email } 
    });
    
    return res.json({ 
      success: true, 
      message: 'Email verified successfully. You can now log in to your account.' 
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'verification_failed' });
  }
});

// POST /auth/resend-verification - Resend verification email
router.post('/auth/resend-verification', limiter, async (req, res) => {
  const resendSchema = z.object({
    email: z.string().email()
  });
  
  const parse = resendSchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  const { email } = parse.data;
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Find user with unverified email
    const users = await QUsers.findUserByEmail(email.toLowerCase());
    
    if (!users.length) {
      return res.status(404).json({ error: 'user_not_found' });
    }
    
    const user = users[0];
    
    // Check if already verified
    if (user.email_verified_at) {
      return res.status(400).json({ error: 'email_already_verified' });
    }
    
    // Generate new verification token
    const verificationToken = generateVerificationToken();
    const verificationExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours
    
    // Update user with new token
    await QUsers.updateVerificationToken(user.id, verificationToken, verificationExpiresAt);
    
    // Send verification email
    try {
      const verificationUrl = generateVerificationUrl(verificationToken);
      await sendEmailVerification({
        email: user.email,
        verificationUrl
      });
    } catch (emailError) {
      console.error('Failed to resend verification email:', emailError);
      return res.status(500).json({ error: 'failed_to_send_email' });
    }
    
    await audit({ 
      actorId: String(user.id), 
      action: 'user.resend_verification', 
      resourceType: 'user', 
      resourceId: String(user.id), 
      applicationId: null, 
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, 
      meta: { email: user.email } 
    });
    
    return res.json({ 
      success: true, 
      message: 'Verification email sent. Please check your inbox.' 
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'resend_failed' });
  }
});

// ============================================
// Account Restoration
// ============================================

// POST /auth/restore-account - Complete account restoration with new password
const restoreAccountSchema = z.object({
  token: z.string().min(1),
  password: z.string().min(8)
});

router.post('/auth/restore-account', limiter, async (req, res) => {
  const parsed = restoreAccountSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
  }
  
  const { token, password } = parsed.data;
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // 1. Verify token exists and is valid
    const tokenRows = await AppDataSource.query(
      `SELECT user_id, expires_at, used_at 
       FROM user_restoration_tokens 
       WHERE token = @0`,
      [token]
    );
    
    if (!tokenRows.length) {
      return res.status(400).json({ error: 'invalid_token', message: 'Invalid or expired restoration link' });
    }
    
    const tokenRecord = tokenRows[0];
    
    // 2. Check if already used
    if (tokenRecord.used_at) {
      return res.status(400).json({ error: 'token_used', message: 'This restoration link has already been used' });
    }
    
    // 3. Check if expired
    if (new Date(tokenRecord.expires_at) < new Date()) {
      return res.status(400).json({ error: 'token_expired', message: 'This restoration link has expired' });
    }
    
    const userId = tokenRecord.user_id;
    
    // 4. Hash password
    const hashedPassword = await bcrypt.hash(password, 10);
    
    // 5. Update user with new password
    await AppDataSource.query(
      `UPDATE users 
       SET password = @0,
           email_verified_at = GETUTCDATE()
       WHERE id = @1`,
      [hashedPassword, userId]
    );
    
    // 6. Mark token as used
    await AppDataSource.query(
      `UPDATE user_restoration_tokens 
       SET used_at = GETUTCDATE() 
       WHERE token = @0`,
      [token]
    );
    
    // 7. Audit log
    await audit({
      actorId: String(userId),
      action: 'user.restore_complete',
      resourceType: 'user',
      resourceId: String(userId),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: null
    });
    
    return res.json({
      success: true,
      message: 'Account restored successfully. You can now log in with your new password.'
    });
  } catch (err) {
    console.error('[AUTH] Restore account error:', err);
    return res.status(500).json({ error: 'restore_failed', message: 'Failed to restore account' });
  }
});

export default router;

// POST /auth/login (local or PayToday)
const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1), authSource: z.enum(['local','paytoday']).default('local') });
router.post('/auth/login', idempotency(), limiter, async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
  const { email, password, authSource } = parsed.data;
  
  // Check in-memory rate limit
  const clientIp = (req.headers['x-forwarded-for'] as string) || req.ip || 'unknown';
  if (!checkLoginRateLimit(clientIp)) {
    const { logSecurityEvent, SecurityEventType } = await import('../services/securityLogger');
    await logSecurityEvent(SecurityEventType.RATE_LIMIT_EXCEEDED, {
      email: email.toLowerCase(),
      ip: clientIp,
      requestId: req.id,
      reason: 'login_rate_limit',
      path: req.path,
      method: req.method,
    });
    return res.status(429).json({
      error: 'too_many_requests',
      message: 'Too many login attempts. Please try again later.',
    });
  }
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    let user: any = null;
    if (authSource === 'paytoday') {
      // Keycloak ROPC
      try {
        const tok = await keycloakToken(email, password);
        const info = await keycloakUserInfo(tok.access_token);
        const sub = info.sub;
        const emailLower = (info.email || email).toLowerCase();
        const verifiedAt = info.email_verified ? new Date() : null;
        const rows = await QUsers.findByPaytodayIdOrEmail(sub, emailLower);
        if (!rows.length) {
          const ins = await QUsers.insertUserFromPaytoday({
            email: emailLower,
            rolesJson: JSON.stringify(['user']),
            paytodayUserId: sub,
            paytodayRealm: env.KEYCLOAK_REALM || null,
            emailVerifiedAt: verifiedAt,
            cellPhone: null,
          });
          const id = Number(ins[0]?.id);
          user = { id, email: emailLower, roles: ['user'], cell_phone: null };
        } else {
          user = rows[0];
          
          // SECURITY: Check if user is deleted
          if (user.deleted_at !== null && user.deleted_at !== undefined) {
            console.log(`[login_failed] PayToday login attempt for deleted user: ${emailLower}`);
            
            const { logSecurityEvent, SecurityEventType } = await import('../services/securityLogger');
            await logSecurityEvent(SecurityEventType.LOGIN_FAILED, {
              userId: String(user.id),
              email: emailLower,
              ip: clientIp,
              requestId: req.id,
              reason: 'account_deleted_paytoday',
              path: req.path,
              method: req.method,
            });
            
            return res.status(401).json({
              error: 'account_deleted',
              message: 'This account has been deleted. Please contact support if you believe this is an error.'
            });
          }
        }
      } catch (kcErr: any) {
        // Log detailed error for diagnostics
        // eslint-disable-next-line no-console
        console.error('[paytoday_login_failed]', kcErr?.message || kcErr);
        const msg = (kcErr && (kcErr.message || kcErr.toString())) || '';
        const code = kcErr?.code || kcErr?.errno;
        const isTimeout = code === 'ETIMEDOUT' || /ETIMEDOUT|timed out|timeout/i.test(msg);
        if (isTimeout) {
          return res.status(503).json({ error: 'paytoday_login_timeout', message: 'PayToday login services timed out.' });
        }
        return res.status(502).json({ error: 'paytoday_login_failed', message: msg || 'PayToday login services unavailable.' });
      }
    } else {
      // local
      const emailLower = email.toLowerCase();
      const clientIp = (req.headers['x-forwarded-for'] as string) || req.ip || 'unknown';
      
      // Check if account is locked before proceeding
      const lockoutCheck = await isAccountLocked(emailLower);
      if (lockoutCheck.isLocked) {
        // Log account locked attempt
        const { logSecurityEvent, SecurityEventType } = await import('../services/securityLogger');
        await logSecurityEvent(SecurityEventType.ACCOUNT_LOCKED, {
          email: emailLower,
          ip: clientIp,
          requestId: req.id,
          reason: 'login_attempt_while_locked',
          path: req.path,
          method: req.method,
          metadata: {
            lockoutExpiresAt: lockoutCheck.lockoutExpiresAt?.toISOString(),
            failedAttempts: lockoutCheck.failedAttempts,
          },
        });
        
        // SECURITY: Don't reveal account is locked - return same error as invalid credentials
        // Send lockout notification email out-of-band (don't mention in response)
        try {
          const baseUrl = env.FRONTEND_ORIGIN || 'http://localhost:3000';
          await sendPasswordReset({
            email: emailLower,
            resetUrl: `${baseUrl}/forgot-password`
          }).catch(() => {}); // Fail silently
        } catch {}
        
        return res.status(401).json(AUTH_ERROR);
      }
      
      const rows = await QUsers.getUserByEmailForLogin(emailLower);
      console.log(`[DEBUG] getUserByEmailForLogin result for ${emailLower}:`, { 
        rowCount: rows.length, 
        userId: rows[0]?.id,
        deleted_at: rows[0]?.deleted_at 
      });
      
      if (!rows.length) {
        // Check if user exists but is deleted (for better error message)
        const deletedCheck = await AppDataSource.query(
          'SELECT TOP 1 deleted_at FROM users WHERE email = @0',
          [emailLower]
        );
        
        console.log(`[DEBUG] Deleted check result:`, deletedCheck);
        
        if (deletedCheck.length > 0 && deletedCheck[0].deleted_at !== null) {
          console.log(`[login_failed] Deleted account login attempt: ${emailLower}`);
          
          // Log security event
          const { logSecurityEvent, SecurityEventType } = await import('../services/securityLogger');
          await logSecurityEvent(SecurityEventType.LOGIN_FAILED, {
            email: emailLower,
            ip: clientIp,
            requestId: req.id,
            reason: 'account_deleted',
            path: req.path,
            method: req.method,
          });
          
          // SECURITY: Simulate password check to prevent timing attack
          await bcrypt.compare(password, '$2b$10$abcdefghijklmnopqrstuvwxyz123456');
          return res.status(401).json({
            error: 'account_deleted',
            message: 'This account has been deleted. Please contact support if you believe this is an error.'
          });
        }
        
        console.log(`[login_failed] User not found: ${emailLower}`);
        
        // Log security event
        const { logSecurityEvent, SecurityEventType } = await import('../services/securityLogger');
        await logSecurityEvent(SecurityEventType.LOGIN_FAILED, {
          email: emailLower,
          ip: clientIp,
          requestId: req.id,
          reason: 'user_not_found',
          path: req.path,
          method: req.method,
        });
        
        // Track failed attempt (even for non-existent users to prevent enumeration timing attacks)
        await trackFailedLogin(emailLower, clientIp);
        // SECURITY: Simulate password check to prevent timing attack
        await bcrypt.compare(password, '$2b$10$abcdefghijklmnopqrstuvwxyz123456');
        return res.status(401).json(AUTH_ERROR);
      }
      
      const ok = await bcrypt.compare(password, rows[0].password_hash);
      if (!ok) {
        console.log(`[login_failed] Password mismatch for user: ${emailLower}`);
        
        // Track failed login attempt
        const failedResult = await trackFailedLogin(emailLower, clientIp);
        
        // Log security event
        const { logSecurityEvent, SecurityEventType, logAccountLocked } = await import('../services/securityLogger');
        await logSecurityEvent(SecurityEventType.LOGIN_FAILED, {
          userId: String(rows[0].id),
          email: emailLower,
          ip: clientIp,
          requestId: req.id,
          reason: 'invalid_password',
          path: req.path,
          method: req.method,
          metadata: {
            failedAttempts: failedResult.failedAttempts,
          },
        });
        
        // SECURITY: Send lockout email out-of-band if account just got locked
        // Do NOT reveal lockout status in response
        if (failedResult.isLocked) {
          // Log account lockout
          await logAccountLocked(
            String(rows[0].id),
            emailLower,
            clientIp,
            failedResult.failedAttempts || 0,
            failedResult.lockoutExpiresAt!,
            req.id
          );
          
          try {
            const baseUrl = env.FRONTEND_ORIGIN || 'http://localhost:3000';
            await sendPasswordReset({
              email: emailLower,
              resetUrl: `${baseUrl}/forgot-password`
            }).catch(() => {}); // Fail silently
          } catch {}
        }
        
        // SECURITY: Return same generic error (no attempts remaining info)
        return res.status(401).json(AUTH_ERROR);
      }
      
      user = rows[0];
      console.log(`[login_success] User logged in: ${emailLower}, roles: ${user.roles}`);
      
      // Reset failed login attempts on successful login
      await resetFailedLoginAttempts(emailLower);
      
      // SECURITY: Check if user has been inactive for 30+ days - require OTP verification
      const inactivityCheck = await isUserInactiveByEmail(emailLower);
      if (inactivityCheck.inactive && inactivityCheck.userId) {
        console.log(`[login_otp_required] User inactive for 30+ days: ${emailLower}`);
        
        // Generate and send OTP
        try {
          const otp = await generateAndStoreOtp(inactivityCheck.userId);
          await sendOtpEmail(emailLower, otp);
        } catch (otpErr) {
          console.error('[OTP] Failed to generate/send OTP:', otpErr);
          return res.status(500).json({ error: 'otp_generation_failed' });
        }
        
        // Return response indicating OTP is required
        return res.status(200).json({
          requiresOtp: true,
          userId: inactivityCheck.userId,
          email: emailLower,
          message: 'For your security, please enter the verification code sent to your email.'
        });
      }
    }

    // Check email verification for local users
    if (authSource === 'local' && !user.email_verified_at) {
      return res.status(403).json({ 
        error: 'email_not_verified', 
        message: 'Please verify your email address before logging in. Check your inbox for a verification email.' 
      });
    }

    // Fetch effective permissions and roles from new system
    const effectivePerms = await QUserPermissions.getUserEffectivePermissions(user.id);
    const permissions = effectivePerms.map(p => p.permission_key);
    const roles = await QUserPermissions.getUserRoleKeys(user.id);
    
    const accessToken = signAccessToken({ sub: String(user.id), roles, permissions });
    const refreshToken = signRefreshToken({ sub: String(user.id), roles, permissions });
    
    // SECURITY: Parse JWT expiration times to set explicit cookie maxAge
    const accessTokenMaxAge = parseJwtExpirationToMs(env.JWT_ACCESS_EXPIRES_IN);
    const refreshTokenMaxAge = parseJwtExpirationToMs(env.JWT_REFRESH_EXPIRES_IN);
    
    // Access token cookie - explicit expiration matching JWT
    // Note: Using 'lax' instead of 'strict' to allow cookies on top-level navigations
    // 'lax' still provides CSRF protection by blocking cross-site POST requests
    res.cookie('accessToken', accessToken, {
      httpOnly: true,
      secure: env.NODE_ENV === 'production',
      sameSite: 'lax', // Lax allows cookies on top-level navigations while blocking cross-site POSTs
      path: '/',
      maxAge: accessTokenMaxAge, // Explicit expiration matching JWT token
      ...(env.NODE_ENV === 'production' && env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
    });
    
    // Refresh token cookie - explicit expiration matching JWT
    // Note: Cookie path should match where auth routes are mounted
    // Using '/' path so cookie is sent with all requests (including /api/auth/*)
    // This is required when behind reverse proxy that adds /api prefix
    const refreshTokenPath = '/'; // Root path for broader availability
    res.cookie('refreshToken', refreshToken, {
      httpOnly: true,
      secure: env.NODE_ENV === 'production',
      sameSite: 'lax', // Lax allows cookies on top-level navigations while blocking cross-site POSTs
      path: refreshTokenPath,
      maxAge: refreshTokenMaxAge, // Explicit expiration matching JWT token
      ...(env.NODE_ENV === 'production' && env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
    });
    
    await audit({ actorId: String(user.id), action: 'auth.login', resourceType: 'user', resourceId: String(user.id), applicationId: null, ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, meta: { authSource } });
    
    // Update last login timestamp
    try {
      await updateLastLogin(String(user.id));
    } catch (updateErr) {
      console.error('[AUTH] Failed to update last login:', updateErr);
      // Don't fail login if this fails
    }
    
    // Check profile completeness
    const profileCheck = await checkProfileCompleteness(String(user.id));
    
    // Check if password reset is required
    const passwordResetRequired = await QUsers.isPasswordResetRequired(user.id);
    
    return res.json({ 
      success: true, 
      token: accessToken, // For Bearer auth
      expiresIn: 3600, // 1 hour in seconds
      user: { 
        id: user.id, 
        email: user.email, 
        cellPhone: user.cell_phone, 
        roles,
        kycStatus: user.kyc_status || 'NONE',
        profileComplete: profileCheck.isComplete,
        profileCompletionPercentage: profileCheck.completionPercentage,
        requiredSteps: profileCheck.requiredSteps,
        passwordResetRequired
      } 
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(401).json({ error: 'auth_failed' });
  }
});

// POST /auth/refresh - Exchange refresh token for new access token
router.post('/auth/refresh', async (req, res) => {
  try {
    const refreshToken = req.cookies?.refreshToken;
    const allCookies = req.cookies ? Object.keys(req.cookies) : [];
    
    console.log('[REFRESH] Refresh request received', {
      hasRefreshToken: !!refreshToken,
      cookiesPresent: allCookies,
      path: req.path,
      url: req.url
    });
    
    if (!refreshToken) {
      console.log('[REFRESH] No refresh token found in cookies', {
        availableCookies: allCookies
      });
      
      // Log token refresh failure
      const { logger } = await import('../utils/logger');
      logger.warn('Token refresh failed: no refresh token', {
        requestId: req.id,
        ip: req.ip,
        path: req.path,
        availableCookies: allCookies,
      });
      
      return res.status(401).json({ 
        error: 'no_refresh_token',
        message: 'Refresh token not found. Please login again.' 
      });
    }
    
    const claims = verifyRefreshToken(refreshToken);
    
    if (!claims) {
      // Log invalid refresh token
      const { logger } = await import('../utils/logger');
      logger.warn('Token refresh failed: invalid or expired token', {
        requestId: req.id,
        ip: req.ip,
        path: req.path,
      });
      return res.status(401).json({ 
        error: 'invalid_refresh_token',
        message: 'Refresh token expired or invalid. Please login again.' 
      });
    }
    
    // Check absolute session age (5 days = 432000 seconds)
    const MAX_SESSION_AGE = 5 * 24 * 60 * 60; // 5 days in seconds
    const now = Math.floor(Date.now() / 1000);
    const sessionAge = now - (claims.sessionCreatedAt || now);
    
    if (sessionAge > MAX_SESSION_AGE) {
      // SECURITY: Clear cookies with explicit expiration and proper options
      const cookieOptions: {
        httpOnly: boolean;
        secure: boolean;
        sameSite: 'strict' | 'lax';
        path: string;
        domain?: string;
      } = {
        httpOnly: true,
        secure: env.NODE_ENV === 'production',
        sameSite: 'lax', // Lax allows cookies on top-level navigations while blocking cross-site POSTs
        path: '/',
        ...(env.NODE_ENV === 'production' && env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
      };
      
      res.cookie('accessToken', '', { ...cookieOptions, expires: new Date(0), maxAge: 0 });
      res.cookie('refreshToken', '', { ...cookieOptions, expires: new Date(0), maxAge: 0 });
      res.clearCookie('accessToken', cookieOptions);
      res.clearCookie('refreshToken', cookieOptions);
      
      // SECURITY: Add Clear-Site-Data header to clear browser storage on session expiration
      res.setHeader('Clear-Site-Data', '"cache", "cookies", "storage"');
      
      return res.status(401).json({ 
        error: 'session_expired',
        message: 'Your session has expired after 5 days. Please log in again.',
        reason: 'absolute_timeout'
      });
    }
    
    // Verify user still exists and is active
    const userRows = await QUsers.getUserByIdForRefresh(claims.sub);
    const user = userRows[0];
    
    if (!user) {
      return res.status(401).json({ 
        error: 'user_not_found',
        message: 'User no longer exists. Please login again.' 
      });
    }
    
    // Fetch effective permissions from new system
    const effectivePerms = await QUserPermissions.getUserEffectivePermissions(user.id);
    const permissions = effectivePerms.map(p => p.permission_key);
    const roles = await QUserPermissions.getUserRoleKeys(user.id);
    
    // Issue new access token - preserve sessionCreatedAt and include permissions
    const tokenClaims: { sub: string; roles: string[]; permissions: string[]; sessionCreatedAt?: number } = {
      sub: claims.sub,
      roles,
      permissions,
    };
    if (claims.sessionCreatedAt !== undefined && claims.sessionCreatedAt !== null) {
      tokenClaims.sessionCreatedAt = claims.sessionCreatedAt;
    }
    const accessToken = signAccessToken(tokenClaims);
    
    // SECURITY: Parse JWT expiration time to set explicit cookie maxAge
    const accessTokenMaxAge = parseJwtExpirationToMs(env.JWT_ACCESS_EXPIRES_IN);
    
    res.cookie('accessToken', accessToken, {
      httpOnly: true,
      secure: env.NODE_ENV === 'production',
      sameSite: 'lax', // Lax allows cookies on top-level navigations while blocking cross-site POSTs
      path: '/',
      maxAge: accessTokenMaxAge, // Explicit expiration matching JWT token
      ...(env.NODE_ENV === 'production' && env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
    });
    
    // Check profile completeness
    const profileCheck = await checkProfileCompleteness(String(user.id));
    
    return res.json({ 
      success: true, 
      token: accessToken,
      expiresIn: 3600, // 1 hour in seconds
      user: { 
        id: user.id, 
        email: user.email, 
        cellPhone: user.cell_phone, 
        roles,
        kycStatus: user.kyc_status || 'NONE',
        profileComplete: profileCheck.isComplete,
        profileCompletionPercentage: profileCheck.completionPercentage,
        requiredSteps: profileCheck.requiredSteps
      } 
    });
  } catch (err) {
    console.error('[AUTH] Refresh token error:', err);
    return res.status(401).json({ error: 'refresh_failed' });
  }
});

// POST /auth/logout — clears accessToken and refreshToken cookies and revokes tokens server-side
router.post('/auth/logout', requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user?.id ? String((req as any).user.id) : null;
    const clientIp = (req.headers['x-forwarded-for'] as string) || req.ip || null;
    
    // SECURITY: Revoke tokens server-side before clearing cookies
    // This prevents captured tokens from being reused after logout
    const accessToken = req.cookies?.accessToken;
    const refreshToken = req.cookies?.refreshToken;
    
    if (accessToken && userId) {
      try {
        const revokeData: any = {
          userId,
          tokenType: 'access',
          reason: 'logout',
          revokedBy: userId,
        };
        if (clientIp) revokeData.ipAddress = clientIp;
        await revokeToken(accessToken, revokeData);
      } catch (revokeErr) {
        console.error('[LOGOUT] Failed to revoke access token:', revokeErr);
        // Continue with logout even if revocation fails
      }
    }
    
    if (refreshToken && userId) {
      try {
        const revokeData: any = {
          userId,
          tokenType: 'refresh',
          reason: 'logout',
          revokedBy: userId,
        };
        if (clientIp) revokeData.ipAddress = clientIp;
        await revokeToken(refreshToken, revokeData);
      } catch (revokeErr) {
        console.error('[LOGOUT] Failed to revoke refresh token:', revokeErr);
        // Continue with logout even if revocation fails
      }
    }
    
    // SECURITY: Use consistent cookie options for clearing cookies
    const cookieOptions: {
      httpOnly: boolean;
      secure: boolean;
      sameSite: 'strict' | 'lax';
      path: string;
      domain?: string;
    } = {
      httpOnly: true,
      secure: env.NODE_ENV === 'production',
      sameSite: 'lax', // Lax allows cookies on top-level navigations while blocking cross-site POSTs
      path: '/',
      ...(env.NODE_ENV === 'production' && env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
    };
    
    // Clear access token with explicit expiration
    res.cookie('accessToken', '', {
      ...cookieOptions,
      expires: new Date(0),
      maxAge: 0,
    });
    res.clearCookie('accessToken', cookieOptions);
    
    // Clear refresh token with explicit expiration
    res.cookie('refreshToken', '', {
      ...cookieOptions,
      expires: new Date(0),
      maxAge: 0,
    });
    res.clearCookie('refreshToken', cookieOptions);
    
    // SECURITY: Add Clear-Site-Data header to clear browser storage on logout
    res.setHeader('Clear-Site-Data', '"cache", "cookies", "storage"');
    
    if (userId) {
      await audit({ actorId: userId, action: 'auth.logout', resourceType: 'user', resourceId: userId, applicationId: null, ip: clientIp, meta: { tokensRevoked: true } });
    }
    return res.status(204).send();
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'logout_failed' });
  }
});


// POST /auth/password/change (local accounts only)
const changePasswordSchema = z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(8) });
router.post('/auth/password/change', requireAuth, idempotency(), limiter, async (req, res) => {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
  const { currentPassword, newPassword } = parsed.data;
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const userId = (req as any).user?.id as string | number | undefined;
    if (!userId) return res.status(401).json({ error: 'unauthorized' });
    const rows = await QUsers.findUserByIdWithHash(userId);
    if (!rows.length) return res.status(404).json({ error: 'user_not_found' });
    const user = rows[0];
    if (!user.password_hash || user.password_hash === '-') {
      return res.status(400).json({ error: 'password_change_not_supported_for_external_auth' });
    }
    const ok = await bcrypt.compare(currentPassword, user.password_hash);
    if (!ok) return res.status(401).json({ error: 'invalid_credentials' });
    const newHash = await bcrypt.hash(newPassword, 12);
    await QUsers.updatePasswordHash(user.id, newHash);
    
    // Clear password reset required flag
    await QUsers.setPasswordResetRequired(user.id, false);
    
    await audit({ actorId: String(user.id), action: 'user.password.change', resourceType: 'user', resourceId: String(user.id), applicationId: null, ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, meta: { resetRequiredCleared: true } });
    return res.json({ ok: true });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'password_change_failed' });
  }
});

// POST /auth/password/reset/request - Send password reset email
const resetRequestSchema = z.object({ email: z.string().email() });
router.post('/auth/password/reset/request', idempotency(), limiter, async (req, res) => {
  const parsed = resetRequestSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
  const { email } = parsed.data;
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const emailLower = email.toLowerCase();
    const rows = await QUsers.findUserForResetByEmail(emailLower);
    if (!rows.length) {
      // Do not reveal whether the email exists (security best practice)
      // Always return success to prevent email enumeration attacks
      return res.json({ ok: true, message: 'If an account exists with this email, a password reset link has been sent.' });
    }
    const user = rows[0];
    if (!user.password_hash || user.password_hash === '-') {
      // External auth only; pretend success (don't reveal auth method)
      return res.json({ ok: true, message: 'If an account exists with this email, a password reset link has been sent.' });
    }
    
    // Generate password reset token (use shorter expiry than access token - 1 hour)
    const signOpts: SignOptions = { expiresIn: '1h' };
    const token = jwt.sign({ sub: String(user.id), purpose: 'password_reset' } as object, env.JWT_SECRET as Secret, signOpts);
    
    // Generate reset URL
    const resetUrl = generatePasswordResetUrl(token);
    
    // Send password reset email
    try {
      await sendPasswordReset({
        email: emailLower,
        resetUrl: resetUrl
      });
      
      await audit({ 
        actorId: String(user.id), 
        action: 'user.password.reset.request', 
        resourceType: 'user', 
        resourceId: String(user.id), 
        applicationId: null, 
        ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, 
        meta: { emailSent: true } 
      });
      
      // In production, never return token in response
      // In development/test, optionally return token for testing
      const isDevelopment = env.NODE_ENV !== 'production';
      
      if (isDevelopment) {
        console.warn('⚠️  WARNING: Password reset token returned in response (development mode only)');
        return res.json({ 
          ok: true, 
          message: 'Password reset email sent. Token returned for testing only.',
          token: token // Only in development/test mode
        });
      }
      
      return res.json({ 
        ok: true, 
        message: 'If an account exists with this email, a password reset link has been sent.' 
      });
    } catch (emailError: any) {
      console.error('[PASSWORD_RESET] Failed to send email:', emailError);
      
      // Log audit event even if email fails
      await audit({ 
        actorId: String(user.id), 
        action: 'user.password.reset.request', 
        resourceType: 'user', 
        resourceId: String(user.id), 
        applicationId: null, 
        ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, 
        meta: { emailSent: false, error: emailError.message } 
      });
      
      // In development/test, return token if email fails (for testing)
      const isDevelopment = env.NODE_ENV !== 'production';
      
      if (isDevelopment) {
        console.warn('⚠️  WARNING: Email failed, returning token for testing (development mode only)');
        return res.json({ 
          ok: true, 
          message: 'Email delivery failed. Token returned for testing only.',
          token: token,
          error: 'email_delivery_failed'
        });
      }
      
      // In production, don't reveal email failure details
      return res.status(500).json({ error: 'password_reset_request_failed' });
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'password_reset_request_failed' });
  }
});

// POST /auth/password/reset/confirm
const resetConfirmSchema = z.object({ token: z.string().min(10), newPassword: z.string().min(8) });
router.post('/auth/password/reset/confirm', idempotency(), limiter, async (req, res) => {
  const parsed = resetConfirmSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
  const { token, newPassword } = parsed.data;
  try {
    const payload = jwt.verify(token, env.JWT_SECRET) as any;
    if (!payload || payload.purpose !== 'password_reset' || !payload.sub) {
      return res.status(400).json({ error: 'invalid_token' });
    }
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const userId = payload.sub;
    const rows = await QUsers.findUserByIdWithHash(userId);
    if (!rows.length) return res.status(404).json({ error: 'user_not_found' });
    const user = rows[0];
    if (!user.password_hash || user.password_hash === '-') {
      return res.status(400).json({ error: 'password_reset_not_supported_for_external_auth' });
    }
    const newHash = await bcrypt.hash(newPassword, 12);
    await QUsers.updatePasswordHash(user.id, newHash);
    await audit({ actorId: String(user.id), action: 'user.password.reset.confirm', resourceType: 'user', resourceId: String(user.id), applicationId: null, ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, meta: { } });
    return res.json({ ok: true });
  } catch (err: any) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(400).json({ error: 'invalid_or_expired_token' });
  }
});

// POST /auth/otp/verify - Verify OTP code for inactive user login
const otpVerifySchema = z.object({ 
  userId: z.string().min(1),
  otp: z.string().length(6).regex(/^\d+$/, 'OTP must be 6 digits')
});
router.post('/auth/otp/verify', limiter, async (req, res) => {
  const parsed = otpVerifySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
  const { userId, otp } = parsed.data;
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Verify OTP
    const result = await verifyOtp(userId, otp);
    
    if (!result.valid) {
      const errorMessages: Record<string, string> = {
        'user_not_found': 'User not found',
        'no_otp_pending': 'No OTP verification pending. Please log in again.',
        'max_attempts_exceeded': 'Too many failed attempts. Please log in again to get a new code.',
        'otp_expired': 'OTP has expired. Please log in again to get a new code.',
        'invalid_otp': 'Invalid OTP. Please try again.',
      };
      
      return res.status(400).json({ 
        error: result.reason || 'invalid_otp',
        message: errorMessages[result.reason || 'invalid_otp'] || 'OTP verification failed'
      });
    }
    
    // OTP verified - get user and issue tokens
    const userRows = await QUsers.getUserByIdForRefresh(userId);
    if (!userRows.length) {
      return res.status(404).json({ error: 'user_not_found' });
    }
    
    const user = userRows[0];
    
    // Fetch effective permissions and roles from new system
    const effectivePerms = await QUserPermissions.getUserEffectivePermissions(user.id);
    const permissions = effectivePerms.map(p => p.permission_key);
    const roles = await QUserPermissions.getUserRoleKeys(user.id);
    
    const accessToken = signAccessToken({ sub: String(user.id), roles, permissions });
    const refreshToken = signRefreshToken({ sub: String(user.id), roles, permissions });
    
    // Parse JWT expiration times
    const accessTokenMaxAge = parseJwtExpirationToMs(env.JWT_ACCESS_EXPIRES_IN);
    const refreshTokenMaxAge = parseJwtExpirationToMs(env.JWT_REFRESH_EXPIRES_IN);
    
    // Set cookies
    res.cookie('accessToken', accessToken, {
      httpOnly: true,
      secure: env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: accessTokenMaxAge,
      ...(env.NODE_ENV === 'production' && env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
    });
    
    res.cookie('refreshToken', refreshToken, {
      httpOnly: true,
      secure: env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: refreshTokenMaxAge,
      ...(env.NODE_ENV === 'production' && env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
    });
    
    // Update last login
    await updateLastLogin(userId);
    
    await audit({ 
      actorId: userId, 
      action: 'auth.otp_login', 
      resourceType: 'user', 
      resourceId: userId, 
      applicationId: null, 
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, 
      meta: { method: 'otp' } 
    });
    
    // Check profile completeness
    const profileCheck = await checkProfileCompleteness(userId);
    
    return res.json({
      success: true,
      token: accessToken,
      expiresIn: 3600,
      user: {
        id: user.id,
        email: user.email,
        cellPhone: user.cell_phone,
        roles,
        kycStatus: user.kyc_status || 'NONE',
        profileComplete: profileCheck.isComplete,
        profileCompletionPercentage: profileCheck.completionPercentage,
        requiredSteps: profileCheck.requiredSteps,
      }
    });
  } catch (err) {
    console.error('[OTP] Verification error:', err);
    return res.status(500).json({ error: 'otp_verification_failed' });
  }
});

// POST /auth/otp/resend - Resend OTP code
const otpResendSchema = z.object({ 
  userId: z.string().min(1),
  email: z.string().email()
});
router.post('/auth/otp/resend', limiter, async (req, res) => {
  const parsed = otpResendSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
  const { userId, email } = parsed.data;
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Verify user exists and email matches
    const userRows = await QUsers.findUserByEmail(email.toLowerCase());
    if (!userRows.length || String(userRows[0].id) !== userId) {
      // Don't reveal if user exists
      return res.json({ success: true, message: 'If the email is valid, a new code has been sent.' });
    }
    
    // Generate and send new OTP
    try {
      const otp = await generateAndStoreOtp(userId);
      await sendOtpEmail(email.toLowerCase(), otp);
    } catch (otpErr) {
      console.error('[OTP] Failed to generate/send OTP:', otpErr);
      return res.status(500).json({ error: 'otp_send_failed' });
    }
    
    await audit({ 
      actorId: userId, 
      action: 'auth.otp_resend', 
      resourceType: 'user', 
      resourceId: userId, 
      applicationId: null, 
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, 
      meta: { email: email.toLowerCase() } 
    });
    
    return res.json({ 
      success: true, 
      message: 'A new verification code has been sent to your email.' 
    });
  } catch (err) {
    console.error('[OTP] Resend error:', err);
    return res.status(500).json({ error: 'otp_resend_failed' });
  }
});

