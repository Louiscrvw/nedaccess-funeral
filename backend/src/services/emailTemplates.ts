import Handlebars from 'handlebars';
import fs from 'fs';
import path from 'path';
import { config } from '../config/config';

// Dynamic content helper functions
export function getEmailContext(userType?: 'customer' | 'admin' | 'partner', productType?: string) {
  const contexts = {
    customer: {
      emailType: 'CUSTOMER NOTIFICATION',
      brandName: 'NedAccess',
      footerText: 'Powered by Nedbank Namibia'
    },
    admin: {
      emailType: 'ADMIN NOTIFICATION',
      brandName: 'NedAccess Admin',
      footerText: 'Nedbank Internal System'
    },
    partner: {
      emailType: 'PARTNER NOTIFICATION',
      brandName: 'NedAccess Partner',
      footerText: 'Nedbank Partner Portal'
    }
  };

  const baseContext = contexts[userType || 'customer'];
  
  // Customize based on product type
  if (productType) {
    const productBrands: Record<string, string> = {
      'personal-loan': 'Personal Loan Portal',
      'mortgage': 'Mortgage Solutions',
      'credit-card': 'Credit Card Services',
      'business-loan': 'Business Banking'
    };
    
    if (productBrands[productType]) {
      baseContext.brandName = productBrands[productType];
    }
  }

  return baseContext;
}

// Template cache
const templateCache = new Map<string, HandlebarsTemplateDelegate>();

function loadTemplate(templateName: string): HandlebarsTemplateDelegate {
  if (templateCache.has(templateName)) {
    return templateCache.get(templateName)!;
  }

  const templatePath = path.join(__dirname, 'emailservices', 'emails', `${templateName}.hbs`);
  const layoutPath = path.join(__dirname, 'emailservices', 'template.hbs');
  
  try {
    const contentTemplate = fs.readFileSync(templatePath, 'utf8');
    const layoutTemplate = fs.readFileSync(layoutPath, 'utf8');
    
    // Compile layout template
    const layoutCompiled = Handlebars.compile(layoutTemplate);
    
    // Create a wrapper that injects content into layout
    const compiled = (data: any) => {
      const content = Handlebars.compile(contentTemplate)(data);
      return layoutCompiled({ ...data, body: content });
    };
    
    templateCache.set(templateName, compiled);
    
    return compiled;
  } catch (error) {
    console.error(`Failed to load template ${templateName}:`, error);
    throw new Error(`Template ${templateName} not found`);
  }
}

