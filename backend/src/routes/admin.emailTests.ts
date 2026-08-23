import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import * as notifications from '../services/notificationsService';
import { renderCreditLifeLead, renderIncomeVerificationPassthrough } from '../services/emailTemplates';

const router = Router();

const testLimiter = rateLimit({ windowMs: 60_000, max: 30, standardHeaders: true, legacyHeaders: false });

export interface EmailScenario {
  scenario: string;
  category: string;
  label: string;
  description: string;
}

export const EMAIL_SCENARIOS: EmailScenario[] = [
  // Auth
  { scenario: 'verify-email', category: 'Authentication', label: 'Email Verification', description: 'Sent when a user registers and needs to verify their email address.' },
  { scenario: 'password-reset', category: 'Authentication', label: 'Password Reset', description: 'Sent when a user requests a password reset link.' },
  { scenario: 'account-exists', category: 'Authentication', label: 'Account Already Exists', description: 'Sent when someone tries to register with an email that already has an account.' },
  { scenario: 'account-lockout', category: 'Authentication', label: 'Account Lockout', description: 'Sent when an account is locked out due to too many failed login attempts.' },
  { scenario: 'otp-verification', category: 'Authentication', label: 'OTP Verification', description: 'Sent with a one-time passcode for two-factor authentication.' },
  // Profile
  { scenario: 'profile/password-changed', category: 'Profile', label: 'Password Changed', description: 'Sent to confirm a successful password change.' },
  { scenario: 'profile/email-change-initiated', category: 'Profile', label: 'Email Change Initiated', description: 'Sent to the new email address with a verification link when an email change is requested.' },
  { scenario: 'profile/email-change-confirmed', category: 'Profile', label: 'Email Change Confirmed', description: 'Sent to the previous email address after a successful email change.' },
  // KYC
  { scenario: 'kyc-passed', category: 'KYC', label: 'KYC Passed', description: 'Sent when a KYC verification session passes successfully.' },
  { scenario: 'kyc-failed', category: 'KYC', label: 'KYC Failed', description: 'Async completion notification: KYC failed (document validation or face comparison).' },
  { scenario: 'kyc-validation-failed', category: 'KYC', label: 'KYC Validation Failed', description: 'Sent when extracted ID data does not match declared applicant data.' },
  // Applications
  { scenario: 'application-submitted', category: 'Applications', label: 'Application Submitted', description: 'Sent to the applicant when their application is submitted.' },
  { scenario: 'application-under-review', category: 'Applications', label: 'Application Under Review', description: 'Sent when an application moves into credit review.' },
  { scenario: 'applications/approved', category: 'Applications', label: 'Application Approved', description: 'Sent when an application is approved.' },
  { scenario: 'application-rejected', category: 'Applications', label: 'Application Rejected', description: 'Sent when an application is rejected.' },
  { scenario: 'applications/flagged-for-correction', category: 'Applications', label: 'Application Flagged for Correction', description: 'Sent when an application is returned for corrections.' },
  { scenario: 'application-completed', category: 'Applications', label: 'Application Completed', description: 'Sent when an application reaches its final completed state.' },
  { scenario: 'application-processing', category: 'Applications', label: 'Application Processing', description: 'Sent when an application is being actively processed.' },
  // Offers
  { scenario: 'offer-made', category: 'Offers', label: 'Offer Made', description: 'Sent to the applicant when a loan offer is made.' },
  { scenario: 'offer-accepted', category: 'Offers', label: 'Offer Accepted', description: 'Sent to confirm that an offer has been accepted.' },
  { scenario: 'offer-declined', category: 'Offers', label: 'Offer Declined', description: 'Sent to confirm that an offer has been declined.' },
  // Ops
  { scenario: 'ops/credit-team-notification', category: 'Internal / Ops', label: 'Credit Team Notification', description: 'Sent to the credit team when an application requires manual review.' },
  { scenario: 'ops/client-approval-notification', category: 'Internal / Ops', label: 'Client Approval Notification', description: 'Sent to the client with detailed loan approval terms.' },
  { scenario: 'ops/sftp-export-failure', category: 'Internal / Ops', label: 'SFTP Export Failure', description: 'Sent to ops when an SFTP export fails after all retries.' },
  // Income
  { scenario: 'income-verification-flagged', category: 'Income Verification', label: 'Income Verification Flagged', description: 'Sent when income verification results are flagged for manual review.' },
  { scenario: 'income-verification/passthrough', category: 'Income Verification', label: 'Income Verification Passthrough (FYI)', description: 'Sent to the agent when continue-class flags are noted but the application still proceeds.' },
  // Data rights
  { scenario: 'account-deleted', category: 'Data Rights (POPIA)', label: 'Account Deleted', description: 'Sent to confirm that a POPIA account deletion request has been processed.' },
  { scenario: 'data-export-ready', category: 'Data Rights (POPIA)', label: 'Data Export Ready', description: 'Sent when a POPIA data export is ready to download.' },
  { scenario: 'account-restoration', category: 'Data Rights (POPIA)', label: 'Account Restoration', description: 'Sent with a link to restore a previously deleted account.' },
  // Demo
  { scenario: 'demo/new-application-admin', category: 'Demo', label: 'New Application (Admin)', description: 'Admin notification when a new application is submitted.' },
  { scenario: 'demo/credit-life-lead', category: 'Demo', label: 'Credit Life Lead', description: 'Demo notification for credit life insurance leads.' },
];

