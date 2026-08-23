/**
 * email.ts — thin delegation layer
 *
 * All sending is now routed through notificationsService, which calls the
 * external notifications API instead of sending directly via SendGrid.
 *
 * Utility functions (token generation, URL generation) remain here so callers
 * don't need import changes.
 */

import { env } from '../config/env';
import crypto from 'crypto';
import { config } from '../config/config';
import * as notifications from './notificationsService';

// Re-export interfaces still referenced by callers
export type {
  EmailVerificationData,
  PasswordResetData,
  ApplicationApprovedData,
  ApplicationRejectedData,
  KycPassedData,
  KycFailedData,
  KycValidationFailedData,
  NewApplicationAdminData,
  AccountLockoutData,
  AccountExistsData,
  ApplicationSubmittedData,
  ApplicationUnderReviewData,
  ApplicationCompletedData,
  OfferMadeData,
  OtpVerificationData,
  AccountRestorationData,
} from './emailTemplates';

export interface EmailTemplate {
  subject: string;
  text: string;
  html: string;
}

export interface SftpExportFailureData {
  to: string;
  exportId: string;
  applicationId: string;
  productKey: string;
  errorMessage: string;
  attemptCount: number;
  lastAttemptAt: Date;
}

// ─── Utility functions (unchanged) ───────────────────────────────────────────

export function generateVerificationToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function generateVerificationUrl(token: string, baseUrl?: string): string {
  const base = baseUrl || env.FRONTEND_ORIGIN || 'http://localhost:3000';
  return `${base}/verify-email?token=${token}`;
}

export function generatePasswordResetUrl(token: string, baseUrl?: string): string {
  const base = baseUrl || config.urls.frontend || config.urls.nextPublicApi || env.FRONTEND_ORIGIN || 'http://localhost:3000';
  return `${base}/reset-password?token=${token}`;
}

// ─── Send functions — delegate to notificationsService ───────────────────────

export async function sendEmailVerification(data: { email: string; verificationUrl: string; [key: string]: any }): Promise<void> {
  await notifications.sendEmailVerification({ email: data.email, verificationUrl: data.verificationUrl });
}

export async function sendPasswordReset(data: { email: string; resetUrl: string; temporaryPassword?: string; [key: string]: any }): Promise<void> {
  await notifications.sendPasswordReset({
    email: data.email,
    resetUrl: data.resetUrl,
    ...(data.temporaryPassword ? { temporaryPassword: data.temporaryPassword } : {}),
  });
}

export async function sendApplicationApproved(data: { email: string; applicationId: number; adminNotes?: string; [key: string]: any }): Promise<void> {
  await notifications.sendApplicationApproved({
    email: data.email,
    applicationId: data.applicationId,
    productName: data.productName || '',
    ...(data.adminNotes ? { adminNotes: data.adminNotes } : {}),
  });
}

export async function sendApplicationRejected(data: { email: string; applicationId: number; rejectionReason?: string; [key: string]: any }): Promise<void> {
  await notifications.sendApplicationRejected({
    email: data.email,
    applicationId: data.applicationId,
    productName: data.productName || '',
    ...(data.rejectionReason ? { rejectionReason: data.rejectionReason } : {}),
  });
}

export async function sendKycPassed(data: { email: string; kycSessionId: number; agentVerified?: boolean; agentName?: string; agentId?: string; [key: string]: any }): Promise<void> {
  await notifications.sendKycPassed({
    email: data.email,
    kycSessionId: data.kycSessionId,
    ...(data.agentVerified !== undefined ? { agentVerified: data.agentVerified } : {}),
    ...(data.agentName ? { agentName: data.agentName } : {}),
    ...(data.agentId ? { agentId: data.agentId } : {}),
  });
}

export async function sendKycCompletionEmail(data: {
  email: string;
  kycSessionId: number;
  status: string;
  passed: boolean;
  reason?: string;
}): Promise<void> {
  if (data.passed) {
    await notifications.sendKycPassed({ email: data.email, kycSessionId: data.kycSessionId });
  } else {
    await notifications.sendKycFailed({ email: data.email, kycSessionId: data.kycSessionId, ...(data.reason ? { reason: data.reason } : {}) });
  }
}

export async function sendNewApplicationAdmin(data: { adminEmails: string[]; applicationId: number; userEmail: string; productName: string; [key: string]: any }): Promise<void> {
  for (const adminEmail of data.adminEmails) {
    await notifications.sendNewApplicationAdmin({
      adminEmail,
      applicationId: data.applicationId,
      userEmail: data.userEmail,
      productName: data.productName,
    });
  }
}

export async function sendAccountLockoutEmail(data: { email: string; lockoutMinutes: number; lockoutExpiresAt: Date; ipAddress: string; [key: string]: any }): Promise<void> {
  await notifications.sendAccountLockout({ email: data.email, lockoutMinutes: data.lockoutMinutes, lockoutExpiresAt: data.lockoutExpiresAt, ipAddress: data.ipAddress });
}

export async function sendAccountUnlockedEmail(data: { email: string; [key: string]: any }): Promise<void> {
  await notifications.sendAccountUnlocked({ email: data.email });
}

export async function sendAccountExistsEmail(data: { email: string; loginUrl: string; resetPasswordUrl: string; [key: string]: any }): Promise<void> {
  await notifications.sendAccountExists({ email: data.email, loginUrl: data.loginUrl, resetPasswordUrl: data.resetPasswordUrl });
}