export interface EmailVerificationData {
  email: string;
  verificationUrl: string;
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export interface PasswordResetData {
  email: string;
  resetUrl: string;
  temporaryPassword?: string;
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export interface ApplicationApprovedData {
  email: string;
  applicationId: number;
  productName: string;
  adminNotes?: string;
  frontendUrl?: string;
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export interface ApplicationRejectedData {
  email: string;
  applicationId: number;
  productName: string;
  rejectionReason: string;
  frontendUrl?: string;
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export interface KycPassedData {
  email: string;
  kycSessionId: number;
  frontendUrl?: string;
  emailType?: string;
  brandName?: string;
  footerText?: string;
  agentVerified?: boolean;
  agentName?: string;
  agentId?: string;
}

export interface KycFailedData {
  email: string;
  kycSessionId: number;
  reason?: string;
  frontendUrl?: string;
  canRetry?: boolean;
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export interface KycValidationFailedData {
  email: string;
  kycSessionId: number;
  mismatches: Array<{ field: string; extracted: string; declared: string }>;
  frontendUrl?: string;
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export interface NewApplicationAdminData {
  adminEmails: string[];
  applicationId: number;
  userEmail: string;
  productName: string;
  frontendUrl?: string;
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export interface AccountLockoutData {
  email: string;
  lockoutExpiresAt: Date;
  ipAddress: string;
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export interface OtpVerificationData {
  email: string;
  otp: string;
  expiryMinutes: number;
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export async function renderEmailVerification(data: EmailVerificationData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('verify-email-content');
  const html = template({ 
    verificationUrl: data.verificationUrl,
    frontendUrl: config.urls.frontend || config.urls.nextPublicApi,
    emailType: data.emailType || 'ACCOUNT VERIFICATION',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia'
  });
  
  return {
    subject: 'Verify Your Email Address - NedAccess',
    html,
    text: `Please verify your email address by clicking this link: ${data.verificationUrl}`
  };
}

export async function renderPasswordReset(data: PasswordResetData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('password-reset-content');
  const html = template({ 
    resetUrl: data.resetUrl,
    temporaryPassword: data.temporaryPassword,
    hasTemporaryPassword: !!data.temporaryPassword,
    frontendUrl: config.urls.frontend || config.urls.nextPublicApi,
    emailType: data.emailType || 'SECURITY NOTIFICATION',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia'
  });
  
  const textMessage = data.temporaryPassword
    ? `Your password has been reset by an administrator.\n\nTemporary Password: ${data.temporaryPassword}\n\n⚠️ You will be required to change this password when you log in.\n\nTo log in:\n1. Go to the login page\n2. Enter your email and the temporary password above\n3. You will be prompted to create a new password\n\nIf you did not expect this password reset, please contact support immediately.`
    : `Reset your password by clicking this link: ${data.resetUrl}`;
  
  return {
    subject: data.temporaryPassword ? 'Your Password Has Been Reset - NedAccess' : 'Reset Your Password - NedAccess',
    html,
    text: textMessage
  };
}

export async function renderApplicationApproved(data: ApplicationApprovedData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('application-approved-content');
  const html = template({ 
    productName: data.productName,
    applicationId: data.applicationId,
    adminNotes: data.adminNotes,
    frontendUrl: data.frontendUrl || config.urls.frontend || config.urls.nextPublicApi,
    emailType: data.emailType || 'APPLICATION UPDATE',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia'
  });
  
  return {
    subject: `Loan Application Approved - ${data.productName}`,
    html,
    text: `Your loan application for ${data.productName} has been approved.`
  };
}

export async function renderApplicationRejected(data: ApplicationRejectedData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('application-rejected-content');
  const html = template({ 
    productName: data.productName,
    applicationId: data.applicationId,
    rejectionReason: data.rejectionReason,
    frontendUrl: data.frontendUrl || config.urls.frontend || config.urls.nextPublicApi,
    emailType: data.emailType || 'APPLICATION UPDATE',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia'
  });
  
  return {
    subject: `Loan Application Update Required - ${data.productName}`,
    html,
    text: `Your loan application for ${data.productName} requires attention: ${data.rejectionReason}`
  };
}

export async function renderKycPassed(data: KycPassedData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('kyc-passed-content');
  const html = template({ 
    kycSessionId: data.kycSessionId,
    completionDate: new Date().toLocaleDateString(),
    validityDays: config.kyc.validityDays || 90,
    frontendUrl: data.frontendUrl || config.urls.frontend || config.urls.nextPublicApi,
    emailType: data.emailType || 'KYC VERIFICATION',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia',
    agentVerified: data.agentVerified || false,
    agentName: data.agentName || 'Nedbank Agent',
    agentId: data.agentId || 'Unknown'
  });
  
  const subject = data.agentVerified 
    ? 'KYC Verification Completed by Agent'
    : 'KYC Verification Completed Successfully';
  
  const text = data.agentVerified
    ? 'Your KYC verification has been completed by a Nedbank agent. You can now proceed with your loan application.'
    : 'Your KYC verification has been completed successfully. You can now proceed with your loan application.';
  
  return {
    subject,
    html,
    text
  };
}

export async function renderKycFailed(data: KycFailedData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('kyc-failed-content');
  const html = template({
    kycSessionId: data.kycSessionId,
    reason: data.reason || 'Verification could not be completed',
    canRetry: data.canRetry !== false,
    retryUrl: `${data.frontendUrl || config.urls.frontend || config.urls.nextPublicApi}/kyc`,
    emailType: data.emailType || 'KYC VERIFICATION',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia'
  });
  
  return {
    subject: 'KYC Verification Failed',
    html,
    text: `Your KYC verification (Session ${data.kycSessionId}) failed. Reason: ${data.reason || 'Verification could not be completed'}`
  };
}

export async function renderKycValidationFailed(data: KycValidationFailedData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('kyc-validation-failed');
  const html = template({
    kycSessionId: data.kycSessionId,
    mismatches: data.mismatches,
    frontendUrl: data.frontendUrl || config.urls.frontend || config.urls.nextPublicApi,
    emailType: data.emailType || 'KYC VERIFICATION',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia'
  });
  
  const mismatchText = data.mismatches
    .map(m => `${m.field}: declared "${m.declared}" but document shows "${m.extracted}"`)
    .join('; ');
  
  return {
    subject: 'KYC Verification Failed - Data Mismatch',
    html,
    text: `Your KYC verification (Session ${data.kycSessionId}) failed due to data mismatches. ${mismatchText}. Please verify your information and try again.`
  };
}

export async function renderNewApplicationAdmin(data: NewApplicationAdminData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('new-application-admin-content');
  const html = template({ 
    productName: data.productName,
    applicationId: data.applicationId,
    submissionDate: new Date().toLocaleDateString(),
    userEmail: data.userEmail,
    frontendUrl: data.frontendUrl || config.urls.frontend || config.urls.nextPublicApi,
    emailType: data.emailType || 'ADMIN NOTIFICATION',
    brandName: data.brandName || 'VerifyToday',
    footerText: data.footerText || 'Powered by Nedbank Namibia'
  });
  
  return {
    subject: `New Loan Application Submitted - ${data.productName}`,
    html,
    text: `A new loan application for ${data.productName} has been submitted by ${data.userEmail} and requires review.`
  };
}

export async function renderAccountLockout(data: AccountLockoutData): Promise<{ subject: string; html: string; text: string }> {
  const lockoutMinutes = Math.ceil((data.lockoutExpiresAt.getTime() - Date.now()) / (60 * 1000));
  
  // Simple HTML email (no template file needed for security alerts)
  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Account Temporarily Locked</title>
    </head>
    <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
      <div style="background-color: #fff3cd; border-left: 4px solid #ffc107; padding: 15px; margin-bottom: 20px;">
        <h2 style="color: #856404; margin: 0 0 10px 0;">⚠️ Account Temporarily Locked</h2>
      </div>
      
      <p>Hello,</p>
      
      <p>Your account has been temporarily locked due to multiple failed login attempts.</p>
      
      <div style="background-color: #f8f9fa; border: 1px solid #dee2e6; border-radius: 4px; padding: 15px; margin: 20px 0;">
        <p style="margin: 5px 0;"><strong>Lock Duration:</strong> ${lockoutMinutes} minutes</p>
        <p style="margin: 5px 0;"><strong>Unlock Time:</strong> ${data.lockoutExpiresAt.toLocaleString()}</p>
        <p style="margin: 5px 0;"><strong>IP Address:</strong> ${data.ipAddress}</p>
      </div>
      
      <h3 style="color: #dc3545;">Why was my account locked?</h3>
      <p>After 5 unsuccessful login attempts within 15 minutes, we temporarily lock accounts to protect against unauthorized access.</p>
      
      <h3 style="color: #28a745;">What should I do?</h3>
      <ul>
        <li>Wait ${lockoutMinutes} minutes for the lockout to expire automatically</li>
        <li>Make sure you're using the correct password</li>
        <li>If you forgot your password, use the "Forgot Password" link on the login page</li>
        <li>If you didn't attempt to log in, contact support immediately</li>
      </ul>
      
      <div style="background-color: #fff3cd; border-left: 4px solid #ffc107; padding: 15px; margin: 20px 0;">
        <p style="margin: 0;"><strong>⚠️ Security Tip:</strong> If this wasn't you, someone may be trying to access your account. We recommend changing your password immediately after the lockout expires.</p>
      </div>
      
      <p style="color: #6c757d; font-size: 12px; margin-top: 30px; padding-top: 20px; border-top: 1px solid #dee2e6;">
        This is an automated security notification from ${data.brandName || 'NedAccess'}.<br>
        ${data.footerText || 'Powered by Nedbank Namibia'}
      </p>
    </body>
    </html>
  `;
  
  const text = `
Account Temporarily Locked

Your account has been temporarily locked due to multiple failed login attempts.

Lock Duration: ${lockoutMinutes} minutes
Unlock Time: ${data.lockoutExpiresAt.toLocaleString()}
IP Address: ${data.ipAddress}

Why was my account locked?
After 5 unsuccessful login attempts within 15 minutes, we temporarily lock accounts to protect against unauthorized access.

What should I do?
- Wait ${lockoutMinutes} minutes for the lockout to expire automatically
- Make sure you're using the correct password
- If you forgot your password, use the "Forgot Password" link on the login page
- If you didn't attempt to log in, contact support immediately

Security Tip: If this wasn't you, someone may be trying to access your account. We recommend changing your password immediately after the lockout expires.
  `;
  
  return {
    subject: '⚠️ Account Temporarily Locked - Security Alert',
    html,
    text
  };
}

export async function renderOtpVerification(data: OtpVerificationData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('otp-verification-content');
  const html = template({
    otp: data.otp,
    expiryMinutes: data.expiryMinutes,
    emailType: data.emailType || 'SECURITY VERIFICATION',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia'
  });
  
  const text = `
Your Verification Code

Hello,

We noticed you haven't logged in for a while. For your security, please enter the following verification code to complete your login:

${data.otp}

This code expires in ${data.expiryMinutes} minutes.

If you didn't try to log in, please ignore this email and consider changing your password.
  `;
  
  return {
    subject: `${data.otp} - Your NedAccess Verification Code`,
    html,
    text
  };
}

export interface AccountExistsData {
  email: string;
  loginUrl: string;
  resetPasswordUrl: string;
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

/**
 * Email sent when someone tries to register with an email that already exists.
 * SECURITY: This email is sent privately to the existing user to prevent enumeration.
 */
export async function renderAccountExists(data: AccountExistsData): Promise<{ subject: string; html: string; text: string }> {
  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Account Registration Attempt</title>
    </head>
    <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
      <div style="background-color: #d1ecf1; border-left: 4px solid #17a2b8; padding: 15px; margin-bottom: 20px;">
        <h2 style="color: #0c5460; margin: 0 0 10px 0;">Account Registration Attempt</h2>
      </div>
      
      <p>Hello,</p>
      
      <p>Someone tried to create a new account using your email address (<strong>${data.email}</strong>), but you already have an account with us.</p>
      
      <h3 style="color: #17a2b8;">Was this you?</h3>
      
      <p>If you were trying to register:</p>
      <ul>
        <li>You don't need to create a new account</li>
        <li><a href="${data.loginUrl}" style="color: #0d6efd;">Log in to your existing account</a></li>
        <li>If you forgot your password, <a href="${data.resetPasswordUrl}" style="color: #0d6efd;">reset it here</a></li>
      </ul>
      
      <div style="background-color: #f8d7da; border-left: 4px solid #dc3545; padding: 15px; margin: 20px 0;">
        <p style="margin: 0;"><strong>🔒 Wasn't you?</strong><br>
        No need to worry - your account remains secure. The person who attempted this registration <strong>cannot access your account</strong>. However, if you're concerned, you can change your password as a precaution.</p>
      </div>
      
      <p style="color: #6c757d; font-size: 12px; margin-top: 30px; padding-top: 20px; border-top: 1px solid #dee2e6;">
        This is an automated security notification from ${data.brandName || 'NedAccess'}.<br>
        ${data.footerText || 'Powered by Nedbank Namibia'}
      </p>
    </body>
    </html>
  `;
  
  const text = `
Account Registration Attempt

Hello,

Someone tried to create a new account using your email address (${data.email}), but you already have an account with us.

Was this you?

If you were trying to register:
- You don't need to create a new account
- Log in to your existing account at: ${data.loginUrl}
- If you forgot your password, reset it at: ${data.resetPasswordUrl}

Wasn't you?
No need to worry - your account remains secure. The person who attempted this registration cannot access your account.

This is an automated security notification from ${data.brandName || 'NedAccess'}.
  `;
  
  return {
    subject: 'Account Registration Attempt - Action May Be Required',
    html,
    text
  };
}

export interface CreditLifeLeadData {
  // Customer details
  firstName: string;
  surname: string;
  dateOfBirth: string;
  email: string;
  cellPhone: string;
  
  // Loan details
  productName: string;
  loanValue: number;
  loanTerm: number;
  applicationId: number;
  acceptedAt: Date;
  
  // Email branding (optional)
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export async function renderCreditLifeLead(data: CreditLifeLeadData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('credit-life-lead-content');
  
  // Format loan value as N$ (Namibian Dollar)
  const formattedLoanValue = `N$${data.loanValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  
  const html = template({ 
    firstName: data.firstName,
    surname: data.surname,
    dateOfBirth: data.dateOfBirth,
    email: data.email,
    cellPhone: data.cellPhone,
    productName: data.productName,
    loanValue: formattedLoanValue,
    loanTerm: data.loanTerm,
    applicationId: data.applicationId,
    acceptedAt: data.acceptedAt.toLocaleString('en-NA', { dateStyle: 'medium', timeStyle: 'short' }),
    emailType: data.emailType || 'CREDIT LIFE LEAD',
    brandName: data.brandName || 'NedAccess - Credit Life Team',
    footerText: data.footerText || 'Nedbank Credit Life Insurance Division'
  });
  
  return {
    subject: `New Credit Life Lead - ${data.firstName} ${data.surname} (Loan: ${formattedLoanValue})`,
    html,
    text: `New credit life insurance lead: ${data.firstName} ${data.surname}, DOB: ${data.dateOfBirth}, Loan: ${formattedLoanValue} for ${data.loanTerm} months. Contact: ${data.email}, ${data.cellPhone}`
  };
}

// ============================================================================
// Workflow Transition Email Templates
// ============================================================================

export interface ApplicationSubmittedData {
  email: string;
  applicationId: number;
  productName: string;
  submittedAt: string;
  frontendUrl?: string;
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export async function renderApplicationSubmitted(data: ApplicationSubmittedData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('application-submitted-content');
  
  const html = template({
    applicationId: data.applicationId,
    productName: data.productName,
    submittedAt: data.submittedAt,
    frontendUrl: data.frontendUrl || 'https://nedaccess.today-ww.net',
    emailType: data.emailType || 'APPLICATION STATUS UPDATE',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia'
  });
  
  return {
    subject: `Application Received - ${data.productName} (#${data.applicationId})`,
    html,
    text: `Your application for ${data.productName} (ID: ${data.applicationId}) has been submitted successfully and is now being processed.`
  };
}

export interface ApplicationUnderReviewData {
  email: string;
  applicationId: number;
  productName: string;
  frontendUrl?: string;
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export async function renderApplicationUnderReview(data: ApplicationUnderReviewData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('application-under-review-content');
  
  const html = template({
    applicationId: data.applicationId,
    productName: data.productName,
    frontendUrl: data.frontendUrl || 'https://nedaccess.today-ww.net',
    emailType: data.emailType || 'APPLICATION STATUS UPDATE',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia'
  });
  
  return {
    subject: `Application Under Review - ${data.productName} (#${data.applicationId})`,
    html,
    text: `Your application for ${data.productName} (ID: ${data.applicationId}) is now under review by our team.`
  };
}

export interface ApplicationCompletedData {
  email: string;
  applicationId: number;
  productName: string;
  adminNotes?: string;
  frontendUrl?: string;
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export async function renderApplicationCompleted(data: ApplicationCompletedData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('application-completed-content');
  
  const html = template({
    applicationId: data.applicationId,
    productName: data.productName,
    adminNotes: data.adminNotes,
    frontendUrl: data.frontendUrl || 'https://nedaccess.today-ww.net',
    emailType: data.emailType || 'APPLICATION STATUS UPDATE',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia'
  });
  
  return {
    subject: `Application Completed - ${data.productName} (#${data.applicationId})`,
    html,
    text: `Your application for ${data.productName} (ID: ${data.applicationId}) has been completed successfully.`
  };
}

export interface OfferMadeData {
  email: string;
  applicationId: number;
  productName: string;
  
  // Structured offer fields (replaces plain offerDetails)
  approvedAmount?: string;      // e.g., "N$ 50,000"
  interestRate?: string;         // e.g., "11.5"
  loanTerm?: string;             // e.g., "24"
  monthlyPayment?: string;       // e.g., "N$ 2,450"
  expiresAt?: string;            // e.g., "31 December 2025"
  
  frontendUrl?: string;
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export interface OfferAcceptedData {
  email: string;
  applicationId: number;
  productName: string;
  approvedAmount?: string;
  interestRate?: string;
  loanTerm?: string;
  monthlyPayment?: string;
  frontendUrl?: string;
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export interface OfferDeclinedData {
  email: string;
  applicationId: number;
  productName: string;
  frontendUrl?: string;
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export async function renderOfferMade(data: OfferMadeData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('offer-made-content');
  
  const html = template({
    applicationId: data.applicationId,
    productName: data.productName,
    approvedAmount: data.approvedAmount,
    interestRate: data.interestRate,
    loanTerm: data.loanTerm,
    monthlyPayment: data.monthlyPayment,
    expiresAt: data.expiresAt,
    frontendUrl: data.frontendUrl || 'https://nedaccess.today-ww.net',
    emailType: data.emailType || 'APPLICATION STATUS UPDATE',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia'
  });
  
  const textSummary = [
    data.approvedAmount && `Approved Amount: ${data.approvedAmount}`,
    data.interestRate && `Interest Rate: ${data.interestRate}% per annum`,
    data.loanTerm && `Loan Term: ${data.loanTerm} months`,
    data.monthlyPayment && `Monthly Payment: ${data.monthlyPayment}`,
    data.expiresAt && `Expires: ${data.expiresAt}`
  ].filter(Boolean).join('\n');
  
  return {
    subject: `You Have an Offer! - ${data.productName} (#${data.applicationId})`,
    html,
    text: `You have received an offer for your ${data.productName} application (ID: ${data.applicationId}).\n\n${textSummary}\n\nPlease log in to review and respond to this offer.`
  };
}

export async function renderOfferAccepted(data: OfferAcceptedData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('offer-accepted-content');
  
  const html = template({
    applicationId: data.applicationId,
    productName: data.productName,
    approvedAmount: data.approvedAmount,
    interestRate: data.interestRate,
    loanTerm: data.loanTerm,
    monthlyPayment: data.monthlyPayment,
    frontendUrl: data.frontendUrl || 'https://nedaccess.today-ww.net',
    emailType: data.emailType || 'OFFER ACCEPTED',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia'
  });
  
  return {
    subject: `Offer Accepted - ${data.productName} (#${data.applicationId})`,
    html,
    text: `Congratulations! Your offer for ${data.productName} application (ID: ${data.applicationId}) has been accepted. We will contact you with next steps.`
  };
}

export async function renderOfferDeclined(data: OfferDeclinedData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('offer-declined-content');
  
  const html = template({
    applicationId: data.applicationId,
    productName: data.productName,
    frontendUrl: data.frontendUrl || 'https://nedaccess.today-ww.net',
    emailType: data.emailType || 'OFFER DECLINED',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia'
  });
  
  return {
    subject: `Offer Declined - ${data.productName} (#${data.applicationId})`,
    html,
    text: `Thank you for considering our offer for ${data.productName} application (ID: ${data.applicationId}). We value your time and hope to serve you in the future.`
  };
}