/**
 * Dispatch a scenario to its matching send* function, using sample test data.
 * Every send* function ultimately renders locally and posts to {baseUrl}/email.
 */
async function sendScenarioByName(scenario: string, email: string): Promise<void> {
  const appId = 999001; // numeric sample id; rendered as #999001
  const productName = 'NedAccess Personal Loan';

  switch (scenario) {
    // Auth
    case 'verify-email':
      return notifications.sendEmailVerification({
        email,
        verificationUrl: 'https://nedaccess.today.com.na/verify-email?token=test-token-abc123',
      });
    case 'password-reset':
      return notifications.sendPasswordReset({
        email,
        resetUrl: 'https://nedaccess.today.com.na/reset-password?token=test-reset-xyz789',
      });
    case 'account-exists':
      return notifications.sendAccountExists({
        email,
        loginUrl: 'https://nedaccess.today.com.na/login',
        resetPasswordUrl: 'https://nedaccess.today.com.na/forgot-password',
      });
    case 'account-lockout':
      return notifications.sendAccountLockout({
        email,
        lockoutMinutes: 15,
        lockoutExpiresAt: new Date(Date.now() + 15 * 60_000),
        ipAddress: '196.20.1.100',
      });
    case 'otp-verification':
      return notifications.sendOtpVerification({
        email,
        otp: '482951',
        expiryMinutes: 10,
      });

    // Profile
    case 'profile/password-changed':
      return notifications.sendPasswordChanged({ email, changedAt: new Date().toISOString() });
    case 'profile/email-change-initiated':
      return notifications.sendEmailChangeInitiated({
        email,
        newEmail: 'newemail@test.com',
        verificationUrl: 'https://nedaccess.today.com.na/verify-email-change?token=test-change-token-789',
      });
    case 'profile/email-change-confirmed':
      return notifications.sendEmailChangeConfirmed({
        email,
        newEmail: 'newemail@test.com',
        changedAt: new Date().toISOString(),
      });

    // KYC
    case 'kyc-passed':
      return notifications.sendKycPassed({ email, kycSessionId: 12345, agentVerified: false });
    case 'kyc-failed':
      return notifications.sendKycFailed({
        email,
        kycSessionId: 12346,
        reason: 'Face comparison similarity below threshold',
      });
    case 'kyc-validation-failed':
      return notifications.sendKycValidationFailed({
        email,
        kycSessionId: 12347,
        mismatches: [{ field: 'surname', extracted: 'SMITH', declared: 'SMYTH' }],
      });

    // Applications
    case 'application-submitted':
      return notifications.sendApplicationSubmitted({ email, applicationId: appId, productName });
    case 'application-under-review':
      return notifications.sendApplicationUnderReview({ email, applicationId: appId, productName });
    case 'applications/approved':
      return notifications.sendApplicationApproved({
        email,
        applicationId: appId,
        productName,
        adminNotes: 'Approved by credit committee.',
      });
    case 'application-rejected':
      return notifications.sendApplicationRejected({
        email,
        applicationId: appId,
        productName,
        rejectionReason: 'Insufficient income relative to requested amount.',
      });
    case 'applications/flagged-for-correction':
      return notifications.sendApplicationFlaggedForCorrection({
        email,
        applicationId: appId,
        productName,
        correctionNotes: 'Please resubmit your latest bank statements (within last 3 months).',
      });
    case 'application-completed':
      return notifications.sendApplicationCompleted({ email, applicationId: appId, productName });
    case 'application-processing':
      return notifications.sendApplicationProcessing({ email, applicationId: appId, productName });

    // Offers
    case 'offer-made':
      return notifications.sendOfferMade({
        email,
        applicationId: appId,
        productName,
        approvedAmount: 'N$ 25,000.00',
        interestRate: '11.5',
        loanTerm: '24',
        monthlyPayment: 'N$ 1,167.00',
        expiresAt: '31 December 2026',
      });
    case 'offer-accepted':
      return notifications.sendOfferAccepted({
        email,
        applicationId: appId,
        productName,
        approvedAmount: 'N$ 25,000.00',
        interestRate: '11.5',
        loanTerm: '24',
        monthlyPayment: 'N$ 1,167.00',
      });
    case 'offer-declined':
      return notifications.sendOfferDeclined({ email, applicationId: appId, productName });

    case 'offer-expired':
      return notifications.sendOfferExpired({ email, applicationId: appId, productName });

    case 'offer-expired-agent':
      return notifications.sendOfferExpiredAgent({ email, applicationId: appId, productName });

    // Ops
    case 'ops/credit-team-notification':
      return notifications.sendCreditTeamNotification({
        email,
        applicationId: appId,
        clientName: 'Test Applicant',
        requestedAmount: 25000,
        productName,
        cdeDecision: 'REFER',
        cdeRecommendedAmount: 20000,
        nedbankReferenceNumber: 'NB-REF-12345',
        agentName: 'Test Consultant',
        agentBranch: 'Windhoek Main',
      });
    case 'ops/client-approval-notification':
      return notifications.sendClientApprovalNotification({
        email,
        applicationId: appId,
        clientName: 'Test Applicant',
        approvedAmount: 20000,
        requestedAmount: 25000,
        interestRate: 18.5,
        loanTermMonths: 60,
        monthlyPayment: 508.50,
      });
    case 'ops/sftp-export-failure':
      return notifications.sendSftpExportFailure({
        email,
        exportId: 'SFTP-TEST-001',
        applicationId: String(appId),
        productKey: 'personal-loan',
        errorMessage: 'Connection refused: SFTP server unavailable',
        attemptCount: 3,
        lastAttemptAt: new Date(),
      });

    // Income
    case 'income-verification-flagged':
      return notifications.sendIncomeVerificationFlagged({
        email,
        recipientName: 'Test Applicant',
        applicationId: appId,
        flagsList: '- Declared income is 30% higher than statement average\n- Salary deposits not found for 2 of the last 3 months',
        declaredIncome: 20000,
        extractedAverage: 15000,
        variancePercent: 33.3,
        isAgentApplication: false,
      });
    case 'income-verification/passthrough': {
      const rendered = await renderIncomeVerificationPassthrough({
        recipientName: 'Test Agent',
        applicationId: appId,
        flags: [
          'Statement bank layout not recognized — parsed using generic fallback layout',
          'Name mismatch: declared "John Smith" vs statement "J. Smith"',
          '2 unpaid/dishonored debit orders detected (flag threshold: 3)',
        ],
      });
      await notifications.sendCustomEmail({
        to: email,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      });
      return;
    }

    // Data rights
    case 'account-deleted':
      return notifications.sendAccountDeleted({ email });
    case 'data-export-ready':
      return notifications.sendDataExportReady({
        email,
        exportId: 'EXPORT-TEST-001',
        fileSize: '2.4 MB',
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
        downloadUrl: 'https://nedaccess.today.com.na/data-export/EXPORT-TEST-001',
      });
    case 'account-restoration':
      return notifications.sendAccountRestoration({
        email,
        setupUrl: 'https://nedaccess.today.com.na/setup-account?token=restore-token-def456',
      });

    // Demo
    case 'demo/new-application-admin':
      return notifications.sendNewApplicationAdmin({
        adminEmail: email,
        applicationId: appId,
        userEmail: 'applicant@test.com',
        productName,
      });
    case 'demo/credit-life-lead': {
      const rendered = await renderCreditLifeLead({
        firstName: 'Jane',
        surname: 'Doe',
        dateOfBirth: '1990-01-15',
        email: 'jane.doe@test.com',
        cellPhone: '+264 81 123 4567',
        productName: 'Credit Life Insurance',
        loanValue: 25000,
        loanTerm: 24,
        applicationId: appId,
        acceptedAt: new Date(),
      });
      await notifications.sendCustomEmail({
        to: email,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      });
      return;
    }

    default:
      throw new Error(`Unknown scenario: ${scenario}`);
  }
}

