import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { notificationProviders as QProviders } from '../queries';
import { openSecret } from '../services/secrets';

const router = Router();

const testLimiter = rateLimit({ windowMs: 60_000, max: 30, standardHeaders: true, legacyHeaders: false });

export interface EmailScenario {
  scenario: string;
  category: string;
  label: string;
  description: string;
}

export const EMAIL_SCENARIOS: EmailScenario[] = [
  // Auth — all live
  { scenario: 'verify-email', category: 'Authentication', label: 'Email Verification', description: 'Sent when a user registers and needs to verify their email address.' },
  { scenario: 'password-reset', category: 'Authentication', label: 'Password Reset', description: 'Sent when a user requests a password reset link.' },
  { scenario: 'account-exists', category: 'Authentication', label: 'Account Already Exists', description: 'Sent when someone tries to register with an email that already has an account.' },
  { scenario: 'account-lockout', category: 'Authentication', label: 'Account Lockout', description: 'Sent when an account is locked out due to too many failed login attempts.' },
  { scenario: 'otp-verification', category: 'Authentication', label: 'OTP Verification', description: 'Sent with a one-time passcode for two-factor authentication.' },
  // Profile — not yet on notifications API (will 404)
  { scenario: 'profile/password-changed', category: 'Profile (unavailable)', label: 'Password Changed', description: '[Not yet on notifications API] Sent to confirm a successful password change.' },
  { scenario: 'profile/email-change-initiated', category: 'Profile (unavailable)', label: 'Email Change Initiated', description: '[Not yet on notifications API] Sent to the old email address when an email change is requested.' },
  { scenario: 'profile/email-change-confirmed', category: 'Profile (unavailable)', label: 'Email Change Confirmed', description: '[Not yet on notifications API] Sent to the new email address after a successful email change.' },
  // KYC — live
  { scenario: 'kyc-passed', category: 'KYC', label: 'KYC Passed', description: 'Sent when a KYC verification session passes successfully.' },
  { scenario: 'kyc-failed', category: 'KYC', label: 'KYC Failed', description: 'Async completion notification: KYC failed (document validation or face comparison).' },
  { scenario: 'kyc-validation-failed', category: 'KYC', label: 'KYC Validation Failed', description: 'Sent when extracted ID data does not match declared applicant data.' },
  // Applications — live
  { scenario: 'application-submitted', category: 'Applications', label: 'Application Submitted', description: 'Sent to the applicant when their application is submitted.' },
  { scenario: 'application-under-review', category: 'Applications', label: 'Application Under Review', description: 'Sent when an application moves into credit review.' },
  { scenario: 'application-rejected', category: 'Applications', label: 'Application Rejected', description: 'Sent when an application is rejected.' },
  { scenario: 'application-completed', category: 'Applications', label: 'Application Completed', description: 'Sent when an application reaches its final completed state.' },
  { scenario: 'application-processing', category: 'Applications', label: 'Application Processing', description: 'Sent when an application is being actively processed.' },
  // Applications — not yet on notifications API (will 404)
  { scenario: 'applications/approved', category: 'Applications (unavailable)', label: 'Application Approved', description: '[Not yet on notifications API] Sent when an application is approved.' },
  { scenario: 'applications/flagged-for-correction', category: 'Applications (unavailable)', label: 'Application Flagged for Correction', description: '[Not yet on notifications API] Sent when an application is returned for corrections.' },
  // Offers — live
  { scenario: 'offer-made', category: 'Offers', label: 'Offer Made', description: 'Sent to the applicant when a loan offer is made.' },
  { scenario: 'offer-accepted', category: 'Offers', label: 'Offer Accepted', description: 'Sent to confirm that an offer has been accepted.' },
  { scenario: 'offer-declined', category: 'Offers', label: 'Offer Declined', description: 'Sent to confirm that an offer has been declined.' },
  // Ops — not yet on notifications API (will 404)
  { scenario: 'ops/credit-team-notification', category: 'Internal / Ops (unavailable)', label: 'Credit Team Notification', description: '[Not yet on notifications API] Sent to the credit team when an application requires manual review.' },
  { scenario: 'ops/client-approval-notification', category: 'Internal / Ops (unavailable)', label: 'Client Approval Notification', description: '[Not yet on notifications API] Sent to the client with detailed loan approval terms.' },
  { scenario: 'ops/sftp-export-failure', category: 'Internal / Ops (unavailable)', label: 'SFTP Export Failure', description: '[Not yet on notifications API] Sent to ops when an SFTP export fails after all retries.' },
  // Income — live
  { scenario: 'income-verification-flagged', category: 'Income Verification', label: 'Income Verification Flagged', description: 'Sent when income verification results are flagged for manual review.' },
  // Data rights — live
  { scenario: 'account-deleted', category: 'Data Rights (POPIA)', label: 'Account Deleted', description: 'Sent to confirm that a POPIA account deletion request has been processed.' },
  { scenario: 'data-export-ready', category: 'Data Rights (POPIA)', label: 'Data Export Ready', description: 'Sent when a POPIA data export is ready to download.' },
  { scenario: 'account-restoration', category: 'Data Rights (POPIA)', label: 'Account Restoration', description: 'Sent with a link to restore a previously deleted account.' },
  // Demo — not yet on notifications API (will 404)
  { scenario: 'demo/new-application-admin', category: 'Demo (unavailable)', label: 'New Application (Admin)', description: '[Not yet on notifications API] Admin notification when a new application is submitted.' },
  { scenario: 'demo/credit-life-lead', category: 'Demo (unavailable)', label: 'Credit Life Lead', description: '[Not yet on notifications API] Demo notification for credit life insurance leads.' },
];