export async function sendOtpVerification(data: { email: string; otp: string; expiryMinutes: number; [key: string]: any }): Promise<void> {
  await notifications.sendOtpVerification({ email: data.email, otp: data.otp, expiryMinutes: data.expiryMinutes });
}

export async function sendSftpExportFailureEmail(data: SftpExportFailureData): Promise<void> {
  await notifications.sendSftpExportFailure({
    email: data.to,
    exportId: data.exportId,
    applicationId: data.applicationId,
    productKey: data.productKey,
    errorMessage: data.errorMessage,
    attemptCount: data.attemptCount,
    lastAttemptAt: data.lastAttemptAt,
  });
}

export interface SftpExportSuccessData {
  to: string;
  exportId: string;
  productKey: string;
  fileName: string;
  rowCount: number;
  completedAt: Date;
}

export async function sendSftpExportSuccessEmail(data: SftpExportSuccessData): Promise<void> {
  await notifications.sendSftpExportSuccess({
    email: data.to,
    exportId: data.exportId,
    productKey: data.productKey,
    fileName: data.fileName,
    rowCount: data.rowCount,
    completedAt: data.completedAt,
  });
}

export async function sendApplicationSubmitted(data: { email: string; applicationId: number; productName?: string; [key: string]: any }): Promise<void> {
  await notifications.sendApplicationSubmitted({ email: data.email, applicationId: data.applicationId, productName: data.productName || '' });
}

export async function sendApplicationFlaggedForCorrection(data: { email: string; applicationId: number; productName?: string; correctionNotes?: string; [key: string]: any }): Promise<void> {
  await notifications.sendApplicationFlaggedForCorrection({
    email: data.email,
    applicationId: data.applicationId,
    productName: data.productName || '',
    ...(data.correctionNotes ? { correctionNotes: data.correctionNotes } : {}),
  });
}

export async function sendApplicationUnderReview(data: { email: string; applicationId: number; productName?: string; [key: string]: any }): Promise<void> {
  await notifications.sendApplicationUnderReview({ email: data.email, applicationId: data.applicationId, productName: data.productName || '' });
}

export async function sendApplicationCompleted(data: { email: string; applicationId: number; productName?: string; [key: string]: any }): Promise<void> {
  await notifications.sendApplicationCompleted({ email: data.email, applicationId: data.applicationId, productName: data.productName || '' });
}

export async function sendOfferMade(data: {
  email: string;
  applicationId: number;
  approvedAmount?: string;
  interestRate?: string;
  loanTerm?: string;
  monthlyPayment?: string;
  expiresAt?: string;
  productName?: string;
  [key: string]: any;
}): Promise<void> {
  await notifications.sendOfferMade({
    email: data.email,
    applicationId: data.applicationId,
    productName: data.productName || '',
    ...(data.approvedAmount ? { approvedAmount: data.approvedAmount } : {}),
    ...(data.interestRate ? { interestRate: data.interestRate } : {}),
    ...(data.loanTerm ? { loanTerm: data.loanTerm } : {}),
    ...(data.monthlyPayment ? { monthlyPayment: data.monthlyPayment } : {}),
    ...(data.expiresAt ? { expiresAt: data.expiresAt } : {}),
  });
}

export async function sendOfferAccepted(data: any): Promise<void> {
  await notifications.sendOfferAccepted({
    email: data.email,
    applicationId: data.applicationId,
    productName: data.productName || '',
    ...(data.approvedAmount ? { approvedAmount: data.approvedAmount } : {}),
    ...(data.interestRate ? { interestRate: data.interestRate } : {}),
    ...(data.loanTerm ? { loanTerm: data.loanTerm } : {}),
    ...(data.monthlyPayment ? { monthlyPayment: data.monthlyPayment } : {}),
  });
}

export async function sendOfferDeclined(data: any): Promise<void> {
  await notifications.sendOfferDeclined({ email: data.email, applicationId: data.applicationId, productName: data.productName || '' });
}

export async function sendOfferExpired(data: any): Promise<void> {
  await notifications.sendOfferExpired({ email: data.email, applicationId: data.applicationId, productName: data.productName || '' });
}

export async function sendOfferExpiredAgent(data: any): Promise<void> {
  await notifications.sendOfferExpiredAgent({ email: data.email, applicationId: data.applicationId, productName: data.productName || '' });
}

export async function sendApplicationProcessing(data: any): Promise<void> {
  await notifications.sendApplicationProcessing({
    email: data.email,
    applicationId: data.applicationId,
    productName: data.productName || '',
    ...(data.approvedAmount ? { approvedAmount: data.approvedAmount } : {}),
  });
}

export async function sendKycValidationFailedEmail(data: { email: string; kycSessionId: number; mismatches: Array<{ field: string; extracted: string; declared: string }>; [key: string]: any }): Promise<void> {
  await notifications.sendKycValidationFailed({ email: data.email, kycSessionId: data.kycSessionId, mismatches: data.mismatches });
}

export async function sendAccountRestoration(data: { email: string; setupUrl: string; [key: string]: any }): Promise<void> {
  await notifications.sendAccountRestoration({ email: data.email, setupUrl: data.setupUrl });
}

export { sendCustomEmail } from './notificationsService';
