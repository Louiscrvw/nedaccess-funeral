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

export interface AccountUnlockedData {
  email: string;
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

export interface DataExportReadyData {
  exportId: string;
  fileSize: string;
  expiresAt: string;
  downloadUrl: string;
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export interface AccountDeletedData {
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
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia'
  });
  
  return {
    subject: `New Application Submitted - ${data.productName}`,
    html,
    text: `A new application for ${data.productName} has been submitted by ${data.userEmail} and requires review.`
  };
}

export async function renderAccountLockout(data: AccountLockoutData): Promise<{ subject: string; html: string; text: string }> {
  const lockoutMinutes = Math.ceil((data.lockoutExpiresAt.getTime() - Date.now()) / (60 * 1000));
  const template = loadTemplate('account-lockout-content');
  const html = template({
    lockoutMinutes,
    lockoutExpiresAt: data.lockoutExpiresAt.toLocaleString(),
    ipAddress: data.ipAddress,
    emailType: data.emailType || 'SECURITY ALERT',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia',
  });

  const text = `
Account Temporarily Locked

Your account has been temporarily locked due to multiple failed login attempts.

Lock Duration: ${lockoutMinutes} minutes
Unlock Time: ${data.lockoutExpiresAt.toLocaleString()}
IP Address: ${data.ipAddress}

After 5 unsuccessful login attempts within 15 minutes, accounts are automatically locked to protect against unauthorised access.

What should I do?
- Wait ${lockoutMinutes} minutes for the lockout to expire automatically
- Make sure you're using the correct password
- If you forgot your password, use the "Forgot Password" link on the login page
- If you didn't attempt to log in, contact support immediately

Security Tip: If this wasn't you, someone may be trying to access your account. We recommend changing your password as soon as the lockout expires.
  `.trim();

  return {
    subject: '⚠️ Account Temporarily Locked - Security Alert',
    html,
    text,
  };
}