function buildSamplePayload(scenario: string, targetEmail: string): Record<string, unknown> {
  const base = { email: targetEmail };
  const now = new Date().toISOString();
  const appId = 'APP-TEST-001';
  const productName = 'NedAccess Personal Loan';

  const templateDataMap: Record<string, Record<string, unknown>> = {
    // Auth
    'verify-email': { verificationUrl: 'https://nedaccess.today.com.na/verify-email?token=test-token-abc123' },
    'password-reset': { resetUrl: 'https://nedaccess.today.com.na/reset-password?token=test-reset-xyz789' },
    'account-exists': { loginUrl: 'https://nedaccess.today.com.na/login', resetPasswordUrl: 'https://nedaccess.today.com.na/forgot-password' },
    'account-lockout': { lockoutMinutes: 15, lockoutExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(), ipAddress: '196.20.1.100' },
    'otp-verification': { otp: '482951', expiryMinutes: 10 },
    // KYC
    'kyc-passed': { kycSessionId: 'KYC-TEST-001', completionDate: now, validityDays: 90, agentVerified: false },
    'kyc-failed': { kycSessionId: 'KYC-TEST-002', reason: 'Face comparison similarity below threshold' },
    'kyc-validation-failed': {
      kycSessionId: 'KYC-TEST-003',
      mismatches: [{ field: 'surname', extracted: 'SMITH', declared: 'SMYTH' }],
    },
    // Applications
    'application-submitted': { applicationId: appId, productName },
    'application-under-review': { applicationId: appId, productName },
    'application-rejected': { applicationId: appId, productName, rejectionReason: 'Insufficient income relative to requested amount.' },
    'application-completed': { applicationId: appId, productName },
    'application-processing': { applicationId: appId, productName },
    // Applications (unavailable — kept for future use)
    'applications/approved': { applicationId: appId, productName, adminNotes: 'Approved by credit committee.' },
    'applications/flagged-for-correction': { applicationId: appId, productName, correctionNotes: 'Please resubmit bank statements.' },
    // Offers
    'offer-made': { applicationId: appId, productName, offerAmount: 25000 },
    'offer-accepted': { applicationId: appId, productName },
    'offer-declined': { applicationId: appId, productName },
    // Ops (unavailable — kept for future use)
    'ops/credit-team-notification': {
      applicationId: appId,
      clientName: 'Test Applicant',
      requestedAmount: 25000,
      productName,
      cdeDecision: 'REFER',
      cdeRecommendedAmount: 20000,
    },
    'ops/client-approval-notification': {
      applicationId: appId,
      clientName: 'Test Applicant',
      approvedAmount: 20000,
      requestedAmount: 25000,
      interestRate: 18.5,
      loanTermMonths: 60,
      monthlyPayment: 508.50,
    },
    'ops/sftp-export-failure': {
      exportId: 'SFTP-TEST-001',
      applicationId: appId,
      productKey: 'personal-loan',
      errorMessage: 'Connection refused: SFTP server unavailable',
      attemptCount: 3,
      lastAttemptAt: now,
    },
    // Income
    'income-verification-flagged': {
      recipientName: 'Test Applicant',
      applicationId: appId,
      flagsList: '- Declared income is 30% higher than statement average\n- Salary deposits not found for 2 of the last 3 months',
      declaredIncome: 20000,
      extractedAverage: 15000,
      variancePercent: 33.3,
      isAgentApplication: false,
    },
    // Data rights
    'account-deleted': {},
    'data-export-ready': {
      exportId: 'EXPORT-TEST-001',
      fileSize: '2.4 MB',
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      downloadUrl: 'https://nedaccess.today.com.na/data-export/EXPORT-TEST-001',
    },
    'account-restoration': { setupUrl: 'https://nedaccess.today.com.na/setup-account?token=restore-token-def456' },
    // Demo (unavailable — kept for future use)
    'demo/new-application-admin': { applicationId: appId, userEmail: 'applicant@test.com', productName },
    'demo/credit-life-lead': { applicationId: appId, productName: 'Credit Life Insurance' },
  };

  const extraFields = templateDataMap[scenario] ?? {};

  // Profile routes not yet on notifications API — keep their legacy shape
  const profileRoutes = ['profile/password-changed', 'profile/email-change-initiated', 'profile/email-change-confirmed'];
  if (profileRoutes.includes(scenario)) {
    const dataMap: Record<string, Record<string, unknown>> = {
      'profile/password-changed': { changedAt: now },
      'profile/email-change-initiated': { newEmail: 'newemail@test.com' },
      'profile/email-change-confirmed': {},
    };
    return { ...base, data: dataMap[scenario] ?? {} };
  }

  // All NedAccess endpoints expect flat root-level fields (no templateData wrapper)
  return { ...base, ...extraFields };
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
    const rows = await QProviders.getActiveNotificationsApiProvider();
    if (!rows.length || !rows[0]) {
      return res.status(503).json({ error: 'no_active_notifications_provider', message: 'Configure and activate a notifications-api provider first.' });
    }

    const row = rows[0];
    const apiKey = openSecret(String(row.api_key));
    const baseUrl = String(row.base_url).replace(/\/$/, '');
    const url = `${baseUrl}/email/nedaccess/${scenario}`;
    const payload = buildSamplePayload(scenario, email);

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': apiKey,
      },
      body: JSON.stringify(payload),
    });

    let responseBody: unknown = null;
    try {
      responseBody = await response.json();
    } catch {
      responseBody = await response.text().catch(() => null);
    }

    if (!response.ok) {
      return res.status(502).json({
        error: 'email_test_failed',
        scenario,
        httpStatus: response.status,
        detail: responseBody,
      });
    }

    res.json({ ok: true, scenario, email, sentAt: new Date().toISOString(), response: responseBody });
  } catch (err: any) {
    console.error('[EMAIL_TESTS] Send error:', err);
    res.status(500).json({ error: 'email_test_error', message: err.message });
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
