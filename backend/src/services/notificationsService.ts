import { notificationProviders as QProviders } from '../queries';
import { openSecret } from './secrets';

const CACHE_TTL_MS = 5 * 60 * 1000;

let cachedConfig: { baseUrl: string; apiKey: string } | null = null;
let cacheExpiry = 0;

export function clearNotificationsCache(): void {
  cachedConfig = null;
  cacheExpiry = 0;
}

async function loadConfig(): Promise<{ baseUrl: string; apiKey: string }> {
  if (cachedConfig && Date.now() < cacheExpiry) {
    return cachedConfig;
  }

  const rows = await QProviders.getActiveNotificationsApiProvider();
  if (!rows.length || !rows[0]) {
    throw new Error('No active notifications-api provider configured in notification_providers table');
  }

  const row = rows[0];
  const apiKey = openSecret(String(row.api_key));
  const baseUrl = String(row.base_url).replace(/\/$/, '');

  cachedConfig = { baseUrl, apiKey };
  cacheExpiry = Date.now() + CACHE_TTL_MS;
  return cachedConfig;
}

async function callApi(endpoint: string, payload: Record<string, unknown>): Promise<void> {
  const { baseUrl, apiKey } = await loadConfig();
  const url = `${baseUrl}/email/nedaccess/${endpoint}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': apiKey,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    let detail = '';
    try {
      const body = await response.json() as Record<string, unknown>;
      detail = JSON.stringify(body);
    } catch {
      detail = await response.text().catch(() => '');
    }
    throw new Error(`Notifications API error ${response.status} for ${endpoint}: ${detail}`);
  }
}

// ─── Authentication & account ────────────────────────────────────────────────

export async function sendEmailVerification(opts: {
  email: string;
  verificationUrl: string;
}): Promise<void> {
  await callApi('verify-email', {
    email: opts.email,
    verificationUrl: opts.verificationUrl,
  });
}

export async function sendPasswordReset(opts: {
  email: string;
  resetUrl: string;
  temporaryPassword?: string;
}): Promise<void> {
  await callApi('password-reset', {
    email: opts.email,
    resetUrl: opts.resetUrl,
    ...(opts.temporaryPassword ? { temporaryPassword: opts.temporaryPassword } : {}),
  });
}

export async function sendAccountExists(opts: {
  email: string;
  loginUrl: string;
  resetPasswordUrl: string;
}): Promise<void> {
  await callApi('account-exists', {
    email: opts.email,
    loginUrl: opts.loginUrl,
    resetPasswordUrl: opts.resetPasswordUrl,
  });
}

export async function sendAccountLockout(opts: {
  email: string;
  lockoutMinutes: number;
  lockoutExpiresAt: Date;
  ipAddress: string;
}): Promise<void> {
  await callApi('account-lockout', {
    email: opts.email,
    lockoutMinutes: opts.lockoutMinutes,
    lockoutExpiresAt: opts.lockoutExpiresAt.toISOString(),
    ipAddress: opts.ipAddress,
  });
}

export async function sendOtpVerification(opts: {
  email: string;
  otp: string;
  expiryMinutes: number;
}): Promise<void> {
  await callApi('otp-verification', {
    email: opts.email,
    otp: opts.otp,
    expiryMinutes: opts.expiryMinutes,
  });
}

// ─── Profile self-service ────────────────────────────────────────────────────

export async function sendPasswordChanged(opts: {
  email: string;
  changedAt?: string;
}): Promise<void> {
  await callApi('profile/password-changed', {
    email: opts.email,
    data: { changedAt: opts.changedAt ?? new Date().toISOString() },
  });
}

export async function sendEmailChangeInitiated(opts: {
  email: string;
  newEmail?: string;
}): Promise<void> {
  await callApi('profile/email-change-initiated', {
    email: opts.email,
    data: { ...(opts.newEmail ? { newEmail: opts.newEmail } : {}) },
  });
}

export async function sendEmailChangeConfirmed(opts: { email: string }): Promise<void> {
  await callApi('profile/email-change-confirmed', {
    email: opts.email,
    data: {},
  });
}

// ─── KYC ────────────────────────────────────────────────────────────────────

export async function sendKycPassed(opts: {
  email: string;
  kycSessionId: number;
  agentVerified?: boolean;
  agentName?: string;
  agentId?: string;
}): Promise<void> {
  await callApi('kyc-passed', {
    email: opts.email,
    kycSessionId: String(opts.kycSessionId),
    completionDate: new Date().toISOString(),
    validityDays: 90,
    agentVerified: opts.agentVerified ?? false,
    ...(opts.agentName ? { agentName: opts.agentName } : {}),
    ...(opts.agentId ? { agentId: opts.agentId } : {}),
  });
}

/** KYC verification failed — async worker completion notification. */
export async function sendKycFailed(opts: {
  email: string;
  kycSessionId: number;
  reason?: string;
}): Promise<void> {
  await callApi('kyc-failed', {
    email: opts.email,
    kycSessionId: String(opts.kycSessionId),
    ...(opts.reason ? { reason: opts.reason } : {}),
  });
}

export async function sendKycValidationFailed(opts: {
  email: string;
  kycSessionId: number;
  mismatches: Array<{ field: string; extracted: string; declared: string }>;
}): Promise<void> {
  await callApi('kyc-validation-failed', {
    email: opts.email,
    kycSessionId: String(opts.kycSessionId),
    mismatches: opts.mismatches,
  });
}

// ─── Application workflow ────────────────────────────────────────────────────

export async function sendApplicationSubmitted(opts: {
  email: string;
  applicationId: number;
  productName: string;
}): Promise<void> {
  await callApi('application-submitted', {
    email: opts.email,
    applicationId: String(opts.applicationId),
    productName: opts.productName,
  });
}

export async function sendApplicationUnderReview(opts: {
  email: string;
  applicationId: number;
  productName: string;
}): Promise<void> {
  await callApi('application-under-review', {
    email: opts.email,
    applicationId: String(opts.applicationId),
    productName: opts.productName,
  });
}

/** No matching route on notifications API yet — will 404 gracefully until added. */
export async function sendApplicationApproved(opts: {
  email: string;
  applicationId: number;
  productName: string;
  adminNotes?: string;
}): Promise<void> {
  await callApi('applications/approved', {
    email: opts.email,
    applicationId: String(opts.applicationId),
    productName: opts.productName,
    ...(opts.adminNotes ? { adminNotes: opts.adminNotes } : {}),
  });
}

export async function sendApplicationRejected(opts: {
  email: string;
  applicationId: number;
  productName: string;
  rejectionReason?: string;
}): Promise<void> {
  await callApi('application-rejected', {
    email: opts.email,
    applicationId: String(opts.applicationId),
    productName: opts.productName,
    ...(opts.rejectionReason ? { rejectionReason: opts.rejectionReason } : {}),
  });
}

/** No matching route on notifications API yet — will 404 gracefully until added. */
export async function sendApplicationFlaggedForCorrection(opts: {
  email: string;
  applicationId: number;
  productName: string;
  correctionNotes?: string;
}): Promise<void> {
  await callApi('applications/flagged-for-correction', {
    email: opts.email,
    applicationId: String(opts.applicationId),
    productName: opts.productName,
    ...(opts.correctionNotes ? { correctionNotes: opts.correctionNotes } : {}),
  });
}

export async function sendApplicationCompleted(opts: {
  email: string;
  applicationId: number;
  productName: string;
}): Promise<void> {
  await callApi('application-completed', {
    email: opts.email,
    applicationId: String(opts.applicationId),
    productName: opts.productName,
  });
}

export async function sendApplicationProcessing(opts: {
  email: string;
  applicationId: number;
  productName: string;
}): Promise<void> {
  await callApi('application-processing', {
    email: opts.email,
    applicationId: String(opts.applicationId),
    productName: opts.productName,
  });
}

export async function sendOfferMade(opts: {
  email: string;
  applicationId: number;
  productName: string;
  approvedAmount?: string;
}): Promise<void> {
  await callApi('offer-made', {
    email: opts.email,
    applicationId: String(opts.applicationId),
    productName: opts.productName,
    ...(opts.approvedAmount !== undefined ? { approvedAmount: opts.approvedAmount } : {}),
  });
}

export async function sendOfferAccepted(opts: {
  email: string;
  applicationId: number;
  productName: string;
}): Promise<void> {
  await callApi('offer-accepted', {
    email: opts.email,
    applicationId: String(opts.applicationId),
    productName: opts.productName,
  });
}

export async function sendOfferDeclined(opts: {
  email: string;
  applicationId: number;
  productName: string;
}): Promise<void> {
  await callApi('offer-declined', {
    email: opts.email,
    applicationId: String(opts.applicationId),
    productName: opts.productName,
  });
}

// ─── Internal / ops ──────────────────────────────────────────────────────────

export async function sendCreditTeamNotification(opts: {
  email: string;
  applicationId: number;
  clientName: string;
  requestedAmount: number;
  productName: string;
  cdeDecision?: string;
  cdeRecommendedAmount?: number;
}): Promise<void> {
  await callApi('ops/credit-team-notification', {
    email: opts.email,
    applicationId: String(opts.applicationId),
    clientName: opts.clientName,
    requestedAmount: opts.requestedAmount,
    productName: opts.productName,
    ...(opts.cdeDecision ? { cdeDecision: opts.cdeDecision } : {}),
    ...(opts.cdeRecommendedAmount !== undefined
      ? { cdeRecommendedAmount: opts.cdeRecommendedAmount }
      : {}),
  });
}

export async function sendClientApprovalNotification(opts: {
  email: string;
  applicationId: number;
  clientName: string;
  approvedAmount: number;
  requestedAmount: number;
  interestRate: number;
  loanTermMonths: number;
  monthlyPayment: number;
}): Promise<void> {
  await callApi('ops/client-approval-notification', {
    email: opts.email,
    applicationId: String(opts.applicationId),
    clientName: opts.clientName,
    approvedAmount: opts.approvedAmount,
    requestedAmount: opts.requestedAmount,
    interestRate: opts.interestRate,
    loanTermMonths: opts.loanTermMonths,
    monthlyPayment: opts.monthlyPayment,
  });
}

export async function sendSftpExportFailure(opts: {
  email: string;
  exportId: string;
  applicationId: string;
  productKey: string;
  errorMessage: string;
  attemptCount: number;
  lastAttemptAt: Date;
}): Promise<void> {
  await callApi('ops/sftp-export-failure', {
    email: opts.email,
    exportId: opts.exportId,
    applicationId: opts.applicationId,
    productKey: opts.productKey,
    errorMessage: opts.errorMessage,
    attemptCount: opts.attemptCount,
    lastAttemptAt: opts.lastAttemptAt.toISOString(),
  });
}

// ─── Income verification ──────────────────────────────────────────────────────

export async function sendIncomeVerificationFlagged(opts: {
  email: string;
  recipientName: string;
  applicationId: number;
  flagsList: string;
  declaredIncome: number;
  extractedAverage: number;
  variancePercent: number;
  isAgentApplication: boolean;
}): Promise<void> {
  await callApi('income-verification-flagged', {
    email: opts.email,
    recipientName: opts.recipientName,
    applicationId: String(opts.applicationId),
    flagsList: opts.flagsList,
    declaredIncome: opts.declaredIncome,
    extractedAverage: opts.extractedAverage,
    variancePercent: opts.variancePercent,
    isAgentApplication: opts.isAgentApplication,
  });
}

// ─── GDPR / POPIA ─────────────────────────────────────────────────────────────

export async function sendAccountDeleted(opts: { email: string }): Promise<void> {
  await callApi('account-deleted', {
    email: opts.email,
  });
}

export async function sendDataExportReady(opts: {
  email: string;
  exportId: string;
  fileSize: string;
  expiresAt: string;
  downloadUrl: string;
}): Promise<void> {
  await callApi('data-export-ready', {
    email: opts.email,
    exportId: opts.exportId,
    fileSize: opts.fileSize,
    expiresAt: opts.expiresAt,
    downloadUrl: opts.downloadUrl,
  });
}

export async function sendAccountRestoration(opts: {
  email: string;
  setupUrl: string;
}): Promise<void> {
  await callApi('account-restoration', {
    email: opts.email,
    setupUrl: opts.setupUrl,
  });
}

// ─── New application admin ────────────────────────────────────────────────────

export async function sendNewApplicationAdmin(opts: {
  adminEmail: string;
  applicationId: number;
  userEmail: string;
  productName: string;
}): Promise<void> {
  await callApi('demo/new-application-admin', {
    email: opts.adminEmail,
    applicationId: String(opts.applicationId),
    userEmail: opts.userEmail,
    productName: opts.productName,
  });
}

// ─── Custom / raw email ───────────────────────────────────────────────────────

export async function sendCustomEmail(opts: {
  to: string;
  subject: string;
  html: string;
  text: string;
  cc?: string[];
  bcc?: string[];
}): Promise<{ success: boolean; messageId?: string }> {
  const { baseUrl, apiKey } = await loadConfig();
  const url = `${baseUrl}/email`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': apiKey,
    },
    body: JSON.stringify({
      to: opts.to,
      subject: opts.subject,
      html: opts.html,
      text: opts.text,
      cc: opts.cc || [],
      bcc: opts.bcc || [],
      attachments: [],
    }),
  });

  if (!response.ok) {
    let detail = '';
    try {
      detail = JSON.stringify(await response.json());
    } catch {
      detail = await response.text().catch(() => '');
    }
    throw new Error(`Custom email API error ${response.status}: ${detail}`);
  }

  return await response.json() as { success: boolean; messageId?: string };
}

// ─── Connection test (admin use) ─────────────────────────────────────────────

export async function testNotificationsConnection(): Promise<{
  ok: boolean;
  templates?: string[];
  error?: string;
}> {
  try {
    const { baseUrl, apiKey } = await loadConfig();
    const response = await fetch(`${baseUrl}/email/nedaccess/templates`, {
      headers: { 'X-API-Key': apiKey },
    });
    if (!response.ok) {
      return { ok: false, error: `HTTP ${response.status}` };
    }
    const data = await response.json() as { templates?: string[] };
    const result: { ok: boolean; templates?: string[]; error?: string } = { ok: true };
    if (data.templates !== undefined) result.templates = data.templates;
    return result;
  } catch (err: any) {
    return { ok: false, error: String(err?.message ?? err) };
  }
}
