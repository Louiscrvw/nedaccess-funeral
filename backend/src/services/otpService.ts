/**
 * OTP (One-Time Password) Service
 * 
 * Provides functionality for generating and verifying OTP codes.
 * Used for inactive user verification (users who haven't logged in for 30+ days).
 */

import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { AppDataSource } from '../config/typeorm.ops';
import { sendOtpVerification } from './email';

// Configuration
const OTP_LENGTH = 6;
const OTP_EXPIRY_MINUTES = 10;
const MAX_OTP_ATTEMPTS = 5;
const INACTIVE_DAYS_THRESHOLD = 30;

/**
 * Generate a random numeric OTP code
 */
export function generateOtpCode(): string {
  // Generate a cryptographically secure random number
  const buffer = crypto.randomBytes(4);
  const num = buffer.readUInt32BE(0);
  // Convert to 6-digit string, padded with zeros
  const otp = (num % 1000000).toString().padStart(OTP_LENGTH, '0');
  return otp;
}

/**
 * Check if a user is considered inactive (hasn't logged in for 30+ days)
 */
export async function isUserInactive(userId: string): Promise<boolean> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  
  const result = await AppDataSource.query(
    `SELECT last_login_at FROM users WHERE id = @0`,
    [userId]
  );
  
  if (!result.length || !result[0].last_login_at) {
    // No last login recorded - consider inactive for safety
    return true;
  }
  
  const lastLogin = new Date(result[0].last_login_at);
  const now = new Date();
  const daysSinceLogin = Math.floor((now.getTime() - lastLogin.getTime()) / (1000 * 60 * 60 * 24));
  
  return daysSinceLogin >= INACTIVE_DAYS_THRESHOLD;
}

/**
 * Check user inactivity by email (for login flow before we have userId)
 */
export async function isUserInactiveByEmail(email: string): Promise<{ inactive: boolean; userId?: string }> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  
  const result = await AppDataSource.query(
    `SELECT id, last_login_at FROM users WHERE email = @0`,
    [email.toLowerCase()]
  );
  
  if (!result.length) {
    return { inactive: false };
  }
  
  const user = result[0];
  const lastLogin = user.last_login_at ? new Date(user.last_login_at) : null;
  
  if (!lastLogin) {
    return { inactive: true, userId: String(user.id) };
  }
  
  const now = new Date();
  const daysSinceLogin = Math.floor((now.getTime() - lastLogin.getTime()) / (1000 * 60 * 60 * 24));
  
  return { 
    inactive: daysSinceLogin >= INACTIVE_DAYS_THRESHOLD, 
    userId: String(user.id) 
  };
}

/**
 * Generate OTP for a user and store it in the database
 */
export async function generateAndStoreOtp(userId: string): Promise<string> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  
  const otp = generateOtpCode();
  const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);
  
  // Hash the OTP before storing (defense in depth)
  const hashedOtp = await bcrypt.hash(otp, 10);
  
  await AppDataSource.query(
    `UPDATE users 
     SET otp_code = @1, otp_expires_at = @2, otp_attempts = 0 
     WHERE id = @0`,
    [userId, hashedOtp, expiresAt]
  );
  
  console.log('[OTP] Generated OTP for user:', { userId, expiresAt });
  
  return otp;
}

/**
 * Send OTP code to user's email
 */
export async function sendOtpEmail(email: string, otp: string): Promise<void> {
  await sendOtpVerification({
    email,
    otp,
    expiryMinutes: OTP_EXPIRY_MINUTES,
  });
  
  console.log('[OTP] Sent OTP email to:', email);
}

/**
 * Verify OTP code for a user
 */
export async function verifyOtp(userId: string, submittedOtp: string): Promise<{ valid: boolean; reason?: string }> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  
  // Get stored OTP info
  const result = await AppDataSource.query(
    `SELECT otp_code, otp_expires_at, otp_attempts FROM users WHERE id = @0`,
    [userId]
  );
  
  if (!result.length) {
    return { valid: false, reason: 'user_not_found' };
  }
  
  const { otp_code, otp_expires_at, otp_attempts } = result[0];
  
  // Check if OTP exists
  if (!otp_code || !otp_expires_at) {
    return { valid: false, reason: 'no_otp_pending' };
  }
  
  // Check max attempts
  if (otp_attempts >= MAX_OTP_ATTEMPTS) {
    // Clear OTP after max attempts
    await AppDataSource.query(
      `UPDATE users SET otp_code = NULL, otp_expires_at = NULL, otp_attempts = 0 WHERE id = @0`,
      [userId]
    );
    return { valid: false, reason: 'max_attempts_exceeded' };
  }
  
  // Check expiration
  if (new Date() > new Date(otp_expires_at)) {
    // Clear expired OTP
    await AppDataSource.query(
      `UPDATE users SET otp_code = NULL, otp_expires_at = NULL, otp_attempts = 0 WHERE id = @0`,
      [userId]
    );
    return { valid: false, reason: 'otp_expired' };
  }
  
  // Verify OTP
  const isValid = await bcrypt.compare(submittedOtp, otp_code);
  
  if (!isValid) {
    // Increment attempts
    await AppDataSource.query(
      `UPDATE users SET otp_attempts = otp_attempts + 1 WHERE id = @0`,
      [userId]
    );
    
    const remainingAttempts = MAX_OTP_ATTEMPTS - otp_attempts - 1;
    console.log('[OTP] Invalid OTP attempt for user:', { userId, remainingAttempts });
    
    return { 
      valid: false, 
      reason: remainingAttempts > 0 ? 'invalid_otp' : 'max_attempts_exceeded'
    };
  }
  
  // Clear OTP on successful verification
  await AppDataSource.query(
    `UPDATE users SET otp_code = NULL, otp_expires_at = NULL, otp_attempts = 0 WHERE id = @0`,
    [userId]
  );
  
  console.log('[OTP] OTP verified successfully for user:', userId);
  
  return { valid: true };
}

/**
 * Update user's last login timestamp
 */
export async function updateLastLogin(userId: string): Promise<void> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  
  await AppDataSource.query(
    `UPDATE users SET last_login_at = GETUTCDATE() WHERE id = @0`,
    [userId]
  );
}

/**
 * Clear pending OTP for a user (e.g., on logout)
 */
export async function clearOtp(userId: string): Promise<void> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  
  await AppDataSource.query(
    `UPDATE users SET otp_code = NULL, otp_expires_at = NULL, otp_attempts = 0 WHERE id = @0`,
    [userId]
  );
}

