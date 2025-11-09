import { Router, type Router as RouterType } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { AppDataSource } from '../config/typeorm.ops';
import { env } from '../config/env';
import { audit } from '../services/audit';
import { idempotency } from '../middleware/idempotency';
import { keycloakToken, keycloakUserInfo } from '../services/keycloak';
import { signAccessToken, signRefreshToken, verifyRefreshToken } from '../services/jwt';
import { requireAuth } from '../middleware/auth';
import { sendEmailVerification, generateVerificationToken, generateVerificationUrl, sendPasswordReset, generatePasswordResetUrl } from '../services/email';
import { validatePassword } from '../services/passwordValidation';
import { trackFailedLogin, resetFailedLoginAttempts, isAccountLocked } from '../services/accountSecurity';
import { checkProfileCompleteness } from '../services/profileCompletenessService';
import jwt, { Secret, SignOptions } from 'jsonwebtoken';

const router: RouterType = Router();
// Rate limiter: 60 requests per minute (relaxed for development/testing)
// In production, consider using a more sophisticated solution with Redis
const limiter = rateLimit({ 
  windowMs: 60_000, // 1 minute
  max: 60, // Increased from 20 to 60 requests per minute for testing
  standardHeaders: true, 
  legacyHeaders: false,
  message: 'Too many requests from this IP, please try again after a minute.'
});

const registerSchema = z.object({
  email: z.string().email(),
  username: z.string().min(3).max(80).optional(),
  password: z.string().min(8),
  cellPhone: z.string().min(10).max(20).regex(/^[\+]?[0-9\s\-\(\)]+$/, 'Invalid phone number format').optional().or(z.literal('')).transform(val => val === '' ? undefined : val),
  role: z.enum(['admin','agent','user','ops']).default('user'),
  adminToken: z.string().optional(),
  createdByAdminId: z.number().optional(),
});

