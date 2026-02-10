import { env } from '../config/env';
import crypto from 'crypto';
import { sendMail } from './mailer';
import { 
  renderEmailVerification, 
  renderPasswordReset, 
  renderApplicationApproved, 
  renderApplicationRejected, 
  renderKycPassed, 
  renderKycFailed,
  renderKycValidationFailed, 
  renderNewApplicationAdmin, 
  renderAccountLockout, 
  renderAccountExists,
  renderApplicationSubmitted,
  renderApplicationUnderReview,
  renderApplicationCompleted,
  renderOfferMade,
  renderOfferAccepted,
  renderOfferDeclined,
  renderApplicationProcessing,
  renderOtpVerification,
  renderAccountRestoration,
  type EmailVerificationData, 
  type PasswordResetData, 
  type ApplicationApprovedData, 
  type ApplicationRejectedData, 
  type KycPassedData, 
  type KycFailedData,
  type KycValidationFailedData, 
  type NewApplicationAdminData, 
  type AccountLockoutData, 
  type AccountExistsData,
  type ApplicationSubmittedData,
  type ApplicationUnderReviewData,
  type ApplicationCompletedData,
  type OfferMadeData,
  type OtpVerificationData,
  type AccountRestorationData
} from './emailTemplates';
import { config } from '../config/config';

export interface EmailTemplate {
  subject: string;
  text: string;
  html: string;
}

/**
 * Send email verification email to user
 */
export async function sendEmailVerification(data: EmailVerificationData): Promise<void> {
  const template = await renderEmailVerification(data);
  
  await sendMail({
    to: data.email,
    subject: template.subject,
    text: template.text,
    html: template.html,
    from: config.email.sendgrid.fromEmail || env.EMAIL_FROM_ADDRESS,
  });
}

/**
 * Send password reset email
 */
export async function sendPasswordReset(data: PasswordResetData): Promise<void> {
  const template = await renderPasswordReset(data);
  
  await sendMail({
    to: data.email,
    subject: template.subject,
    text: template.text,
    html: template.html,
    from: config.email.sendgrid.fromEmail || env.EMAIL_FROM_ADDRESS,
  });
}

/**
 * Send application approved notification
 */
export async function sendApplicationApproved(data: ApplicationApprovedData): Promise<void> {
  const template = await renderApplicationApproved(data);
  
  await sendMail({
    to: data.email,
    subject: template.subject,
    text: template.text,
    html: template.html,
    from: config.email.sendgrid.fromEmail || env.EMAIL_FROM_ADDRESS,
  });
}

/**
 * Send application rejected notification
 */
export async function sendApplicationRejected(data: ApplicationRejectedData): Promise<void> {
  const template = await renderApplicationRejected(data);
  
  await sendMail({
    to: data.email,
    subject: template.subject,
    text: template.text,
    html: template.html,
    from: config.email.sendgrid.fromEmail || env.EMAIL_FROM_ADDRESS,
  });
}

/**
 * Send KYC passed notification
 */
export async function sendKycPassed(data: KycPassedData): Promise<void> {
  const template = await renderKycPassed(data);
  
  await sendMail({
    to: data.email,
    subject: template.subject,
    text: template.text,
    html: template.html,
    from: config.email.sendgrid.fromEmail || env.EMAIL_FROM_ADDRESS,
  });
}

/**
 * Send KYC completion email (success or failure)
 * Used by async job processor to notify users of verification results
 */
export async function sendKycCompletionEmail(data: {
  email: string;
  kycSessionId: number;
  status: string;
  passed: boolean;
  reason?: string;
}): Promise<void> {
  if (data.passed) {
    const template = await renderKycPassed({
      email: data.email,
      kycSessionId: data.kycSessionId,
      frontendUrl: config.urls.frontend
    });
    
    await sendMail({
      to: data.email,
      subject: template.subject,
      text: template.text,
      html: template.html,
      from: config.email.sendgrid.fromEmail || env.EMAIL_FROM_ADDRESS,
    });
  } else {
    const template = await renderKycFailed({
      email: data.email,
      kycSessionId: data.kycSessionId,
      ...(data.reason && { reason: data.reason }),
      frontendUrl: config.urls.frontend,
      canRetry: true
    });
    
    await sendMail({
      to: data.email,
      subject: template.subject,
      text: template.text,
      html: template.html,
      from: config.email.sendgrid.fromEmail || env.EMAIL_FROM_ADDRESS,
    });
  }
}