export async function renderAccountUnlocked(data: AccountUnlockedData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('account-unlocked-content');
  const html = template({
    emailType: data.emailType || 'SECURITY NOTIFICATION',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia',
  });

  const text = `
Account Unlocked

Your account has been unlocked by an administrator. You can now log in again.

If you did not request this unlock and did not initiate the failed login attempts, someone may have been trying to access your account. We recommend changing your password immediately.
  `.trim();

  return {
    subject: '✅ Account Unlocked',
    html,
    text,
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
  const template = loadTemplate('account-exists-content');
  const html = template({
    email: data.email,
    loginUrl: data.loginUrl,
    resetPasswordUrl: data.resetPasswordUrl,
    emailType: data.emailType || 'SECURITY NOTIFICATION',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia',
  });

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
No need to worry - your account remains secure. The person who attempted this registration cannot access your account. As a precaution, you may wish to change your password.

This is an automated security notification from ${data.brandName || 'NedAccess'}.
  `.trim();

  return {
    subject: 'Account Registration Attempt - Action May Be Required',
    html,
    text,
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
    emailType: data.emailType || 'OFFER REJECTED',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia'
  });
  
  return {
    subject: `Offer Declined - ${data.productName} (#${data.applicationId})`,
    html,
    text: `Thank you for considering our offer for ${data.productName} application (ID: ${data.applicationId}). We value your time and hope to serve you in the future.`
  };
}

export interface OfferExpiredData {
  email: string;
  applicationId: number;
  productName: string;
  frontendUrl?: string;
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export async function renderOfferExpired(data: OfferExpiredData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('offer-expired-content');
  const html = template({
    applicationId: data.applicationId,
    productName: data.productName,
    frontendUrl: data.frontendUrl || 'https://nedaccess.today-ww.net',
    emailType: data.emailType || 'OFFER EXPIRED',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia',
  });
  return {
    subject: `Offer Expired - ${data.productName} (#${data.applicationId})`,
    html,
    text: `Your loan offer for ${data.productName} application (ID: ${data.applicationId}) has expired and this application is now closed. You may submit a new application if you still require the loan.`,
  };
}

export async function renderOfferExpiredAgent(data: OfferExpiredData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('offer-expired-agent-content');
  const html = template({
    applicationId: data.applicationId,
    productName: data.productName,
    frontendUrl: data.frontendUrl || 'https://nedaccess.today-ww.net',
    emailType: data.emailType || 'OFFER EXPIRED',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia',
  });
  return {
    subject: `Offer Expired (Agent) - ${data.productName} (#${data.applicationId})`,
    html,
    text: `A personal loan offer on application (ID: ${data.applicationId}) has expired. The client should submit a new application if they still require the loan.`,
  };
}

type ApplicationProcessingData = {
  email: string;
  applicationId: number;
  productName: string;
  approvedAmount?: string;
  frontendUrl?: string;
  emailType?: string;
  brandName?: string;
  footerText?: string;
};

export async function renderApplicationProcessing(data: ApplicationProcessingData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('application-processing-content');
  
  const html = template({
    applicationId: data.applicationId,
    productName: data.productName,
    approvedAmount: data.approvedAmount,
    frontendUrl: data.frontendUrl || 'https://nedaccess.today-ww.net',
    emailType: data.emailType || 'APPLICATION PROCESSING',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia'
  });
  
  return {
    subject: `Your Loan is Being Processed - ${data.productName} (#${data.applicationId})`,
    html,
    text: `Good news! Your loan application (ID: ${data.applicationId}) has been accepted and is now being processed. We will notify you once the loan has been disbursed to your account.`
  };
}

/**
 * Send income verification flagged email
 * Notifies agent or user when verification fails with specific flags
 */
export async function sendIncomeVerificationFlaggedEmail(params: {
  applicationId: number;
  isAgentApplication: boolean;
  flags: string[];
  declaredIncome: number;
  extractedAverage: number;
  variancePercent: number;
}): Promise<void> {
  const { applicationId, isAgentApplication, flags } = params;
  
  // Get application details
  const { applications: QApps, users: QUsers } = await import('../queries');
  
  const productId = await QApps.getApplicationProductIdOnly(applicationId);
  if (!productId) {
    console.error(`[EMAIL] Cannot send verification flagged email: application ${applicationId} not found`);
    return;
  }
  
  const { sendIncomeVerificationFlagged } = await import('./notificationsService');

  // Get recipient email and name (user or agent)
  let recipientEmail: string;
  let recipientName: string;

  if (isAgentApplication) {
    const agentQuery = await QUsers.getAgentContactByApplicationId(applicationId);
    if (agentQuery.length === 0) {
      console.error(`[EMAIL] Cannot send verification flagged email: agent not found for application ${applicationId}`);
      return;
    }
    recipientEmail = agentQuery[0].email;
    recipientName = [agentQuery[0].first_name, agentQuery[0].last_name].filter(Boolean).join(' ') || recipientEmail;
  } else {
    const userQuery = await QUsers.getUserContactByApplicationId(applicationId);
    if (userQuery.length === 0) {
      console.error(`[EMAIL] Cannot send verification flagged email: user not found for application ${applicationId}`);
      return;
    }
    recipientEmail = userQuery[0].email;
    recipientName = [userQuery[0].first_name, userQuery[0].last_name].filter(Boolean).join(' ') || recipientEmail;
  }

  const flagsList = flags.map(f => `- ${f}`).join('\n');

  await sendIncomeVerificationFlagged({
    email: recipientEmail,
    recipientName,
    applicationId,
    flagsList,
    declaredIncome: params.declaredIncome,
    extractedAverage: params.extractedAverage,
    variancePercent: params.variancePercent,
    isAgentApplication,
  });

  console.log(`[EMAIL] Income verification flagged email sent to ${recipientEmail} for application ${applicationId}`);
}
// ============================================================================
// Income verification passthrough (continue-class FYI to agent)
// ============================================================================

export interface IncomeVerificationPassthroughData {
  recipientName: string;
  applicationId: number;
  /** Continue-class flag messages, already filtered (no INFO). */
  flags: string[];
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export async function renderIncomeVerificationPassthrough(
  data: IncomeVerificationPassthroughData
): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('income-verification-flagged-passthrough-content');
  const flagsList = data.flags.map(f => `- ${f}`).join('\n');

  const html = template({
    recipientName: data.recipientName,
    applicationId: data.applicationId,
    flagsList: flagsList || '',
    emailType: data.emailType || 'INCOME VERIFICATION',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia',
  });

  const flagsText = data.flags.length > 0 ? `\n\nObservations recorded:\n${flagsList}` : '';
  const text = `Income Verification Complete — No Action Needed\n\nDear ${data.recipientName},\n\nApplication #${data.applicationId} has passed automated income verification with some observations. The application will continue to credit review and no action is required from you.${flagsText}\n\nThe credit team will have access to these observations.`;

  return {
    subject: `Income Verification Complete — Application #${data.applicationId}`,
    html,
    text,
  };
}


export async function renderDataExportReady(data: DataExportReadyData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('data-export-ready-content');
  const html = template({
    exportId: data.exportId,
    fileSize: data.fileSize,
    expiresAt: data.expiresAt,
    downloadUrl: data.downloadUrl,
    emailType: data.emailType || 'DATA EXPORT',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia'
  });
  
  return {
    subject: 'Your Data Export is Ready - NedAccess',
    html,
    text: `Your personal data export is ready for download.\n\nExport ID: ${data.exportId}\nFile Size: ${data.fileSize}\nExpires: ${data.expiresAt}\n\nDownload: ${data.downloadUrl}\n\nThis link will expire in 24 hours for security reasons.`
  };
}

export async function renderAccountDeleted(): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('account-deleted-content');
  const html = template({
    emailType: 'ACCOUNT DELETION',
    brandName: 'NedAccess',
    footerText: 'Powered by Nedbank Namibia'
  });
  
  return {
    subject: 'Account Deletion Confirmed - NedAccess',
    html,
    text: `Your NedAccess account has been successfully deleted.\n\nWhat was deleted:\n- Personal information (anonymized)\n- Contact details\n- Biometric data and KYC documents\n- Account access\n\nWhat was retained (anonymized):\n- Application records (for compliance)\n- Audit trail (anonymized)\n- Workflow history (anonymized)\n\nIf you have any questions, please contact support@nedbank.com.na`
  };
}

export interface AccountRestorationData {
  email: string;
  setupUrl: string;
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export async function renderAccountRestoration(data: AccountRestorationData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('account-restoration-content');
  const html = template({
    setupUrl: data.setupUrl,
    emailType: data.emailType || 'ACCOUNT RESTORATION',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia'
  });
  
  return {
    subject: 'Your NedAccess Account Has Been Restored',
    html,
    text: `Your NedAccess account has been restored by our support team.\n\nTo complete the restoration and set your new password, please visit:\n${data.setupUrl}\n\nThis link will expire in 7 days.\n\nImportant: This is a new account. Any previous applications or data from your deleted account are not accessible.\n\nIf you did not request this restoration, please contact support immediately.`
  };
}

// ============================================================================
// Helpers for new locally-rendered templates
// ============================================================================

function formatNad(amount: number | undefined | null): string {
  if (amount === undefined || amount === null || Number.isNaN(amount)) return '';
  return `N$ ${Number(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function defaultFrontendUrl(): string {
  return config.urls.frontend || config.urls.nextPublicApi || 'https://nedaccess.today-ww.net';
}

// ============================================================================
// Profile self-service templates
// ============================================================================

export interface ProfilePasswordChangedData {
  email: string;
  changedAt?: string;
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export async function renderProfilePasswordChanged(data: ProfilePasswordChangedData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('profile-password-changed-content');
  const changedAt = data.changedAt
    ? new Date(data.changedAt).toLocaleString('en-NA', { dateStyle: 'medium', timeStyle: 'short' })
    : new Date().toLocaleString('en-NA', { dateStyle: 'medium', timeStyle: 'short' });

  const html = template({
    email: data.email,
    changedAt,
    emailType: data.emailType || 'SECURITY NOTIFICATION',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia',
  });

  const text = `Your NedAccess account password was changed.\n\nAccount: ${data.email}\nChanged: ${changedAt}\n\nIf you did not make this change, contact support@nedbank.com.na immediately.`;

  return {
    subject: 'Your NedAccess Password Was Changed',
    html,
    text,
  };
}

export interface ProfileEmailChangeInitiatedData {
  currentEmail: string;
  newEmail?: string;
  verificationUrl?: string;
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export async function renderProfileEmailChangeInitiated(data: ProfileEmailChangeInitiatedData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('profile-email-change-initiated-content');
  const html = template({
    currentEmail: data.currentEmail,
    newEmail: data.newEmail,
    verificationUrl: data.verificationUrl,
    emailType: data.emailType || 'SECURITY NOTIFICATION',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia',
  });

  const verificationLine = data.verificationUrl
    ? `\n\nConfirm the new email address by visiting:\n${data.verificationUrl}\n\nThis link expires in 24 hours.`
    : '';

  const text = `We received a request to change the email address on your NedAccess account.\n\nCurrent email: ${data.currentEmail}${data.newEmail ? `\nNew email: ${data.newEmail}` : ''}${verificationLine}\n\nIf you did not request this change, contact support@nedbank.com.na immediately.`;

  return {
    subject: 'Confirm Your New NedAccess Email Address',
    html,
    text,
  };
}

export interface ProfileEmailChangeConfirmedData {
  previousEmail?: string;
  newEmail?: string;
  changedAt?: string;
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export async function renderProfileEmailChangeConfirmed(data: ProfileEmailChangeConfirmedData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('profile-email-change-confirmed-content');
  const changedAt = data.changedAt
    ? new Date(data.changedAt).toLocaleString('en-NA', { dateStyle: 'medium', timeStyle: 'short' })
    : new Date().toLocaleString('en-NA', { dateStyle: 'medium', timeStyle: 'short' });

  const html = template({
    previousEmail: data.previousEmail,
    newEmail: data.newEmail,
    changedAt,
    emailType: data.emailType || 'SECURITY NOTIFICATION',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia',
  });

  const text = `The email address on your NedAccess account has been changed.\n${data.previousEmail ? `\nPrevious email: ${data.previousEmail}` : ''}${data.newEmail ? `\nNew email: ${data.newEmail}` : ''}\nChanged: ${changedAt}\n\nIf you did not authorise this change, contact support@nedbank.com.na immediately.`;

  return {
    subject: 'Your NedAccess Email Address Was Changed',
    html,
    text,
  };
}

// ============================================================================
// Application — flagged for correction
// ============================================================================

export interface ApplicationFlaggedForCorrectionData {
  email: string;
  applicationId: number;
  productName: string;
  correctionNotes?: string;
  frontendUrl?: string;
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export async function renderApplicationFlaggedForCorrection(data: ApplicationFlaggedForCorrectionData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('applications-flagged-for-correction-content');
  const frontendUrl = data.frontendUrl || defaultFrontendUrl();

  const html = template({
    applicationId: data.applicationId,
    productName: data.productName,
    correctionNotes: data.correctionNotes,
    frontendUrl,
    emailType: data.emailType || 'APPLICATION STATUS UPDATE',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia',
  });

  const text = `Your application for ${data.productName} (ID: ${data.applicationId}) requires corrections before we can continue processing it.${data.correctionNotes ? `\n\nWhat needs attention:\n${data.correctionNotes}` : ''}\n\nLog in to NedAccess to update and resubmit your application: ${frontendUrl}/applications/${data.applicationId}`;

  return {
    subject: `Action Required - Application Corrections Needed (#${data.applicationId})`,
    html,
    text,
  };
}

// ============================================================================
// Internal / Ops templates
// ============================================================================

export interface CreditTeamNotificationData {
  applicationId: number;
  clientName: string;
  requestedAmount: number;
  productName: string;
  cdeDecision?: string;
  cdeRecommendedAmount?: number;
  nedbankReferenceNumber?: string;
  agentName?: string;
  agentBranch?: string;
  /** Continue-class income verification flags (no INFO) — informational only, application was not bounced. */
  incomeVerificationFlags?: string[];
  frontendUrl?: string;
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export async function renderCreditTeamNotification(data: CreditTeamNotificationData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('credit-team-notification-content');
  const frontendUrl = data.frontendUrl || defaultFrontendUrl();
  const requestedAmountFormatted = formatNad(data.requestedAmount);
  const cdeRecommendedAmountFormatted = data.cdeRecommendedAmount !== undefined
    ? formatNad(data.cdeRecommendedAmount)
    : '';
  const nedbankReferenceNumber = data.nedbankReferenceNumber ?? '';

  const html = template({
    applicationId: data.applicationId,
    clientName: data.clientName,
    requestedAmountFormatted,
    productName: data.productName,
    cdeDecision: data.cdeDecision,
    cdeRecommendedAmountFormatted,
    nedbankReferenceNumber,
    agentName: data.agentName,
    agentBranch: data.agentBranch,
    incomeVerificationFlags: data.incomeVerificationFlags,
    frontendUrl,
    emailType: data.emailType || 'CREDIT TEAM NOTIFICATION',
    brandName: data.brandName || 'NedAccess Credit Team',
    footerText: data.footerText || 'Nedbank Internal System',
  });

  const cdeLine = data.cdeDecision
    ? `\n\nAutomated Decision Engine:\n- Decision: ${data.cdeDecision}${cdeRecommendedAmountFormatted ? `\n- Recommended Amount: ${cdeRecommendedAmountFormatted}` : ''}`
    : '';

  const agentLines = [
    data.agentName ? `Agent: ${data.agentName}` : '',
    data.agentBranch ? `Branch: ${data.agentBranch}` : '',
  ].filter(Boolean).join('\n');

  const incomeFlagsLine = data.incomeVerificationFlags && data.incomeVerificationFlags.length > 0
    ? `\n\nIncome Verification Flags (Continue-Class, informational only):\n${data.incomeVerificationFlags.map(f => `- ${f}`).join('\n')}`
    : '';

  const text = `Application #${data.applicationId} requires credit team review.\n\nProduct: ${data.productName}\nClient: ${data.clientName}\nRequested Amount: ${requestedAmountFormatted}\nNedbank Reference Number: ${nedbankReferenceNumber}${agentLines ? `\n${agentLines}` : ''}${cdeLine}${incomeFlagsLine}\n\nReview at: ${frontendUrl}/admin/applications/${data.applicationId}`;

  const refTrimmed = nedbankReferenceNumber.trim();
  const subject = refTrimmed
    ? `Credit Review Required - ${data.clientName} (#${data.applicationId}) [REF: ${refTrimmed}]`
    : `Credit Review Required - ${data.clientName} (#${data.applicationId})`;

  return {
    subject,
    html,
    text,
  };
}

export interface ClientApprovalNotificationData {
  email: string;
  applicationId: number;
  clientName: string;
  approvedAmount: number;
  requestedAmount: number;
  interestRate: number;
  loanTermMonths: number;
  monthlyPayment: number;
  frontendUrl?: string;
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export async function renderClientApprovalNotification(data: ClientApprovalNotificationData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('client-approval-notification-content');
  const frontendUrl = data.frontendUrl || defaultFrontendUrl();
  const approvedAmountFormatted = formatNad(data.approvedAmount);
  const requestedAmountFormatted = formatNad(data.requestedAmount);
  const monthlyPaymentFormatted = formatNad(data.monthlyPayment);

  const html = template({
    clientName: data.clientName,
    applicationId: data.applicationId,
    approvedAmountFormatted,
    requestedAmountFormatted,
    interestRate: data.interestRate,
    loanTermMonths: data.loanTermMonths,
    monthlyPaymentFormatted,
    frontendUrl,
    emailType: data.emailType || 'APPLICATION APPROVED',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia',
  });

  const text = `Dear ${data.clientName},\n\nGreat news! Your loan application (#${data.applicationId}) has been approved.\n\nApproved Loan Terms:\n- Approved Amount: ${approvedAmountFormatted}\n- Requested Amount: ${requestedAmountFormatted}\n- Interest Rate: ${data.interestRate}% per annum\n- Loan Term: ${data.loanTermMonths} months\n- Estimated Monthly Payment: ${monthlyPaymentFormatted}\n\nLog in to NedAccess to review and respond: ${frontendUrl}/applications/${data.applicationId}`;

  return {
    subject: `Loan Approved - ${approvedAmountFormatted} (#${data.applicationId})`,
    html,
    text,
  };
}

export interface SftpExportFailureData {
  exportId: string;
  applicationId: string;
  productKey: string;
  errorMessage: string;
  attemptCount: number;
  lastAttemptAt: Date | string;
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export async function renderSftpExportFailure(data: SftpExportFailureData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('sftp-export-failure-content');
  const lastAttemptDate = data.lastAttemptAt instanceof Date
    ? data.lastAttemptAt
    : new Date(data.lastAttemptAt);
  const lastAttemptAt = lastAttemptDate.toLocaleString('en-NA', { dateStyle: 'medium', timeStyle: 'short' });

  const html = template({
    exportId: data.exportId,
    applicationId: data.applicationId,
    productKey: data.productKey,
    errorMessage: data.errorMessage,
    attemptCount: data.attemptCount,
    lastAttemptAt,
    emailType: data.emailType || 'OPS ALERT',
    brandName: data.brandName || 'NedAccess Ops',
    footerText: data.footerText || 'Nedbank Internal System',
  });

  const text = `SFTP export failed after ${data.attemptCount} attempts.\n\nExport ID: ${data.exportId}\nApplication ID: ${data.applicationId}\nProduct: ${data.productKey}\nLast Attempt: ${lastAttemptAt}\n\nError:\n${data.errorMessage}\n\nVerify the SFTP destination and retry from the admin console.`;

  return {
    subject: `[OPS] SFTP Export Failure - ${data.exportId}`,
    html,
    text,
  };
}

// ============================================================================
// SFTP export success notification
// ============================================================================

export interface SftpExportSuccessData {
  exportId: string;
  productKey: string;
  fileName: string;
  rowCount: number;
  completedAt: Date | string;
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export async function renderSftpExportSuccess(data: SftpExportSuccessData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('sftp-export-success-content');
  const completedDate = data.completedAt instanceof Date
    ? data.completedAt
    : new Date(data.completedAt);
  const completedAt = completedDate.toLocaleString('en-NA', { dateStyle: 'medium', timeStyle: 'short' });

  const html = template({
    exportId: data.exportId,
    productKey: data.productKey,
    fileName: data.fileName,
    rowCount: data.rowCount,
    completedAt,
    emailType: data.emailType || 'OPS NOTIFICATION',
    brandName: data.brandName || 'NedAccess Ops',
    footerText: data.footerText || 'Nedbank Internal System',
  });

  const text = `SFTP batch export completed successfully.\n\nExport ID: ${data.exportId}\nProduct: ${data.productKey}\nFile: ${data.fileName}\nRows: ${data.rowCount}\nCompleted At: ${completedAt}`;

  return {
    subject: `[OPS] SFTP Export Success - ${data.fileName}`,
    html,
    text,
  };
}

// ============================================================================
// Income verification flagged (renderer for the existing orphan template)
// ============================================================================

export interface IncomeVerificationFlaggedData {
  recipientName: string;
  applicationId: number;
  flagsList: string;
  declaredIncome: number;
  extractedAverage: number;
  variancePercent: number;
  isAgentApplication: boolean;
  emailType?: string;
  brandName?: string;
  footerText?: string;
}

export async function renderIncomeVerificationFlagged(data: IncomeVerificationFlaggedData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('income-verification-flagged-content');
  const html = template({
    recipientName: data.recipientName,
    applicationId: data.applicationId,
    flagsList: data.flagsList,
    declaredIncome: Number(data.declaredIncome).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    extractedAverage: Number(data.extractedAverage).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    variancePercent: Number(data.variancePercent).toFixed(1),
    isAgentApplication: data.isAgentApplication,
    emailType: data.emailType || 'INCOME VERIFICATION',
    brandName: data.brandName || 'NedAccess',
    footerText: data.footerText || 'Powered by Nedbank Namibia',
  });

  const audience = data.isAgentApplication ? 'agent' : 'applicant';
  const text = `Action Required: Income Verification Issues\n\nDear ${data.recipientName},\n\nApplication #${data.applicationId} has been flagged during automated income verification:\n\n${data.flagsList}\n\nDetails:\n- Declared Income: N$ ${data.declaredIncome}\n- Average Income from Statement: N$ ${data.extractedAverage}\n- Variance: ${data.variancePercent}%\n\nPlease log in to NedAccess as the ${audience} to review and resubmit the application.`;

  return {
    subject: `Action Required - Income Verification Issues (#${data.applicationId})`,
    html,
    text,
  };
}

// ============================================================================
// Nedbank API alert notification (ops)
// ============================================================================

export interface NedbankApiAlertData {
  operation: string;
  resultCode: string;
  resultDescription: string;
  correlationId: string;
  environment: string;
  occurredAt: string;
}

export async function renderNedbankApiAlert(data: NedbankApiAlertData): Promise<{ subject: string; html: string; text: string }> {
  const template = loadTemplate('nedbank-api-alert-content');

  const html = template({
    operation: data.operation,
    resultCode: data.resultCode,
    resultDescription: data.resultDescription,
    correlationId: data.correlationId,
    environment: data.environment,
    occurredAt: data.occurredAt,
    emailType: 'OPS ALERT',
    brandName: 'NedAccess Ops',
    footerText: 'Nedbank Internal System',
  });

  const text = [
    `[OPS ALERT] Nedbank API Error — ${data.operation}`,
    ``,
    `Result Code:   ${data.resultCode}`,
    `Description:   ${data.resultDescription}`,
    `Correlation ID: ${data.correlationId}`,
    `Environment:   ${data.environment}`,
    `Occurred At:   ${data.occurredAt}`,
    ``,
    `Check connectivity between NedAccess and the Nedbank API gateway.`,
    `Further alerts for this endpoint+code will be suppressed for 30 minutes.`,
  ].join('\n');

  return {
    subject: `[OPS] Nedbank API Error — ${data.resultCode} on ${data.operation}`,
    html,
    text,
  };
}