// GET /admin/email-tests/scenarios
router.get('/email-tests/scenarios', requireAuth, requireRole('admin'), (_req, res) => {
  res.json({ scenarios: EMAIL_SCENARIOS });
});

// POST /admin/email-tests/send
router.post('/email-tests/send', requireAuth, requireRole('admin'), testLimiter, async (req, res) => {
  const body = z.object({
    scenario: z.string().min(1),
    email: z.string().email(),
  }).safeParse(req.body);

  if (!body.success) {
    return res.status(400).json({ error: 'invalid_request', details: body.error.issues });
  }

  const { scenario, email } = body.data;

  const knownScenario = EMAIL_SCENARIOS.find(s => s.scenario === scenario);
  if (!knownScenario) {
    return res.status(400).json({ error: 'unknown_scenario', scenario });
  }

  try {
    await sendScenarioByName(scenario, email);
    res.json({ ok: true, scenario, email, sentAt: new Date().toISOString() });
  } catch (err: any) {
    console.error('[EMAIL_TESTS] Send error:', err);
    res.status(500).json({ error: 'email_test_error', message: err?.message || String(err) });
  }
});

// POST /admin/email-tests/send-custom — raw email via custom endpoint
router.post('/email-tests/send-custom', requireAuth, requireRole('admin'), testLimiter, async (req, res) => {
  const body = z.object({
    to: z.string().email(),
    subject: z.string().min(1),
    html: z.string().min(1),
    text: z.string().optional().default(''),
    cc: z.array(z.string().email()).optional().default([]),
    bcc: z.array(z.string().email()).optional().default([]),
  }).safeParse(req.body);

  if (!body.success) {
    return res.status(400).json({ error: 'invalid_request', details: body.error.issues });
  }

  try {
    const { sendCustomEmail } = await import('../services/notificationsService');
    const result = await sendCustomEmail(body.data);
    res.json({ ok: true, ...result, sentAt: new Date().toISOString() });
  } catch (err: any) {
    console.error('[EMAIL_TESTS] Custom email send error:', err);
    res.status(500).json({ error: 'custom_email_error', message: err.message });
  }
});

export default router;