/**
 * Send new application notification to admins
 */
export async function sendNewApplicationAdmin(data: NewApplicationAdminData): Promise<void> {
  const template = await renderNewApplicationAdmin(data);
  
  // Send to all admin emails
  for (const adminEmail of data.adminEmails) {
    await sendMail({
      to: adminEmail,
      subject: template.subject,
      text: template.text,
      html: template.html,
      from: config.email.sendgrid.fromEmail || env.EMAIL_FROM_ADDRESS,
    });
  }
}

/**
 * Generate a secure verification token
 */
export function generateVerificationToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Generate verification URL
 */
export function generateVerificationUrl(token: string, baseUrl?: string): string {
  const base = baseUrl || env.FRONTEND_ORIGIN || 'http://localhost:3000';
  return `${base}/verify-email?token=${token}`;
}

/**
 * Generate password reset URL
 */
export function generatePasswordResetUrl(token: string, baseUrl?: string): string {
  const base = baseUrl || config.urls.frontend || config.urls.nextPublicApi || env.FRONTEND_ORIGIN || 'http://localhost:3000';
  return `${base}/reset-password?token=${token}`;
}

/**
 * Send account lockout notification email
 */
export async function sendAccountLockoutEmail(data: AccountLockoutData): Promise<void> {
  const template = await renderAccountLockout(data);
  
  await sendMail({
    to: data.email,
    subject: template.subject,
    text: template.text,
    html: template.html,
    from: config.email.sendgrid.fromEmail || env.EMAIL_FROM_ADDRESS,
  });
}

/**
 * Send notification when someone tries to register with an email that already exists.
 * SECURITY: This prevents email enumeration by returning the same response to the registrant
 * while privately notifying the account owner.
 */
export async function sendAccountExistsEmail(data: AccountExistsData): Promise<void> {
  const template = await renderAccountExists(data);
  
  await sendMail({
    to: data.email,
    subject: template.subject,
    text: template.text,
    html: template.html,
    from: config.email.sendgrid.fromEmail || env.EMAIL_FROM_ADDRESS,
  });
}

/**
 * Send OTP verification code email
 */
export async function sendOtpVerification(data: OtpVerificationData): Promise<void> {
  const template = await renderOtpVerification(data);
  
  await sendMail({
    to: data.email,
    subject: template.subject,
    text: template.text,
    html: template.html,
    from: config.email.sendgrid.fromEmail || env.EMAIL_FROM_ADDRESS,
  });
}

/**
 * Send SFTP export failure notification email
 */
export interface SftpExportFailureData {
  to: string;
  exportId: string;
  applicationId: string;
  productKey: string;
  errorMessage: string;
  attemptCount: number;
  lastAttemptAt: Date;
}

export async function sendSftpExportFailureEmail(data: SftpExportFailureData): Promise<void> {
  const adminUrl = env.BACKEND_URL || config.urls.backend || 'http://localhost:3000';
  
  const subject = `SFTP Export Failed - Application ${data.applicationId}`;
  
  const text = `
SFTP Export Failed

Application #${data.applicationId} failed to export to SFTP after ${data.attemptCount} attempts.

Details:
- Export ID: ${data.exportId}
- Product: ${data.productKey}
- Error: ${data.errorMessage}
- Last Attempt: ${data.lastAttemptAt}

View Details: ${adminUrl}/admin/sftp-exports/${data.exportId}

Please review the failed export and retry manually if needed.
  `.trim();

  const html = `
<!DOCTYPE html>
<html>
<head>
  <style>
    body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
    .container { max-width: 600px; margin: 0 auto; padding: 20px; }
    .header { background-color: #dc3545; color: white; padding: 20px; text-align: center; }
    .content { background-color: #f8f9fa; padding: 20px; margin: 20px 0; border-radius: 5px; }
    .detail { margin: 10px 0; }
    .label { font-weight: bold; color: #666; }
    .button { display: inline-block; padding: 10px 20px; background-color: #007bff; color: white; text-decoration: none; border-radius: 5px; margin-top: 20px; }
    .error { background-color: #fff3cd; border-left: 4px solid #ffc107; padding: 10px; margin: 10px 0; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h2>SFTP Export Failed</h2>
    </div>
    <div class="content">
      <p>Application <strong>#${data.applicationId}</strong> failed to export to SFTP after <strong>${data.attemptCount}</strong> attempts.</p>
      
      <div class="detail">
        <span class="label">Export ID:</span> ${data.exportId}
      </div>
      <div class="detail">
        <span class="label">Product:</span> ${data.productKey}
      </div>
      <div class="detail">
        <span class="label">Last Attempt:</span> ${data.lastAttemptAt}
      </div>
      
      <div class="error">
        <strong>Error:</strong> ${data.errorMessage}
      </div>
      
      <a href="${adminUrl}/admin/sftp-exports/${data.exportId}" class="button">View Details</a>
    </div>
    <p style="color: #666; font-size: 12px; text-align: center;">
      Please review the failed export and retry manually if needed.
    </p>
  </div>
</body>
</html>
  `.trim();

  await sendMail({
    to: data.to,
    subject,
    text,
    html,
    from: config.email.sendgrid.fromEmail || env.EMAIL_FROM_ADDRESS,
  });
}