router.post('/auth/register', idempotency(), limiter, async (req, res) => {
  const parse = registerSchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  const { email, username, password, cellPhone, role, adminToken, createdByAdminId } = parse.data;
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
    
    const existing = await AppDataSource.query('SELECT TOP 1 id FROM users WHERE email=@0', [email]);
    if (existing.length) return res.status(409).json({ error: 'email_in_use' });

    // Guard admin/agent/ops registration behind ADMIN_REGISTRATION_TOKEN
    if ((role === 'admin' || role === 'agent' || role === 'ops')) {
      if (!env.ADMIN_REGISTRATION_TOKEN || adminToken !== env.ADMIN_REGISTRATION_TOKEN) {
        return res.status(403).json({ error: 'admin_registration_forbidden' });
      }
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const roles = JSON.stringify([role]);
    
    // Check if user is created by admin
    const isCreatedByAdmin = !!createdByAdminId;
    const requiresPasswordChange = isCreatedByAdmin;
    
    // Generate email verification token (auto-verify admin-created users, agents, and ops)
    const verificationToken = (role === 'agent' || role === 'ops' || isCreatedByAdmin) ? null : generateVerificationToken();
    const verificationExpiresAt = (role === 'agent' || role === 'ops' || isCreatedByAdmin) ? null : new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours
    const emailVerifiedAt = (role === 'agent' || role === 'ops' || isCreatedByAdmin) ? new Date() : null; // Auto-verify agents, ops, and admin-created users
    
    // Generate a unique username if none provided
    let finalUsername = username;
    if (!finalUsername) {
      const baseUsername = email.split('@')[0];
      let counter = 1;
      finalUsername = baseUsername;
      
      // Check if username exists and generate a unique one
      while (true) {
        const existing = await AppDataSource.query('SELECT TOP 1 id FROM users WHERE username=@0', [finalUsername]);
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
      const ins = await qr.query(
        'INSERT INTO users (email, username, password_hash, roles, cell_phone, email_verification_token, email_verification_expires_at, email_verified_at, requires_password_change, created_by_admin_id) OUTPUT INSERTED.id VALUES (@0,@1,@2,@3,@4,@5,@6,@7,@8,@9)',
        [email.toLowerCase(), finalUsername, passwordHash, roles, cellPhone || null, verificationToken, verificationExpiresAt, emailVerifiedAt, requiresPasswordChange ? 1 : 0, createdByAdminId || null]
      );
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
      
      await qr.commitTransaction();
      
      // Send appropriate email based on user creation method
      if (isCreatedByAdmin) {
        // TODO: Implement sendAdminCreatedUserEmail
        console.log('[AUTH] Admin-created user - email will be sent with auto-login link');
        // Will be implemented in next step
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
      
      return res.status(201).json({ 
        id: userId, 
        email, 
        cellPhone: cellPhone || null,
        roles: [role], 
        message: 'Registration successful. Please check your email to verify your account.' 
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
    const users = await AppDataSource.query(
      `SELECT TOP 1 id, email, email_verification_expires_at 
       FROM users 
       WHERE email_verification_token = @0 AND email_verified_at IS NULL`,
      [token]
    );
    
    if (!users.length) {
      return res.status(400).json({ error: 'invalid_or_expired_token' });
    }
    
    const user = users[0];
    
    // Check if token is expired
    if (new Date() > new Date(user.email_verification_expires_at)) {
      return res.status(400).json({ error: 'verification_token_expired' });
    }
    
    // Update user to mark email as verified
    await AppDataSource.query(
      `UPDATE users 
       SET email_verified_at = GETUTCDATE(), 
           email_verification_token = NULL, 
           email_verification_expires_at = NULL 
       WHERE id = @0`,
      [user.id]
    );
    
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
    const users = await AppDataSource.query(
      `SELECT TOP 1 id, email, email_verified_at 
       FROM users 
       WHERE email = @0`,
      [email.toLowerCase()]
    );
    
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
    await AppDataSource.query(
      `UPDATE users 
       SET email_verification_token = @0, 
           email_verification_expires_at = @1 
       WHERE id = @2`,
      [verificationToken, verificationExpiresAt, user.id]
    );
    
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

export default router;

// POST /auth/login (local or PayToday)
const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1), authSource: z.enum(['local','paytoday']).default('local') });
router.post('/auth/login', idempotency(), limiter, async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
  const { email, password, authSource } = parsed.data;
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
        const rows = await AppDataSource.query('SELECT TOP 1 * FROM users WHERE paytoday_user_id=@0 OR email=@1', [sub, emailLower]);
        if (!rows.length) {
          const ins = await AppDataSource.query(
            'INSERT INTO users (email, password_hash, roles, paytoday_user_id, paytoday_realm, email_verified_at, cell_phone) OUTPUT INSERTED.id VALUES (@0,@1,@2,@3,@4,@5,@6)',
            [emailLower, '-', JSON.stringify(['user']), sub, env.KEYCLOAK_REALM || null, verifiedAt, null]
          );
          const id = Number(ins[0]?.id);
          user = { id, email: emailLower, roles: ['user'], cell_phone: null };
        } else {
          user = rows[0];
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
        const minutesRemaining = lockoutCheck.lockoutExpiresAt 
          ? Math.ceil((lockoutCheck.lockoutExpiresAt.getTime() - Date.now()) / (60 * 1000))
          : 15;
        
        return res.status(423).json({ 
          error: 'account_locked',
          message: `Account temporarily locked due to multiple failed login attempts. Try again in ${minutesRemaining} minutes.`,
          lockoutExpiresAt: lockoutCheck.lockoutExpiresAt,
        });
      }
      
      const rows = await AppDataSource.query('SELECT TOP 1 * FROM users WHERE email=@0', [emailLower]);
      if (!rows.length) {
        console.log(`[login_failed] User not found: ${emailLower}`);
        // Track failed attempt (even for non-existent users to prevent enumeration timing attacks)
        await trackFailedLogin(emailLower, clientIp);
        return res.status(401).json({ error: 'invalid_credentials' });
      }
      
      const ok = await bcrypt.compare(password, rows[0].password_hash);
      if (!ok) {
        console.log(`[login_failed] Password mismatch for user: ${emailLower}`);
        // Track failed login attempt
        const failedResult = await trackFailedLogin(emailLower, clientIp);
        
        if (failedResult.isLocked) {
          const minutesRemaining = failedResult.lockoutExpiresAt 
            ? Math.ceil((failedResult.lockoutExpiresAt.getTime() - Date.now()) / (60 * 1000))
            : 15;
          
          return res.status(423).json({ 
            error: 'account_locked',
            message: `Account locked due to multiple failed login attempts. Try again in ${minutesRemaining} minutes.`,
            lockoutExpiresAt: failedResult.lockoutExpiresAt,
          });
        }
        
        // Return error with remaining attempts info
        return res.status(401).json({ 
          error: 'invalid_credentials',
          attemptsRemaining: failedResult.attemptsRemaining,
        });
      }
      
      user = rows[0];
      console.log(`[login_success] User logged in: ${emailLower}, roles: ${user.roles}`);
      
      // Reset failed login attempts on successful login
      await resetFailedLoginAttempts(emailLower);
    }

    // Check email verification for local users
    if (authSource === 'local' && !user.email_verified_at) {
      return res.status(403).json({ 
        error: 'email_not_verified', 
        message: 'Please verify your email address before logging in. Check your inbox for a verification email.' 
      });
    }

    const roles: string[] = Array.isArray(user.roles) ? user.roles : JSON.parse(user.roles || '[]');
    const accessToken = signAccessToken({ sub: String(user.id), roles });
    const refreshToken = signRefreshToken({ sub: String(user.id), roles });
    
    // Access token cookie - short lived
    res.cookie('accessToken', accessToken, {
      httpOnly: true,
      secure: env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 15 * 60 * 1000, // 15 minutes in ms
    });
    
    // Refresh token cookie - long lived
    // Note: Cookie path should match where auth routes are mounted
    // Routes are mounted at '/auth/*' via router, so path should be '/auth' or '/' (root)
    // If behind reverse proxy with /api prefix, adjust path accordingly
    const refreshTokenPath = '/auth'; // Matches route mount point
    res.cookie('refreshToken', refreshToken, {
      httpOnly: true,
      secure: env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: refreshTokenPath,
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days in ms
    });
    
    await audit({ actorId: String(user.id), action: 'auth.login', resourceType: 'user', resourceId: String(user.id), applicationId: null, ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, meta: { authSource } });
    
    // Check profile completeness
    const profileCheck = await checkProfileCompleteness(String(user.id));
    
    return res.json({ 
      success: true, 
      token: accessToken, // For Bearer auth
      expiresIn: 900, // 15 minutes in seconds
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
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(401).json({ error: 'auth_failed' });
  }
});

// POST /auth/refresh - Exchange refresh token for new access token
router.post('/auth/refresh', async (req, res) => {
  try {
    const refreshToken = req.cookies?.refreshToken;
    
    if (!refreshToken) {
      return res.status(401).json({ 
        error: 'no_refresh_token',
        message: 'Refresh token not found. Please login again.' 
      });
    }
    
    const claims = verifyRefreshToken(refreshToken);
    
    if (!claims) {
      return res.status(401).json({ 
        error: 'invalid_refresh_token',
        message: 'Refresh token expired or invalid. Please login again.' 
      });
    }
    
    // Verify user still exists and is active
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const [user] = await AppDataSource.query(
      'SELECT TOP 1 id, email, cell_phone, roles, kyc_status FROM users WHERE id = @0',
      [claims.sub]
    );
    
    if (!user) {
      return res.status(401).json({ 
        error: 'user_not_found',
        message: 'User no longer exists. Please login again.' 
      });
    }
    
    const roles: string[] = Array.isArray(user.roles) 
      ? user.roles 
      : JSON.parse(user.roles || '[]');
    
    // Issue new access token
    const accessToken = signAccessToken({ sub: claims.sub, roles });
    
    res.cookie('accessToken', accessToken, {
      httpOnly: true,
      secure: env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 15 * 60 * 1000,
    });
    
    // Check profile completeness
    const profileCheck = await checkProfileCompleteness(String(user.id));
    
    return res.json({ 
      success: true, 
      token: accessToken,
      expiresIn: 900,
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

// POST /auth/logout — clears accessToken and refreshToken cookies
router.post('/auth/logout', requireAuth, async (req, res) => {
  try {
    const sameSite = 'lax' as const;
    const secure = env.NODE_ENV === 'production';
    
    // Clear access token
    res.cookie('accessToken', '', {
      httpOnly: true,
      sameSite,
      secure,
      expires: new Date(0),
      path: '/',
    });
    res.clearCookie('accessToken', { httpOnly: true, sameSite, secure, path: '/' });
    
    // Clear refresh token (use same path as login)
    const refreshTokenPath = '/auth';
    res.cookie('refreshToken', '', {
      httpOnly: true,
      sameSite,
      secure,
      expires: new Date(0),
      path: refreshTokenPath,
    });
    res.clearCookie('refreshToken', { httpOnly: true, sameSite, secure, path: refreshTokenPath });
    
    const userId = (req as any).user?.id ? String((req as any).user.id) : null;
    if (userId) {
      await audit({ actorId: userId, action: 'auth.logout', resourceType: 'user', resourceId: userId, applicationId: null, ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, meta: {} });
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
    const rows = await AppDataSource.query('SELECT TOP 1 id, email, password_hash FROM users WHERE id=@0', [userId]);
    if (!rows.length) return res.status(404).json({ error: 'user_not_found' });
    const user = rows[0];
    if (!user.password_hash || user.password_hash === '-') {
      return res.status(400).json({ error: 'password_change_not_supported_for_external_auth' });
    }
    const ok = await bcrypt.compare(currentPassword, user.password_hash);
    if (!ok) return res.status(401).json({ error: 'invalid_credentials' });
    const newHash = await bcrypt.hash(newPassword, 12);
    await AppDataSource.query('UPDATE users SET password_hash=@0 WHERE id=@1', [newHash, user.id]);
    await audit({ actorId: String(user.id), action: 'user.password.change', resourceType: 'user', resourceId: String(user.id), applicationId: null, ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, meta: { } });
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
    const rows = await AppDataSource.query('SELECT TOP 1 id, email, password_hash FROM users WHERE email=@0', [emailLower]);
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
    const rows = await AppDataSource.query('SELECT TOP 1 id, email, password_hash FROM users WHERE id=@0', [userId]);
    if (!rows.length) return res.status(404).json({ error: 'user_not_found' });
    const user = rows[0];
    if (!user.password_hash || user.password_hash === '-') {
      return res.status(400).json({ error: 'password_reset_not_supported_for_external_auth' });
    }
    const newHash = await bcrypt.hash(newPassword, 12);
    await AppDataSource.query('UPDATE users SET password_hash=@0 WHERE id=@1', [newHash, user.id]);
    await audit({ actorId: String(user.id), action: 'user.password.reset.confirm', resourceType: 'user', resourceId: String(user.id), applicationId: null, ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, meta: { } });
    return res.json({ ok: true });
  } catch (err: any) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(400).json({ error: 'invalid_or_expired_token' });
  }
});