// ============================================================================
// Workflow Transition Email Functions
// ============================================================================

/**
 * Send application submitted notification
 */
export async function sendApplicationSubmitted(data: ApplicationSubmittedData): Promise<void> {
  const template = await renderApplicationSubmitted(data);
  
  await sendMail({
    to: data.email,
    subject: template.subject,
    text: template.text,
    html: template.html,
    from: config.email.sendgrid.fromEmail || env.EMAIL_FROM_ADDRESS,
  });
}

/**
 * Send application under review notification
 */
export async function sendApplicationUnderReview(data: ApplicationUnderReviewData): Promise<void> {
  const template = await renderApplicationUnderReview(data);
  
  await sendMail({
    to: data.email,
    subject: template.subject,
    text: template.text,
    html: template.html,
    from: config.email.sendgrid.fromEmail || env.EMAIL_FROM_ADDRESS,
  });
}

/**
 * Send application completed notification
 */
export async function sendApplicationCompleted(data: ApplicationCompletedData): Promise<void> {
  const template = await renderApplicationCompleted(data);
  
  await sendMail({
    to: data.email,
    subject: template.subject,
    text: template.text,
    html: template.html,
    from: config.email.sendgrid.fromEmail || env.EMAIL_FROM_ADDRESS,
  });
}

/**
 * Send offer made notification
 */
export async function sendOfferMade(data: OfferMadeData): Promise<void> {
  const template = await renderOfferMade(data);
  
  await sendMail({
    to: data.email,
    subject: template.subject,
    text: template.text,
    html: template.html,
    from: config.email.sendgrid.fromEmail || env.EMAIL_FROM_ADDRESS,
  });
}

/**
 * Send offer accepted notification
 */
export async function sendOfferAccepted(data: any): Promise<void> {
  const template = await renderOfferAccepted(data);
  
  await sendMail({
    to: data.email,
    subject: template.subject,
    text: template.text,
    html: template.html,
    from: config.email.sendgrid.fromEmail || env.EMAIL_FROM_ADDRESS,
  });
}

/**
 * Send offer declined notification
 */
export async function sendOfferDeclined(data: any): Promise<void> {
  const template = await renderOfferDeclined(data);
  
  await sendMail({
    to: data.email,
    subject: template.subject,
    text: template.text,
    html: template.html,
    from: config.email.sendgrid.fromEmail || env.EMAIL_FROM_ADDRESS,
  });
}

/**
 * Send application processing notification
 */
export async function sendApplicationProcessing(data: any): Promise<void> {
  const template = await renderApplicationProcessing(data);
  
  await sendMail({
    to: data.email,
    subject: template.subject,
    text: template.text,
    html: template.html,
    from: config.email.sendgrid.fromEmail || env.EMAIL_FROM_ADDRESS,
  });
}

/**
 * Send KYC validation failed email when extracted data doesn't match declared data
 */
export async function sendKycValidationFailedEmail(data: KycValidationFailedData): Promise<void> {
  const template = await renderKycValidationFailed(data);
  
  await sendMail({
    to: data.email,
    subject: template.subject,
    text: template.text,
    html: template.html,
    from: config.email.sendgrid.fromEmail || env.EMAIL_FROM_ADDRESS,
  });
}

/**
 * Send account restoration email with password setup link
 */
export async function sendAccountRestoration(data: AccountRestorationData): Promise<void> {
  const template = await renderAccountRestoration(data);
  
  await sendMail({
    to: data.email,
    subject: template.subject,
    text: template.text,
    html: template.html,
    from: config.email.sendgrid.fromEmail || env.EMAIL_FROM_ADDRESS,
  });
}